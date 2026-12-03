/**
 * Deterministic 6-hour brigade movement advancement, snapshot mapping, and FNV-1a hashing.
 * Pure TypeScript, zero DOM/PIXI.
 */
import { FIXED_SCALE } from '../core/FixedMath';
import { getSimProvince } from '../data/provinces1936';
import type { ArmySnap, ArmyState, BrigadeSnap, BrigadeState, TrainingOrderState } from './armyTypes';
import { cloneEqGenMilli, getBrigadeEffectiveSpeedTenth } from './equipmentRetrofit';
import { EQUIPMENT_LIST } from './industryTypes';
import type { DeterministicPathCache } from './pathCache';
import {
  calcEdgeMarchTicksFixed,
  calcEffectiveSpeedTenth,
  estimateRemainingTicks,
  findLandPath,
  findMultiLegLandPath,
  type PathResult,
} from './pathfinding';

export function applyResolvedPathToBrigade(
  b: BrigadeState,
  goalProvId: number,
  speedModPermille: number,
  manualOverride: boolean,
  res: PathResult | null,
  equipmentGenerationsEnabled = true,
): boolean {
  if (!res) return false;
  if (res.path.length === 0) {
    b.path = [];
    b.moveProgressFixed = 0;
    b.moveEdgeCostFixed = 0;
    b.moveTargetProvId = null;
    b.manualOverride = false;
    return true;
  }
  const speedTenth = getBrigadeEffectiveSpeedTenth(b, equipmentGenerationsEnabled);
  const from = getSimProvince(b.provinceId)!;
  const first = getSimProvince(res.path[0]!)!;
  b.path = res.path.slice();
  b.moveProgressFixed = 0;
  b.moveEdgeCostFixed = calcEdgeMarchTicksFixed(from, first, speedTenth, speedModPermille);
  b.moveTargetProvId = goalProvId;
  b.manualOverride = manualOverride;
  b.retreating = false;
  b.entrenchPermille = 0;
  return true;
}

export function assignBrigadePath(
  b: BrigadeState,
  goalProvId: number,
  speedModPermille: number,
  manualOverride: boolean,
  hostileTags?: ReadonlySet<string>,
  getController?: (provId: number) => string,
  accessTags?: ReadonlySet<string>,
  forbiddenProvIds?: ReadonlySet<number>,
  pathCache?: DeterministicPathCache,
  equipmentGenerationsEnabled = true,
): boolean {
  const speedTenth = getBrigadeEffectiveSpeedTenth(b, equipmentGenerationsEnabled);
  const opts = {
    startProvId: b.provinceId,
    goalProvId,
    ownerTag: b.owner,
    speedTenth,
    speedModPermille,
    hostileTags,
    accessTags,
    getController,
    forbiddenProvIds,
  };
  const res = pathCache ? pathCache.findLandPath(opts) : findLandPath(opts);
  return applyResolvedPathToBrigade(b, goalProvId, speedModPermille, manualOverride, res, equipmentGenerationsEnabled);
}

/**
 * Division-shared path assignment: brigades of the same division at the same start province
 * marching to the same goal with the same effective speed share a single A* query.
 */
export function assignBrigadesSharedPath(
  brigades: readonly BrigadeState[],
  goalProvId: number,
  getSpeedMod: (b: BrigadeState) => number,
  manualOverride: boolean,
  hostileTags?: ReadonlySet<string>,
  getController?: (provId: number) => string,
  accessTags?: ReadonlySet<string>,
  forbiddenProvIds?: ReadonlySet<number>,
  pathCache?: DeterministicPathCache,
  equipmentGenerationsEnabled = true,
): number {
  const localDivMemo = pathCache?.legacyBypass ? null : new Map<string, PathResult | null>();
  let moved = 0;
  for (const b of brigades) {
    const spd = getSpeedMod(b);
    const speedTenth = getBrigadeEffectiveSpeedTenth(b, equipmentGenerationsEnabled);
    const effSpd = calcEffectiveSpeedTenth(speedTenth, spd);
    const divKey =
      localDivMemo && b.divisionId !== null
        ? `${b.divisionId}|${b.provinceId}|${goalProvId}|${effSpd}`
        : null;
    let res: PathResult | null;
    if (divKey !== null && localDivMemo!.has(divKey)) {
      res = localDivMemo!.get(divKey) ?? null;
    } else {
      const opts = {
        startProvId: b.provinceId,
        goalProvId,
        ownerTag: b.owner,
        speedTenth,
        speedModPermille: spd,
        hostileTags,
        accessTags,
        getController,
        forbiddenProvIds,
      };
      res = pathCache ? pathCache.findLandPath(opts) : findLandPath(opts);
      if (divKey !== null) localDivMemo!.set(divKey, res);
    }
    if (applyResolvedPathToBrigade(b, goalProvId, spd, manualOverride, res, equipmentGenerationsEnabled)) {
      moved += 1;
    }
  }
  return moved;
}

export function assignBrigadeViaPath(
  b: BrigadeState,
  waypointProvIds: readonly number[],
  speedModPermille: number,
  manualOverride: boolean,
  hostileTags?: ReadonlySet<string>,
  getController?: (provId: number) => string,
  accessTags?: ReadonlySet<string>,
  forbiddenProvIds?: ReadonlySet<number>,
  pathCache?: DeterministicPathCache,
  equipmentGenerationsEnabled = true,
): boolean {
  const speedTenth = getBrigadeEffectiveSpeedTenth(b, equipmentGenerationsEnabled);
  const opts = {
    startProvId: b.provinceId,
    waypointProvIds,
    ownerTag: b.owner,
    speedTenth,
    speedModPermille,
    hostileTags,
    accessTags,
    getController,
    forbiddenProvIds,
  };
  const res = pathCache ? pathCache.findMultiLegLandPath(opts) : findMultiLegLandPath(opts);
  if (!res) return false;
  if (res.path.length === 0) {
    b.path = [];
    b.moveProgressFixed = 0;
    b.moveEdgeCostFixed = 0;
    b.moveTargetProvId = null;
    b.manualOverride = false;
    return true;
  }
  const from = getSimProvince(b.provinceId)!;
  const first = getSimProvince(res.path[0]!)!;
  b.path = res.path;
  b.moveProgressFixed = 0;
  b.moveEdgeCostFixed = calcEdgeMarchTicksFixed(from, first, speedTenth, speedModPermille);
  b.moveTargetProvId = res.path[res.path.length - 1]!;
  b.manualOverride = manualOverride;
  b.retreating = false;
  b.entrenchPermille = 0;
  return true;
}

export type StepEnterDecision = 'allow' | 'combat' | 'block';

/** Advance all marching brigades by 1 six-hour tick. Auto-clears manualOverride on arrival. */
export function stepBrigadesMovementTick(
  brigades: readonly BrigadeState[],
  getSpeedMod: (tag: string, armyId: number | null) => number,
  onBeforeEnterProvince?: (b: BrigadeState, nextProvId: number) => StepEnterDecision,
  onEnteredProvince?: (b: BrigadeState, provId: number) => void,
  getMarchMultPermille?: (b: BrigadeState, toProvId: number) => number,
  equipmentGenerationsEnabled = true,
): void {
  for (const b of brigades) {
    if (b.inCombatBattleId !== null) continue;
    if (b.path.length === 0) continue;
    const nextProv = b.path[0]!;
    if (onBeforeEnterProvince) {
      const dec = onBeforeEnterProvince(b, nextProv);
      if (dec === 'combat') continue;
      if (dec === 'block') {
        b.path = [];
        b.moveProgressFixed = 0;
        b.moveEdgeCostFixed = 0;
        b.moveTargetProvId = null;
        b.manualOverride = false;
        b.retreating = false;
        continue;
      }
    }
    const speedMod = getSpeedMod(b.owner, b.armyId);
    const speedTenth = getBrigadeEffectiveSpeedTenth(b, equipmentGenerationsEnabled);
    if (b.moveEdgeCostFixed <= 0) {
      const cur = getSimProvince(b.provinceId);
      const nxt = getSimProvince(b.path[0]!);
      if (!cur || !nxt) {
        b.path = [];
        b.moveTargetProvId = null;
        b.manualOverride = false;
        b.retreating = false;
        continue;
      }
      b.moveEdgeCostFixed = calcEdgeMarchTicksFixed(cur, nxt, speedTenth, speedMod);
    }

    b.entrenchPermille = 0;
    const stepGain = getMarchMultPermille ? Math.max(200, Math.min(1500, getMarchMultPermille(b, nextProv))) : FIXED_SCALE;
    b.moveProgressFixed += stepGain;
    while (b.path.length > 0 && b.moveProgressFixed >= b.moveEdgeCostFixed) {
      const candidate = b.path[0]!;
      if (onBeforeEnterProvince) {
        const dec = onBeforeEnterProvince(b, candidate);
        if (dec === 'combat') {
          b.moveProgressFixed = Math.min(b.moveProgressFixed, Math.max(0, b.moveEdgeCostFixed - 1));
          break;
        }
        if (dec === 'block') {
          b.path = [];
          b.moveProgressFixed = 0;
          b.moveEdgeCostFixed = 0;
          b.moveTargetProvId = null;
          b.manualOverride = false;
          b.retreating = false;
          break;
        }
      }
      const overflow = b.moveProgressFixed - b.moveEdgeCostFixed;
      const arrivedId = b.path.shift()!;
      b.provinceId = arrivedId;
      b.moveProgressFixed = overflow;
      onEnteredProvince?.(b, arrivedId);

      if (b.path.length === 0) {
        b.moveProgressFixed = 0;
        b.moveEdgeCostFixed = 0;
        b.moveTargetProvId = null;
        b.manualOverride = false;
        b.retreating = false;
        break;
      }
      const nextFrom = getSimProvince(b.provinceId);
      const nextTo = getSimProvince(b.path[0]!);
      if (!nextFrom || !nextTo) {
        b.path = [];
        b.moveProgressFixed = 0;
        b.moveEdgeCostFixed = 0;
        b.moveTargetProvId = null;
        b.manualOverride = false;
        b.retreating = false;
        break;
      }
      b.moveEdgeCostFixed = calcEdgeMarchTicksFixed(nextFrom, nextTo, speedTenth, speedMod);
    }
  }
}

export function toBrigadeSnap(
  b: BrigadeState,
  speedModPermille: number,
  displayLabelZh?: string,
  equipmentGenerationsEnabled = true,
): BrigadeSnap {
  const movingToProvId = b.path.length > 0 ? b.path[0]! : null;
  const moveProgressPermille =
    movingToProvId !== null && b.moveEdgeCostFixed > 0
      ? Math.min(FIXED_SCALE, Math.floor((b.moveProgressFixed * FIXED_SCALE) / b.moveEdgeCostFixed))
      : 0;
  const etaTicks = estimateRemainingTicks(
    b.provinceId,
    b.path,
    b.moveProgressFixed,
    b.moveEdgeCostFixed,
    getBrigadeEffectiveSpeedTenth(b, equipmentGenerationsEnabled),
    speedModPermille,
  );
  const eqGenCopy = cloneEqGenMilli(b.eqGenMilli);
  return {
    id: b.id,
    owner: b.owner,
    template: b.template,
    nameZh: b.nameZh,
    provinceId: b.provinceId,
    divisionId: b.divisionId,
    armyId: b.armyId,
    orgPermille: b.orgPermille,
    strengthPermille: b.strengthPermille,
    movingToProvId,
    moveTargetProvId: b.moveTargetProvId,
    moveProgressPermille,
    etaTicks,
    manualOverride: b.manualOverride,
    entrenchPermille: b.entrenchPermille,
    planPermille: b.planPermille,
    inCombatBattleId: b.inCombatBattleId,
    retreating: b.retreating,
    zeroSupplyTicks: b.zeroSupplyTicks,
    supplyStatus: b.supplyStatus,
    supplyValue: b.supplyValue,
    encircled: b.encircled,
    encircledDays: b.encircledDays,
    ...(displayLabelZh ? { displayLabelZh } : {}),
    ...(eqGenCopy ? { eqGenMilli: eqGenCopy } : {}),
  };
}

export function toArmySnap(a: ArmyState): ArmySnap {
  return {
    id: a.id,
    owner: a.owner,
    nameZh: a.nameZh,
    color: a.color,
    commanderId: a.commanderId,
    armyGroupId: a.armyGroupId,
    divisionIds: a.divisionIds.slice(),
    brigadeIds: a.brigadeIds.slice(),
    frontline: a.frontline
      ? {
          targetTag: a.frontline.targetTag,
          friendlyProvIds: a.frontline.friendlyProvIds.slice(),
          borderPairs: a.frontline.borderPairs.map((p) => ({ ...p })),
        }
      : null,
    arrow: a.arrow
      ? { ...a.arrow, waypointProvIds: a.arrow.waypointProvIds.slice() }
      : null,
    posture: a.posture,
    motorizedSupply: a.motorizedSupply,
  };
}

export function mixArmyStateHash(
  mix: (v: number) => void,
  brigades: readonly BrigadeState[],
  armies: readonly ArmyState[],
  training: readonly TrainingOrderState[],
  includeEqGen = false,
): void {
  mix(brigades.length);
  for (const b of brigades) {
    mix(b.id + (b.provinceId << 10) + ((b.armyId ?? 0) << 21));
    mix(b.orgPermille + (b.strengthPermille << 10) + (b.manualOverride ? 1 << 24 : 0));
    mix(b.moveProgressFixed ^ (b.path.length << 16) ^ (b.moveTargetProvId ?? 0));
    mix(b.entrenchPermille + (b.planPermille << 10) + ((b.inCombatBattleId ?? 0) << 20) + (b.retreating ? 1 << 30 : 0));
    mix(b.zeroSupplyTicks + (b.supplyValue << 10) + (b.encircled ? 1 << 20 : 0) + (b.encircledDays << 21));
    if (includeEqGen && b.eqGenMilli) {
      let acc = 0;
      for (let i = 0; i < EQUIPMENT_LIST.length; i++) {
        const gm = b.eqGenMilli[EQUIPMENT_LIST[i]!] ?? 0;
        if (gm !== 0) acc = (Math.imul(acc, 31) + ((i + 1) << 16) + gm) | 0;
      }
      mix(acc);
    }
  }
  mix(armies.length);
  for (const a of armies) {
    mix(
      a.id +
        (a.brigadeIds.length << 12) +
        (a.commanderId ? a.commanderId.length << 20 : 0) +
        (a.motorizedSupply ? 1 << 28 : 0) +
        (a.posture === 'advance' ? 1 << 29 : 0),
    );
    mix((a.frontline?.friendlyProvIds.length ?? 0) + ((a.arrow?.targetProvId ?? 0) << 8));
  }
  mix(training.length);
  for (const t of training) {
    mix(t.id + (t.deployProvId << 10));
    mix(t.progressDaysFixed ^ t.targetDaysFixed ^ t.equipmentRatioPermille);
  }
}
