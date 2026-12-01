/**
 * Bridge connecting SimEngine with Batch 09 Diplomacy, War Cascade, Capitulation, Peace & Victory.
 * Keeps SimEngine.ts compact while preserving strict determinism and zero DOM/PIXI dependencies.
 */
import { dateStringToTick, tickToDate } from './ClockCalendar';
import { clampInt, FIXED_SCALE } from './FixedMath';
import type {
  DeclareWarConfirmPayload,
  DiploActionPayload,
  GameCommand,
  InitScenarioPayload,
  PeaceSubmitDemandPayload,
  PeaceUndoDemandPayload,
  RespondGuaranteeCallPayload,
} from './GameCommand';
import type { SimNationSnapshot } from './SnapshotCodec';
import { getRegionDef } from '../data/regions1936';
import type { ArmySystem } from '../systems/armySystem';
import { isMajorPower, stepCapitulationDaily } from '../systems/capitulationSystem';
import type { DirectiveSystem } from '../systems/directiveSystem';
import { executeDiploAction, type DiploActionHost } from '../systems/diplomacyActions';
import { CRISIS_ANNUAL_PEACE_DECAY } from '../systems/diplomacyScoring';
import {
  computeReparationCivDelta,
  recordWarPairInLedger,
  stepDiplomacyDaily,
} from '../systems/diplomacyRuntime';
import type { DiplomacySystem } from '../systems/diplomacySystem';
import type { IndustrySystem } from '../systems/industrySystem';
import type { LandCombatSystem } from '../systems/landCombatSystem';
import { applyMockPeaceAlliesWin, prepareDeclareWarPreviewContext } from '../systems/mockPeacePresets';
import {
  advancePeaceConferenceRound,
  finalizePeaceConference,
  type PeaceApplyHost,
} from '../systems/peaceConferenceFinalize';
import type { PeaceConferenceSystem } from '../systems/peaceConferenceSystem';
import type { TechSystem } from '../systems/techSystem';
import {
  buildVictoryLedger,
  END_1945_TICK,
  hasEuropeanHegemony,
  type VictoryLedgerSnapshot,
} from '../systems/victoryLedger';
import {
  executeDeclareWarWithCascade,
  resolveGuaranteeDecision,
  type WarCascadeHost,
} from '../systems/warCascade';
import type { WorldPoliticsState } from '../systems/worldPoliticsState';

export interface SimDiplomacyHost {
  getTick: () => number;
  setTick: (t: number) => void;
  getPlayerTag: () => string;
  setPlayerTag: (tag: string) => void;
  getCrisisPermille: () => number;
  setCrisisPermille: (v: number) => void;
  setPaused: (p: boolean) => void;
  getNations: () => SimNationSnapshot[];
  findNation: (tag: string) => SimNationSnapshot | undefined;
  getCohesionMap: () => Map<string, number>;
  calcDailyAp: (c: number) => number;
  getVictoryLedger: () => VictoryLedgerSnapshot | null;
  setVictoryLedger: (v: VictoryLedgerSnapshot | null) => void;
  bumpDiplomacyRevision: () => void;
  bumpIndustryRevision: () => void;
  onTerritoryChanged: () => void;
  syncNationsFromSystems: () => void;
  transferProvinces: (provIds: readonly number[], toTag: string, addCore?: boolean) => void;
  openWarPair: (a: string, b: string) => void;
  closeWarPair: (a: string, b: string) => void;
  pushDispatch: (kind: 'info' | 'alert' | 'routine', textZh: string, focusTag?: string) => void;
  getPlayerCasualties: () => number;
  diplomacy: DiplomacySystem;
  peace: PeaceConferenceSystem;
  politics: WorldPoliticsState;
  combat: LandCombatSystem;
  army: ArmySystem;
  industry: IndustrySystem;
  directives: DirectiveSystem;
  tech: TechSystem;
}

export function buildDiploHost(h: SimDiplomacyHost): WarCascadeHost {
  return {
    tick: h.getTick(),
    playerTag: h.getPlayerTag(),
    crisisPermille: h.getCrisisPermille(),
    nations: h.getNations(),
    politics: h.politics,
    areAtWar: h.combat.areAtWar,
    getHostileTagsFor: (t) => h.combat.getHostileTagsFor(t),
    hasCompletedDirective: (t, id) => h.directives.hasCompleted(t, id),
    spendAp: (t, amt) => {
      const n = h.findNation(t);
      const cost = Math.trunc(amt * FIXED_SCALE);
      if (!n || n.apPermille < cost) return false;
      n.apPermille -= cost;
      return true;
    },
    addCrisis: (d) => h.setCrisisPermille(clampInt(h.getCrisisPermille() + Math.trunc(d), 0, FIXED_SCALE)),
    addCohesion: (t, d) => {
      const n = h.findNation(t);
      if (n) {
        n.cohesionPermille = clampInt(n.cohesionPermille + Math.trunc(d), 100, FIXED_SCALE);
        n.apDailyPermille = h.calcDailyAp(n.cohesionPermille);
      }
    },
    addReadiness: (t, d) => {
      const n = h.findNation(t);
      if (n) n.readinessPermille = clampInt(n.readinessPermille + Math.trunc(d), 0, FIXED_SCALE);
    },
    openWarPair: (a, b) => h.openWarPair(a, b),
    onPauseForPlayer: () => h.setPaused(true),
    onDispatch: (k, txt, tag) => h.pushDispatch(k, txt, tag),
  };
}

export function syncDiplomacyEconomy(h: SimDiplomacyHost): void {
  const wars = h.combat.getSnapshot().wars;
  const blocked = h.diplomacy.getBlockedTradePairs(wars);
  const repDelta = computeReparationCivDelta(h.diplomacy, h.industry.getCivByTag());
  h.industry.setDiplomacyEconomy(blocked, repDelta);
}

export function syncCustomDirectiveFactions(h: SimDiplomacyHost): void {
  if (h.directives.hasCompleted('FRA', 'fra_little_entente_east') && !h.diplomacy.factions.has('little_entente')) {
    h.diplomacy.createCustomFaction('little_entente', '小协约国', 'FRA');
  }
  if (h.directives.hasCompleted('POL', 'pol_intermarium') && !h.diplomacy.factions.has('intermarium')) {
    h.diplomacy.createCustomFaction('intermarium', '海间联邦', 'POL');
  }
}

export function buildPeaceApplyHost(h: SimDiplomacyHost): PeaceApplyHost {
  return {
    tick: h.getTick(),
    nations: h.getNations(),
    politics: h.politics,
    diplomacy: h.diplomacy,
    transferRegionTo: (rid, toTag, addCore) => {
      const def = getRegionDef(rid);
      if (def) h.transferProvinces(def.provinceIds, toTag, addCore);
    },
    restoreLiberatedNation: (tag, rids, liberatorTag) => {
      h.politics.unmarkAnnexed(tag);
      for (const rid of rids) {
        const def = getRegionDef(rid);
        if (def) h.transferProvinces(def.provinceIds, tag, true);
      }
      const libFac = h.diplomacy.getFaction(liberatorTag);
      if (libFac) h.diplomacy.joinFaction(tag, libFac.id);
      const firstDef = rids[0] ? getRegionDef(rids[0]) : null;
      if (firstDef && h.army.getBrigadeCount(tag) === 0) {
        h.army.spawnEventBrigade(tag, 'INF', firstDef.hubProvId, '复国卫戍旅');
      }
    },
    setNationRegime: (tag, regime) => {
      const n = h.findNation(tag);
      if (n) n.regime = regime;
    },
    endWarPair: (a, b) => h.closeWarPair(a, b),
    onTerritoryChanged: () => h.onTerritoryChanged(),
    onDispatch: (k, txt, tag) => h.pushDispatch(k, txt, tag),
  };
}

export function stepDailyDiplomacyBridge(h: SimDiplomacyHost): void {
  const tick = h.getTick();
  const d = tickToDate(tick);
  syncCustomDirectiveFactions(h);

  // Annual Jan 1 peacetime crisis decay (-2% when no major power is at war)
  if (d.month === 1 && d.day === 1 && d.year > 1936) {
    const atWarTags = h.combat.getAtWarTags();
    const majorAtWar = [...atWarTags].some((t) => {
      const n = h.findNation(t);
      return n ? isMajorPower(n) : false;
    });
    if (!majorAtWar && h.getCrisisPermille() > 0) {
      h.setCrisisPermille(Math.max(0, h.getCrisisPermille() - CRISIS_ANNUAL_PEACE_DECAY));
    }
  }

  stepDiplomacyDaily(h.diplomacy, {
    tick,
    playerTag: h.getPlayerTag(),
    politics: h.politics,
    areAtWar: h.combat.areAtWar,
    consumeApPermille: (tag, amt) => {
      const n = h.findNation(tag);
      if (!n || n.apPermille < amt) return false;
      n.apPermille -= amt;
      return true;
    },
    transferEquipment: (from, to, eq, amt) => h.industry.transferEquipmentBetween(from, to, eq, amt),
    onDispatch: (k, txt, tag) => h.pushDispatch(k, txt, tag),
  });

  // Daily 00:00 capitulation check -> exile resistance or immediate Peace Conference
  const capRes = stepCapitulationDaily(h.diplomacy, {
    tick,
    nations: h.getNations(),
    politics: h.politics,
    getController: h.combat.getController,
    setController: (pid, ctrl) => h.combat.setController(pid, ctrl),
    areAtWar: h.combat.areAtWar,
    getHostileTagsFor: (t) => h.combat.getHostileTagsFor(t),
    internNationArmy: (tag) => h.army.transferOrDisbandForAnnex(tag, tag, false),
    onDispatch: (k, txt, tag) => h.pushDispatch(k, txt, tag),
  });
  if (capRes.capitulatedNow.length > 0) {
    h.onTerritoryChanged();
    h.bumpDiplomacyRevision();
  }
  if (capRes.peaceTriggers.length > 0 && !h.peace.active) {
    const trig = capRes.peaceTriggers[0]!;
    const war = h.diplomacy.wars.find((w) => w.id === trig.warId);
    h.peace.openConference({
      warId: trig.warId,
      titleZh: `${d.year} 欧洲善后和约大会`,
      winners: trig.winners,
      losers: trig.losers,
      playerTag: trig.winners.includes(h.getPlayerTag()) ? h.getPlayerTag() : trig.winners[0]!,
      nations: h.getNations(),
      politics: h.politics,
      getRegionOwner: (rid) => h.industry.getRegionOwner(rid),
      contributions: war?.contributions ?? {},
    });
    h.setPaused(true);
    h.bumpDiplomacyRevision();
  }

  // 1945-12-31 24:00 (1946-01-01 00:00) end-of-decade Commander Rating Ledger
  if (tick >= END_1945_TICK && !h.getVictoryLedger()) {
    h.setVictoryLedger(createVictorySnapshot(h, 'end_1945'));
    h.setPaused(true);
    h.bumpDiplomacyRevision();
  }
  syncDiplomacyEconomy(h);
}

export function createVictorySnapshot(h: SimDiplomacyHost, kind: 'hegemony' | 'end_1945'): VictoryLedgerSnapshot {
  const pTag = h.getPlayerTag();
  let enemyBrig = 0;
  for (const w of h.diplomacy.wars) enemyBrig += w.contributions[pTag]?.brigadesDestroyed ?? 0;
  const techDone = h.tech.getSnapshotFor(pTag, tickToDate(h.getTick()).year, 0).completedIds.length;
  return buildVictoryLedger({
    kind,
    tick: h.getTick(),
    playerTag: pTag,
    nations: h.getNations(),
    sys: h.diplomacy,
    politics: h.politics,
    getController: h.combat.getController,
    techCompletedCount: techDone,
    playerCasualties: h.getPlayerCasualties(),
    enemyBrigadesDestroyed: Math.max(enemyBrig, kind === 'hegemony' ? 65 : 24),
    liberationBonus: h.peace.totalLiberationBonus,
  });
}

export function handleDiplomacyCommand(cmd: GameCommand, h: SimDiplomacyHost): boolean {
  const actor = h.findNation(cmd.actorTag) ? cmd.actorTag : h.getPlayerTag();
  switch (cmd.type) {
    case 'DIPLO_ACTION': {
      const p = cmd.payload as DiploActionPayload;
      const ok = executeDiploAction(h.diplomacy, actor, p.targetTag, p.kind, buildDiploHost(h), p.lendLeaseEq);
      if (ok) {
        syncDiplomacyEconomy(h);
        h.industry.recomputeEconomyPreview(h.getCohesionMap());
        h.syncNationsFromSystems();
        h.bumpIndustryRevision();
        h.bumpDiplomacyRevision();
      }
      return true;
    }
    case 'DECLARE_WAR_CONFIRM': {
      const p = cmd.payload as DeclareWarConfirmPayload;
      const res = executeDeclareWarWithCascade(h.diplomacy, actor, p.targetTag, buildDiploHost(h));
      if (res.ok) {
        syncDiplomacyEconomy(h);
        h.onTerritoryChanged();
        h.bumpDiplomacyRevision();
      }
      return true;
    }
    case 'RESPOND_GUARANTEE_CALL': {
      const p = cmd.payload as RespondGuaranteeCallPayload;
      const call = h.diplomacy.pendingGuaranteeCalls.find((c) => c.id === p.callId);
      if (call) {
        resolveGuaranteeDecision(h.diplomacy, call.guarantorTag, call.victimTag, call.aggressorTag, p.honor, buildDiploHost(h));
        h.onTerritoryChanged();
        h.bumpDiplomacyRevision();
      }
      return true;
    }
    case 'PEACE_SUBMIT_DEMAND': {
      const p = cmd.payload as PeaceSubmitDemandPayload;
      const res = h.peace.submitDemand(actor, p.action, { regionId: p.regionId, targetTag: p.targetTag }, h.politics, h.getNations());
      if (res.ok) h.bumpDiplomacyRevision();
      return true;
    }
    case 'PEACE_UNDO_DEMAND': {
      const p = cmd.payload as PeaceUndoDemandPayload;
      if (h.peace.undoDemand(p.demandId, actor, h.getNations())) h.bumpDiplomacyRevision();
      return true;
    }
    case 'PEACE_NEXT_ROUND': {
      if (advancePeaceConferenceRound(h.peace, h.politics, h.getNations())) h.bumpDiplomacyRevision();
      return true;
    }
    case 'PEACE_FINALIZE': {
      if (finalizePeaceConference(h.peace, buildPeaceApplyHost(h))) {
        syncDiplomacyEconomy(h);
        if (!h.getVictoryLedger() && hasEuropeanHegemony(h.diplomacy, h.getPlayerTag(), h.getNations(), h.politics)) {
          h.setVictoryLedger(createVictorySnapshot(h, 'hegemony'));
          h.setPaused(true);
        }
        h.bumpDiplomacyRevision();
      }
      return true;
    }
    case 'DISMISS_VICTORY_LEDGER': {
      const cur = h.getVictoryLedger();
      if (cur) {
        h.setVictoryLedger({ ...cur, dismissed: true });
        h.bumpDiplomacyRevision();
      }
      return true;
    }
    default:
      return false;
  }
}

export function applyBatch09StartupMocks(opts: InitScenarioPayload, h: SimDiplomacyHost): void {
  if (opts.previewDeclareWar) {
    // Ensure self-consistent 1939 date if caller didn't pass explicit date=
    if (!opts.startDate && h.getTick() === 0 && h.getPlayerTag() === 'GER' && opts.previewDeclareWar === 'POL') {
      const sep1939 = dateStringToTick('1939-09-01');
      if (sep1939) h.setTick(sep1939);
    }
    prepareDeclareWarPreviewContext(opts.previewDeclareWar, {
      getTick: h.getTick,
      getPlayerTag: h.getPlayerTag,
      getCrisis: h.getCrisisPermille,
      setCrisis: h.setCrisisPermille,
      politics: h.politics,
      diplomacy: h.diplomacy,
      transferProvinces: h.transferProvinces,
    });
    h.setPaused(true);
    h.bumpDiplomacyRevision();
  }
  if (opts.mockPeaceConference === 'allies_win') {
    applyMockPeaceAlliesWin({
      setTick: h.setTick,
      setCrisis: h.setCrisisPermille,
      setPlayerTag: h.setPlayerTag,
      getPlayerTag: h.getPlayerTag,
      nations: h.getNations(),
      politics: h.politics,
      diplomacy: h.diplomacy,
      peace: h.peace,
      getRegionOwner: (rid) => h.industry.getRegionOwner(rid),
      transferRegionTo: (rid, toTag, addCore) => {
        const def = getRegionDef(rid);
        if (def) h.transferProvinces(def.provinceIds, toTag, addCore);
      },
      internNationArmy: (tag) => h.army.transferOrDisbandForAnnex(tag, tag, false),
      openWarPair: h.openWarPair,
      onTerritoryChanged: h.onTerritoryChanged,
    });
    h.setPaused(true);
    h.bumpDiplomacyRevision();
  }
  if (opts.mockVictoryLedger) {
    if (h.getTick() < END_1945_TICK) h.setTick(END_1945_TICK);
    h.setCrisisPermille(120);
    // Reflect 1945 Allied Victory state (liberated Europe & allied puppets) for realistic S/A rating showcase
    for (const ally of ['POL', 'CZE', 'AUS', 'BEL', 'HOL', 'NOR', 'DEN', 'GRE', 'YUG']) {
      h.diplomacy.joinFaction(ally, 'allies');
    }
    h.politics.setPuppet('GER', 'GBR');
    h.politics.setPuppet('ITA', 'GBR');
    h.diplomacy.capitulated.set('GER', { occupierTag: 'GBR', exiled: false, tick: h.getTick() - 400 });
    h.diplomacy.capitulated.set('ITA', { occupierTag: 'GBR', exiled: false, tick: h.getTick() - 600 });
    h.peace.totalLiberationBonus = 450;
    const base = createVictorySnapshot(h, 'end_1945');
    // Populate realistic 1945 completed tech tally (17 techs) & recompute total/grade cleanly
    const techScore = Math.min(20, Math.round((17 / 18) * 20));
    const totalScore = Math.min(100, base.scores.industry + base.scores.vp + techScore + base.scores.casualties + 10);
    h.setVictoryLedger({
      ...base,
      totalScore,
      grade: totalScore >= 85 ? 'S' : totalScore >= 68 ? 'A' : totalScore >= 50 ? 'B' : 'C',
      metrics: { ...base.metrics, techCompleted: 17 },
      scores: { ...base.scores, tech: techScore },
    });
    h.setPaused(true);
    h.bumpDiplomacyRevision();
  }
}

export type { DiploActionHost };
export { recordWarPairInLedger };
