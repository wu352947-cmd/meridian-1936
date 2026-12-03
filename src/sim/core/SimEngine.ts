/**
 * Pure deterministic simulation kernel (Batch 02: clock, RNG, country select, date stepping, nation snapshots).
 * Zero DOM/window/PIXI references — runs identically in Web Worker and Node Vitest.
 */
import { dateStringToTick, formatDateIso, TICKS_PER_DAY, tickToDate, type SimSpeed } from './ClockCalendar';
import { clampInt, FIXED_SCALE, mulFixed } from './FixedMath';
import { resolveRulesConfig, type RulesConfig } from './RulesConfig';
import { applyS4DemoPreset } from './s4DemoPresets';
import {
  migrateArmySaveState,
  type LegacySavePayload,
  type MigratedSavePayload,
} from './SaveMigration';
import {
  CommandQueue,
  type AssignBrigadeArmyPayload,
  type AssignCommanderPayload,
  type BindFrontlinePayload,
  type CancelConstructionPayload,
  type CancelResearchPayload,
  type CancelTrainingPayload,
  type ClearFrontlinePayload,
  type ClearOffensiveArrowPayload,
  type CreateArmyPayload,
  type DeleteDivisionTemplatePayload,
  type DisbandArmyPayload,
  type GameCommand,
  type InitScenarioPayload,
  type MarchBrigadesPayload,
  type MarchBrigadesViaPayload,
  type OrderBreakoutPayload,
  type QueueConstructionPayload,
  type QueueDivisionTrainingPayload,
  type QueueTrainingPayload,
  type ReassignDivisionPayload,
  type RecallOverseasDivisionPayload,
  type ReorderConstructionPayload,
  type ReorganizeDivisionPayload,
  type ResolveEventOptionPayload,
  type SaveDivisionTemplatePayload,
  type SelectCountryPayload,
  type SetArmyPosturePayload,
  type SetDatePayload,
  type SetGovernanceLawPayload,
  type SetHistoricalAiPayload,
  type SetLineFactoriesPayload,
  type SetLineLockGenPayload,
  type SetOffensiveArrowPayload,
  type SetSpeedPayload,
  type SetStandingDirectivePayload,
  type StartDirectivePayload,
  type StartResearchPayload,
  type SwitchProductionLinePayload,
  type ToggleArmyMotorizedSupplyPayload,
  type ToggleArrowActivePayload,
  type ToggleAutoTradePayload,
  type TogglePausePayload,
  type TriggerEventDebugPayload,
  type TriggerGeneralMobilizationPayload,
  type UnlockManualOverridePayload,
} from './GameCommand';
import { createSimEffectContext } from './simEffectBridge';
import {
  applyBatch09StartupMocks,
  buildDiploHost,
  handleDiplomacyCommand,
  stepDailyDiplomacyBridge,
  syncDiplomacyEconomy,
  type SimDiplomacyHost,
} from './simDiplomacyBridge';
import { SeededRng } from './SeededRng';
import type { SimNationSnapshot, WorldSnapshot } from './SnapshotCodec';
import { BRIGADE_TEMPLATES } from '../data/brigadeTemplates';
import { getMaxUnlockedGen } from '../data/equipmentGenerations';
import { ALL_PLAYABLE_NATIONS_1936, isPlayableTag } from '../data/nations1936';
import { RHINELAND_DMZ_PROVINCE_IDS } from '../data/oob1936';
import { getCapitalProvince, getSimProvince } from '../data/provinces1936';
import { ArmySystem } from '../systems/armySystem';
import type { ArmySystemSnapshot } from '../systems/armyTypes';
import type { CombatSystemSnapshot } from '../systems/combatTypes';
import { applyAiEncirclementWarningResponse } from '../systems/encirclementWarning';
import {
  clearWarPairInLedger,
  mixDiplomacyHash,
  recordWarContribution,
  recordWarPairInLedger,
} from '../systems/diplomacyRuntime';
import { buildDiplomacySnapshot } from '../systems/diplomacySnapshot';
import { DiplomacySystem } from '../systems/diplomacySystem';
import type { DeclareWarPreview, DiplomacySnapshot } from '../systems/diplomacyTypes';
import { DirectiveSystem } from '../systems/directiveSystem';
import type { DirectiveSystemSnapshot } from '../systems/directiveTypes';
import type { EffectWorldContext } from '../systems/effectRunner';
import { EventEngine, type EventStepAdapter } from '../systems/eventEngine';
import type { EventEngineSnapshot } from '../systems/eventTypes';
import { GovernanceSystem } from '../systems/governanceSystem';
import type { GovernanceSnapshot } from '../systems/governanceTypes';
import { IndustrySystem, type IndustryLawTechMods } from '../systems/industrySystem';
import { BUILDING_SPECS, type IndustrySnapshot } from '../systems/industryTypes';
import { LandCombatSystem } from '../systems/landCombatSystem';
import { buildLogisticsSnapshot, resolveMotorizedSupplyFunding } from '../systems/logisticsSnapshot';
import { ManpowerSystem } from '../systems/manpowerSystem';
import { applyMockWarPreset } from '../systems/mockWarPresets';
import { applyLateWarStressPreset, isValidStressPreset, STRESS_LATE_WAR_DATE } from '../systems/stressPresets';
import { ALL_MODIFIER_KEYS, createEmptyModifiers, type NationModifiers } from '../systems/modifierTypes';
import { PeaceConferenceSystem } from '../systems/peaceConferenceSystem';
import type { PeaceConferenceSnapshot } from '../systems/peaceConferenceTypes';
import {
  buildFastStackCounts,
  evaluateSupplyEffect,
  refreshBrigadeSupplyPreviewFast,
  stepBrigadeSupplyTick,
  type FastStackCounter,
} from '../systems/supplyPenalties';
import { SupplyNetwork } from '../systems/supplySystem';
import type { LogisticsSnapshot } from '../systems/supplyTypes';
import { TechSystem } from '../systems/techSystem';
import type { TechSnapshot } from '../systems/techTypes';
import type { VictoryLedgerSnapshot } from '../systems/victoryLedger';
import { buildDeclareWarPreview } from '../systems/warCascade';
import { getWeatherMarchMultPermille, getWinterAttritionMultPermille } from '../systems/weatherSystem';
import { WorldPoliticsState, type TerritoryOwnershipSnapshot } from '../systems/worldPoliticsState';

export interface TickerDispatch {
  id: number;
  tick: number;
  dateIso: string;
  kind: 'info' | 'alert' | 'routine';
  textZh: string;
  focusTag?: string;
}

const MAX_TICKER_HISTORY = 12;

export class SimEngine {
  tick = 0;
  speed: SimSpeed = 2;
  paused = true;
  seed = 19360101;
  playerTag = 'GER';
  crisisPermille = 50; // 5.0% opening tension in 1936
  seqNo = 0;

  private rng: SeededRng;
  private nations: SimNationSnapshot[] = [];
  private readonly commands = new CommandQueue();
  private readonly industry = new IndustrySystem();
  private readonly governance = new GovernanceSystem();
  private readonly manpower = new ManpowerSystem();
  private readonly tech = new TechSystem();
  private readonly army = new ArmySystem();
  private readonly combat = new LandCombatSystem();
  private readonly supply = new SupplyNetwork();
  private readonly politics = new WorldPoliticsState();
  private readonly diplomacy = new DiplomacySystem();
  private readonly peace = new PeaceConferenceSystem();
  private readonly directives = new DirectiveSystem();
  private readonly events = new EventEngine();
  private readonly effectCtx: EffectWorldContext;
  private victoryLedger: VictoryLedgerSnapshot | null = null;
  private warPreviewTarget: string | null = null;
  private fundedMotorizedTags = new Set<string>();
  private dispatches: TickerDispatch[] = [];
  private lastTickMs = 0;
  private emaTickMs = 0;
  private worstDailyMs = 0;
  private nextDispatchId = 1;
  private isDateSkipping = false;
  private industryRevision = 1;
  private armyRevision = 1;
  private directiveRevision = 1;
  private diplomacyRevision = 1;
  private combinedModsCache = new Map<string, NationModifiers>();
  private rules: RulesConfig;

  constructor(seed = 19360101, playerTag = 'GER', rules?: Partial<RulesConfig>) {
    this.seed = seed >>> 0;
    this.rules = resolveRulesConfig(rules);
    this.rng = new SeededRng(this.seed);
    this.effectCtx = createSimEffectContext({
      getTick: () => this.tick,
      getCrisisPermille: () => this.crisisPermille,
      setCrisisPermille: (v) => { this.crisisPermille = v; },
      getNations: () => this.nations,
      findNation: (t) => this.findNation(t),
      getCohesionMap: () => this.getCohesionMap(),
      calcDailyAp: (c) => this.calcDailyAp(c),
      onModifiersChanged: (t) => {
        this.combinedModsCache.delete(t);
        const m = this.getCombinedModifiers(t);
        this.manpower.syncRates(t, this.governance.getBaseConscriptionPermille(t), m.conscription_rate);
        this.tech.recomputeNationRates(t, tickToDate(this.tick).year, m.research_speed);
        this.industry.setNationModifiers(this.buildIndustryModsMap(), this.getCohesionMap());
        this.industryRevision += 1;
        this.directiveRevision += 1;
      },
      onTerritoryChanged: () => {
        this.army.invalidatePathCache();
        this.recomputeSupplyNetwork(false);
        this.army.refreshFrontlines(this.combat.getController);
        this.combat.scanPockets(this.army);
        this.refreshBrigadeSupplyPreview();
        this.syncNationsFromSystems();
        this.industryRevision += 1;
        this.armyRevision += 1;
        this.directiveRevision += 1;
        this.diplomacyRevision += 1;
      },
      onWarOpened: (att, def) => {
        this.army.invalidatePathCache();
        recordWarPairInLedger(this.diplomacy, att, def, this.tick);
        this.diplomacyRevision += 1;
      },
      onWarClosed: (a, b) => {
        this.army.invalidatePathCache();
        clearWarPairInLedger(this.diplomacy, a, b);
        this.diplomacyRevision += 1;
      },
      isRhinelandDemilitarized: () => this.isRhinelandDemilitarized(),
      governance: this.governance,
      manpower: this.manpower,
      tech: this.tech,
      industry: this.industry,
      army: this.army,
      combat: this.combat,
      politics: this.politics,
      directives: this.directives,
      events: this.events,
    });
    this.combat.setTraversalRulesListener(() => this.army.invalidatePathCache());
    this.resetScenario({ scenarioId: '1936', countryTag: playerTag, seed: this.seed, paused: true, speed: 2 });
  }

  resetScenario(opts: InitScenarioPayload): void {
    this.tick = 0;
    this.seed = opts.seed >>> 0;
    if (opts.rules) this.rules = resolveRulesConfig(opts.rules);
    this.rng = new SeededRng(this.seed);
    this.playerTag = isPlayableTag(opts.countryTag) ? opts.countryTag : 'GER';
    this.speed = opts.speed ?? 2;
    this.paused = opts.paused ?? true;
    this.crisisPermille =
      typeof opts.crisisPermille === 'number'
        ? clampInt(opts.crisisPermille, 0, FIXED_SCALE)
        : 50;
    this.seqNo = 0;
    this.commands.clear();
    this.combinedModsCache.clear();
    this.dispatches = [];
    this.nextDispatchId = 1;

    this.nations = ALL_PLAYABLE_NATIONS_1936.map((p) => {
      const apDaily = this.calcDailyAp(p.cohesion);
      return {
        tag: p.tag,
        apPermille: p.apStart * FIXED_SCALE,
        apDailyPermille: apDaily,
        cohesionPermille: p.cohesion,
        readinessPermille: p.readiness,
        manpowerK: p.manpowerK,
        civ: p.civ,
        mil: p.mil,
        doc: p.doc,
        steelNet: p.steel,
        oilNet: p.oil,
        rareNet: p.rare,
        brigades: p.brigades,
        ships: p.ships,
        airWings: p.airWings,
        researchSlots: p.researchSlots,
        regime: p.regime,
        isMajor: p.isMajor,
      };
    });

    const playerNation = this.findNation(this.playerTag);
    if (playerNation) {
      if (typeof opts.playerAp === 'number') {
        playerNation.apPermille = clampInt(Math.round(opts.playerAp * FIXED_SCALE), 0, 999 * FIXED_SCALE);
      }
      if (typeof opts.playerMobilizationPermille === 'number') {
        playerNation.readinessPermille = clampInt(opts.playerMobilizationPermille, 0, FIXED_SCALE);
      }
    }

    this.governance.reset();
    this.governance.setWarFlags(this.playerTag, {
      atWar: opts.playerAtWar,
      atWarWithMajor: opts.playerAtWarWithMajor,
      homelandInvaded: opts.playerHomelandInvaded,
      armyInferior: opts.playerArmyInferior,
    });

    this.tech.reset(tickToDate(this.tick).year, (tag) => this.getCombinedModifiers(tag).research_speed);
    this.manpower.reset((tag) => ({
      baseRatePermille: this.governance.getBaseConscriptionPermille(tag),
      rateModifierPermille: this.getCombinedModifiers(tag).conscription_rate,
    }));

    this.industry.setEquipmentGenerationsConfig(
      this.rules.equipmentGenerations,
      (tag, eq) => getMaxUnlockedGen(tag, eq, (tid) => this.tech.isCompleted(tag, tid)),
    );
    this.industry.reset(this.getCohesionMap(), this.buildIndustryModsMap());
    if (typeof opts.autoTrade === 'boolean') {
      this.industry.toggleAutoTrade(this.playerTag, opts.autoTrade, this.getCohesionMap());
    }
    if (opts.initialQueue && opts.initialQueue.length > 0) {
      const coh = this.getCohesionMap();
      for (const item of opts.initialQueue) {
        this.industry.queueConstruction(this.playerTag, item.regionId, item.building, coh);
      }
    }

    this.army.setEquipmentGenerationsEnabled(this.rules.equipmentGenerations);
    this.army.reset();
    this.combat.reset();
    this.politics.reset();
    this.diplomacy.reset();
    this.peace.reset();
    this.victoryLedger = null;
    this.warPreviewTarget = null;
    this.directives.reset(opts.historicalAi ?? true);
    this.events.reset();
    this.combat.setOwnerLookup((pid) => this.politics.getOwner(pid));
    this.supply.reset();
    if (opts.demoFrontline) {
      this.army.applyDemoFrontline(opts.demoFrontline);
    }
    const deferMockWarAfterDate = Boolean(
      opts.startDate &&
        (opts.mockWar || opts.demoEncircleWarning || opts.demoBreakout || opts.demoEncircleWipeout),
    );
    if (opts.mockWar && !deferMockWarAfterDate) {
      applyMockWarPreset(opts.mockWar, this.army, this.combat, (tag) => {
        this.governance.setWarFlags(tag, { atWar: true });
      });
    }
    this.recomputeSupplyNetwork(false);
    this.refreshBrigadeSupplyPreview();

    this.syncNationsFromSystems();
    this.pushDispatch(
      opts.mockWar ? 'alert' : 'info',
      opts.mockWar ? '德波边境爆发陆战，各集团军已进入战备状态。' : '1936 欧洲参谋部总图就绪，等待签批指令。',
      this.playerTag,
    );

    if (opts.initialLaws && opts.initialLaws.length > 0) {
      for (const item of opts.initialLaws) {
        this.applyLawSwitch(this.playerTag, item.slot, item.lawId);
      }
    }
    if (opts.initialResearch && opts.initialResearch.length > 0) {
      const yr = tickToDate(this.tick).year;
      for (const techId of opts.initialResearch) {
        this.tech.startResearch(this.playerTag, techId, yr, this.getCombinedModifiers(this.playerTag).research_speed);
      }
    }
    if (opts.initialTraining && opts.initialTraining.length > 0) {
      const trainMod = this.getCombinedModifiers(this.playerTag).training_time;
      const defaultArmy = this.army.getArmiesFor(this.playerTag)[0]?.id ?? null;
      for (const item of opts.initialTraining) {
        this.army.queueTraining(
          this.playerTag,
          item.template,
          item.deployProvId,
          defaultArmy,
          trainMod,
          this.getTrainingAdapter(),
        );
      }
      this.syncNationsFromSystems();
    }

    this.industryRevision += 1;
    this.armyRevision += 1;
    this.directiveRevision += 1;

    const effectiveStartDate =
      opts.startDate ?? (isValidStressPreset(opts.stressPreset) ? STRESS_LATE_WAR_DATE : undefined);
    if (effectiveStartDate) {
      const targetTick = dateStringToTick(effectiveStartDate);
      if (targetTick !== null && targetTick > 0) {
        this.isDateSkipping = true;
        try {
          this.stepMany(targetTick);
          this.events.archivePreDateEvents(this.tick);
        } finally {
          this.isDateSkipping = false;
        }
        if (typeof opts.crisisPermille === 'number') {
          this.crisisPermille = clampInt(opts.crisisPermille, 0, FIXED_SCALE);
        }
        // Keep ticker clean on date-skip: pre-skip crisis dispatches stay archived at original dates
        this.dispatches = [];
        this.pushDispatch('info', `参谋部总图已推进至 ${formatDateIso(this.tick)}，往期危机电报已归档。`, this.playerTag);
        if (opts.suppressFastForwardModals) this.events.clearPendingModals();
        this.paused = opts.paused ?? true;
        this.syncNationsFromSystems();
        this.directiveRevision += 1;
        this.diplomacyRevision += 1;
      }
    }

    if (isValidStressPreset(opts.stressPreset)) {
      this.combat.reset();
      this.combat.setOwnerLookup((pid) => this.politics.getOwner(pid));
      const summary = applyLateWarStressPreset(this.army, this.combat, this.tick, (tag) => {
        this.governance.setWarFlags(tag, { atWar: true });
      });
      this.recomputeSupplyNetwork(false);
      this.refreshBrigadeSupplyPreview();
      // Reset perf EMA before live stress ticks so ?perf=1 reports true late_war tick timing
      this.lastTickMs = 0;
      this.emaTickMs = 0;
      this.worstDailyMs = 0;
      // Step 2 real 6-hour combat ticks so all ~80 battles emit live snapshots and clock advances
      this.stepMany(2);
      this.events.clearPendingModals();
      this.paused = opts.paused ?? true;
      this.syncNationsFromSystems();
      this.pushDispatch(
        'info',
        `${summary.labelZh}：${summary.divisions} 师 / ${summary.brigades} 旅 / ${summary.battlesStarted} 场并发战斗`,
        this.playerTag,
      );
      this.armyRevision += 1;
      this.industryRevision += 1;
      this.diplomacyRevision += 1;
    }

    // Combat Batch B: apply mockWar / posture AFTER genuine date fast-forward (e.g., 1939-09-01)
    if (deferMockWarAfterDate) {
      const preset =
        opts.mockWar ??
        (opts.demoEncircleWarning || opts.demoBreakout || opts.demoEncircleWipeout ? 'GER_POL_POCKET' : 'GER_POL_HOLD');
      this.combat.reset();
      this.combat.setOwnerLookup((pid) => this.politics.getOwner(pid));
      applyMockWarPreset(preset, this.army, this.combat, (tag) => {
        this.governance.setWarFlags(tag, { atWar: true });
      });
      this.recomputeSupplyNetwork(false);
      this.refreshBrigadeSupplyPreview();
      this.events.clearPendingModals();
      this.syncNationsFromSystems();
      this.armyRevision += 1;
    }

    if (opts.armyPosture) {
      const parts = opts.armyPosture.split(',').map((s) => s.trim().toLowerCase());
      const ownArmies = this.army.getArmiesFor(this.playerTag);
      for (let i = 0; i < ownArmies.length; i++) {
        const raw = parts[i] ?? parts[parts.length - 1];
        if (raw === 'advance' || raw === 'hold') {
          this.army.setArmyPosture(this.playerTag, ownArmies[i]!.id, raw);
        }
      }
      this.armyRevision += 1;
    }

    if (typeof opts.demoRecall === 'number' && opts.demoRecall > 0) {
      for (let i = 0; i < opts.demoRecall; i++) {
        this.army.recallOverseasDivision(this.playerTag);
      }
      this.armyRevision += 1;
    }

    // Sandbox Batch S3 showcase presets (execute real TO&E commands and genuinely advance clock)
    if (opts.demoToe) {
      const pTag = this.playerTag;
      const cap = getCapitalProvince(pTag);
      const firstArmy = this.army.getArmiesFor(pTag)[0] ?? null;
      if (opts.demoToe === 'custom') {
        // Ensure clock genuinely advances past opening tick if no startDate was passed
        if (this.tick === 0) this.stepMany(12 * 4);
        this.army.saveDivisionTemplate(pTag, {
          nameZh: '装甲战斗群',
          kind: 'PZ_DIV',
          slots: ['ARM', 'ARM', 'MOT', 'ART'],
          createdTick: this.tick,
        });
        this.events.clearPendingModals();
        this.paused = true;
        this.syncNationsFromSystems();
        this.armyRevision += 1;
      } else if (opts.demoToe === 'train') {
        if (this.tick === 0) this.stepMany(8 * 4);
        const saved = this.army.saveDivisionTemplate(pTag, {
          nameZh: '装甲战斗群',
          kind: 'PZ_DIV',
          slots: ['ARM', 'MOT', 'ART'],
          createdTick: this.tick,
        });
        if (saved.ok && saved.template) {
          const trainMod = this.getCombinedModifiers(pTag).training_time;
          this.army.queueDivisionTraining(
            pTag,
            saved.template.id,
            cap?.id,
            firstArmy?.id ?? null,
            trainMod,
            this.getTrainingAdapter(),
          );
          this.syncNationsFromSystems();
          // Step 18 real days so training progress bar and remaining days are genuinely mid-way
          this.stepMany(18 * 4);
        }
        this.events.clearPendingModals();
        this.paused = true;
        this.syncNationsFromSystems();
        this.armyRevision += 1;
        this.industryRevision += 1;
      } else if (opts.demoToe === 'reorg') {
        if (this.tick === 0) this.stepMany(10 * 4);
        const saved = this.army.saveDivisionTemplate(pTag, {
          nameZh: '装甲战斗群',
          kind: 'PZ_DIV',
          slots: ['ARM', 'MOT', 'ART'],
          createdTick: this.tick,
        });
        const histDiv = this.army.getDivisionsFor(pTag).find((d) => d.kind === 'INF_DIV' && d.templateId === null);
        if (saved.ok && saved.template && histDiv) {
          const trainMod = this.getCombinedModifiers(pTag).training_time;
          this.army.reorganizeDivision(pTag, histDiv.id, saved.template.id, trainMod, {
            ...this.getTrainingAdapter(),
            recordDisbandManpowerLoss: (tag, lostMen) => this.manpower.addCasualties(tag, lostMen),
          });
          this.syncNationsFromSystems();
          // Step 6 real days so missing reorg slots show active training progress while org cap stays -25%
          this.stepMany(6 * 4);
        }
        this.events.clearPendingModals();
        this.paused = true;
        this.syncNationsFromSystems();
        this.armyRevision += 1;
        this.industryRevision += 1;
      }
    }

    if (opts.demoS4) {
      applyS4DemoPreset(opts.demoS4, {
        playerTag: this.playerTag,
        getTick: () => this.tick,
        getResearchBonus: (t) => this.getCombinedModifiers(t).research_speed,
        getSupplyByProv: () => this.supply.supplyByProv,
        getOwner: (pid) => this.politics.getOwner(pid),
        tech: this.tech,
        industry: this.industry,
        army: this.army,
        events: this.events,
        stepDays: (days) => this.stepMany(days * TICKS_PER_DAY),
        refreshAll: () => {
          this.recomputeSupplyNetwork(false);
          this.refreshBrigadeSupplyPreview();
          this.syncNationsFromSystems();
        },
      });
      this.paused = opts.paused ?? true;
      this.industryRevision += 1;
      this.armyRevision += 1;
      this.directiveRevision += 1;
    }

    if (typeof opts.fastForwardTicks === 'number' && opts.fastForwardTicks > 0) {
      this.stepMany(opts.fastForwardTicks);
      if (opts.suppressFastForwardModals) this.events.clearPendingModals();
    }
    if (opts.demoEvent) {
      const silentDemo = Boolean(opts.startDate);
      if (silentDemo) this.isDateSkipping = true;
      try {
        for (const rawId of opts.demoEvent.split(',')) {
          const eid = rawId.trim();
          if (!eid) continue;
          if (this.events.triggerImmediateForModal(eid, this.tick)) {
            const pend = this.events.getSnapshot().pending;
            if (pend && pend.options[0]) {
              this.events.resolvePlayerOption(pend.eventId, pend.options[0].id, this.buildEventAdapter());
            }
          }
        }
      } finally {
        if (silentDemo) this.isDateSkipping = false;
      }
      this.syncNationsFromSystems();
      this.directiveRevision += 1;
    }
    if (opts.triggerEvent) {
      if (this.events.triggerImmediateForModal(opts.triggerEvent, this.tick, this.playerTag)) {
        this.paused = true;
        this.directiveRevision += 1;
      }
    }
    if (opts.previewDeclareWar || opts.mockPeaceConference || opts.mockVictoryLedger) {
      applyBatch09StartupMocks(opts, this.buildDiplomacyHost());
      if (opts.previewDeclareWar) this.warPreviewTarget = opts.previewDeclareWar;
      this.syncNationsFromSystems();
      this.directiveRevision += 1;
      this.diplomacyRevision += 1;
    }

    // Combat Batch A showcase presets (always genuinely advance ticks so clock is never stuck at tick 0)
    if (opts.demoBattleReport) {
      applyMockWarPreset('GER_POL_HOLD', this.army, this.combat, (tag) => {
        this.governance.setWarFlags(tag, { atWar: true });
      });
      // Advance 16 real ticks (4 days -> 1936-01-05) before launching offensive so clock date genuinely advances
      this.stepMany(16);
      for (const a of this.army.getArmiesFor('GER')) {
        this.army.setArmyPosture('GER', a.id, 'advance');
      }
      for (let i = 0; i < 240; i++) {
        this.stepTick();
        const res = this.combat.getSnapshot().recentResults;
        if (res && res.length > 0) break;
      }
      this.events.clearPendingModals();
      this.paused = true;
      this.syncNationsFromSystems();
      this.armyRevision += 1;
    }

    if (opts.demoPincer) {
      applyMockWarPreset('GER_POL_HOLD', this.army, this.combat, (tag) => {
        this.governance.setWarFlags(tag, { atWar: true });
      });
      // Advance 16 real ticks (4 days -> 1936-01-05) before launching clean 2-direction pincer on 390 (西大波兰)
      this.stepMany(16);
      const gerBrigs = this.army.getAllBrigades().filter((b) => b.owner === 'GER');
      const polBrigs = this.army.getAllBrigades().filter((b) => b.owner === 'POL');
      const northArm = gerBrigs.filter((b) => b.provinceId === 245);
      const southArm = gerBrigs.filter((b) => b.provinceId === 247);
      const defs = polBrigs.filter((b) => b.provinceId === 390);
      // Reinforce entrenched Polish garrison at 390 so the 2-direction pincer stays live mid-battle
      if (defs.length < 5) {
        for (let k = defs.length; k < 5; k++) {
          const d = this.army.spawnBrigadeForTest('POL', 'INF', 390, null, 1000, 1000);
          d.entrenchPermille = 160;
        }
      }
      for (const b of northArm.slice(0, 3)) {
        b.manualOverride = true;
        this.combat.startOrJoinAttack(b, 390, this.tick, this.army);
      }
      for (const b of southArm.slice(0, 3)) {
        b.manualOverride = true;
        this.combat.startOrJoinAttack(b, 390, this.tick, this.army);
      }
      // Step 2 real 6-hour combat ticks so dual-color org battle bar shows live progress while battle is active
      this.stepMany(2);
      this.events.clearPendingModals();
      this.paused = true;
      this.syncNationsFromSystems();
      this.armyRevision += 1;
    }

    if (opts.demoSplitGroups) {
      this.stepMany(16);
      const ger1 = this.army.getArmiesFor('GER')[0];
      if (ger1 && ger1.brigadeIds.length >= 6) {
        const six = ger1.brigadeIds.slice(0, 6);
        for (const id of six) {
          const b = this.army.getBrigade(id);
          if (b) {
            b.provinceId = 245;
            b.path = [];
            b.moveTargetProvId = null;
          }
        }
        for (const id of six.slice(3)) {
          this.army.assignBrigadeToArmy('GER', id, null);
        }
      }
      this.events.clearPendingModals();
      this.paused = true;
      this.syncNationsFromSystems();
      this.armyRevision += 1;
    }

    // Combat Batch B showcase presets (all genuinely advance ticks from current clock date)
    if (opts.demoEncircleWarning) {
      if (!deferMockWarAfterDate) {
        applyMockWarPreset('GER_POL_POCKET', this.army, this.combat, (tag) => {
          this.governance.setWarFlags(tag, { atWar: true });
        });
      }
      // Open Lodz (403) as single 1-prov neck connecting Greater Poland (389/390, 4 POL brigades) to Warsaw
      this.combat.setController(403, 'POL');
      for (const a of this.army.getArmiesFor('GER')) this.army.setArmyPosture('GER', a.id, 'hold');
      for (const b of this.army.getAllBrigades()) {
        if (b.owner === 'POL' && (b.provinceId === 389 || b.provinceId === 390)) b.manualOverride = true;
        // Keep GER southern pincer based at 235/247 so the amber warning spotlights the Lodz (403) gap cleanly
        if (b.owner === 'GER' && b.provinceId === 404) {
          b.provinceId = 247;
          b.path = [];
          b.moveTargetProvId = null;
          b.manualOverride = true;
        }
      }
      this.combat.scanPockets(this.army);
      this.stepMany(4); // Advance 1 real day so daily bottleneck scanner triggers warning & date advances
      this.events.clearPendingModals();
      this.paused = true;
      this.syncNationsFromSystems();
      this.armyRevision += 1;
    } else if (opts.demoBreakout) {
      if (!deferMockWarAfterDate) {
        applyMockWarPreset('GER_POL_POCKET', this.army, this.combat, (tag) => {
          this.governance.setWarFlags(tag, { atWar: true });
        });
      }
      const days = Math.max(1, Math.min(5, opts.encircleDays ?? 3));
      for (const b of this.army.getAllBrigades()) {
        if (b.owner === 'POL' && b.encircled) {
          b.orgPermille = 760;
          b.strengthPermille = 820;
          b.zeroSupplyTicks = 0;
        }
      }
      // Keep 1 GER defender at Lodz (403) for meaningful breakout odds evaluation
      let hasDef403 = false;
      for (const b of this.army.getAllBrigades()) {
        if (b.owner === 'GER' && b.provinceId === 403) {
          if (hasDef403) b.provinceId = 388;
          else hasDef403 = true;
        }
      }
      this.stepMany(days * 4);
      this.events.clearPendingModals();
      this.paused = true;
      this.syncNationsFromSystems();
      this.armyRevision += 1;
    } else if (opts.demoEncircleWipeout) {
      if (!deferMockWarAfterDate) {
        applyMockWarPreset('GER_POL_POCKET', this.army, this.combat, (tag) => {
          this.governance.setWarFlags(tag, { atWar: true });
        });
      }
      for (const a of this.army.getArmiesFor('GER')) this.army.setArmyPosture('GER', a.id, 'hold');
      for (const b of this.army.getAllBrigades()) {
        if (b.owner === 'POL' && b.encircled) {
          b.orgPermille = 920;
          b.strengthPermille = 860;
          b.zeroSupplyTicks = 0;
        }
      }
      // Step real days until the 6-day surrender wipeout triggers (keep recentWipeout fresh for banner + card)
      for (let day = 0; day < 6; day++) {
        this.stepMany(4);
        if (this.combat.getSnapshot().recentWipeouts.length > 0) break;
      }
      this.events.clearPendingModals();
      this.paused = true;
      this.syncNationsFromSystems();
      this.armyRevision += 1;
    } else if (typeof opts.encircleDays === 'number' && opts.encircleDays > 0) {
      for (const b of this.army.getAllBrigades()) {
        if (b.encircled) {
          b.orgPermille = 780;
          b.strengthPermille = 820;
          b.zeroSupplyTicks = 0;
        }
      }
      this.stepMany(opts.encircleDays * 4);
      this.events.clearPendingModals();
      this.paused = true;
      this.syncNationsFromSystems();
      this.armyRevision += 1;
    }
  }

  enqueueCommand(cmd: GameCommand): void {
    this.commands.enqueue(cmd);
  }

  applyImmediate(cmd: GameCommand): void {
    this.executeCommand(cmd);
    this.seqNo += 1;
  }

  /** Advance exactly 1 deterministic 6-hour tick. */
  stepTick(): void {
    const perfStart = performance.now();
    const due = this.commands.drainDue(this.tick);
    for (const cmd of due) {
      this.executeCommand(cmd);
    }

    this.tick += 1;
    this.seqNo += 1;

    // Batch 05/06/07: 6-hour tick land movement (with mud & low-supply modifiers), frontline dispatch & combat
    let preStackCounts: FastStackCounter | null = null;
    this.army.stepTick((tag) => this.getCombinedModifiers(tag).army_speed, {
      getController: this.combat.getController,
      getSupplyCap: (pid) => this.supply.getCap(pid),
      getMarchMultPermille: (b, toProvId) => {
        if (!preStackCounts) {
          preStackCounts = buildFastStackCounts(
            this.army.getAllBrigades(),
            this.rules.supplyWeights,
            (tag) => this.getCombinedModifiers(tag).supply_consumption,
          );
        }
        const n = preStackCounts.getCount(b.owner, b.provinceId);
        const w = preStackCounts.getLoadWeightPermille(b.owner, b.provinceId);
        const supMult = evaluateSupplyEffect(this.supply.getSupply(b.provinceId), n, b.zeroSupplyTicks, w).speedMultPermille;
        const wxMult = getWeatherMarchMultPermille(toProvId, this.tick);
        return mulFixed(supMult, wxMult);
      },
      onBeforeEnterProvince: (b, nextProvId) => {
        if (b.owner === 'GER' && this.isRhinelandDemilitarized() && RHINELAND_DMZ_PROVINCE_IDS.has(nextProvId)) {
          return 'block';
        }
        const ctrl = this.combat.getController(nextProvId);
        if (ctrl === b.owner) return 'allow';
        if (!this.combat.areAtWar(b.owner, ctrl)) {
          return this.diplomacy.hasMilAccess(b.owner, ctrl) ? 'allow' : 'block';
        }
        // Carbon §4.3: strictly forbid attacking an enemy province directly from neutral transit territory
        const curCtrl = this.combat.getController(b.provinceId);
        if (curCtrl !== b.owner && !this.combat.areAtWar(curCtrl, ctrl)) {
          return 'block';
        }
        const res = this.combat.startOrJoinAttack(b, nextProvId, this.tick, this.army);
        if (res === 'started') return 'combat';
        if (res === 'occupy_empty') return 'allow';
        return 'block';
      },
      onEnteredProvince: (b, provId) => {
        const ctrl = this.combat.getController(provId);
        if (ctrl !== b.owner && this.combat.areAtWar(b.owner, ctrl)) {
          this.combat.setController(provId, b.owner);
          const vp = Math.max(1, getSimProvince(provId)?.vp ?? 1);
          recordWarContribution(this.diplomacy, b.owner, 'vpCaptured', vp);
          this.supply.markOccupied(provId, this.tick);
          this.recomputeSupplyNetwork(false);
          this.army.refreshFrontlines(this.combat.getController);
          this.combat.scanPockets(this.army);
        }
      },
    });

    let combatStackCounts: FastStackCounter | null = null;
    const combatChanged = this.combat.stepTick(this.tick, this.rng, this.army, {
      getModifiers: (tag) => this.getCombinedModifiers(tag),
      addCasualties: (tag, men) => this.manpower.addCasualties(tag, men),
      refundEquipment: (tag, eq, units, genIndex) => this.industry.refundEquipment(tag, eq, units, genIndex ?? 0),
      getMaxUnlockedGen: (tag, eq) => this.industry.getLineMaxUnlockedGen(tag, eq),
      equipmentGenerationsEnabled: this.rules.equipmentGenerations,
      onDispatch: (kind, textZh, focusTag) => this.pushDispatch(kind, textZh, focusTag),
      getSupplyEffect: (b) => {
        if (!combatStackCounts) {
          combatStackCounts = buildFastStackCounts(
            this.army.getAllBrigades(),
            this.rules.supplyWeights,
            (tag) => this.getCombinedModifiers(tag).supply_consumption,
          );
        }
        const n = combatStackCounts.getCount(b.owner, b.provinceId);
        const w = combatStackCounts.getLoadWeightPermille(b.owner, b.provinceId);
        return evaluateSupplyEffect(this.supply.getSupply(b.provinceId), n, b.zeroSupplyTicks, w);
      },
      onControllerChanged: (provId, newCtrl, t) => {
        const vp = Math.max(1, getSimProvince(provId)?.vp ?? 1);
        recordWarContribution(this.diplomacy, newCtrl, 'vpCaptured', vp);
        this.supply.markOccupied(provId, t);
        this.recomputeSupplyNetwork(false);
      },
      onBrigadesWipedOut: (victorTag, _victimTag, count) => {
        recordWarContribution(this.diplomacy, victorTag, 'brigadesDestroyed', count);
        this.diplomacyRevision += 1;
      },
    });
    if (combatChanged) {
      this.syncNationsFromSystems();
      this.industryRevision += 1;
    }

    // Batch 07 + Sandbox S4: per-tick supply status refresh & starvation attrition (weighted Cap_p when enabled)
    stepBrigadeSupplyTick(this.army.getAllBrigades(), {
      getSupply: (pid) => this.supply.getSupply(pid),
      getAttritionMultPermille: (pid, ownerTag, tmpl) =>
        getWinterAttritionMultPermille(pid, ownerTag, tmpl, this.tick),
      useSupplyWeights: this.rules.supplyWeights,
      getSupplyConsumptionMod: (tag) => this.getCombinedModifiers(tag).supply_consumption,
    });
    this.armyRevision += 1;

    // Daily boundary (00:00 each day)
    if (this.tick % TICKS_PER_DAY === 0) {
      this.onDailyBoundary();
    }
    const perfDt = performance.now() - perfStart;
    this.lastTickMs = perfDt;
    this.emaTickMs = this.emaTickMs === 0 ? perfDt : this.emaTickMs * 0.75 + perfDt * 0.25;
    if (this.tick % TICKS_PER_DAY === 0 && perfDt > this.worstDailyMs) {
      this.worstDailyMs = perfDt;
    }
  }

  getSimPerfTelemetry(): { simMsPerTick: number; lastTickMs: number; worstDailyMs: number } {
    return {
      simMsPerTick: this.emaTickMs,
      lastTickMs: this.lastTickMs,
      worstDailyMs: this.worstDailyMs,
    };
  }

  stepMany(ticks: number): void {
    const n = Math.max(0, Math.trunc(ticks));
    for (let i = 0; i < n; i++) {
      this.stepTick();
    }
  }

  private onDailyBoundary(): void {
    const prevYear = tickToDate(Math.max(0, this.tick - TICKS_PER_DAY)).year;
    const d = tickToDate(this.tick);
    // Advance deterministic RNG stream every day for reproducible future events
    const roll = this.rng.nextPermille();
    for (const nation of this.nations) {
      const cap = clampInt(FIXED_SCALE + this.getCombinedModifiers(nation.tag).cohesion_cap, 100, FIXED_SCALE);
      if (nation.cohesionPermille > cap) nation.cohesionPermille = cap;
      const dailyAp = this.calcDailyAp(nation.cohesionPermille);
      nation.apDailyPermille = dailyAp;
      nation.apPermille = clampInt(nation.apPermille + dailyAp, 0, 999 * FIXED_SCALE);
    }

    // Batch 04 daily manpower smooth inflow & tech research progress + Jan 1 New Year rate recalc
    this.manpower.stepDaily((tag) => ({
      baseRatePermille: this.governance.getBaseConscriptionPermille(tag),
      rateModifierPermille: this.getCombinedModifiers(tag).conscription_rate,
    }));

    const doneTechs = this.tech.stepDaily(prevYear, (tag) => this.getCombinedModifiers(tag).research_speed);
    if (doneTechs.length > 0) {
      this.combinedModsCache.clear();
      this.industry.setNationModifiers(this.buildIndustryModsMap(), this.getCohesionMap());
      for (const ev of doneTechs) {
        if (ev.tag === this.playerTag) {
          this.pushDispatch('info', `科研竣工：《${ev.nameZh}》（${ev.effectSummaryZh}）`, ev.tag);
        }
      }
    }
    // Recalculate all active slot speeds immediately on new day / New Year's Day (元旦)
    this.tech.recomputeAllRates(d.year, (tag) => this.getCombinedModifiers(tag).research_speed);

    // Batch 08 daily timed modifiers, State Directives & 28-Chain Urgent Dispatch Event Engine
    this.politics.stepDaily(this.tick);
    this.combinedModsCache.clear();
    const doneDirs = this.directives.stepDaily({
      playerTag: this.playerTag,
      rng: this.rng,
      effectCtx: this.effectCtx,
      consumeDailyAp: (tag, costPermille) => {
        const nat = this.findNation(tag);
        if (!nat || nat.apPermille < costPermille) return false;
        nat.apPermille -= costPermille;
        return true;
      },
    });
    for (const ev of doneDirs) {
      if (ev.directiveId === 'ger_rhineland') this.army.invalidatePathCache();
      if (ev.tag === this.playerTag) {
        this.pushDispatch('info', `国家方略签批完成：《${ev.titleZh}》`, ev.tag);
      }
    }
    // Sandbox S1/S4: daily peacetime/wartime fillCap reinforcement (newest-first eq when enabled) before same-day expansion spawns
    this.army.stepDailyReinforcement(
      (tag) => this.isNationMobilized(tag),
      (tag) => this.manpower.getAvailableManpower(tag),
      this.rules.equipmentGenerations
        ? {
            consumeEquipmentNewest: (tag, eq, u) => this.industry.consumeEquipmentNewest(tag, eq, u),
            hasNonZeroGenStock: (tag, eq) => this.industry.hasNonZeroGenStock(tag, eq),
          }
        : undefined,
    );
    // Sandbox S4: daily limited equipment retrofitting (<=5%/day, idle/supplied/non-encircled brigades only)
    if (this.rules.equipmentGenerations) {
      this.army.stepDailyRetrofit({
        consumeStrictlyNewer: (tag, eq, maxU, curMilli) =>
          this.industry.consumeEquipmentStrictlyNewer(tag, eq, maxU, curMilli),
        refundAtGen: (tag, eq, u, genIdx) => this.industry.refundEquipmentAtGen(tag, eq, u, genIdx),
      });
    }
    this.events.stepDaily(this.buildEventAdapter());
    stepDailyDiplomacyBridge(this.buildDiplomacyHost());
    this.directiveRevision += 1;
    this.diplomacyRevision += 1;

    // Batch 03 daily industrial production, construction & auto-trade settlement
    const completed = this.industry.stepDaily(this.getCohesionMap());
    // Batch 05 + Sandbox S1/S3 daily brigade & division training + overseas recalls
    const deployedEvents = this.army.stepDaily(
      (tag) => this.getCombinedModifiers(tag).training_time,
      (tag) => this.isNationMobilized(tag),
    );
    const recalledEvents = this.army.stepDailyOverseasRecalls();
    // Batch 06 + Combat Batch B daily encircled pocket pressure, countdown & surrender wipeout
    this.combat.stepDailyEncirclement(this.tick, this.army, {
      getModifiers: (tag) => this.getCombinedModifiers(tag),
      addCasualties: (tag, men) => this.manpower.addCasualties(tag, men),
      refundEquipment: (tag, eq, units, genIndex) => this.industry.refundEquipment(tag, eq, units, genIndex ?? 0),
      getMaxUnlockedGen: (tag, eq) => this.industry.getLineMaxUnlockedGen(tag, eq),
      equipmentGenerationsEnabled: this.rules.equipmentGenerations,
      onDispatch: (kind, textZh, focusTag) => this.pushDispatch(kind, textZh, focusTag),
      onControllerChanged: (provId, newCtrl, t) => {
        const vp = Math.max(1, getSimProvince(provId)?.vp ?? 1);
        recordWarContribution(this.diplomacy, newCtrl, 'vpCaptured', vp);
        this.supply.markOccupied(provId, t);
        this.recomputeSupplyNetwork(false);
      },
      onBrigadesWipedOut: (victorTag, _victimTag, count) => {
        recordWarContribution(this.diplomacy, victorTag, 'brigadesDestroyed', count);
        this.diplomacyRevision += 1;
      },
    });
    const encWarns = this.combat.scanWarnings(this.army, this.playerTag, (kind, textZh, focusTag) =>
      this.pushDispatch(kind, textZh, focusTag),
    );
    applyAiEncirclementWarningResponse(
      encWarns,
      this.playerTag,
      this.army,
      this.combat.getController,
      (tag) => this.getCombinedModifiers(tag).army_speed,
    );
    this.recomputeSupplyNetwork(true);
    this.refreshBrigadeSupplyPreview();
    this.syncNationsFromSystems();
    this.industryRevision += 1;
    this.armyRevision += 1;
    for (const ev of completed) {
      if (ev.tag === this.playerTag) {
        const bName = BUILDING_SPECS[ev.building].nameZh;
        this.pushDispatch('info', `${ev.regionNameZh}竣工 1 座${bName}`, ev.tag);
      }
    }
    for (const dev of deployedEvents) {
      if (dev.owner === this.playerTag) {
        const pct = Math.round(dev.strengthPermille / 10);
        if (dev.divisionNameZh && dev.slotCount) {
          this.pushDispatch('info', `新编《${dev.divisionNameZh}》（${dev.slotCount}旅）结训部署至${dev.provinceNameZh}（满编 ${pct}%）`, dev.owner);
        } else {
          const tName = BRIGADE_TEMPLATES[dev.template].nameZh;
          this.pushDispatch('info', `新编${tName}结训部署至${dev.provinceNameZh}（满编 ${pct}%）`, dev.owner);
        }
      }
    }
    for (const rev of recalledEvents) {
      if (rev.owner === this.playerTag) {
        this.pushDispatch('alert', `${rev.regionZh}调回部队《${rev.nameZh}》已抵${rev.provinceNameZh}归建`, rev.owner);
      }
    }

    if (d.day === 1 && (d.month !== 1 || d.year > 1936)) {
      const code = 100 + (roll % 900);
      this.pushDispatch('routine', `月度参谋例行简报归档（密电 #${code}）`, this.playerTag);
    }
  }

  private buildEventAdapter(): EventStepAdapter {
    return {
      tick: this.tick,
      playerTag: this.playerTag,
      historicalAi: this.directives.historicalAi,
      rng: this.rng,
      effectCtx: this.effectCtx,
      getPowerScore: (tag) => {
        const n = this.findNation(tag);
        return n ? n.mil * 3 + n.brigades * 2 + n.civ : 20;
      },
      onPauseForPlayer: () => {
        this.paused = true;
      },
      onNewsDispatch: (kind, textZh, focusTag) => {
        this.pushDispatch(kind, textZh, focusTag);
      },
      autoResolvePlayerEventsSilently: this.isDateSkipping,
    };
  }

  private findNation(tag: string): SimNationSnapshot | undefined {
    return this.nations.find((n) => n.tag === tag);
  }

  getCombinedModifiers(tag: string): NationModifiers {
    const cached = this.combinedModsCache.get(tag);
    if (cached) return cached;
    const out = createEmptyModifiers();
    const law = this.governance.getLawModifiers(tag);
    const tech = this.tech.getTechModifiers(tag);
    const standing = this.directives.getStandingModifiers(tag);
    const pol = this.politics.getModifiers(tag);
    for (const k of ALL_MODIFIER_KEYS) {
      out[k] = (law[k] + tech[k] + standing[k] + pol[k]) | 0;
    }
    this.combinedModsCache.set(tag, out);
    return out;
  }

  private buildIndustryModsMap(): Map<string, IndustryLawTechMods> {
    const map = new Map<string, IndustryLawTechMods>();
    for (const n of this.nations) {
      const g = this.governance.getState(n.tag);
      const m = this.getCombinedModifiers(n.tag);
      map.set(n.tag, {
        economyLaw: g.economyLaw,
        exportSharePermille: this.governance.getExportSharePermille(n.tag),
        factoryOutputModPermille: m.factory_output,
        milOutputModPermille: m.mil_output,
        dockyardOutputModPermille: m.dockyard_output,
        buildSpeedModPermille: m.build_speed,
        milBuildSpeedModPermille: m.mil_build_speed,
        synthBuildSpeedModPermille: m.synth_build_speed,
        masteryCapModPermille: m.mastery_cap,
        regionSlotBonus: m.region_slots,
        synthOilPerPlant: m.synth_oil_per_plant,
      });
    }
    return map;
  }

  private applyLawSwitch(
    actorTag: string,
    slot: SetGovernanceLawPayload['slot'],
    lawId: SetGovernanceLawPayload['lawId'],
  ): boolean {
    const nation = this.findNation(actorTag);
    if (!nation) return false;
    const res = this.governance.switchLaw(
      actorTag,
      slot,
      lawId,
      nation.apPermille,
      this.crisisPermille,
      nation.readinessPermille,
    );
    if (!res.ok) return false;

    nation.apPermille = Math.max(0, nation.apPermille - (res.apCostFixed ?? 0));
    this.combinedModsCache.delete(actorTag);
    const mods = this.getCombinedModifiers(actorTag);
    const cap = clampInt(FIXED_SCALE + mods.cohesion_cap, 100, FIXED_SCALE);
    if (nation.cohesionPermille > cap) {
      nation.cohesionPermille = cap;
      nation.apDailyPermille = this.calcDailyAp(nation.cohesionPermille);
    }

    this.manpower.syncRates(actorTag, this.governance.getBaseConscriptionPermille(actorTag), mods.conscription_rate);
    this.tech.recomputeNationRates(actorTag, tickToDate(this.tick).year, mods.research_speed);
    this.industry.setNationModifiers(this.buildIndustryModsMap(), this.getCohesionMap());
    this.syncNationsFromSystems();
    this.industryRevision += 1;

    if (actorTag === this.playerTag) {
      this.pushDispatch('info', `政务法令签批：${res.slotLabelZh}切换为「${res.lawNameZh}」（${res.summaryZh}）`, actorTag);
    }
    return true;
  }

  private getCohesionMap(): Map<string, number> {
    const map = new Map<string, number>();
    for (const n of this.nations) map.set(n.tag, n.cohesionPermille);
    return map;
  }

  private getTrainingAdapter() {
    return {
      getAvailableManpower: (tag: string) => this.manpower.getAvailableManpower(tag),
      consumeEquipment: (tag: string, eqType: Parameters<IndustrySystem['consumeEquipment']>[1], units: number) =>
        this.industry.consumeEquipment(tag, eqType, units),
      refundEquipment: (tag: string, eqType: Parameters<IndustrySystem['refundEquipment']>[1], units: number) =>
        this.industry.refundEquipment(tag, eqType, units),
      ...(this.rules.equipmentGenerations
        ? {
            consumeEquipmentNewest: (
              tag: string,
              eqType: Parameters<IndustrySystem['consumeEquipmentNewest']>[1],
              units: number,
            ) => this.industry.consumeEquipmentNewest(tag, eqType, units),
            refundEquipmentAtGen: (
              tag: string,
              eqType: Parameters<IndustrySystem['refundEquipmentAtGen']>[1],
              units: number,
              genIndex: number,
            ) => this.industry.refundEquipmentAtGen(tag, eqType, units, genIndex),
          }
        : {}),
    };
  }

  private syncNationsFromSystems(): void {
    const totals = this.army.getNationArmyTotals();
    for (let i = 0; i < this.nations.length; i++) {
      const n = this.nations[i]!;
      this.manpower.setDeployedAndTraining(
        n.tag,
        totals.deployedManpower.get(n.tag) ?? 0,
        totals.inTrainingManpower.get(n.tag) ?? 0,
      );
      n.brigades = totals.brigadeCounts.get(n.tag) ?? 0;
      const s = this.industry.getNationSummary(n.tag);
      if (s) {
        n.civ = s.civ;
        n.mil = s.mil;
        n.doc = s.doc;
        n.steelNet = s.steelNet;
        n.oilNet = s.oilNet;
        n.rareNet = s.rareNet;
      }
      n.manpowerK = this.manpower.getAvailableManpowerK(n.tag);
    }
  }

  private calcDailyAp(cohesionPermille: number): number {
    // DESIGN_carbon §4.2: deltaAP = 2.0 * (0.8 + 0.4 * cohesion)
    const mult = 800 + mulFixed(400, cohesionPermille);
    return mulFixed(2000, mult);
  }

  private executeCommand(cmd: GameCommand): void {
    switch (cmd.type) {
      case 'INIT_SCENARIO':
        this.resetScenario(cmd.payload as InitScenarioPayload);
        break;
      case 'SELECT_COUNTRY': {
        const tag = (cmd.payload as SelectCountryPayload).countryTag;
        if (isPlayableTag(tag)) {
          this.playerTag = tag;
          this.industryRevision += 1;
          this.armyRevision += 1;
          this.directiveRevision += 1;
          this.diplomacyRevision += 1;
          this.pushDispatch('info', `统帅部执掌切换至 ${tag}，参谋卷宗已同步更新。`, tag);
        }
        break;
      }
      case 'SET_SPEED': {
        const spd = (cmd.payload as SetSpeedPayload).speed;
        this.speed = spd;
        if (spd === 0) this.paused = true;
        else this.paused = false;
        break;
      }
      case 'TOGGLE_PAUSE': {
        const p = (cmd.payload as TogglePausePayload).paused;
        this.paused = typeof p === 'boolean' ? p : !this.paused;
        if (!this.paused && this.speed === 0) this.speed = 1;
        break;
      }
      case 'SET_DATE': {
        const iso = (cmd.payload as SetDatePayload).isoDate;
        const target = dateStringToTick(iso);
        if (target !== null) {
          if (target >= this.tick) {
            const delta = target - this.tick;
            if (delta > TICKS_PER_DAY) {
              this.isDateSkipping = true;
              try {
                this.stepMany(delta);
                this.events.archivePreDateEvents(this.tick);
              } finally {
                this.isDateSkipping = false;
              }
              this.dispatches = [];
              this.pushDispatch('info', `参谋部总图已推进至 ${formatDateIso(this.tick)}，往期危机电报已归档。`, this.playerTag);
            } else {
              this.stepMany(delta);
            }
          } else {
            this.resetScenario({
              scenarioId: '1936',
              countryTag: this.playerTag,
              seed: this.seed,
              startDate: iso,
              paused: this.paused,
              speed: this.speed,
            });
          }
        }
        break;
      }
      case 'QUEUE_CONSTRUCTION': {
        const { regionId, building } = cmd.payload as QueueConstructionPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.industry.queueConstruction(actor, regionId, building, this.getCohesionMap())) {
          this.syncNationsFromSystems();
          this.industryRevision += 1;
        }
        break;
      }
      case 'CANCEL_CONSTRUCTION': {
        const { projectId } = cmd.payload as CancelConstructionPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.industry.cancelConstruction(actor, projectId, this.getCohesionMap())) {
          this.syncNationsFromSystems();
          this.industryRevision += 1;
        }
        break;
      }
      case 'REORDER_CONSTRUCTION': {
        const { projectId, direction } = cmd.payload as ReorderConstructionPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.industry.reorderConstruction(actor, projectId, direction, this.getCohesionMap())) {
          this.syncNationsFromSystems();
          this.industryRevision += 1;
        }
        break;
      }
      case 'SET_LINE_FACTORIES': {
        const { eqType, factories } = cmd.payload as SetLineFactoriesPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.industry.setLineFactories(actor, eqType, factories, this.getCohesionMap())) {
          this.syncNationsFromSystems();
          this.industryRevision += 1;
        }
        break;
      }
      case 'SET_LINE_LOCK_GEN': {
        const { eqType, lockGen } = cmd.payload as SetLineLockGenPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.industry.setLineLockGen(actor, eqType, lockGen, this.getCohesionMap())) {
          this.syncNationsFromSystems();
          this.industryRevision += 1;
        }
        break;
      }
      case 'SWITCH_PRODUCTION_LINE': {
        const { fromType, toType, count } = cmd.payload as SwitchProductionLinePayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.industry.switchProductionLine(actor, fromType, toType, count, this.getCohesionMap())) {
          this.syncNationsFromSystems();
          this.industryRevision += 1;
        }
        break;
      }
      case 'TOGGLE_AUTO_TRADE': {
        const { enabled } = cmd.payload as ToggleAutoTradePayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        this.industry.toggleAutoTrade(actor, enabled, this.getCohesionMap());
        this.syncNationsFromSystems();
        this.industryRevision += 1;
        break;
      }
      case 'SET_GOVERNANCE_LAW': {
        const { slot, lawId } = cmd.payload as SetGovernanceLawPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        this.applyLawSwitch(actor, slot, lawId);
        break;
      }
      case 'START_RESEARCH': {
        const { techId, slotIndex } = cmd.payload as StartResearchPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        const bonus = this.getCombinedModifiers(actor).research_speed;
        if (this.tech.startResearch(actor, techId, tickToDate(this.tick).year, bonus, slotIndex)) {
          this.industryRevision += 1;
        }
        break;
      }
      case 'CANCEL_RESEARCH': {
        const { slotIndex } = cmd.payload as CancelResearchPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.tech.cancelResearch(actor, slotIndex)) {
          this.industryRevision += 1;
        }
        break;
      }
      case 'QUEUE_TRAINING': {
        const { template, deployProvId, armyId, divisionId } = cmd.payload as QueueTrainingPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (
          actor === 'GER' &&
          this.isRhinelandDemilitarized() &&
          typeof deployProvId === 'number' &&
          RHINELAND_DMZ_PROVINCE_IDS.has(deployProvId)
        ) {
          break;
        }
        const trainMod = this.getCombinedModifiers(actor).training_time;
        const defaultArmy = armyId !== undefined ? armyId : (this.army.getArmiesFor(actor)[0]?.id ?? null);
        if (this.army.queueTraining(actor, template, deployProvId, defaultArmy, trainMod, this.getTrainingAdapter(), divisionId ?? null)) {
          this.syncNationsFromSystems();
          this.industryRevision += 1;
          this.armyRevision += 1;
        }
        break;
      }
      case 'QUEUE_DIVISION_TRAINING': {
        const { templateId, deployProvId, armyId } = cmd.payload as QueueDivisionTrainingPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (
          actor === 'GER' &&
          this.isRhinelandDemilitarized() &&
          typeof deployProvId === 'number' &&
          RHINELAND_DMZ_PROVINCE_IDS.has(deployProvId)
        ) {
          break;
        }
        const trainMod = this.getCombinedModifiers(actor).training_time;
        const targetArmy = armyId !== undefined ? armyId : (this.army.getArmiesFor(actor)[0]?.id ?? null);
        const ord = this.army.queueDivisionTraining(
          actor,
          templateId,
          deployProvId,
          targetArmy,
          trainMod,
          this.getTrainingAdapter(),
        );
        if (ord) {
          this.syncNationsFromSystems();
          this.industryRevision += 1;
          this.armyRevision += 1;
        }
        break;
      }
      case 'CANCEL_TRAINING': {
        const { orderId } = cmd.payload as CancelTrainingPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.cancelTraining(actor, orderId, this.getTrainingAdapter())) {
          this.syncNationsFromSystems();
          this.industryRevision += 1;
          this.armyRevision += 1;
        }
        break;
      }
      case 'SAVE_DIVISION_TEMPLATE': {
        const { id, nameZh, kind, slots } = cmd.payload as SaveDivisionTemplatePayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        const res = this.army.saveDivisionTemplate(actor, { id, nameZh, kind, slots, createdTick: this.tick });
        if (res.ok) {
          this.armyRevision += 1;
        }
        break;
      }
      case 'DELETE_DIVISION_TEMPLATE': {
        const { templateId } = cmd.payload as DeleteDivisionTemplatePayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        const res = this.army.deleteDivisionTemplate(actor, templateId);
        if (res.ok) {
          this.armyRevision += 1;
        }
        break;
      }
      case 'REORGANIZE_DIVISION': {
        const { divisionId, templateId } = cmd.payload as ReorganizeDivisionPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        const trainMod = this.getCombinedModifiers(actor).training_time;
        const divName = this.army.getDivision(divisionId)?.nameZh ?? `#${divisionId}`;
        const tmplName = this.army.getDivisionTemplate(templateId)?.nameZh ?? '';
        const res = this.army.reorganizeDivision(actor, divisionId, templateId, trainMod, {
          ...this.getTrainingAdapter(),
          recordDisbandManpowerLoss: (tag, lostMen) => this.manpower.addCasualties(tag, lostMen),
        });
        if (res.ok) {
          this.syncNationsFromSystems();
          this.refreshBrigadeSupplyPreview();
          this.industryRevision += 1;
          this.armyRevision += 1;
          if (actor === this.playerTag) {
            const detail =
              res.queuedCount > 0
                ? `待补 ${res.queuedCount} 旅（改组期间组织上限 −25%）`
                : '编制已即时切换';
            this.pushDispatch('info', `《${divName}》按「${tmplName}」启动改组：${detail}`, actor);
          }
        }
        break;
      }
      case 'CREATE_ARMY': {
        const { nameZh, armyGroupId } = cmd.payload as CreateArmyPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        this.army.createArmy(actor, nameZh, armyGroupId ?? null);
        this.armyRevision += 1;
        break;
      }
      case 'DISBAND_ARMY': {
        const { armyId } = cmd.payload as DisbandArmyPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.disbandArmy(actor, armyId)) this.armyRevision += 1;
        break;
      }
      case 'ASSIGN_BRIGADE_ARMY': {
        const { brigadeId, armyId } = cmd.payload as AssignBrigadeArmyPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.assignBrigadeToArmy(actor, brigadeId, armyId)) this.armyRevision += 1;
        break;
      }
      case 'REASSIGN_DIVISION': {
        const { divisionId, armyId } = cmd.payload as ReassignDivisionPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.reassignDivisionToArmy(actor, divisionId, armyId)) this.armyRevision += 1;
        break;
      }
      case 'RECALL_OVERSEAS_DIVISION': {
        const { regionZh, kind, deployProvId } = cmd.payload as RecallOverseasDivisionPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        const ord = this.army.recallOverseasDivision(actor, { regionZh, kind, deployProvId });
        if (ord) {
          this.armyRevision += 1;
          if (actor === this.playerTag) {
            this.pushDispatch(
              'info',
              `已下令从${ord.regionZh}调回 1 个师（预计 ${ord.totalDays} 日后抵${getSimProvince(ord.deployProvId)?.nameZh ?? '本土'}）`,
              actor,
            );
          }
        }
        break;
      }
      case 'TRIGGER_GENERAL_MOBILIZATION': {
        const { enabled } = cmd.payload as TriggerGeneralMobilizationPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.setGeneralMobilization(actor, enabled ?? true)) {
          this.armyRevision += 1;
          if (actor === this.playerTag) {
            this.pushDispatch('alert', '总动员令已签发：各师平时编制上限解除，补员上限提升至 100%。', actor);
          }
        }
        break;
      }
      case 'MARCH_BRIGADES': {
        const { brigadeIds, targetProvId } = cmd.payload as MarchBrigadesPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        const spdMod = this.getCombinedModifiers(actor).army_speed;
        const hostile = this.combat.getHostileTagsFor(actor);
        const access = this.diplomacy.getMilAccessHostsFor(actor);
        const forbidden = actor === 'GER' && this.isRhinelandDemilitarized() ? RHINELAND_DMZ_PROVINCE_IDS : undefined;
        if (this.army.marchBrigades(actor, brigadeIds, targetProvId, spdMod, hostile, this.combat.getController, access, forbidden) > 0) {
          this.armyRevision += 1;
        }
        break;
      }
      case 'MARCH_BRIGADES_VIA': {
        const { brigadeIds, waypointProvIds } = cmd.payload as MarchBrigadesViaPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        const spdMod = this.getCombinedModifiers(actor).army_speed;
        const hostile = this.combat.getHostileTagsFor(actor);
        const access = this.diplomacy.getMilAccessHostsFor(actor);
        const forbidden = actor === 'GER' && this.isRhinelandDemilitarized() ? RHINELAND_DMZ_PROVINCE_IDS : undefined;
        if (this.army.marchBrigadesVia(actor, brigadeIds, waypointProvIds, spdMod, hostile, this.combat.getController, access, forbidden) > 0) {
          this.armyRevision += 1;
        }
        break;
      }
      case 'ORDER_BREAKOUT': {
        const { brigadeIds, targetProvId } = cmd.payload as OrderBreakoutPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        const launched = this.combat.orderBreakout(actor, brigadeIds, targetProvId, this.tick, this.army, {
          getModifiers: (tag) => this.getCombinedModifiers(tag),
          addCasualties: (tag, men) => this.manpower.addCasualties(tag, men),
          refundEquipment: (tag, eq, units) => this.industry.refundEquipment(tag, eq, units),
          onDispatch: (kind, textZh, focusTag) => this.pushDispatch(kind, textZh, focusTag),
          onControllerChanged: (provId, newCtrl, t) => {
            const vp = Math.max(1, getSimProvince(provId)?.vp ?? 1);
            recordWarContribution(this.diplomacy, newCtrl, 'vpCaptured', vp);
            this.supply.markOccupied(provId, t);
            this.recomputeSupplyNetwork(false);
          },
          onBrigadesWipedOut: (victorTag, _victimTag, count) => {
            recordWarContribution(this.diplomacy, victorTag, 'brigadesDestroyed', count);
            this.diplomacyRevision += 1;
          },
        });
        if (launched > 0) this.armyRevision += 1;
        break;
      }
      case 'UNLOCK_MANUAL_OVERRIDE': {
        const { brigadeId, divisionId } = cmd.payload as UnlockManualOverridePayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        let unlocked = false;
        let armyIdToDispatch: number | null = null;
        if (typeof divisionId === 'number') {
          unlocked = this.army.unlockDivisionManualOverride(actor, divisionId);
          armyIdToDispatch = this.army.getDivision(divisionId)?.armyId ?? null;
        } else if (typeof brigadeId === 'number') {
          unlocked = this.army.unlockManualOverride(actor, brigadeId);
          armyIdToDispatch = this.army.getBrigade(brigadeId)?.armyId ?? null;
        }
        if (unlocked) {
          const army = armyIdToDispatch !== null ? this.army.getArmy(armyIdToDispatch) : undefined;
          if (army?.frontline) {
            const spdMod = this.getCombinedModifiers(actor).army_speed;
            this.army.dispatchArmyFrontline(
              army,
              spdMod,
              this.combat.getController,
              (pid) => this.supply.getCap(pid),
            );
          }
          this.armyRevision += 1;
        }
        break;
      }
      case 'BIND_FRONTLINE': {
        const { armyId, targetTag } = cmd.payload as BindFrontlinePayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        const spdMod = this.getCombinedModifiers(actor).army_speed;
        if (this.army.bindFrontline(actor, armyId, targetTag, spdMod, this.combat.getController)) {
          this.armyRevision += 1;
          if (actor === this.playerTag) {
            this.pushDispatch('info', `集团军已绑定对 ${targetTag} 连续战线，部队开始按省均摊部署。`, actor);
          }
        }
        break;
      }
      case 'CLEAR_FRONTLINE': {
        const { armyId } = cmd.payload as ClearFrontlinePayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.clearFrontline(actor, armyId)) this.armyRevision += 1;
        break;
      }
      case 'SET_OFFENSIVE_ARROW': {
        const { armyId, startProvId, targetProvId, bendOffsetX, bendOffsetY } = cmd.payload as SetOffensiveArrowPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.setOffensiveArrow(actor, armyId, startProvId ?? null, targetProvId, bendOffsetX, bendOffsetY, this.combat.getController)) {
          this.armyRevision += 1;
        }
        break;
      }
      case 'CLEAR_OFFENSIVE_ARROW': {
        const { armyId } = cmd.payload as ClearOffensiveArrowPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.clearOffensiveArrow(actor, armyId)) this.armyRevision += 1;
        break;
      }
      case 'TOGGLE_ARROW_ACTIVE': {
        const { armyId, active } = cmd.payload as ToggleArrowActivePayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.toggleOffensiveArrowActive(actor, armyId, active)) this.armyRevision += 1;
        break;
      }
      case 'SET_ARMY_POSTURE': {
        const { armyId, posture } = cmd.payload as SetArmyPosturePayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.setArmyPosture(actor, armyId, posture)) this.armyRevision += 1;
        break;
      }
      case 'ASSIGN_COMMANDER': {
        const { armyId, commanderId } = cmd.payload as AssignCommanderPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.assignCommander(actor, armyId, commanderId)) this.armyRevision += 1;
        break;
      }
      case 'TOGGLE_ARMY_MOTORIZED_SUPPLY': {
        const { armyId, enabled } = cmd.payload as ToggleArmyMotorizedSupplyPayload;
        const actor = isPlayableTag(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.army.toggleArmyMotorizedSupply(actor, armyId, enabled)) {
          this.recomputeSupplyNetwork(false);
          this.refreshBrigadeSupplyPreview();
          this.armyRevision += 1;
        }
        break;
      }
      case 'START_DIRECTIVE': {
        const { directiveId } = cmd.payload as StartDirectivePayload;
        const actor = this.findNation(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.directives.startDirective(actor, directiveId, this.effectCtx)) {
          this.directiveRevision += 1;
        }
        break;
      }
      case 'CANCEL_DIRECTIVE': {
        const actor = this.findNation(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        const refunded = this.directives.cancelDirective(actor);
        if (actor === this.playerTag) {
          this.pushDispatch('info', `已中止当前国家方略（退还 ${refunded} 天进度留存，已耗 AP 不予返还）`, actor);
        }
        this.directiveRevision += 1;
        break;
      }
      case 'SET_STANDING_DIRECTIVE': {
        const { standingId } = cmd.payload as SetStandingDirectivePayload;
        const actor = this.findNation(cmd.actorTag) ? cmd.actorTag : this.playerTag;
        if (this.directives.setStandingDirective(actor, standingId)) {
          this.combinedModsCache.delete(actor);
          this.industry.setNationModifiers(this.buildIndustryModsMap(), this.getCohesionMap());
          this.industryRevision += 1;
          this.directiveRevision += 1;
        }
        break;
      }
      case 'SET_HISTORICAL_AI': {
        this.directives.historicalAi = Boolean((cmd.payload as SetHistoricalAiPayload).enabled);
        this.directiveRevision += 1;
        break;
      }
      case 'RESOLVE_EVENT_OPTION': {
        const { eventId, optionId } = cmd.payload as ResolveEventOptionPayload;
        if (this.events.resolvePlayerOption(eventId, optionId, this.buildEventAdapter())) {
          this.combinedModsCache.clear();
          this.syncNationsFromSystems();
          this.industryRevision += 1;
          this.armyRevision += 1;
          this.directiveRevision += 1;
        }
        break;
      }
      case 'TRIGGER_EVENT_DEBUG': {
        const { eventId, targetTag } = cmd.payload as TriggerEventDebugPayload;
        if (this.events.triggerImmediateForModal(eventId, this.tick, targetTag ?? this.playerTag)) {
          this.paused = true;
          this.directiveRevision += 1;
        }
        break;
      }
      case 'SET_WAR_PREVIEW_TARGET': {
        this.warPreviewTarget = (cmd.payload as { targetTag: string | null }).targetTag;
        this.diplomacyRevision += 1;
        break;
      }
      default: {
        if (cmd.type === 'DECLARE_WAR_CONFIRM') this.warPreviewTarget = null;
        if (cmd.type === 'DIPLO_ACTION' || cmd.type === 'DECLARE_WAR_CONFIRM' || cmd.type === 'PEACE_FINALIZE') {
          this.army.invalidatePathCache();
        }
        handleDiplomacyCommand(cmd, this.buildDiplomacyHost());
        break;
      }
    }
  }

  private buildDiplomacyHost(): SimDiplomacyHost {
    return {
      getTick: () => this.tick,
      setTick: (t) => { this.tick = t; },
      getPlayerTag: () => this.playerTag,
      setPlayerTag: (tag) => { this.playerTag = tag; },
      getCrisisPermille: () => this.crisisPermille,
      setCrisisPermille: (v) => { this.crisisPermille = v; },
      setPaused: (p) => { this.paused = p; },
      getNations: () => this.nations,
      findNation: (t) => this.findNation(t),
      getCohesionMap: () => this.getCohesionMap(),
      calcDailyAp: (c) => this.calcDailyAp(c),
      getVictoryLedger: () => this.victoryLedger,
      setVictoryLedger: (v) => { this.victoryLedger = v; },
      bumpDiplomacyRevision: () => { this.diplomacyRevision += 1; },
      bumpIndustryRevision: () => { this.industryRevision += 1; },
      onTerritoryChanged: () => {
        this.army.invalidatePathCache();
        syncDiplomacyEconomy(this.buildDiplomacyHost());
        this.recomputeSupplyNetwork(false);
        this.army.refreshFrontlines(this.combat.getController);
        this.combat.scanPockets(this.army);
        this.refreshBrigadeSupplyPreview();
        this.syncNationsFromSystems();
        this.industryRevision += 1;
        this.armyRevision += 1;
        this.directiveRevision += 1;
        this.diplomacyRevision += 1;
      },
      syncNationsFromSystems: () => this.syncNationsFromSystems(),
      transferProvinces: (pids, toTag, addCore) => this.effectCtx.transferProvinces(pids, toTag, addCore),
      openWarPair: (a, b) => this.effectCtx.declareWar(a, b),
      closeWarPair: (a, b) => this.effectCtx.whitePeace(a, b),
      pushDispatch: (k, txt, tag) => this.pushDispatch(k, txt, tag),
      getPlayerCasualties: () => this.manpower.getSnapshotFor(this.playerTag).casualties,
      diplomacy: this.diplomacy,
      peace: this.peace,
      politics: this.politics,
      combat: this.combat,
      army: this.army,
      industry: this.industry,
      directives: this.directives,
      tech: this.tech,
    };
  }

  recomputeSupplyNetwork(consumeDailyTrucks: boolean): void {
    this.fundedMotorizedTags = resolveMotorizedSupplyFunding(this.army, this.industry, consumeDailyTrucks);
    this.supply.recompute({
      tick: this.tick,
      getController: this.combat.getController,
      getRegionInfra: (rid) => this.industry.getRegionInfra(rid),
      motorizedTags: this.fundedMotorizedTags,
    });
  }

  private refreshBrigadeSupplyPreview(): void {
    refreshBrigadeSupplyPreviewFast(
      this.army.getAllBrigades(),
      (pid) => this.supply.getSupply(pid),
      this.rules.supplyWeights,
      (tag) => this.getCombinedModifiers(tag).supply_consumption,
    );
  }

  private pushDispatch(kind: TickerDispatch['kind'], textZh: string, focusTag?: string): void {
    if (this.isDateSkipping) return;
    this.dispatches.unshift({
      id: this.nextDispatchId++,
      tick: this.tick,
      dateIso: formatDateIso(this.tick),
      kind,
      textZh,
      focusTag,
    });
    if (this.dispatches.length > MAX_TICKER_HISTORY) {
      this.dispatches.length = MAX_TICKER_HISTORY;
    }
  }

  /** Deterministic 32-bit FNV-1a hash over full world & nation integer state. */
  computeStateHash(): number {
    let h = 0x811c9dc5;
    const mix = (v: number): void => {
      h ^= v & 0xff;
      h = Math.imul(h, 0x01000193);
      h ^= (v >>> 8) & 0xff;
      h = Math.imul(h, 0x01000193);
      h ^= (v >>> 16) & 0xff;
      h = Math.imul(h, 0x01000193);
      h ^= (v >>> 24) & 0xff;
      h = Math.imul(h, 0x01000193);
    };

    mix(this.tick);
    mix(this.crisisPermille);
    for (const w of this.rng.getState()) mix(w);
    for (let i = 0; i < this.playerTag.length; i++) mix(this.playerTag.charCodeAt(i));
    for (const n of this.nations) {
      mix(n.apPermille);
      mix(n.cohesionPermille);
      mix(n.readinessPermille);
      mix(n.manpowerK);
      mix(n.civ + (n.mil << 10) + (n.doc << 20));
      mix(n.steelNet ^ (n.oilNet << 8) ^ (n.rareNet << 16));
    }
    this.industry.mixHash(mix);
    this.governance.mixHash(mix);
    this.manpower.mixHash(mix);
    this.tech.mixHash(mix);
    this.army.mixHash(mix);
    this.combat.mixHash(mix);
    this.supply.mixHash(mix);
    this.politics.mixHash(mix);
    mixDiplomacyHash(this.diplomacy, mix);
    this.directives.mixHash(mix);
    this.events.mixHash(mix);
    return h >>> 0;
  }

  computeStateHashHex(): string {
    const h1 = this.computeStateHash();
    const rng = this.rng.getState();
    const h2 = (Math.imul(h1 ^ rng[0], 0x27d4eb2d) ^ rng[3]) >>> 0;
    return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
  }

  getSnapshot(): WorldSnapshot {
    const aggs = this.army.getWorkerUnitAggregates((t) => this.getCombinedModifiers(t).army_speed);
    return {
      tick: this.tick,
      speed: this.speed,
      paused: this.paused,
      crisisPermille: this.crisisPermille,
      playerTag: this.playerTag,
      rngState: this.rng.getState(),
      stateHash: this.computeStateHash(),
      seqNo: this.seqNo,
      nations: this.nations,
      supplyByProv: this.supply.supplyByProv,
      brigadeRecords: aggs.brigadeRecords,
      divisionAggs: aggs.divisionAggs,
      armyAggs: aggs.armyAggs,
      armyGroupAggs: aggs.armyGroupAggs,
    };
  }

  getDispatches(): TickerDispatch[] {
    return this.dispatches.slice();
  }

  getIndustryRevision(): number {
    return this.industryRevision;
  }

  getArmyRevision(): number {
    return this.armyRevision;
  }

  getDirectiveRevision(): number {
    return this.directiveRevision;
  }

  getDiplomacyRevision(): number {
    return this.diplomacyRevision;
  }

  getDiplomacySnapshot(tag = this.playerTag): DiplomacySnapshot {
    return buildDiplomacySnapshot(this.diplomacy, tag, buildDiploHost(this.buildDiplomacyHost()));
  }

  getDeclareWarPreview(targetTag: string, attackerTag = this.playerTag): DeclareWarPreview {
    return buildDeclareWarPreview(this.diplomacy, attackerTag, targetTag, buildDiploHost(this.buildDiplomacyHost()));
  }

  getActiveWarPreview(): DeclareWarPreview | null {
    if (!this.warPreviewTarget) return null;
    return this.getDeclareWarPreview(this.warPreviewTarget, this.playerTag);
  }

  getPeaceConferenceSnapshot(): PeaceConferenceSnapshot | null {
    return this.peace.getSnapshot(this.politics);
  }

  getVictoryLedgerSnapshot(): VictoryLedgerSnapshot | null {
    return this.victoryLedger;
  }

  getDiplomacySystemForTest(): DiplomacySystem {
    return this.diplomacy;
  }

  getPeaceSystemForTest(): PeaceConferenceSystem {
    return this.peace;
  }

  getTagOrder(): string[] {
    return this.nations.map((n) => n.tag);
  }

  getDirectiveSnapshot(tag = this.playerTag): DirectiveSystemSnapshot {
    return this.directives.getSnapshotFor(tag, this.effectCtx);
  }

  getEventSnapshot(): EventEngineSnapshot {
    return this.events.getSnapshot();
  }

  getTerritorySnapshot(): TerritoryOwnershipSnapshot {
    return this.politics.getSnapshot();
  }

  getDirectiveSystemForTest(): DirectiveSystem {
    return this.directives;
  }

  getEventEngineForTest(): EventEngine {
    return this.events;
  }

  getPoliticsForTest(): WorldPoliticsState {
    return this.politics;
  }

  getEffectContextForTest(): EffectWorldContext {
    return this.effectCtx;
  }

  isRhinelandDemilitarized(): boolean {
    if (this.directives.hasCompleted('GER', 'ger_rhineland')) return false;
    if (this.governance.getState('GER').atWar || this.combat.getHostileTagsFor('GER').size > 0) return false;
    return true;
  }

  isNationMobilized(tag: string): boolean {
    const gov = this.governance.getState(tag);
    return (
      this.combat.getHostileTagsFor(tag).size > 0 ||
      this.army.isGeneralMobilized(tag) ||
      gov.economyLaw === 'total_mob' ||
      gov.conscriptionLaw === 'total_conscription'
    );
  }

  getArmySnapshot(tag = this.playerTag): ArmySystemSnapshot {
    return this.army.getSnapshotFor(
      tag,
      (t) => this.getCombinedModifiers(t).army_speed,
      this.getCombinedModifiers(tag).training_time,
      {
        isMobilized: (t) => this.isNationMobilized(t),
        rhinelandDemilitarized: this.isRhinelandDemilitarized(),
      },
    );
  }

  getCombatSnapshot(): CombatSystemSnapshot {
    return this.combat.getSnapshot();
  }

  getLogisticsSnapshot(tag = this.playerTag): LogisticsSnapshot {
    return buildLogisticsSnapshot(tag, this.army, this.industry, this.supply, this.fundedMotorizedTags);
  }

  /** Test & equivalence hook: toggle legacy uncached per-brigade pathfinding mode. */
  setLegacyPathMode(enabled: boolean): void {
    this.army.setLegacyPathMode(enabled);
  }

  /** Test & scenario hooks for deterministic Batch 06/07 verification. */
  getArmySystemForTest(): ArmySystem {
    return this.army;
  }

  getCombatSystemForTest(): LandCombatSystem {
    return this.combat;
  }

  getSupplyNetworkForTest(): SupplyNetwork {
    return this.supply;
  }

  getIndustrySystemForTest(): IndustrySystem {
    return this.industry;
  }

  getTechSystemForTest(): TechSystem {
    return this.tech;
  }

  getRulesConfig(): Readonly<RulesConfig> {
    return this.rules;
  }

  /** Export versioned save payload (v5: includes army hierarchy + per-generation industry lines). */
  exportSaveState(): MigratedSavePayload {
    const armySave = this.army.exportSaveState();
    return {
      ...armySave,
      industryLines: this.industry.exportSaveLines(),
    };
  }

  /** Import and migrate a v1..v5 save payload into both ArmySystem and IndustrySystem deterministically. */
  importSaveState(raw: LegacySavePayload): MigratedSavePayload {
    const migrated = migrateArmySaveState(raw);
    this.army.importSaveState(migrated);
    if (migrated.industryLines) {
      this.industry.importSaveLines(migrated.industryLines, this.getCohesionMap());
    }
    this.recomputeSupplyNetwork(false);
    this.refreshBrigadeSupplyPreview();
    this.syncNationsFromSystems();
    this.industryRevision += 1;
    this.armyRevision += 1;
    return migrated;
  }

  declareMockWar(tagA: string, tagB: string): void {
    this.combat.declareWar(tagA, tagB);
    this.governance.setWarFlags(tagA, { atWar: true });
    this.governance.setWarFlags(tagB, { atWar: true });
    this.combat.scanPockets(this.army);
    this.armyRevision += 1;
    this.industryRevision += 1;
  }

  getIndustrySnapshot(tag = this.playerTag): IndustrySnapshot {
    return this.industry.getSnapshotFor(tag);
  }

  getGovernanceSnapshot(tag = this.playerTag): GovernanceSnapshot {
    const nation = this.findNation(tag) ?? this.nations[0]!;
    const g = this.governance.getState(nation.tag);
    const m = this.getCombinedModifiers(nation.tag);
    return {
      tag: nation.tag,
      economyLaw: g.economyLaw,
      conscriptionLaw: g.conscriptionLaw,
      tradeLaw: g.tradeLaw,
      apPermille: nation.apPermille,
      apDailyPermille: nation.apDailyPermille,
      crisisPermille: this.crisisPermille,
      readinessPermille: nation.readinessPermille,
      cohesionCapPermille: clampInt(FIXED_SCALE + m.cohesion_cap, 100, FIXED_SCALE),
      atWar: g.atWar,
      atWarWithMajor: g.atWarWithMajor,
      homelandInvaded: g.homelandInvaded,
      armyInferior: g.armyInferior,
      exportSharePermille: this.governance.getExportSharePermille(nation.tag),
      researchSpeedBonusPermille: m.research_speed,
      factoryOutputModPermille: m.factory_output,
      milOutputModPermille: m.mil_output,
      buildSpeedModPermille: m.build_speed,
      milBuildSpeedModPermille: m.mil_build_speed,
      masteryCapModPermille: m.mastery_cap,
      regionSlotBonus: m.region_slots,
      synthOilBonusPerPlant: m.synth_oil_per_plant,
      manpower: this.manpower.getSnapshotFor(nation.tag),
      economyOptions: this.governance.buildOptionsStatus(nation.tag, 'economy', nation.apPermille, this.crisisPermille, nation.readinessPermille),
      conscriptionOptions: this.governance.buildOptionsStatus(nation.tag, 'conscription', nation.apPermille, this.crisisPermille, nation.readinessPermille),
      tradeOptions: this.governance.buildOptionsStatus(nation.tag, 'trade', nation.apPermille, this.crisisPermille, nation.readinessPermille),
    };
  }

  getTechSnapshot(tag = this.playerTag): TechSnapshot {
    const bonus = this.getCombinedModifiers(tag).research_speed;
    return this.tech.getSnapshotFor(tag, tickToDate(this.tick).year, bonus);
  }
}
