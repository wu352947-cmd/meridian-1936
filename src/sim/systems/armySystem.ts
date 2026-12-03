/**
 * Deterministic Land Army, Brigade Training, Frontline Binding & Order System (Batch 05).
 * Pure TypeScript — zero DOM/PIXI references.
 */
import {
  ARMY_COLORS,
  BRIGADE_TEMPLATES,
  MAX_ARMY_BRIGADES,
  type BrigadeType,
} from '../data/brigadeTemplates';
import {
  DIVISION_KIND_SPECS,
  getDefaultDivisionSlots,
  getPeacetimeFillCap,
  inferDivisionKindFromTemplates,
  MAX_ARMY_DIVISIONS,
  WARTIME_FILL_CAP_PERMILLE,
  type DivisionCadre,
  type DivisionKind,
} from '../data/divisionKinds';
import {
  DIVISION_TEMPLATE_RULES,
  getDivisionMaxSlots,
  validateDivisionTemplateSlots,
} from '../data/divisionTemplateRules';
import { ALL_PLAYABLE_NATIONS_1936 } from '../data/nations1936';
import { getCommandersForNation, getCommanderSpeedBonusPermille } from '../data/commanders1936';
import { getAllOpeningNationProfiles } from '../data/openingArmies1936';
import { getOpeningOobForNation, resolveOpeningDivisionProvince } from '../data/oob1936';
import { getCapitalProvince, getLandNeighborTags, getSimProvince } from '../data/provinces1936';
import { ActiveBrigadeTracker, type ActiveBrigadeStats } from './activeBrigadeSet';
import {
  assignBrigadePath,
  assignBrigadesSharedPath,
  assignBrigadeViaPath,
  mixArmyStateHash,
  stepBrigadesMovementTick,
  toArmySnap,
  toBrigadeSnap,
  type StepEnterDecision,
} from './armyMovement';
import { DeterministicPathCache, type PathCacheStats } from './pathCache';
import {
  buildFrontlineOrder,
  buildOffensiveArrowOrder,
  computeFrontlineAssignments,
  extractSingleFrontlineChain,
  type ControllerResolver,
} from './armyOrderSystem';
import {
  migrateArmySaveState,
  SAVE_SCHEMA_VERSION,
  type LegacySavePayload,
  type MigratedSavePayload,
} from '../core/SaveMigration';
import type {
  ArmyGroupState,
  ArmyPosture,
  ArmyState,
  ArmySystemSnapshot,
  BrigadeState,
  DivisionState,
  DivisionTemplate,
  OverseasPoolState,
  OverseasRecallOrderState,
  TrainingOrderState,
} from './armyTypes';
import { DivisionTemplateStore, type SaveTemplateInput, type TemplateOpResult } from './divisionTemplateStore';
import { computeDivisionReorgDiff, validateDivisionReorgState } from './divisionReorgHelper';
import {
  initBrigadeEqGenMilli,
  stepBrigadeRetrofitDaily,
  type RetrofitHooks,
} from './equipmentRetrofit';
import type { EquipmentType } from './industryTypes';
import {
  getBrigadeDisplayLabelZh,
  mixDivisionHierarchyHash,
  syncArmyBrigadeIds,
  toArmyGroupSnap,
  toDivisionSnap,
  toOverseasPoolSnap,
  toOverseasRecallSnap,
} from './divisionHelpers';
import {
  advanceOverseasRecallsDaily,
  createOverseasRecallOrder,
  stepBrigadeReinforcementDaily,
  type RecalledDivisionEvent,
  type ReinforceEquipmentHooks,
} from './overseasAndReinforce';
import { buildWorkerUnitAggregates, type WorkerAggregateBundle } from './workerAggregates';
import {
  advanceTrainingOrdersDaily,
  createDivisionTrainingOrder,
  createTrainingOrder,
  MIN_DEPLOY_ORG_PERMILLE,
  MIN_DEPLOY_STRENGTH_PERMILLE,
  refundTrainingOrder,
  toTrainingOrderSnap,
  type TrainingResourceAdapter,
} from './trainingSystem';

export interface DeployedBrigadeEvent {
  owner: string;
  brigadeId: number;
  divisionId?: number;
  divisionNameZh?: string;
  template: BrigadeType;
  provinceNameZh: string;
  strengthPermille: number;
  slotCount?: number;
}

export interface ReorgResourceAdapter extends TrainingResourceAdapter {
  recordDisbandManpowerLoss?: (tag: string, lostMen: number) => void;
}

export interface ReorganizeDivisionResult {
  ok: boolean;
  reasonZh?: string;
  disbandedCount: number;
  queuedCount: number;
  refundManpower: number;
  refundEquipment: Partial<Record<EquipmentType, number>>;
}

export class ArmySystem {
  private brigades: BrigadeState[] = [];
  private brigadeById = new Map<number, BrigadeState>();
  private divisions: DivisionState[] = [];
  private divisionById = new Map<number, DivisionState>();
  private armies: ArmyState[] = [];
  private armyById = new Map<number, ArmyState>();
  private armyGroups: ArmyGroupState[] = [];
  private armyGroupById = new Map<number, ArmyGroupState>();
  private overseasPools: OverseasPoolState[] = [];
  private overseasRecalls: OverseasRecallOrderState[] = [];
  private generalMobilizedTags = new Set<string>();
  private training: TrainingOrderState[] = [];
  private nextBrigadeId = 1;
  private nextDivisionId = 1;
  private nextArmyId = 1;
  private nextArmyGroupId = 1;
  private nextTrainingId = 1;
  private nextArrowId = 1;
  private nextRecallId = 1;
  private brigadeOrdinalByTag = new Map<string, number>();
  private newDivOrdinalByTag = new Map<string, number>();
  private recalledOrdinalByTag = new Map<string, number>();
  private readonly templateStore = new DivisionTemplateStore();
  private reorgDivisionIds = new Set<number>();
  readonly pathCache = new DeterministicPathCache();
  readonly activeTracker = new ActiveBrigadeTracker();
  private spatialIndexActive = false;
  private equipmentGenerationsEnabled = true;

  setEquipmentGenerationsEnabled(enabled: boolean): void {
    this.equipmentGenerationsEnabled = enabled;
  }

  beginSpatialIndex(): void {
    this.activeTracker.rebuildProvinceIndex(this.brigades);
    this.spatialIndexActive = true;
  }

  refreshSpatialIndex(): void {
    if (this.spatialIndexActive) this.activeTracker.rebuildProvinceIndex(this.brigades);
  }

  endSpatialIndex(): void {
    this.spatialIndexActive = false;
  }

  getBrigadesInProvince(provId: number): readonly BrigadeState[] {
    if (this.spatialIndexActive) return this.activeTracker.getBrigadesInProvince(provId);
    const out: BrigadeState[] = [];
    for (let i = 0; i < this.brigades.length; i++) {
      const b = this.brigades[i]!;
      if (b.provinceId === provId) out.push(b);
    }
    return out;
  }

  getActiveBrigadeStats(): ActiveBrigadeStats {
    return this.activeTracker.getLastStats();
  }

  /** Single-pass O(B + T) aggregation of deployed manpower, in-training manpower & brigade counts by nation. */
  getNationArmyTotals(): {
    deployedManpower: Map<string, number>;
    inTrainingManpower: Map<string, number>;
    brigadeCounts: Map<string, number>;
  } {
    const deployedManpower = new Map<string, number>();
    const brigadeCounts = new Map<string, number>();
    for (let i = 0; i < this.brigades.length; i++) {
      const b = this.brigades[i]!;
      const men = Math.floor((BRIGADE_TEMPLATES[b.template].manpower * b.strengthPermille) / 1000);
      deployedManpower.set(b.owner, (deployedManpower.get(b.owner) ?? 0) + men);
      brigadeCounts.set(b.owner, (brigadeCounts.get(b.owner) ?? 0) + 1);
    }
    const inTrainingManpower = new Map<string, number>();
    for (let i = 0; i < this.training.length; i++) {
      const o = this.training[i]!;
      inTrainingManpower.set(o.owner, (inTrainingManpower.get(o.owner) ?? 0) + o.manpowerAllocated);
    }
    return { deployedManpower, inTrainingManpower, brigadeCounts };
  }

  invalidatePathCache(): void {
    this.pathCache.invalidate();
  }

  getPathCacheStats(): PathCacheStats {
    return this.pathCache.getStats();
  }

  setLegacyPathMode(enabled: boolean): void {
    this.pathCache.legacyBypass = enabled;
    if (enabled) this.pathCache.invalidate();
  }

  reset(): void {
    this.brigades = [];
    this.brigadeById.clear();
    this.divisions = [];
    this.divisionById.clear();
    this.armies = [];
    this.armyById.clear();
    this.armyGroups = [];
    this.armyGroupById.clear();
    this.overseasPools = [];
    this.overseasRecalls = [];
    this.generalMobilizedTags.clear();
    this.training = [];
    this.nextBrigadeId = 1;
    this.nextDivisionId = 1;
    this.nextArmyId = 1;
    this.nextArmyGroupId = 1;
    this.nextTrainingId = 1;
    this.nextArrowId = 1;
    this.nextRecallId = 1;
    this.brigadeOrdinalByTag.clear();
    this.newDivOrdinalByTag.clear();
    this.recalledOrdinalByTag.clear();
    this.reorgDivisionIds.clear();
    this.pathCache.reset();
    this.templateStore.reset(ALL_PLAYABLE_NATIONS_1936.map((n) => n.tag));

    for (const profile of getAllOpeningNationProfiles()) {
      const oob = getOpeningOobForNation(profile);
      const groupByKey = new Map<string, ArmyGroupState>();
      for (const agSeed of oob.armyGroups) {
        groupByKey.set(agSeed.key, this.createArmyGroup(profile.tag, agSeed.nameZh));
      }

      const cmdPool = getCommandersForNation(profile.tag);
      const armyByKey = new Map<string, ArmyState>();
      let fallbackCmdIdx = 0;
      for (const aSeed of oob.armies) {
        const agId = aSeed.groupKey ? (groupByKey.get(aSeed.groupKey)?.id ?? null) : null;
        const cmdId =
          aSeed.commanderId !== undefined
            ? aSeed.commanderId
            : (cmdPool[fallbackCmdIdx++]?.id ?? null);
        const army = this.spawnArmyInternal(
          profile.tag,
          aSeed.nameZh,
          ARMY_COLORS[aSeed.colorIndex % ARMY_COLORS.length]!,
          cmdId,
          agId,
        );
        armyByKey.set(aSeed.key, army);
      }

      const firstArmyId = oob.armies[0] ? (armyByKey.get(oob.armies[0].key)?.id ?? null) : null;
      for (let i = 0; i < oob.divisions.length; i++) {
        const dSeed = oob.divisions[i]!;
        const targetArmyId = armyByKey.get(dSeed.armyKey)?.id ?? firstArmyId;
        const provId = resolveOpeningDivisionProvince(profile.tag, dSeed, i);
        this.spawnDivisionInternal({
          owner: profile.tag,
          nameZh: dSeed.nameZh,
          kind: dSeed.kind,
          cadre: dSeed.cadre,
          armyId: targetArmyId,
          sourceId: dSeed.sourceId,
          verified: dSeed.verified,
          provinceId: provId,
          slots: dSeed.slotsOverride,
          mixedWithArtillery: dSeed.mixedWithArtillery,
        });
      }

      for (const poolSeed of oob.overseasPools) {
        const initTotal = poolSeed.divisions.reduce((s, d) => s + d.count, 0);
        this.overseasPools.push({
          owner: poolSeed.owner,
          regionZh: poolSeed.regionZh,
          divisions: poolSeed.divisions.map((d) => ({ kind: d.kind, count: d.count })),
          initialTotalDivisions: initTotal,
          recalledCount: 0,
          manpower: poolSeed.manpower,
          recallDays: poolSeed.recallDays,
          recallMaxPermille: poolSeed.recallMaxPermille,
          sourceId: poolSeed.sourceId,
          verified: poolSeed.verified,
        });
      }
    }
  }

  createArmyGroup(owner: string, nameZh: string): ArmyGroupState {
    const ag: ArmyGroupState = {
      id: this.nextArmyGroupId++,
      owner,
      nameZh,
      armyIds: [],
    };
    this.armyGroups.push(ag);
    this.armyGroupById.set(ag.id, ag);
    return ag;
  }

  private spawnArmyInternal(
    owner: string,
    nameZh: string,
    color: string,
    commanderId: string | null = null,
    armyGroupId: number | null = null,
  ): ArmyState {
    const validAg = armyGroupId !== null && this.armyGroupById.get(armyGroupId)?.owner === owner ? armyGroupId : null;
    const a: ArmyState = {
      id: this.nextArmyId++,
      owner,
      nameZh,
      color,
      commanderId,
      armyGroupId: validAg,
      divisionIds: [],
      brigadeIds: [],
      frontline: null,
      arrow: null,
      posture: 'hold',
      motorizedSupply: false,
    };
    this.armies.push(a);
    this.armyById.set(a.id, a);
    if (validAg !== null) {
      this.armyGroupById.get(validAg)!.armyIds.push(a.id);
    }
    return a;
  }

  private spawnDivisionInternal(opts: {
    owner: string;
    nameZh: string;
    kind: DivisionKind;
    cadre: DivisionCadre;
    fillCapPermille?: number;
    armyId: number | null;
    sourceId: string;
    verified: boolean;
    provinceId: number;
    templateId?: number | null;
    slots?: readonly BrigadeType[];
    mixedWithArtillery?: boolean;
    startOrgPermille?: number;
    startStrengthPermille?: number;
  }): DivisionState {
    const fillCap = opts.fillCapPermille ?? getPeacetimeFillCap(opts.cadre);
    const startStr = opts.startStrengthPermille ?? fillCap;
    const startOrg = opts.startOrgPermille ?? 1000;
    const slots = opts.slots ?? getDefaultDivisionSlots(opts.kind, opts.cadre, Boolean(opts.mixedWithArtillery));
    const div: DivisionState = {
      id: this.nextDivisionId++,
      owner: opts.owner,
      nameZh: opts.nameZh,
      kind: opts.kind,
      templateId: opts.templateId ?? null,
      brigadeIds: [],
      armyId: null,
      fillCapPermille: fillCap,
      cadre: opts.cadre,
      sourceId: opts.sourceId,
      verified: opts.verified,
    };
    this.divisions.push(div);
    this.divisionById.set(div.id, div);

    const isCav = DIVISION_KIND_SPECS[opts.kind].isCavalryDisplay;
    for (const tmpl of slots) {
      const b = this.spawnBrigadeInternal(
        opts.owner,
        tmpl,
        opts.provinceId,
        null,
        startOrg,
        startStr,
        div.id,
        isCav ? '骑兵' : undefined,
      );
      div.brigadeIds.push(b.id);
    }
    if (opts.armyId !== null) {
      this.attachDivisionToArmy(div, opts.armyId);
    }
    return div;
  }

  private spawnBrigadeInternal(
    owner: string,
    template: BrigadeType,
    provinceId: number,
    armyId: number | null,
    orgPermille: number,
    strengthPermille: number,
    divisionId: number | null = null,
    overrideShortZh?: string,
    eqGenMilli?: Readonly<Partial<Record<EquipmentType, number>>>,
  ): BrigadeState {
    const ord = (this.brigadeOrdinalByTag.get(owner) ?? 0) + 1;
    this.brigadeOrdinalByTag.set(owner, ord);
    const shortZh = overrideShortZh ?? BRIGADE_TEMPLATES[template].shortZh;
    const b: BrigadeState = {
      id: this.nextBrigadeId++,
      owner,
      template,
      nameZh: `第${ord}${shortZh}旅`,
      provinceId,
      divisionId,
      armyId: null,
      orgPermille,
      strengthPermille,
      path: [],
      moveProgressFixed: 0,
      moveEdgeCostFixed: 0,
      moveTargetProvId: null,
      manualOverride: false,
      entrenchPermille: 0,
      planPermille: 0,
      inCombatBattleId: null,
      retreating: false,
      zeroSupplyTicks: 0,
      supplyStatus: 'ok',
      supplyValue: 100,
      encircled: false,
      encircledDays: 0,
      eqGenMilli: initBrigadeEqGenMilli(template, eqGenMilli),
    };
    this.brigades.push(b);
    this.brigadeById.set(b.id, b);
    if (armyId !== null) this.attachToArmy(b, armyId);
    return b;
  }

  private attachDivisionToArmy(div: DivisionState, armyId: number | null): boolean {
    if (armyId !== null) {
      const target = this.armyById.get(armyId);
      if (!target || target.owner !== div.owner) return false;
      if (div.armyId !== armyId && target.divisionIds.length >= MAX_ARMY_DIVISIONS) return false;
    }
    if (div.armyId !== null) {
      const old = this.armyById.get(div.armyId);
      if (old) {
        old.divisionIds = old.divisionIds.filter((id) => id !== div.id);
        for (const bid of div.brigadeIds) {
          const b = this.brigadeById.get(bid);
          if (b && b.armyId === old.id) b.armyId = null;
        }
        syncArmyBrigadeIds(old, this.divisionById, this.brigades);
      }
      div.armyId = null;
    }
    if (armyId === null) {
      for (const bid of div.brigadeIds) {
        const b = this.brigadeById.get(bid);
        if (b) b.armyId = null;
      }
      return true;
    }
    const target = this.armyById.get(armyId)!;
    if (!target.divisionIds.includes(div.id)) target.divisionIds.push(div.id);
    div.armyId = armyId;
    for (const bid of div.brigadeIds) {
      const b = this.brigadeById.get(bid);
      if (b) b.armyId = armyId;
    }
    syncArmyBrigadeIds(target, this.divisionById, this.brigades);
    return true;
  }

  private attachToArmy(b: BrigadeState, armyId: number | null): boolean {
    if (b.armyId !== null) {
      const old = this.armyById.get(b.armyId);
      if (old) old.brigadeIds = old.brigadeIds.filter((id) => id !== b.id);
      b.armyId = null;
    }
    if (armyId === null) return true;
    const target = this.armyById.get(armyId);
    if (!target || target.owner !== b.owner || target.brigadeIds.length >= MAX_ARMY_BRIGADES) return false;
    target.brigadeIds.push(b.id);
    b.armyId = armyId;
    return true;
  }

  createArmy(owner: string, nameZh?: string, armyGroupId: number | null = null): ArmyState {
    const ownCount = this.armies.filter((a) => a.owner === owner).length;
    const color = ARMY_COLORS[ownCount % ARMY_COLORS.length]!;
    const fallbackGroup = armyGroupId ?? this.armyGroups.find((g) => g.owner === owner)?.id ?? null;
    return this.spawnArmyInternal(owner, nameZh?.trim() || `第${ownCount + 1}野战集团军`, color, null, fallbackGroup);
  }

  disbandArmy(owner: string, armyId: number): boolean {
    const army = this.armyById.get(armyId);
    if (!army || army.owner !== owner) return false;
    for (const did of army.divisionIds) {
      const d = this.divisionById.get(did);
      if (d) d.armyId = null;
    }
    for (const bid of army.brigadeIds) {
      const b = this.brigadeById.get(bid);
      if (b) b.armyId = null;
    }
    if (army.armyGroupId !== null) {
      const ag = this.armyGroupById.get(army.armyGroupId);
      if (ag) ag.armyIds = ag.armyIds.filter((id) => id !== armyId);
    }
    this.armyById.delete(armyId);
    this.armies = this.armies.filter((a) => a.id !== armyId);
    return true;
  }

  reassignDivisionToArmy(owner: string, divisionId: number, armyId: number | null): boolean {
    const div = this.divisionById.get(divisionId);
    if (!div || div.owner !== owner) return false;
    return this.attachDivisionToArmy(div, armyId);
  }

  assignBrigadeToArmy(owner: string, brigadeId: number, armyId: number | null): boolean {
    const b = this.brigadeById.get(brigadeId);
    if (!b || b.owner !== owner) return false;
    return this.attachToArmy(b, armyId);
  }

  assignCommander(owner: string, armyId: number, commanderId: string | null): boolean {
    const army = this.armyById.get(armyId);
    if (!army || army.owner !== owner) return false;
    if (commanderId !== null) {
      for (const other of this.armies) {
        if (other.owner === owner && other.commanderId === commanderId && other.id !== armyId) {
          other.commanderId = null;
        }
      }
    }
    army.commanderId = commanderId;
    return true;
  }

  toggleArmyMotorizedSupply(owner: string, armyId: number, enabled?: boolean): boolean {
    const army = this.armyById.get(armyId);
    if (!army || army.owner !== owner) return false;
    army.motorizedSupply = typeof enabled === 'boolean' ? enabled : !army.motorizedSupply;
    return true;
  }

  getArmySpeedMod(tag: string, armyId: number | null, baseMod: number): number {
    if (armyId === null) return baseMod;
    const a = this.armyById.get(armyId);
    if (!a || a.owner !== tag) return baseMod;
    return baseMod + getCommanderSpeedBonusPermille(a.commanderId);
  }

  marchBrigades(
    owner: string,
    brigadeIds: readonly number[],
    targetProvId: number,
    speedModPermille: number,
    hostileTags?: ReadonlySet<string>,
    getController?: ControllerResolver,
    accessTags?: ReadonlySet<string>,
    forbiddenProvIds?: ReadonlySet<number>,
  ): number {
    const eligible: BrigadeState[] = [];
    for (const bid of brigadeIds) {
      const b = this.brigadeById.get(bid);
      if (b && b.owner === owner && !b.retreating) eligible.push(b);
    }
    return assignBrigadesSharedPath(
      eligible,
      targetProvId,
      (b) => this.getArmySpeedMod(owner, b.armyId, speedModPermille),
      true,
      hostileTags,
      getController,
      accessTags,
      forbiddenProvIds,
      this.pathCache,
      this.equipmentGenerationsEnabled,
    );
  }

  marchBrigadesVia(
    owner: string,
    brigadeIds: readonly number[],
    waypointProvIds: readonly number[],
    speedModPermille: number,
    hostileTags?: ReadonlySet<string>,
    getController?: ControllerResolver,
    accessTags?: ReadonlySet<string>,
    forbiddenProvIds?: ReadonlySet<number>,
  ): number {
    if (waypointProvIds.length === 0) return 0;
    let moved = 0;
    for (const bid of brigadeIds) {
      const b = this.brigadeById.get(bid);
      if (!b || b.owner !== owner || b.retreating) continue;
      const spd = this.getArmySpeedMod(owner, b.armyId, speedModPermille);
      if (
        assignBrigadeViaPath(
          b,
          waypointProvIds,
          spd,
          true,
          hostileTags,
          getController,
          accessTags,
          forbiddenProvIds,
          this.pathCache,
          this.equipmentGenerationsEnabled,
        )
      ) {
        moved += 1;
      }
    }
    return moved;
  }

  unlockManualOverride(owner: string, brigadeId: number): boolean {
    const b = this.brigadeById.get(brigadeId);
    if (!b || b.owner !== owner || !b.manualOverride) return false;
    b.manualOverride = false;
    return true;
  }

  unlockDivisionManualOverride(owner: string, divisionId: number): boolean {
    const div = this.divisionById.get(divisionId);
    if (!div || div.owner !== owner) return false;
    let changed = false;
    for (const bid of div.brigadeIds) {
      const b = this.brigadeById.get(bid);
      if (b && b.manualOverride) {
        b.manualOverride = false;
        changed = true;
      }
    }
    return changed;
  }

  bindFrontline(
    owner: string,
    armyId: number,
    targetTag: string,
    speedModPermille: number,
    getController?: ControllerResolver,
  ): boolean {
    const army = this.armyById.get(armyId);
    if (!army || army.owner !== owner) return false;
    const fl = buildFrontlineOrder(owner, targetTag, getController);
    if (!fl) return false;
    const prefProvs = new Set<number>();
    for (const bid of army.brigadeIds) {
      const b = this.brigadeById.get(bid);
      if (b) prefProvs.add(b.provinceId);
    }
    army.frontline = extractSingleFrontlineChain(fl, prefProvs);
    if (army.arrow && army.arrow.targetTag !== targetTag) army.arrow = null;
    const sameTargetArmies = this.armies.filter(
      (a) => a.owner === owner && a.frontline?.targetTag === targetTag,
    );
    if (sameTargetArmies.length > 1) {
      this.refreshFrontlines(getController ?? ((id) => getSimProvince(id)?.owner ?? ''));
      for (const a of sameTargetArmies) this.dispatchArmyFrontline(a, speedModPermille, getController);
    } else {
      this.dispatchArmyFrontline(army, speedModPermille, getController);
    }
    return true;
  }

  clearFrontline(owner: string, armyId: number): boolean {
    const army = this.armyById.get(armyId);
    if (!army || army.owner !== owner) return false;
    army.frontline = null;
    army.arrow = null;
    return true;
  }

  setOffensiveArrow(
    owner: string,
    armyId: number,
    startProvId: number | null,
    targetProvId: number,
    bendOffsetX?: number,
    bendOffsetY?: number,
    getController?: ControllerResolver,
  ): boolean {
    const army = this.armyById.get(armyId);
    if (!army || army.owner !== owner) return false;
    const order = buildOffensiveArrowOrder(
      this.nextArrowId++,
      army,
      startProvId,
      targetProvId,
      bendOffsetX,
      bendOffsetY,
      getController,
    );
    if (!order) return false;
    army.arrow = order;
    army.posture = order.active ? 'advance' : 'hold';
    return true;
  }

  setArmyPosture(owner: string, armyId: number, posture: ArmyPosture): boolean {
    const army = this.armyById.get(armyId);
    if (!army || army.owner !== owner) return false;
    if (posture !== 'advance' && posture !== 'hold') return false;
    army.posture = posture;
    if (army.arrow) army.arrow.active = posture === 'advance';
    return true;
  }

  toggleOffensiveArrowActive(owner: string, armyId: number, active?: boolean): boolean {
    const army = this.armyById.get(armyId);
    if (!army || army.owner !== owner || !army.arrow) return false;
    army.arrow.active = typeof active === 'boolean' ? active : !army.arrow.active;
    army.posture = army.arrow.active ? 'advance' : 'hold';
    return true;
  }

  clearOffensiveArrow(owner: string, armyId: number): boolean {
    const army = this.armyById.get(armyId);
    if (!army || army.owner !== owner) return false;
    army.arrow = null;
    return true;
  }

  /** Refresh frontlines after province control shifts, cleanly partitioning shared targets across armies. */
  refreshFrontlines(getController: ControllerResolver): void {
    const groups = new Map<string, ArmyState[]>();
    for (const army of this.armies) {
      if (!army.frontline) continue;
      if (army.arrow && getController(army.arrow.targetProvId) === army.owner) {
        army.arrow.active = false;
      }
      const key = `${army.owner}->${army.frontline.targetTag}`;
      const list = groups.get(key) ?? [];
      list.push(army);
      groups.set(key, list);
    }

    for (const [, armyList] of groups.entries()) {
      const sample = armyList[0]!;
      const full = buildFrontlineOrder(sample.owner, sample.frontline!.targetTag, getController);
      if (!full) continue;
      if (armyList.length === 1) {
        const pref = new Set<number>();
        for (const bid of sample.brigadeIds) {
          const b = this.brigadeById.get(bid);
          if (b) pref.add(b.provinceId);
        }
        sample.frontline = extractSingleFrontlineChain(full, pref);
        continue;
      }
      // Partition border provinces cleanly by nearest army brigade centroid (no duplicate stacked lines)
      const centroids = armyList.map((a) => {
        let sx = 0, sy = 0, n = 0;
        for (const bid of a.brigadeIds) {
          const b = this.brigadeById.get(bid);
          const p = b ? getSimProvince(b.provinceId) : null;
          if (p) { sx += p.cx; sy += p.cy; n++; }
        }
        return n > 0 ? [sx / n, sy / n] as [number, number] : [0, 0] as [number, number];
      });
      const assignedByArmy = armyList.map(() => new Set<number>());
      for (const pid of full.friendlyProvIds) {
        const p = getSimProvince(pid)!;
        let bestIdx = 0;
        let bestD = Infinity;
        for (let i = 0; i < armyList.length; i++) {
          const [cx, cy] = centroids[i]!;
          const d = Math.hypot(p.cx - cx, p.cy - cy);
          if (d < bestD) { bestD = d; bestIdx = i; }
        }
        assignedByArmy[bestIdx]!.add(pid);
      }
      for (let i = 0; i < armyList.length; i++) {
        const set = assignedByArmy[i]!;
        const fIds = full.friendlyProvIds.filter((id) => set.has(id));
        if (fIds.length > 0) {
          const pref = new Set<number>();
          for (const bid of armyList[i]!.brigadeIds) {
            const b = this.brigadeById.get(bid);
            if (b) pref.add(b.provinceId);
          }
          armyList[i]!.frontline = extractSingleFrontlineChain(
            {
              targetTag: full.targetTag,
              friendlyProvIds: fIds,
              borderPairs: full.borderPairs.filter((bp) => set.has(bp.friendlyProvId)),
            },
            pref,
          );
        }
      }
    }
  }

  /** Dispatch non-manualOverride brigades of an army evenly onto its bound frontline. */
  dispatchArmyFrontline(
    army: ArmyState,
    speedModPermille: number,
    getController?: ControllerResolver,
    getSupplyCap?: (provId: number) => number,
    compCache?: Map<string, Map<number, number>>,
  ): void {
    if (!army.frontline) return;
    const brigs = army.brigadeIds
      .map((id) => this.brigadeById.get(id))
      .filter((b): b is BrigadeState => b !== undefined);
    const assignMap = computeFrontlineAssignments(army.frontline, brigs, army.owner, getController, getSupplyCap, compCache);
    const spd = this.getArmySpeedMod(army.owner, army.id, speedModPermille);
    for (const [bid, targetProvId] of assignMap.entries()) {
      const b = this.brigadeById.get(bid);
      if (!b || b.manualOverride || b.inCombatBattleId !== null || b.retreating) continue;
      if (b.provinceId === targetProvId && b.path.length === 0) continue;
      if (b.moveTargetProvId === targetProvId) continue;
      assignBrigadePath(b, targetProvId, spd, false, undefined, getController, undefined, undefined, this.pathCache);
    }
  }

  queueTraining(
    owner: string,
    template: BrigadeType,
    deployProvId: number | null | undefined,
    armyId: number | null,
    trainingTimeModPermille: number,
    res: TrainingResourceAdapter,
    divisionId: number | null = null,
  ): TrainingOrderState | null {
    const validArmy = armyId !== null && this.armyById.get(armyId)?.owner === owner ? armyId : null;
    const validDiv = divisionId !== null && this.divisionById.get(divisionId)?.owner === owner ? divisionId : null;
    const order = createTrainingOrder(
      this.nextTrainingId++,
      owner,
      template,
      deployProvId,
      validArmy,
      trainingTimeModPermille,
      res,
      validDiv,
    );
    if (!order) return null;
    this.training.push(order);
    return order;
  }

  queueDivisionTraining(
    owner: string,
    templateId: number,
    deployProvId: number | null | undefined,
    armyId: number | null,
    trainingTimeModPermille: number,
    res: TrainingResourceAdapter,
  ): TrainingOrderState | null {
    const tmpl = this.templateStore.get(templateId);
    if (!tmpl || tmpl.owner !== owner) return null;
    const validArmy = armyId !== null && this.armyById.get(armyId)?.owner === owner ? armyId : null;
    const order = createDivisionTrainingOrder(
      this.nextTrainingId++,
      owner,
      tmpl,
      deployProvId,
      validArmy,
      trainingTimeModPermille,
      res,
    );
    if (!order) return null;
    this.training.push(order);
    return order;
  }

  private refreshReorgDivisionIds(): void {
    this.reorgDivisionIds.clear();
    for (let i = 0; i < this.training.length; i++) {
      const o = this.training[i]!;
      if (o.isReorg && o.divisionId != null) this.reorgDivisionIds.add(o.divisionId);
    }
  }

  getReorganizingDivisionIds(): ReadonlySet<number> {
    return this.reorgDivisionIds;
  }

  getReorgPendingCount(divisionId: number): number {
    if (!this.reorgDivisionIds.has(divisionId)) return 0;
    let cnt = 0;
    for (let i = 0; i < this.training.length; i++) {
      const o = this.training[i]!;
      if (o.isReorg && o.divisionId === divisionId) cnt += 1;
    }
    return cnt;
  }

  private removeExcessBrigadeKeepDivision(div: DivisionState, bid: number): void {
    const b = this.brigadeById.get(bid);
    if (!b) return;
    div.brigadeIds = div.brigadeIds.filter((id) => id !== bid);
    if (b.armyId !== null) {
      const a = this.armyById.get(b.armyId);
      if (a) a.brigadeIds = a.brigadeIds.filter((id) => id !== bid);
    }
    this.brigadeById.delete(bid);
    this.brigades = this.brigades.filter((x) => x.id !== bid);
  }

  reorganizeDivision(
    owner: string,
    divisionId: number,
    templateId: number,
    trainingTimeModPermille: number,
    res: ReorgResourceAdapter,
  ): ReorganizeDivisionResult {
    const fail = (reasonZh: string): ReorganizeDivisionResult => ({
      ok: false,
      reasonZh,
      disbandedCount: 0,
      queuedCount: 0,
      refundManpower: 0,
      refundEquipment: {},
    });
    const div = this.divisionById.get(divisionId);
    if (!div || div.owner !== owner) return fail('目标师不存在或无权改组');
    const tmpl = this.templateStore.get(templateId);
    if (!tmpl || tmpl.owner !== owner) return fail('目标范本不存在');
    const slotCheck = validateDivisionTemplateSlots(tmpl.slots);
    if (!slotCheck.ok) return fail(slotCheck.errors[0]?.reasonZh ?? '范本旅槽无效');

    const curBrigs = div.brigadeIds
      .map((id) => this.brigadeById.get(id))
      .filter((b): b is BrigadeState => b !== undefined);
    const stateCheck = validateDivisionReorgState(curBrigs, this.getReorgPendingCount(div.id));
    if (!stateCheck.ok) return fail(stateCheck.reasonZh ?? '当前状态不可改组');

    const diff = computeDivisionReorgDiff(curBrigs, tmpl.slots);
    if (diff.disbandIds.length === 0 && diff.missingTypes.length === 0) {
      if (div.templateId === tmpl.id && div.kind === tmpl.kind) {
        return fail('该师已符合所选范本编制');
      }
      div.templateId = tmpl.id;
      div.kind = tmpl.kind;
      return { ok: true, disbandedCount: 0, queuedCount: 0, refundManpower: 0, refundEquipment: {} };
    }

    const availAfterRefund = res.getAvailableManpower(owner) + diff.refundManpower;
    if (availAfterRefund < diff.missingManpower) {
      return fail('可用人力不足，无法补齐改组缺编旅');
    }

    const anchorProvId = curBrigs[0]?.provinceId ?? getCapitalProvince(owner)?.id ?? null;
    if (anchorProvId === null) return fail('未找到有效部署省份');
    const wasManualOverride = curBrigs.some((b) => b.manualOverride);

    // 1. Disband excess brigades without deleting the division shell, refunding 50% equipment & manpower
    const disbandedBrigs = diff.disbandIds
      .map((bid) => this.brigadeById.get(bid))
      .filter((b): b is BrigadeState => b !== undefined);
    for (const bid of diff.disbandIds) {
      this.removeExcessBrigadeKeepDivision(div, bid);
    }
    if (diff.disbandManpowerLoss > 0 && res.recordDisbandManpowerLoss) {
      res.recordDisbandManpowerLoss(owner, diff.disbandManpowerLoss);
    }
    if (res.refundEquipmentAtGen && this.equipmentGenerationsEnabled) {
      const refPerm = DIVISION_TEMPLATE_RULES.REORG_DISBAND_REFUND_PERMILLE;
      for (const db of disbandedBrigs) {
        const spec = BRIGADE_TEMPLATES[db.template];
        for (const req of spec.equipment) {
          const held = Math.floor((req.amount * db.strengthPermille) / 1000);
          const retEq = Math.floor((held * refPerm) / 1000);
          if (retEq > 0) {
            const genIdx = Math.floor((db.eqGenMilli?.[req.type] ?? 0) / 1000);
            res.refundEquipmentAtGen(owner, req.type, retEq, genIdx);
          }
        }
      }
    } else {
      for (const [eqType, qty] of Object.entries(diff.refundEquipment)) {
        if (qty && qty > 0) res.refundEquipment(owner, eqType as EquipmentType, qty);
      }
    }
    if (div.armyId !== null) {
      const a = this.armyById.get(div.armyId);
      if (a) syncArmyBrigadeIds(a, this.divisionById, this.brigades);
    }

    // 2. Bind new template & kind
    div.templateId = tmpl.id;
    div.kind = tmpl.kind;

    // 3. Queue missing brigades into training queue to reinforce this exact division
    let virtualAvail = availAfterRefund;
    const localRes: TrainingResourceAdapter = {
      getAvailableManpower: () => virtualAvail,
      consumeEquipment: res.consumeEquipment,
      refundEquipment: res.refundEquipment,
      consumeEquipmentNewest: res.consumeEquipmentNewest,
      refundEquipmentAtGen: res.refundEquipmentAtGen,
    };
    const deployProv = getSimProvince(anchorProvId)?.owner === owner ? anchorProvId : (getCapitalProvince(owner)?.id ?? anchorProvId);
    let queuedCount = 0;
    for (const slotType of diff.missingTypes) {
      const ord = createTrainingOrder(
        this.nextTrainingId++,
        owner,
        slotType,
        deployProv,
        div.armyId,
        trainingTimeModPermille,
        localRes,
        div.id,
      );
      if (ord) {
        ord.isReorg = true;
        ord.preserveManualOverride = wasManualOverride;
        this.training.push(ord);
        virtualAvail -= BRIGADE_TEMPLATES[slotType].manpower;
        queuedCount += 1;
      }
    }

    // 4. Refresh reorg org-cap tracking and clamp existing division brigades immediately to 750‰ (-25%)
    this.refreshReorgDivisionIds();
    if (queuedCount > 0) {
      const cap = DIVISION_TEMPLATE_RULES.REORG_ORG_CAP_PERMILLE;
      for (const bid of div.brigadeIds) {
        const b = this.brigadeById.get(bid);
        if (b && b.orgPermille > cap) b.orgPermille = cap;
      }
    }

    return {
      ok: true,
      disbandedCount: diff.disbandIds.length,
      queuedCount,
      refundManpower: diff.refundManpower,
      refundEquipment: diff.refundEquipment,
    };
  }

  cancelTraining(owner: string, orderId: number, res: TrainingResourceAdapter): boolean {
    const idx = this.training.findIndex((o) => o.id === orderId && o.owner === owner);
    if (idx < 0) return false;
    const [removed] = this.training.splice(idx, 1);
    refundTrainingOrder(removed!, res);
    this.refreshReorgDivisionIds();
    return true;
  }

  stepTick(
    getSpeedMod: (tag: string) => number,
    hooks?: {
      getController?: ControllerResolver;
      onBeforeEnterProvince?: (b: BrigadeState, nextProvId: number) => StepEnterDecision;
      onEnteredProvince?: (b: BrigadeState, provId: number) => void;
      getMarchMultPermille?: (b: BrigadeState, toProvId: number) => number;
      getSupplyCap?: (provId: number) => number;
    },
  ): void {
    const moving = this.activeTracker.collectMoving(this.brigades);
    if (moving.length > 0) {
      stepBrigadesMovementTick(
        moving,
        (tag, aid) => this.getArmySpeedMod(tag, aid, getSpeedMod(tag)),
        hooks?.onBeforeEnterProvince,
        hooks?.onEnteredProvince,
        hooks?.getMarchMultPermille,
        this.equipmentGenerationsEnabled,
      );
    }
    let compCache: Map<string, Map<number, number>> | undefined;
    for (let i = 0; i < this.armies.length; i++) {
      const army = this.armies[i]!;
      if (army.frontline) {
        if (!compCache) compCache = new Map();
        this.dispatchArmyFrontline(army, getSpeedMod(army.owner), hooks?.getController, hooks?.getSupplyCap, compCache);
      }
    }
  }

  recallOverseasDivision(
    owner: string,
    opts?: { regionZh?: string; kind?: DivisionKind; deployProvId?: number },
  ): OverseasRecallOrderState | null {
    const ord = createOverseasRecallOrder({
      id: this.nextRecallId++,
      owner,
      pools: this.overseasPools,
      regionZh: opts?.regionZh,
      kind: opts?.kind,
      deployProvId: opts?.deployProvId,
    });
    if (!ord) return null;
    this.overseasRecalls.push(ord);
    return ord;
  }

  stepDailyOverseasRecalls(): RecalledDivisionEvent[] {
    if (this.overseasRecalls.length === 0) return [];
    const { remaining, arrived } = advanceOverseasRecallsDaily(this.overseasRecalls);
    this.overseasRecalls = remaining;
    const events: RecalledDivisionEvent[] = [];

    for (const ord of arrived) {
      const prov = getSimProvince(ord.deployProvId);
      const deployId =
        prov && prov.owner === ord.owner ? prov.id : (getCapitalProvince(ord.owner)?.id ?? ord.deployProvId);
      let destArmy = this.armies.find((a) => a.owner === ord.owner && a.divisionIds.length < MAX_ARMY_DIVISIONS) ?? null;
      if (!destArmy) {
        destArmy = this.createArmy(ord.owner, `${ord.owner} 调回预备集团军`);
      }
      const seq = (this.recalledOrdinalByTag.get(ord.owner) ?? 0) + 1;
      this.recalledOrdinalByTag.set(ord.owner, seq);
      const prefix = ord.owner === 'SOV' ? '远东调回' : '海外调回';
      const suffix = DIVISION_KIND_SPECS[ord.kind].unitSuffixZh;
      const div = this.spawnDivisionInternal({
        owner: ord.owner,
        nameZh: `${prefix}第${seq}${suffix}`,
        kind: ord.kind,
        cadre: 'cadre',
        fillCapPermille: getPeacetimeFillCap('cadre'),
        startStrengthPermille: getPeacetimeFillCap('cadre'),
        startOrgPermille: 750,
        armyId: destArmy.id,
        sourceId: 'overseas_recall',
        verified: true,
        provinceId: deployId,
      });
      events.push({
        owner: ord.owner,
        divisionId: div.id,
        nameZh: div.nameZh,
        kind: div.kind,
        regionZh: ord.regionZh,
        provinceNameZh: getSimProvince(deployId)?.nameZh ?? `#${deployId}`,
      });
    }
    return events;
  }

  stepDailyReinforcement(
    isMobilized: (tag: string) => boolean,
    getAvailableManpower: (tag: string) => number,
    equipHooks?: ReinforceEquipmentHooks,
  ): number {
    return stepBrigadeReinforcementDaily(
      this.brigades,
      this.divisionById,
      isMobilized,
      getAvailableManpower,
      this.equipmentGenerationsEnabled ? equipHooks : undefined,
    );
  }

  stepDailyRetrofit(hooks: RetrofitHooks): number {
    if (!this.equipmentGenerationsEnabled) return 0;
    return stepBrigadeRetrofitDaily(this.brigades, hooks);
  }

  stepDaily(
    getTrainingTimeMod: (tag: string) => number,
    isMobilized?: (tag: string) => boolean,
  ): DeployedBrigadeEvent[] {
    const { remaining, completed } = advanceTrainingOrdersDaily(this.training, getTrainingTimeMod);
    this.training = remaining;
    this.refreshReorgDivisionIds();
    const events: DeployedBrigadeEvent[] = [];
    for (const o of completed) {
      const prov = getSimProvince(o.deployProvId);
      const deployId = prov && prov.owner === o.owner ? prov.id : (getCapitalProvince(o.owner)?.id ?? o.deployProvId);
      if (o.divisionTemplateId != null && o.divisionSlots && o.divisionSlots.length > 0) {
        const tmpl = this.templateStore.get(o.divisionTemplateId);
        const kind = o.divisionKind ?? tmpl?.kind ?? inferDivisionKindFromTemplates(o.divisionSlots);
        const tmplName = tmpl?.nameZh ?? o.divisionTemplateNameZh ?? DIVISION_KIND_SPECS[kind].nameZh;
        const ord = (this.newDivOrdinalByTag.get(o.owner) ?? 0) + 1;
        this.newDivOrdinalByTag.set(o.owner, ord);
        const divNameZh = tmpl?.builtin
          ? `新编第${ord}${DIVISION_KIND_SPECS[kind].unitSuffixZh}`
          : `新编第${ord}·${tmplName}`;

        let destArmyId: number | null = null;
        if (o.armyId !== null) {
          const reqArmy = this.armyById.get(o.armyId);
          if (reqArmy && reqArmy.owner === o.owner && reqArmy.divisionIds.length < MAX_ARMY_DIVISIONS) {
            destArmyId = reqArmy.id;
          }
        }
        if (destArmyId === null) {
          destArmyId = this.armies.find((a) => a.owner === o.owner && a.divisionIds.length < MAX_ARMY_DIVISIONS)?.id ?? null;
        }

        const fillCap = getPeacetimeFillCap('active');
        const mobilized = isMobilized ? isMobilized(o.owner) : this.generalMobilizedTags.has(o.owner);
        const effectiveCap = mobilized ? WARTIME_FILL_CAP_PERMILLE : fillCap;
        const isCav = DIVISION_KIND_SPECS[kind].isCavalryDisplay;

        const div: DivisionState = {
          id: this.nextDivisionId++,
          owner: o.owner,
          nameZh: divNameZh,
          kind,
          templateId: tmpl ? tmpl.id : o.divisionTemplateId,
          brigadeIds: [],
          armyId: null,
          fillCapPermille: fillCap,
          cadre: 'active',
          sourceId: 'template_training',
          verified: true,
        };
        this.divisions.push(div);
        this.divisionById.set(div.id, div);

        let sumStr = 0;
        for (let i = 0; i < o.divisionSlots.length; i++) {
          const slotType = o.divisionSlots[i]!;
          const eqRatio = o.slotEquipRatioPermille?.[i] ?? o.equipmentRatioPermille;
          const bStr = Math.min(effectiveCap, Math.max(MIN_DEPLOY_STRENGTH_PERMILLE, eqRatio));
          const bOrg = Math.max(MIN_DEPLOY_ORG_PERMILLE, eqRatio);
          sumStr += bStr;
          const b = this.spawnBrigadeInternal(
            o.owner,
            slotType,
            deployId,
            null,
            bOrg,
            bStr,
            div.id,
            isCav ? '骑兵' : undefined,
            o.slotEquipGenMilli?.[i],
          );
          div.brigadeIds.push(b.id);
        }
        if (destArmyId !== null) {
          this.attachDivisionToArmy(div, destArmyId);
        }
        events.push({
          owner: o.owner,
          brigadeId: div.brigadeIds[0]!,
          divisionId: div.id,
          divisionNameZh: div.nameZh,
          template: o.divisionSlots[0]!,
          provinceNameZh: getSimProvince(deployId)?.nameZh ?? `#${deployId}`,
          strengthPermille: Math.floor(sumStr / o.divisionSlots.length),
          slotCount: o.divisionSlots.length,
        });
        continue;
      }

      const str = Math.max(MIN_DEPLOY_STRENGTH_PERMILLE, o.equipmentRatioPermille);
      const org = Math.max(MIN_DEPLOY_ORG_PERMILLE, o.equipmentRatioPermille);
      const targetDiv = o.divisionId ? this.divisionById.get(o.divisionId) : undefined;
      const targetDivMaxSlots = targetDiv
        ? getDivisionMaxSlots(
            targetDiv.kind,
            targetDiv.templateId,
            targetDiv.templateId !== null ? this.templateStore.get(targetDiv.templateId)?.slots.length : null,
          )
        : 0;
      let b: BrigadeState;
      if (targetDiv && targetDiv.owner === o.owner && targetDiv.brigadeIds.length < targetDivMaxSlots) {
        const isCav = DIVISION_KIND_SPECS[targetDiv.kind].isCavalryDisplay;
        const existingMembers = targetDiv.brigadeIds
          .map((id) => this.brigadeById.get(id))
          .filter((mb): mb is BrigadeState => mb !== undefined);
        const joinProvId = existingMembers[0]?.provinceId ?? deployId;
        const keepManual = existingMembers.length > 0
          ? existingMembers.some((mb) => mb.manualOverride)
          : Boolean(o.preserveManualOverride);
        const mobilized = isMobilized ? isMobilized(o.owner) : this.generalMobilizedTags.has(o.owner);
        const effCap = mobilized ? WARTIME_FILL_CAP_PERMILLE : targetDiv.fillCapPermille;
        const joinStr = o.isReorg ? Math.min(effCap, str) : str;
        const joinOrg = this.reorgDivisionIds.has(targetDiv.id)
          ? Math.min(DIVISION_TEMPLATE_RULES.REORG_ORG_CAP_PERMILLE, org)
          : org;
        b = this.spawnBrigadeInternal(
          o.owner,
          o.template,
          joinProvId,
          null,
          joinOrg,
          joinStr,
          targetDiv.id,
          isCav ? '骑兵' : undefined,
          o.equipmentGenMilli,
        );
        b.manualOverride = keepManual;
        targetDiv.brigadeIds.push(b.id);
        b.armyId = targetDiv.armyId;
        if (targetDiv.armyId !== null) {
          const a = this.armyById.get(targetDiv.armyId);
          if (a) syncArmyBrigadeIds(a, this.divisionById, this.brigades);
        }
      } else {
        const ord = (this.newDivOrdinalByTag.get(o.owner) ?? 0) + 1;
        this.newDivOrdinalByTag.set(o.owner, ord);
        const kind = inferDivisionKindFromTemplates([o.template]);
        let destArmyId: number | null = null;
        if (o.armyId !== null) {
          const reqArmy = this.armyById.get(o.armyId);
          if (reqArmy && reqArmy.owner === o.owner && reqArmy.divisionIds.length < MAX_ARMY_DIVISIONS) {
            destArmyId = reqArmy.id;
          }
        }
        if (destArmyId === null) {
          destArmyId = this.armies.find((a) => a.owner === o.owner && a.divisionIds.length < MAX_ARMY_DIVISIONS)?.id ?? null;
        }
        const div = this.spawnDivisionInternal({
          owner: o.owner,
          nameZh: `新编第${ord}师`,
          kind,
          cadre: 'active',
          armyId: destArmyId,
          sourceId: 'training',
          verified: true,
          provinceId: deployId,
          slots: [o.template],
          startOrgPermille: org,
          startStrengthPermille: str,
        });
        b = this.brigadeById.get(div.brigadeIds[0]!)!;
        if (o.equipmentGenMilli) {
          b.eqGenMilli = initBrigadeEqGenMilli(b.template, o.equipmentGenMilli);
        }
      }
      events.push({
        owner: o.owner,
        brigadeId: b.id,
        template: b.template,
        provinceNameZh: getSimProvince(deployId)?.nameZh ?? `#${deployId}`,
        strengthPermille: str,
      });
    }
    return events;
  }

  /** Demo debug preset (`?demoFrontline=GER_POL`): zero war declaration, clean GER-POL front + Warsaw pincer. */
  applyDemoFrontline(code: string): void {
    if (code.toUpperCase() !== 'GER_POL') return;
    const gerArmies = this.armies.filter((a) => a.owner === 'GER');
    const army1 = gerArmies[0];
    if (!army1) return;
    const fl = buildFrontlineOrder('GER', 'POL');
    if (!fl) return;

    const southSet = new Set([248, 222, 245, 235, 247]);
    const southProvs = fl.friendlyProvIds.filter((id) => southSet.has(id));
    const northProvs = fl.friendlyProvIds.filter((id) => !southSet.has(id));
    const useSplit = gerArmies.length >= 2 && gerArmies[1]!.brigadeIds.length > 8 && southProvs.length > 0 && northProvs.length > 0;

    army1.frontline = useSplit
      ? {
          targetTag: 'POL',
          friendlyProvIds: northProvs,
          borderPairs: fl.borderPairs.filter((p) => !southSet.has(p.friendlyProvId)),
        }
      : fl;

    const brigs1 = army1.brigadeIds
      .map((id) => this.brigadeById.get(id))
      .filter((b): b is BrigadeState => b !== undefined);
    const front1 = army1.frontline.friendlyProvIds;
    for (let i = 0; i < brigs1.length; i++) {
      const b = brigs1[i]!;
      b.provinceId = front1[i % front1.length]!;
      b.path = [];
      b.moveProgressFixed = 0;
      b.moveEdgeCostFixed = 0;
      b.moveTargetProvId = null;
      b.manualOverride = false;
    }

    const warsaw = getCapitalProvince('POL');
    if (warsaw) {
      const startEastPrussia = front1.includes(250) ? 250 : front1[0]!;
      army1.arrow = buildOffensiveArrowOrder(this.nextArrowId++, army1, startEastPrussia, warsaw.id, 34, -4);

      if (useSplit) {
        const army2 = gerArmies[1]!;
        const vanguard = this.spawnArmyInternal('GER', '西里西亚装甲先锋', '#2F6690');
        vanguard.frontline = {
          targetTag: 'POL',
          friendlyProvIds: southProvs,
          borderPairs: fl.borderPairs.filter((p) => southSet.has(p.friendlyProvId)),
        };
        const movedIds = army2.brigadeIds.slice(0, 5);
        movedIds.forEach((bid, idx) => {
          const b = this.brigadeById.get(bid);
          if (b) {
            this.attachToArmy(b, vanguard.id);
            b.provinceId = southProvs[idx % southProvs.length]!;
          }
        });
        const startSouth = southProvs.includes(235) ? 235 : southProvs[0]!;
        vanguard.arrow = buildOffensiveArrowOrder(this.nextArrowId++, vanguard, startSouth, warsaw.id, -18, 22);
      }
    }
  }

  getDeployedManpower(tag: string): number {
    let sum = 0;
    for (const b of this.brigades) {
      if (b.owner === tag) {
        sum += Math.floor((BRIGADE_TEMPLATES[b.template].manpower * b.strengthPermille) / 1000);
      }
    }
    return sum;
  }

  getAllBrigades(): readonly BrigadeState[] {
    return this.brigades;
  }

  getAllArmies(): readonly ArmyState[] {
    return this.armies;
  }

  spawnBrigadeForTest(
    owner: string,
    template: BrigadeType,
    provinceId: number,
    armyId: number | null = null,
    orgPermille = 1000,
    strengthPermille = 1000,
  ): BrigadeState {
    return this.spawnBrigadeInternal(owner, template, provinceId, armyId, orgPermille, strengthPermille);
  }

  spawnExpansionDivision(opts: {
    owner: string;
    nameZh: string;
    kind: DivisionKind;
    cadre: DivisionCadre;
    fillCapPermille?: number;
    startStrengthPermille?: number;
    provinceId: number;
    armyNameZh?: string;
    armyId?: number | null;
    slots?: readonly BrigadeType[];
    sourceId: string;
    verified: boolean;
  }): DivisionState {
    let destArmy =
      (opts.armyId !== undefined && opts.armyId !== null ? this.armyById.get(opts.armyId) : null) ??
      this.armies.find((a) => a.owner === opts.owner && a.divisionIds.length < MAX_ARMY_DIVISIONS) ??
      null;
    if (!destArmy) {
      const ownArmies = this.armies.filter((a) => a.owner === opts.owner);
      const agId = this.armyGroups.find((g) => g.owner === opts.owner)?.id ?? null;
      destArmy = this.spawnArmyInternal(
        opts.owner,
        opts.armyNameZh ?? `第${ownArmies.length + 1}扩编集团军`,
        ARMY_COLORS[ownArmies.length % ARMY_COLORS.length]!,
        null,
        agId,
      );
    }
    return this.spawnDivisionInternal({
      owner: opts.owner,
      nameZh: opts.nameZh,
      kind: opts.kind,
      cadre: opts.cadre,
      fillCapPermille: opts.fillCapPermille,
      startStrengthPermille: opts.startStrengthPermille,
      startOrgPermille: opts.cadre === 'cadre' ? 750 : 1000,
      armyId: destArmy.id,
      slots: opts.slots,
      sourceId: opts.sourceId,
      verified: opts.verified,
      provinceId: opts.provinceId,
    });
  }

  /** Synthetic stress helper: append a brigade into an existing division (stressPresets only). */
  appendBrigadeToDivision(divisionId: number, template: BrigadeType): BrigadeState | null {
    const div = this.divisionById.get(divisionId);
    if (!div || div.brigadeIds.length === 0) return null;
    const anchor = this.brigadeById.get(div.brigadeIds[0]!);
    if (!anchor) return null;
    const b = this.spawnBrigadeInternal(
      div.owner,
      template,
      anchor.provinceId,
      null,
      anchor.orgPermille,
      anchor.strengthPermille,
      div.id,
    );
    div.brigadeIds.push(b.id);
    b.armyId = div.armyId;
    if (div.armyId !== null) {
      const a = this.armyById.get(div.armyId);
      if (a && !a.brigadeIds.includes(b.id)) a.brigadeIds.push(b.id);
    }
    return b;
  }

  spawnEventBrigade(
    owner: string,
    template: BrigadeType,
    provinceId: number,
    armyNameZh?: string,
  ): BrigadeState {
    let army = this.armies.find((a) => a.owner === owner && a.brigadeIds.length < MAX_ARMY_BRIGADES) ?? null;
    if (!army) {
      const idx = this.armies.filter((a) => a.owner === owner).length;
      army = this.spawnArmyInternal(
        owner,
        armyNameZh ?? `${owner} 第${idx + 1}集团军`,
        ARMY_COLORS[idx % ARMY_COLORS.length]!,
        null,
      );
    }
    return this.spawnBrigadeInternal(owner, template, provinceId, army.id, 1000, 1000);
  }

  transferOrDisbandForAnnex(fromTag: string, toTag: string, absorbArmy = false): void {
    const targetDivisions = this.divisions.filter((d) => d.owner === fromTag);
    const targetBrigades = this.brigades.filter((b) => b.owner === fromTag);
    if (absorbArmy) {
      const pickDestArmy = (): ArmyState => {
        const existing = this.armies.find(
          (a) => a.owner === toTag && a.divisionIds.length < MAX_ARMY_DIVISIONS && a.brigadeIds.length < MAX_ARMY_BRIGADES,
        );
        if (existing) return existing;
        const agId = this.armyGroups.find((g) => g.owner === toTag)?.id ?? null;
        return this.spawnArmyInternal(toTag, '整编混成集团军', ARMY_COLORS[0]!, null, agId);
      };
      for (const d of targetDivisions) {
        d.owner = toTag;
        d.armyId = null;
        for (const bid of d.brigadeIds) {
          const b = this.brigadeById.get(bid);
          if (b) {
            b.owner = toTag;
            b.path = [];
            b.moveTargetProvId = null;
          }
        }
        this.attachDivisionToArmy(d, pickDestArmy().id);
      }
      for (const b of targetBrigades) {
        if (b.owner !== toTag) {
          const destArmy = pickDestArmy();
          b.owner = toTag;
          b.armyId = destArmy.id;
          b.path = [];
          b.moveTargetProvId = null;
          if (!destArmy.brigadeIds.includes(b.id)) destArmy.brigadeIds.push(b.id);
        }
      }
    } else {
      for (const b of targetBrigades) this.removeBrigade(b.id);
      for (const d of targetDivisions) this.divisionById.delete(d.id);
      this.divisions = this.divisions.filter((d) => d.owner !== fromTag);
    }
    for (const a of this.armies.filter((x) => x.owner === fromTag)) {
      this.armyById.delete(a.id);
    }
    this.armies = this.armies.filter((x) => x.owner !== fromTag);
    for (const ag of this.armyGroups.filter((x) => x.owner === fromTag)) {
      this.armyGroupById.delete(ag.id);
    }
    this.armyGroups = this.armyGroups.filter((x) => x.owner !== fromTag);
    this.training = this.training.filter((o) => o.owner !== fromTag);
  }

  relocateBrigadesFromProvinces(
    provinceIds: ReadonlySet<number>,
    displacedTag: string,
    fallbackProvId: number | null,
  ): void {
    for (const b of this.brigades) {
      if (b.owner === displacedTag && provinceIds.has(b.provinceId)) {
        if (fallbackProvId !== null) {
          b.provinceId = fallbackProvId;
          b.path = [];
          b.moveTargetProvId = null;
          b.inCombatBattleId = null;
        }
      }
    }
  }

  removeBrigade(id: number): BrigadeState | null {
    const b = this.brigadeById.get(id);
    if (!b) return null;
    if (b.divisionId !== null) {
      const d = this.divisionById.get(b.divisionId);
      if (d) {
        d.brigadeIds = d.brigadeIds.filter((bid) => bid !== id);
        if (d.brigadeIds.length === 0) {
          if (d.armyId !== null) {
            const a = this.armyById.get(d.armyId);
            if (a) a.divisionIds = a.divisionIds.filter((did) => did !== d.id);
          }
          this.divisionById.delete(d.id);
          this.divisions = this.divisions.filter((x) => x.id !== d.id);
        }
      }
    }
    if (b.armyId !== null) {
      const a = this.armyById.get(b.armyId);
      if (a) a.brigadeIds = a.brigadeIds.filter((bid) => bid !== id);
    }
    this.brigadeById.delete(id);
    this.brigades = this.brigades.filter((x) => x.id !== id);
    return b;
  }

  getInTrainingManpower(tag: string): number {
    let sum = 0;
    for (const o of this.training) {
      if (o.owner === tag) sum += o.manpowerAllocated;
    }
    return sum;
  }

  getBrigadeCount(tag: string): number {
    let cnt = 0;
    for (const b of this.brigades) if (b.owner === tag) cnt += 1;
    return cnt;
  }

  getBrigade(id: number): BrigadeState | undefined {
    return this.brigadeById.get(id);
  }

  getDivision(id: number): DivisionState | undefined {
    return this.divisionById.get(id);
  }

  getDivisionTemplate(id: number): DivisionTemplate | undefined {
    return this.templateStore.get(id);
  }

  getDivisionTemplatesFor(tag: string): DivisionTemplate[] {
    this.templateStore.ensureBuiltinsFor(tag);
    return this.templateStore.getForOwner(tag);
  }

  getAllDivisionTemplates(): readonly DivisionTemplate[] {
    return this.templateStore.getAll();
  }

  saveDivisionTemplate(owner: string, inp: SaveTemplateInput): TemplateOpResult {
    return this.templateStore.save(owner, inp);
  }

  isTemplateInUse(templateId: number): boolean {
    for (const o of this.training) {
      if (o.divisionTemplateId === templateId) return true;
      if (o.divisionId != null) {
        const d = this.divisionById.get(o.divisionId);
        if (d && d.templateId === templateId) return true;
      }
    }
    return false;
  }

  deleteDivisionTemplate(owner: string, templateId: number): TemplateOpResult {
    const res = this.templateStore.delete(owner, templateId, (id) => this.isTemplateInUse(id));
    if (res.ok) {
      for (const d of this.divisions) {
        if (d.owner === owner && d.templateId === templateId) d.templateId = null;
      }
    }
    return res;
  }

  getDivisionsFor(tag: string): DivisionState[] {
    return this.divisions.filter((d) => d.owner === tag);
  }

  getAllDivisions(): readonly DivisionState[] {
    return this.divisions;
  }

  getArmy(id: number): ArmyState | undefined {
    return this.armyById.get(id);
  }

  getArmiesFor(tag: string): ArmyState[] {
    return this.armies.filter((a) => a.owner === tag);
  }

  getArmyGroupsFor(tag: string): ArmyGroupState[] {
    return this.armyGroups.filter((g) => g.owner === tag);
  }

  getAllArmyGroups(): readonly ArmyGroupState[] {
    return this.armyGroups;
  }

  getOverseasPoolsFor(tag: string): OverseasPoolState[] {
    return this.overseasPools.filter((p) => p.owner === tag);
  }

  getOverseasRecallsFor(tag: string): OverseasRecallOrderState[] {
    return this.overseasRecalls.filter((r) => r.owner === tag);
  }

  isGeneralMobilized(tag: string): boolean {
    return this.generalMobilizedTags.has(tag);
  }

  setGeneralMobilization(tag: string, enabled = true): boolean {
    const prev = this.generalMobilizedTags.has(tag);
    if (enabled) this.generalMobilizedTags.add(tag);
    else this.generalMobilizedTags.delete(tag);
    return prev !== enabled;
  }

  getWorkerUnitAggregates(getSpeedMod: (tag: string) => number): WorkerAggregateBundle {
    return buildWorkerUnitAggregates(
      this.brigades,
      this.brigadeById,
      this.divisions,
      this.armies,
      this.armyById,
      this.armyGroups,
      (tag, aid) => this.getArmySpeedMod(tag, aid, getSpeedMod(tag)),
      this.equipmentGenerationsEnabled,
    );
  }

  getSnapshotFor(
    playerTag: string,
    getSpeedMod: (tag: string) => number,
    trainingTimeModPermille: number,
    opts?: {
      isMobilized?: (tag: string) => boolean;
      rhinelandDemilitarized?: boolean;
    },
  ): ArmySystemSnapshot {
    const isMob = opts?.isMobilized ?? ((t: string) => this.generalMobilizedTags.has(t));
    const aggs = this.getWorkerUnitAggregates(getSpeedMod);
    const divAggById = new Map(aggs.divisionAggs.map((d) => [d.id, d]));
    const armyAggById = new Map(aggs.armyAggs.map((a) => [a.id, a]));
    const agAggById = new Map(aggs.armyGroupAggs.map((g) => [g.id, g]));
    return {
      playerTag,
      trainingTimeModPermille,
      playerArmySpeedModPermille: getSpeedMod(playerTag),
      brigades: this.brigades.map((b) => {
        const div = b.divisionId !== null ? this.divisionById.get(b.divisionId) : undefined;
        return toBrigadeSnap(
          b,
          getSpeedMod(b.owner),
          getBrigadeDisplayLabelZh(b, div),
          this.equipmentGenerationsEnabled,
        );
      }),
      divisions: this.divisions.map((d) => {
        const snap = toDivisionSnap(
          d,
          this.brigadeById,
          isMob(d.owner),
          (id) => this.templateStore.get(id),
          this.getReorgPendingCount(d.id),
        );
        const agg = divAggById.get(d.id);
        if (agg) {
          snap.leadTemplate = agg.leadTemplate;
          snap.supplyStatus = agg.supplyStatus;
          snap.inCombat = agg.inCombat;
          snap.encircled = agg.encircled;
          snap.marchEtaDays = agg.marchEtaDays;
          snap.marchProgressPermille = agg.marchProgressPermille;
        }
        return snap;
      }),
      divisionTemplates: this.getDivisionTemplatesFor(playerTag).map((t) => ({ ...t, slots: [...t.slots] })),
      armies: this.armies.map((a) => {
        const snap = toArmySnap(a);
        const agg = armyAggById.get(a.id);
        if (agg) {
          snap.medoidProvId = agg.medoidProvId;
          snap.avgOrgPermille = agg.avgOrgPermille;
          snap.avgStrengthPermille = agg.avgStrengthPermille;
          snap.supplyStatus = agg.supplyStatus;
        }
        return snap;
      }),
      armyGroups: this.armyGroups.map((g) => {
        const snap = toArmyGroupSnap(g);
        const agg = agAggById.get(g.id);
        if (agg) {
          snap.medoidProvId = agg.medoidProvId;
          snap.divisionCount = agg.divisionCount;
          snap.brigadeCount = agg.brigadeCount;
          snap.avgOrgPermille = agg.avgOrgPermille;
          snap.avgStrengthPermille = agg.avgStrengthPermille;
          snap.supplyStatus = agg.supplyStatus;
          snap.posture = agg.posture;
          snap.color = `#${agg.colorRgb24.toString(16).padStart(6, '0')}`;
        }
        return snap;
      }),
      trainingQueue: this.training
        .filter((o) => o.owner === playerTag)
        .map((o) => toTrainingOrderSnap(o, (did) => this.divisionById.get(did)?.nameZh ?? null)),
      overseasPools: this.overseasPools.filter((p) => p.owner === playerTag).map(toOverseasPoolSnap),
      overseasRecalls: this.overseasRecalls.filter((r) => r.owner === playerTag).map(toOverseasRecallSnap),
      generalMobilizationActive: isMob(playerTag),
      rhinelandDemilitarized: Boolean(opts?.rhinelandDemilitarized),
      neighborTags: getLandNeighborTags(playerTag),
      deployedManpower: this.getDeployedManpower(playerTag),
      inTrainingManpower: this.getInTrainingManpower(playerTag),
    };
  }

  exportSaveState(): MigratedSavePayload {
    return migrateArmySaveState({
      version: SAVE_SCHEMA_VERSION,
      armies: this.armies.map((a) => ({
        ...a,
        divisionIds: [...a.divisionIds],
        brigadeIds: [...a.brigadeIds],
        frontline: a.frontline
          ? {
              targetTag: a.frontline.targetTag,
              friendlyProvIds: [...a.frontline.friendlyProvIds],
              borderPairs: a.frontline.borderPairs.map((bp) => ({ ...bp })),
            }
          : null,
        arrow: a.arrow ? { ...a.arrow, waypointProvIds: [...a.arrow.waypointProvIds] } : null,
      })),
      brigades: this.brigades.map((b) => ({
        ...b,
        path: [...b.path],
        ...(b.eqGenMilli ? { eqGenMilli: { ...b.eqGenMilli } } : {}),
      })),
      divisions: this.divisions.map((d) => ({ ...d, brigadeIds: [...d.brigadeIds] })),
      armyGroups: this.armyGroups.map((g) => ({ ...g, armyIds: [...g.armyIds] })),
      divisionTemplates: this.templateStore.exportAll(),
      training: this.training.map((o) => ({
        ...o,
        divisionSlots: o.divisionSlots ? [...o.divisionSlots] : undefined,
        slotEquipRatioPermille: o.slotEquipRatioPermille ? [...o.slotEquipRatioPermille] : undefined,
        equipmentTaken: { ...o.equipmentTaken },
        ...(o.equipmentTakenByGen
          ? {
              equipmentTakenByGen: Object.fromEntries(
                Object.entries(o.equipmentTakenByGen).map(([k, arr]) => [k, arr ? [...arr] : []]),
              ),
            }
          : {}),
        ...(o.equipmentGenMilli ? { equipmentGenMilli: { ...o.equipmentGenMilli } } : {}),
        ...(o.slotEquipGenMilli ? { slotEquipGenMilli: o.slotEquipGenMilli.map((m) => ({ ...m })) } : {}),
      })),
      overseasPools: this.overseasPools.map((p) => ({ ...p, divisions: p.divisions.map((s) => ({ ...s })) })),
      overseasRecalls: this.overseasRecalls.map((r) => ({ ...r })),
      generalMobilizedTags: [...this.generalMobilizedTags].sort(),
    });
  }

  importSaveState(raw: LegacySavePayload): MigratedSavePayload {
    const migrated = migrateArmySaveState(raw);
    this.brigades = migrated.brigades.map((b) => ({
      ...b,
      path: [...b.path],
      ...(b.eqGenMilli ? { eqGenMilli: { ...b.eqGenMilli } } : {}),
    }));
    this.brigadeById.clear();
    let maxBrigId = 0;
    for (const b of this.brigades) {
      this.brigadeById.set(b.id, b);
      if (b.id > maxBrigId) maxBrigId = b.id;
    }
    this.nextBrigadeId = Math.max(this.nextBrigadeId, maxBrigId + 1);

    this.divisions = migrated.divisions.map((d) => ({ ...d, brigadeIds: [...d.brigadeIds] }));
    this.divisionById.clear();
    let maxDivId = 0;
    for (const d of this.divisions) {
      this.divisionById.set(d.id, d);
      if (d.id > maxDivId) maxDivId = d.id;
    }
    this.nextDivisionId = Math.max(this.nextDivisionId, maxDivId + 1);

    this.armyGroups = migrated.armyGroups.map((g) => ({ ...g, armyIds: [...g.armyIds] }));
    this.armyGroupById.clear();
    let maxAgId = 0;
    for (const g of this.armyGroups) {
      this.armyGroupById.set(g.id, g);
      if (g.id > maxAgId) maxAgId = g.id;
    }
    this.nextArmyGroupId = Math.max(this.nextArmyGroupId, maxAgId + 1);

    this.armies = migrated.armies.map((a) => ({
      id: a.id,
      owner: a.owner,
      nameZh: a.nameZh,
      color: a.color,
      commanderId: a.commanderId,
      armyGroupId: a.armyGroupId ?? null,
      divisionIds: [...(a.divisionIds ?? [])],
      brigadeIds: [...a.brigadeIds],
      frontline: a.frontline,
      arrow: a.arrow,
      posture: a.posture,
      motorizedSupply: a.motorizedSupply,
    }));
    this.armyById.clear();
    let maxArmyId = 0;
    let maxArrowId = 0;
    for (const a of this.armies) {
      this.armyById.set(a.id, a);
      syncArmyBrigadeIds(a, this.divisionById, this.brigades);
      if (a.id > maxArmyId) maxArmyId = a.id;
      if (a.arrow && a.arrow.id > maxArrowId) maxArrowId = a.arrow.id;
    }
    this.nextArmyId = Math.max(this.nextArmyId, maxArmyId + 1);
    this.nextArrowId = Math.max(this.nextArrowId, maxArrowId + 1);

    this.overseasPools = migrated.overseasPools.map((p) => ({
      ...p,
      divisions: p.divisions.map((s) => ({ ...s })),
    }));
    this.overseasRecalls = migrated.overseasRecalls.map((r) => ({ ...r }));
    let maxRecallId = 0;
    for (const r of this.overseasRecalls) if (r.id > maxRecallId) maxRecallId = r.id;
    this.nextRecallId = Math.max(this.nextRecallId, maxRecallId + 1);
    this.generalMobilizedTags = new Set(migrated.generalMobilizedTags);
    this.templateStore.importAll(
      migrated.divisionTemplates,
      ALL_PLAYABLE_NATIONS_1936.map((n) => n.tag),
    );
    this.training = migrated.training.map((o) => ({
      ...o,
      divisionSlots: o.divisionSlots ? [...o.divisionSlots] : undefined,
      slotEquipRatioPermille: o.slotEquipRatioPermille ? [...o.slotEquipRatioPermille] : undefined,
      equipmentTaken: { ...o.equipmentTaken },
    }));
    let maxTrainId = 0;
    for (const o of this.training) if (o.id > maxTrainId) maxTrainId = o.id;
    this.nextTrainingId = Math.max(this.nextTrainingId, maxTrainId + 1);
    this.refreshReorgDivisionIds();
    return migrated;
  }

  mixHash(mix: (v: number) => void): void {
    mixArmyStateHash(mix, this.brigades, this.armies, this.training, this.equipmentGenerationsEnabled);
    mixDivisionHierarchyHash(
      mix,
      this.divisions,
      this.armyGroups,
      this.overseasPools,
      this.overseasRecalls,
      this.generalMobilizedTags,
    );
    this.templateStore.mixCustomHash(mix);
    let anyTemplateLinked = false;
    for (let i = 0; i < this.divisions.length; i++) {
      if (this.divisions[i]!.templateId !== null) {
        anyTemplateLinked = true;
        break;
      }
    }
    if (anyTemplateLinked) {
      mix(0x53330002);
      for (let i = 0; i < this.divisions.length; i++) {
        const d = this.divisions[i]!;
        if (d.templateId !== null) mix((d.id << 12) ^ d.templateId);
      }
    }
    let anyTemplateTrainOrder = false;
    for (let i = 0; i < this.training.length; i++) {
      if (this.training[i]!.divisionTemplateId != null) {
        anyTemplateTrainOrder = true;
        break;
      }
    }
    if (anyTemplateTrainOrder) {
      mix(0x53330003);
      for (let i = 0; i < this.training.length; i++) {
        const o = this.training[i]!;
        if (o.divisionTemplateId != null) {
          mix((o.id << 16) ^ (o.divisionTemplateId << 4) ^ (o.divisionSlots?.length ?? 0));
        }
      }
    }
    if (this.reorgDivisionIds.size > 0) {
      mix(0x53330004);
      for (const did of [...this.reorgDivisionIds].sort((a, b) => a - b)) {
        mix((did << 8) ^ this.getReorgPendingCount(did));
      }
    }
  }
}
