/**
 * Deterministic Low-Supply & Starvation Penalty Evaluation + Per-Tick Attrition (Carbon §4.10).
 * Pure TypeScript — zero DOM/PIXI references.
 */
import { clampInt, FIXED_SCALE } from '../core/FixedMath';
import { BRIGADE_TEMPLATES } from '../data/brigadeTemplates';
import type { BrigadeState } from './armyTypes';
import type { EquipmentType } from './industryTypes';
import {
  calcSupplyCap,
  getBrigadeSupplyWeightPermille,
  SUPPLY_DEFINES,
  type BrigadeSupplyEffect,
  type SupplyStatus,
} from './supplyTypes';

/** Count friendly brigades per (owner, provinceId) key for O(1) stacking lookups. */
export function countBrigadesByOwnerProv(brigades: readonly BrigadeState[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const b of brigades) {
    const k = `${b.owner}:${b.provinceId}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return counts;
}

/** Pure deterministic supply status & combat/march multipliers for a brigade at a province. */
export function evaluateSupplyEffect(
  supplyValue: number,
  brigadesInProv: number,
  zeroSupplyTicks: number,
  loadWeightPermille?: number,
): BrigadeSupplyEffect {
  const s = clampInt(Math.trunc(supplyValue), 0, SUPPLY_DEFINES.maxSupply);
  const cap = calcSupplyCap(s);
  const capWeight = cap * FIXED_SCALE;
  const n = Math.max(1, Math.trunc(brigadesInProv));
  const loadWeight =
    typeof loadWeightPermille === 'number' && loadWeightPermille > 0
      ? Math.trunc(loadWeightPermille)
      : n * FIXED_SCALE;
  const zTicks = Math.max(0, Math.trunc(zeroSupplyTicks));

  // Starving: S_p = 0 for >= 48 hours (8 six-hour ticks)
  if (s === 0 && zTicks >= SUPPLY_DEFINES.starvationDelayTicks) {
    return {
      supplyValue: 0,
      supplyCap: cap,
      brigadesInProv: n,
      loadWeightPermille: loadWeight,
      status: 'starving',
      zeroSupplyTicks: zTicks,
      combatMultPermille: SUPPLY_DEFINES.starvationCombatMultPermille, // -60%
      speedMultPermille: SUPPLY_DEFINES.starvationSpeedMultPermille,   // -50%
      canRecoverOrg: false,
      noteZh: '断粮 −60%',
    };
  }

  // Low Supply: WeightedLoad > Cap_p * 1000 or S_p < 30
  if (s < SUPPLY_DEFINES.lowSupplyThreshold || loadWeight > capWeight) {
    const sDeficit =
      s < SUPPLY_DEFINES.lowSupplyThreshold
        ? Math.floor(((SUPPLY_DEFINES.lowSupplyThreshold - s) * FIXED_SCALE) / SUPPLY_DEFINES.lowSupplyThreshold)
        : 0;
    const nDeficit =
      loadWeight > capWeight
        ? clampInt(Math.floor(((loadWeight - capWeight) * FIXED_SCALE) / Math.max(FIXED_SCALE, capWeight)), 0, FIXED_SCALE)
        : 0;
    const deficit = clampInt(Math.max(sDeficit, nDeficit), 1, FIXED_SCALE);
    const combatPenalty =
      SUPPLY_DEFINES.lowSupplyMinPenaltyPermille +
      Math.floor(
        ((SUPPLY_DEFINES.lowSupplyMaxPenaltyPermille - SUPPLY_DEFINES.lowSupplyMinPenaltyPermille) * deficit) /
          FIXED_SCALE,
      );
    const speedPenalty = clampInt(
      Math.floor((SUPPLY_DEFINES.lowSupplyMaxSpeedPenaltyPermille * deficit) / FIXED_SCALE),
      50,
      SUPPLY_DEFINES.lowSupplyMaxSpeedPenaltyPermille,
    );
    const pct = Math.round(combatPenalty / 10);
    const loadLabel = loadWeight % FIXED_SCALE === 0 ? `${loadWeight / FIXED_SCALE}` : (loadWeight / FIXED_SCALE).toFixed(1);
    const reason = loadWeight > capWeight && s >= SUPPLY_DEFINES.lowSupplyThreshold ? `超载 ${loadLabel}/${cap}` : `缺粮`;
    return {
      supplyValue: s,
      supplyCap: cap,
      brigadesInProv: n,
      loadWeightPermille: loadWeight,
      status: 'low',
      zeroSupplyTicks: zTicks,
      combatMultPermille: FIXED_SCALE - combatPenalty,
      speedMultPermille: FIXED_SCALE - speedPenalty,
      canRecoverOrg: false,
      noteZh: `S=${s} · ${reason} −${pct}%`,
    };
  }

  return {
    supplyValue: s,
    supplyCap: cap,
    brigadesInProv: n,
    loadWeightPermille: loadWeight,
    status: 'ok',
    zeroSupplyTicks: 0,
    combatMultPermille: FIXED_SCALE,
    speedMultPermille: FIXED_SCALE,
    canRecoverOrg: true,
    noteZh: `S=${s} 正常`,
  };
}

export interface AttritionHooks {
  getSupply: (provId: number) => number;
  /** Returns winter attrition multiplier in permille (1000 normal, 2000 severe winter, 1500 cold-resistant). */
  getAttritionMultPermille: (provId: number, ownerTag: string, template: BrigadeState['template']) => number;
  onEquipmentLost?: (tag: string, eqType: EquipmentType, units: number, eqGenMilli?: number) => void;
  /** Sandbox S4: enable per-brigade supply weights (default false on direct legacy calls unless passed). */
  useSupplyWeights?: boolean;
  /** Optional nation supply_consumption modifier in permille (e.g. -60 for motorized_1). */
  getSupplyConsumptionMod?: (tag: string) => number;
}

// Reusable workspace for zero-GC 6-hour supply stacking pass
const ownerCodeReusable = new Map<string, number>();
let reusableCodes = new Int32Array(256);
const reusableStackCounts = new Map<number, number>();
const reusableStackWeights = new Map<number, number>();

export interface FastStackCounter {
  getCount(owner: string, provId: number): number;
  getLoadWeightPermille(owner: string, provId: number): number;
}

/** Build zero-string-allocation owner×province stack counts & weighted loads for O(1) supply lookups in a tick. */
export function buildFastStackCounts(
  brigades: readonly BrigadeState[],
  useSupplyWeights = false,
  getSupplyConsumptionMod?: (tag: string) => number,
): FastStackCounter {
  const ownerCode = new Map<string, number>();
  const counts = new Map<number, number>();
  const weights = new Map<number, number>();
  let nextOc = 1;
  for (let i = 0; i < brigades.length; i++) {
    const b = brigades[i]!;
    let oc = ownerCode.get(b.owner);
    if (oc === undefined) {
      oc = nextOc++;
      ownerCode.set(b.owner, oc);
    }
    const key = (oc << 12) | (b.provinceId & 0xfff);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const w = useSupplyWeights
      ? getBrigadeSupplyWeightPermille(b.template, true, getSupplyConsumptionMod?.(b.owner) ?? 0)
      : FIXED_SCALE;
    weights.set(key, (weights.get(key) ?? 0) + w);
  }
  return {
    getCount(owner: string, provId: number): number {
      const oc = ownerCode.get(owner);
      if (oc === undefined) return 1;
      return counts.get((oc << 12) | (provId & 0xfff)) ?? 1;
    },
    getLoadWeightPermille(owner: string, provId: number): number {
      const oc = ownerCode.get(owner);
      if (oc === undefined) return FIXED_SCALE;
      return weights.get((oc << 12) | (provId & 0xfff)) ?? FIXED_SCALE;
    },
  };
}

/** Zero-GC daily supply preview refresh (bit-identical to evaluateSupplyEffect preview). */
export function refreshBrigadeSupplyPreviewFast(
  brigades: readonly BrigadeState[],
  getSupply: (provId: number) => number,
  useSupplyWeights = false,
  getSupplyConsumptionMod?: (tag: string) => number,
): void {
  const len = brigades.length;
  if (len === 0) return;
  if (reusableCodes.length < len) {
    let nextLen = reusableCodes.length;
    while (nextLen < len) nextLen *= 2;
    reusableCodes = new Int32Array(nextLen);
  }
  ownerCodeReusable.clear();
  reusableStackCounts.clear();
  reusableStackWeights.clear();
  let nextOwnerCode = 1;
  for (let i = 0; i < len; i++) {
    const b = brigades[i]!;
    let oc = ownerCodeReusable.get(b.owner);
    if (oc === undefined) {
      oc = nextOwnerCode++;
      ownerCodeReusable.set(b.owner, oc);
    }
    const key = (oc << 12) | (b.provinceId & 0xfff);
    reusableCodes[i] = key;
    reusableStackCounts.set(key, (reusableStackCounts.get(key) ?? 0) + 1);
    const w = useSupplyWeights
      ? getBrigadeSupplyWeightPermille(b.template, true, getSupplyConsumptionMod?.(b.owner) ?? 0)
      : FIXED_SCALE;
    reusableStackWeights.set(key, (reusableStackWeights.get(key) ?? 0) + w);
  }
  for (let i = 0; i < len; i++) {
    const b = brigades[i]!;
    const s = clampInt(Math.trunc(getSupply(b.provinceId)), 0, SUPPLY_DEFINES.maxSupply);
    const loadW = reusableStackWeights.get(reusableCodes[i]!) ?? FIXED_SCALE;
    if (s === 0 && b.zeroSupplyTicks >= SUPPLY_DEFINES.starvationDelayTicks) {
      b.supplyStatus = 'starving';
      b.supplyValue = 0;
    } else if (s < SUPPLY_DEFINES.lowSupplyThreshold || loadW > calcSupplyCap(s) * FIXED_SCALE) {
      b.supplyStatus = 'low';
      b.supplyValue = s;
    } else {
      b.supplyStatus = 'ok';
      b.supplyValue = s;
    }
  }
}

/**
 * Advance per-tick zero-supply counters, refresh brigade supply status fields, and apply
 * starvation attrition (S=0 for >=8 ticks: -4 Org & -1.5% equipment per tick, doubled in severe winter).
 */
export function stepBrigadeSupplyTick(
  brigades: readonly BrigadeState[],
  hooks: AttritionHooks,
): void {
  const len = brigades.length;
  if (len === 0) return;
  if (reusableCodes.length < len) {
    let nextLen = reusableCodes.length;
    while (nextLen < len) nextLen *= 2;
    reusableCodes = new Int32Array(nextLen);
  }
  ownerCodeReusable.clear();
  reusableStackCounts.clear();
  reusableStackWeights.clear();
  let nextOwnerCode = 1;
  const useWeights = Boolean(hooks.useSupplyWeights);

  for (let i = 0; i < len; i++) {
    const b = brigades[i]!;
    let oc = ownerCodeReusable.get(b.owner);
    if (oc === undefined) {
      oc = nextOwnerCode++;
      ownerCodeReusable.set(b.owner, oc);
    }
    const key = (oc << 12) | (b.provinceId & 0xfff);
    reusableCodes[i] = key;
    reusableStackCounts.set(key, (reusableStackCounts.get(key) ?? 0) + 1);
    const w = useWeights
      ? getBrigadeSupplyWeightPermille(b.template, true, hooks.getSupplyConsumptionMod?.(b.owner) ?? 0)
      : FIXED_SCALE;
    reusableStackWeights.set(key, (reusableStackWeights.get(key) ?? 0) + w);
  }

  for (let i = 0; i < len; i++) {
    const b = brigades[i]!;
    const s = hooks.getSupply(b.provinceId);
    if (s === 0) {
      b.zeroSupplyTicks = Math.min(999, b.zeroSupplyTicks + 1);
    } else {
      b.zeroSupplyTicks = 0;
    }

    const code = reusableCodes[i]!;
    const n = reusableStackCounts.get(code) ?? 1;
    const loadW = reusableStackWeights.get(code) ?? FIXED_SCALE;
    const clampedS = clampInt(Math.trunc(s), 0, SUPPLY_DEFINES.maxSupply);
    if (clampedS >= SUPPLY_DEFINES.lowSupplyThreshold && loadW <= calcSupplyCap(clampedS) * FIXED_SCALE) {
      b.supplyStatus = 'ok';
      b.supplyValue = clampedS;
      continue;
    }

    const eff = evaluateSupplyEffect(clampedS, n, b.zeroSupplyTicks, loadW);
    b.supplyStatus = eff.status;
    b.supplyValue = eff.supplyValue;

    if (eff.status === 'starving') {
      const tmpl = BRIGADE_TEMPLATES[b.template];
      const attrMult = hooks.getAttritionMultPermille(b.provinceId, b.owner, b.template);

      // -4 Org points/tick converted to permille of template maxOrg (scaled by winter attrition mult)
      const orgPtsMilli = Math.floor((SUPPLY_DEFINES.starvationOrgLossPoints * attrMult));
      const orgLossPermille = Math.max(1, Math.round(orgPtsMilli / Math.max(1, tmpl.maxOrg)));
      b.orgPermille = Math.max(0, b.orgPermille - orgLossPermille);

      // -1.5% equipment/strength per tick (15 permille, scaled by winter attrition mult -> 30 in severe winter)
      const strLossPermille = Math.max(
        1,
        Math.floor((SUPPLY_DEFINES.starvationEquipLossPermille * attrMult + 500) / FIXED_SCALE),
      );
      const prevStr = b.strengthPermille;
      b.strengthPermille = Math.max(50, b.strengthPermille - strLossPermille);
      const actualDrop = prevStr - b.strengthPermille;
      if (actualDrop > 0 && hooks.onEquipmentLost) {
        for (const req of tmpl.equipment) {
          const eqLost = Math.floor((req.amount * actualDrop) / FIXED_SCALE);
          if (eqLost > 0) hooks.onEquipmentLost(b.owner, req.type, eqLost, b.eqGenMilli?.[req.type] ?? 0);
        }
      }
    }
  }
}

export type { SupplyStatus };
