/**
 * Bridge wiring SimEngine's subsystems into the declarative EffectWorldContext.
 * Keeps SimEngine.ts concise while supporting all Batch 08 EffectActions cleanly.
 * Pure TypeScript — zero DOM/PIXI references.
 */
import { TICKS_PER_DAY } from './ClockCalendar';
import { clampInt, FIXED_SCALE } from './FixedMath';
import type { SimNationSnapshot } from './SnapshotCodec';
import { getDynamicNationProfile } from '../data/dynamicNations1936';
import { RHINELAND_DMZ_PROVINCE_IDS } from '../data/oob1936';
import { getCapitalProvince, SIM_PROVINCES } from '../data/provinces1936';
import type { ArmySystem } from '../systems/armySystem';
import type { DirectiveSystem } from '../systems/directiveSystem';
import type { EffectWorldContext } from '../systems/effectRunner';
import type { EventEngine } from '../systems/eventEngine';
import type { GovernanceSystem } from '../systems/governanceSystem';
import type { IndustrySystem } from '../systems/industrySystem';
import type { LandCombatSystem } from '../systems/landCombatSystem';
import type { ManpowerSystem } from '../systems/manpowerSystem';
import type { TechSystem } from '../systems/techSystem';
import type { WorldPoliticsState } from '../systems/worldPoliticsState';

export interface SimBridgeHost {
  getTick: () => number;
  getCrisisPermille: () => number;
  setCrisisPermille: (v: number) => void;
  getNations: () => SimNationSnapshot[];
  findNation: (tag: string) => SimNationSnapshot | undefined;
  getCohesionMap: () => Map<string, number>;
  calcDailyAp: (cohesionPermille: number) => number;
  onModifiersChanged: (tag: string) => void;
  onTerritoryChanged: () => void;
  onWarOpened?: (attackerTag: string, defenderTag: string) => void;
  onWarClosed?: (tagA: string, tagB: string) => void;
  isRhinelandDemilitarized?: () => boolean;
  governance: GovernanceSystem;
  manpower: ManpowerSystem;
  tech: TechSystem;
  industry: IndustrySystem;
  army: ArmySystem;
  combat: LandCombatSystem;
  politics: WorldPoliticsState;
  directives: DirectiveSystem;
  events: EventEngine;
}

export function createSimEffectContext(host: SimBridgeHost): EffectWorldContext {
  const ensureDynamicNation = (tag: string): SimNationSnapshot => {
    const existing = host.findNation(tag);
    if (existing) return existing;
    const p = getDynamicNationProfile(tag) ?? {
      tag,
      regime: 'autocracy' as const,
      isMajor: false,
      apStart: 60,
      cohesion: 600,
      readiness: 300,
      manpowerK: 100,
      civ: 4,
      mil: 2,
      doc: 1,
      steel: 6,
      oil: 0,
      rare: 1,
      brigades: 6,
      ships: 0,
      airWings: 0,
      researchSlots: 2,
      startingLawHint: '临时政府',
    };
    const snap: SimNationSnapshot = {
      tag: p.tag,
      apPermille: p.apStart * FIXED_SCALE,
      apDailyPermille: host.calcDailyAp(p.cohesion),
      cohesionPermille: p.cohesion,
      readinessPermille: p.readiness,
      manpowerK: p.manpowerK,
      civ: p.civ,
      mil: p.mil,
      doc: p.doc,
      steelNet: p.steel,
      oilNet: p.oil,
      rareNet: p.rare,
      brigades: 0,
      ships: p.ships,
      airWings: p.airWings,
      researchSlots: p.researchSlots,
      regime: p.regime,
      isMajor: p.isMajor,
    };
    host.getNations().push(snap);
    host.governance.ensureNation(tag, p.regime);
    host.tech.ensureNation(tag, p.researchSlots);
    host.manpower.ensureNation(tag, Math.max(4_000_000, p.manpowerK * 40_000), 30, 0);
    host.industry.ensureNation(tag, host.getCohesionMap());
    host.directives.ensureNation(tag);
    return snap;
  };

  const transferProvs = (
    provinceIds: readonly number[],
    toTag: string,
    addCore = false,
    removeCoreFrom?: string,
  ): void => {
    ensureDynamicNation(toTag);
    const idSet = new Set<number>();
    const displacedByTag = new Set<string>();
    for (const pid of provinceIds) {
      const prev = host.politics.getOwner(pid);
      if (!prev) continue;
      if (prev !== toTag) displacedByTag.add(prev);
      host.politics.setOwner(pid, toTag, addCore, removeCoreFrom);
      host.combat.clearControllerOverride(pid);
      idSet.add(pid);
    }
    for (const oldTag of displacedByTag) {
      const remaining = host.politics.getOwnedProvinceIds(oldTag);
      const fallback = remaining[0] ?? null;
      host.army.relocateBrigadesFromProvinces(idSet, oldTag, fallback);
    }
    host.industry.transferRegionsByProvinces(idSet, toTag, host.getCohesionMap());
    host.onTerritoryChanged();
  };

  return {
    getTick: () => host.getTick(),
    getCrisisPermille: () => host.getCrisisPermille(),
    hasCompletedDirective: (tag, id) => host.directives.hasCompleted(tag, id),
    getProvinceOwner: (pid) => host.politics.getOwner(pid),
    getProvinceController: (pid) => host.combat.getController(pid),
    getRegionOwner: (rid) => host.industry.getRegionOwner(rid),
    isAtWar: (tag, withTag) =>
      withTag ? host.combat.areAtWar(tag, withTag) : host.combat.getHostileTagsFor(tag).size > 0,
    getWarDays: (a, b) => host.politics.getWarDays(a, b, host.getTick()),
    getSurrenderPermille: (tag) => {
      const owned = SIM_PROVINCES.filter((p) => host.politics.getOwner(p.id) === tag);
      if (owned.length === 0) return 1000;
      const metro = owned.filter((p) => p.cy < 2520 && p.cx < 3100);
      const pool = metro.length >= 4 ? metro : owned;
      let totalVp = 0;
      let lostVp = 0;
      for (const p of pool) {
        const w = Math.max(1, p.vp);
        totalVp += w;
        if (host.combat.getController(p.id) !== tag) lostVp += w;
      }
      return totalVp <= 0 ? 1000 : Math.floor((lostVp * 1000) / totalVp);
    },
    hasLaw: (tag, lawId, slot) => host.governance.hasLaw(tag, lawId, slot),
    countryExists: (tag) => host.politics.countryExists(tag),

    addModifier: (tag, key, value, labelZh, durationDays) => {
      host.politics.addModifier(tag, key, value, labelZh, durationDays);
      host.onModifiersChanged(tag);
    },
    addBuilding: (tag, regionId, building, count) => {
      host.industry.addBuildingImmediate(tag, regionId, building, count, host.getCohesionMap());
      host.onModifiersChanged(tag);
    },
    addTechBonus: (tag, category, bonusPermille, uses) => {
      host.tech.addTechBonus(tag, category, bonusPermille, uses);
    },
    addAp: (tag, amount) => {
      const n = host.findNation(tag);
      if (n) n.apPermille = clampInt(n.apPermille + Math.trunc(amount * FIXED_SCALE), 0, 999 * FIXED_SCALE);
    },
    addCohesion: (tag, amountPermille) => {
      const n = host.findNation(tag);
      if (n) {
        n.cohesionPermille = clampInt(n.cohesionPermille + Math.trunc(amountPermille), 100, FIXED_SCALE);
        n.apDailyPermille = host.calcDailyAp(n.cohesionPermille);
      }
    },
    addReadiness: (tag, amountPermille) => {
      const n = host.findNation(tag);
      if (n) n.readinessPermille = clampInt(n.readinessPermille + Math.trunc(amountPermille), 0, FIXED_SCALE);
    },
    addCrisis: (amountPermille) => {
      host.setCrisisPermille(clampInt(host.getCrisisPermille() + Math.trunc(amountPermille), 0, FIXED_SCALE));
    },
    addEquipment: (tag, eqType, amount) => {
      host.industry.addEquipmentImmediate(tag, eqType, amount);
    },
    addManpower: (tag, amount) => {
      host.manpower.addManpowerBonus(tag, amount);
    },
    addResearchSlot: (tag, count) => {
      host.tech.addResearchSlot(tag, count);
      const n = host.findNation(tag);
      if (n) n.researchSlots = host.tech.getSlotCount(tag);
    },
    transferProvinces: transferProvs,
    createCountry: (opts) => {
      host.politics.unmarkAnnexed(opts.tag);
      ensureDynamicNation(opts.tag);
      transferProvs(opts.provinceIds, opts.tag, opts.addCore ?? true);
      const count = Math.max(0, Math.trunc(opts.brigadeCount ?? 6));
      for (let i = 0; i < count; i++) {
        const pid = opts.provinceIds[i % opts.provinceIds.length] ?? opts.capitalProvId;
        host.army.spawnEventBrigade(opts.tag, i === 0 ? 'ARM' : 'INF', pid);
      }
      if (opts.puppetOf) host.politics.setPuppet(opts.tag, opts.puppetOf);
      if (opts.atWarWith) {
        host.combat.declareWar(opts.tag, opts.atWarWith);
        host.politics.recordWarStart(opts.tag, opts.atWarWith, host.getTick());
        host.onWarOpened?.(opts.tag, opts.atWarWith);
        host.governance.setWarFlags(opts.tag, { atWar: true });
        host.governance.setWarFlags(opts.atWarWith, { atWar: true });
      }
      host.onTerritoryChanged();
    },
    annexCountry: (targetTag, byTag, addCore = true, absorbArmy = false) => {
      const owned = host.politics.getOwnedProvinceIds(targetTag);
      if (owned.length > 0) transferProvs(owned, byTag, addCore);
      host.army.transferOrDisbandForAnnex(targetTag, byTag, absorbArmy);
      for (const foe of host.combat.getHostileTagsFor(targetTag)) {
        host.combat.whitePeace(targetTag, foe, host.army);
        host.politics.clearWar(targetTag, foe);
        host.onWarClosed?.(targetTag, foe);
      }
      host.politics.markAnnexed(targetTag);
      host.onTerritoryChanged();
    },
    createPuppet: (targetTag, overlordTag, provinceIds, capitalProvId) => {
      if (provinceIds && provinceIds.length > 0) {
        ensureDynamicNation(targetTag);
        transferProvs(provinceIds, targetTag, true);
        if (capitalProvId) host.army.spawnEventBrigade(targetTag, 'INF', capitalProvId);
      }
      host.politics.setPuppet(targetTag, overlordTag);
      host.onTerritoryChanged();
    },
    declareWar: (attackerTag, targetTag) => {
      if (!attackerTag || !targetTag || attackerTag === targetTag) return;
      host.combat.declareWar(attackerTag, targetTag);
      host.politics.recordWarStart(attackerTag, targetTag, host.getTick());
      host.onWarOpened?.(attackerTag, targetTag);
      const aMajor = host.findNation(attackerTag)?.isMajor ?? false;
      const bMajor = host.findNation(targetTag)?.isMajor ?? false;
      host.governance.setWarFlags(attackerTag, { atWar: true, atWarWithMajor: bMajor });
      host.governance.setWarFlags(targetTag, { atWar: true, atWarWithMajor: aMajor });
      host.onTerritoryChanged();
    },
    whitePeace: (tagA, tagB) => {
      host.combat.whitePeace(tagA, tagB, host.army);
      host.politics.clearWar(tagA, tagB);
      host.onWarClosed?.(tagA, tagB);
      host.governance.setWarFlags(tagA, { atWar: host.combat.getHostileTagsFor(tagA).size > 0 });
      host.governance.setWarFlags(tagB, { atWar: host.combat.getHostileTagsFor(tagB).size > 0 });
      host.onTerritoryChanged();
    },
    signNonAggression: (tagA, tagB, days) => {
      const until = typeof days === 'number' && days > 0 ? host.getTick() + days * TICKS_PER_DAY : null;
      host.politics.signNonAggression(tagA, tagB, until);
    },
    setGuarantee: (guarantorTag, targetTag) => {
      host.politics.setGuarantee(guarantorTag, targetTag);
    },
    spawnVolunteerBrigade: ({ senderTag, recipientTag, template = 'ARM', provinceId, rifleCost = 1500, doctrineBonusPermille = 100 }) => {
      host.industry.addEquipmentImmediate(senderTag, 'INF_EQ', -rifleCost);
      const owned = host.politics.getOwnedProvinceIds(recipientTag);
      const deployProv =
        provinceId && host.politics.getOwner(provinceId) === recipientTag
          ? provinceId
          : (owned[0] ?? getCapitalProvince(recipientTag)?.id ?? 584);
      host.army.spawnEventBrigade(recipientTag, template, deployProv, '远征志愿旅');
      host.politics.addModifier(senderTag, 'army_org', doctrineBonusPermille, `志愿军实战学说经验 +${Math.round(doctrineBonusPermille / 10)}%`);
      host.onModifiersChanged(senderTag);
      host.onTerritoryChanged();
    },
    setFort: (provinceIds, level) => {
      for (const pid of provinceIds) host.combat.setFortLevelOverride(pid, level);
    },
    triggerEvent: (eventId, targetTag) => {
      host.events.queueTriggeredEvent(eventId, targetTag);
    },
    spawnExpansionDivisions: (targetTag, divisions) => {
      const dmzActive = targetTag === 'GER' && Boolean(host.isRhinelandDemilitarized?.());
      const owned = host.politics.getOwnedProvinceIds(targetTag);
      const fallbackProv =
        getCapitalProvince(targetTag)?.id ??
        owned.find((pid) => !(dmzActive && RHINELAND_DMZ_PROVINCE_IDS.has(pid))) ??
        owned[0] ??
        1;
      for (const d of divisions) {
        const requested = d.provinceId;
        const okReq =
          typeof requested === 'number' &&
          host.politics.getOwner(requested) === targetTag &&
          !(dmzActive && RHINELAND_DMZ_PROVINCE_IDS.has(requested));
        host.army.spawnExpansionDivision({
          owner: targetTag,
          nameZh: d.nameZh,
          kind: d.kind,
          cadre: d.cadre,
          fillCapPermille: d.fillCapPermille,
          startStrengthPermille: d.startStrengthPermille,
          provinceId: okReq ? requested! : fallbackProv,
          armyNameZh: d.armyNameZh,
          sourceId: d.sourceId,
          verified: d.verified,
        });
      }
      host.onTerritoryChanged();
    },
  };
}
