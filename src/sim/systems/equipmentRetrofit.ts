/**
 * Sandbox Batch S4: Brigade Equipment Generation Initialization, Weighted Blending,
 * Daily Limited Retrofitting (换装), and Speed Multiplier Helper.
 * Pure deterministic fixed-point integer math — zero DOM/PIXI dependencies.
 */
import { clampInt, FIXED_SCALE } from '../core/FixedMath';
import { BRIGADE_TEMPLATES, type BrigadeType } from '../data/brigadeTemplates';
import { computeBrigadeEquipmentMultipliers, getMaxGenIndex } from '../data/equipmentGenerations';
import type { BrigadeState } from './armyTypes';
import type { GenConsumeResult } from './industryGenHelper';
import type { EquipmentType } from './industryTypes';

/** Maximum daily retrofit share per brigade per equipment type (5% of full template requirement, min 1 unit). */
export const DAILY_RETROFIT_CAP_PERMILLE = 50;

export function initBrigadeEqGenMilli(
  template: BrigadeType,
  initial?: Readonly<Partial<Record<EquipmentType, number>>>,
): Partial<Record<EquipmentType, number>> {
  const out: Partial<Record<EquipmentType, number>> = {};
  const spec = BRIGADE_TEMPLATES[template];
  for (let i = 0; i < spec.equipment.length; i++) {
    const eqType = spec.equipment[i]!.type;
    const maxMilli = getMaxGenIndex(eqType) * FIXED_SCALE;
    const raw = initial?.[eqType] ?? 0;
    out[eqType] = clampInt(Math.trunc(raw), 0, maxMilli);
  }
  return out;
}

export function cloneEqGenMilli(
  src?: Readonly<Partial<Record<EquipmentType, number>>>,
): Partial<Record<EquipmentType, number>> | undefined {
  if (!src) return undefined;
  return { ...src };
}

/** Deterministic integer weighted average when blending existing equipment with newly drawn reinforcement pieces. */
export function blendEquipGenMilli(
  heldBefore: number,
  oldGenMilli: number,
  addedUnits: number,
  addedGenMilli: number,
): number {
  const prev = Math.max(0, Math.trunc(heldBefore));
  const add = Math.max(0, Math.trunc(addedUnits));
  const total = prev + add;
  if (total <= 0) return Math.max(0, Math.trunc(oldGenMilli));
  const num = prev * Math.max(0, Math.trunc(oldGenMilli)) + add * Math.max(0, Math.trunc(addedGenMilli));
  return Math.floor((num + (total >> 1)) / total);
}

/** Effective brigade speed in tenths of km/h (identity when equipmentGenerations is disabled or gen0). */
export function getBrigadeEffectiveSpeedTenth(
  b: Pick<BrigadeState, 'template' | 'eqGenMilli'>,
  equipmentGenerationsEnabled = true,
): number {
  const base = BRIGADE_TEMPLATES[b.template].speedTenth;
  if (!equipmentGenerationsEnabled || !b.eqGenMilli) return base;
  const mult = computeBrigadeEquipmentMultipliers(b.template, b.eqGenMilli).speedMult;
  return mult === FIXED_SCALE ? base : Math.max(10, Math.floor((base * mult + (FIXED_SCALE >> 1)) / FIXED_SCALE));
}

export interface RetrofitHooks {
  consumeStrictlyNewer: (tag: string, eqType: EquipmentType, maxUnits: number, currentGenMilli: number) => GenConsumeResult;
  refundAtGen: (tag: string, eqType: EquipmentType, units: number, genIndex: number) => void;
}

export function isBrigadeEligibleForRetrofit(b: BrigadeState): boolean {
  if (b.inCombatBattleId !== null || b.retreating || b.encircled) return false;
  if (b.supplyStatus !== 'ok' || b.supplyValue <= 0) return false;
  return true;
}

/**
 * Daily brigade equipment retrofitting: swaps up to 5% of required equipment per day with strictly newer
 * stockpile pieces, returning the replaced old pieces to their old-generation stockpile bucket.
 */
export function stepBrigadeRetrofitDaily(
  brigades: readonly BrigadeState[],
  hooks: RetrofitHooks,
): number {
  let retrofittedBrigades = 0;

  for (let i = 0; i < brigades.length; i++) {
    const b = brigades[i]!;
    if (!isBrigadeEligibleForRetrofit(b)) continue;
    const spec = BRIGADE_TEMPLATES[b.template];
    if (!b.eqGenMilli) b.eqGenMilli = initBrigadeEqGenMilli(b.template);

    let upgradedThisBrig = false;
    for (let j = 0; j < spec.equipment.length; j++) {
      const req = spec.equipment[j]!;
      const maxMilli = getMaxGenIndex(req.type) * FIXED_SCALE;
      const curMilli = clampInt(Math.trunc(b.eqGenMilli[req.type] ?? 0), 0, maxMilli);
      if (curMilli >= maxMilli) continue;

      const held = Math.max(1, Math.floor((req.amount * Math.max(100, b.strengthPermille)) / FIXED_SCALE));
      const dailyCap = Math.min(held, Math.max(1, Math.floor((req.amount * DAILY_RETROFIT_CAP_PERMILLE) / FIXED_SCALE)));
      const oldGenBucket = Math.floor(curMilli / FIXED_SCALE);
      const nextTierMilli = (oldGenBucket + 1) * FIXED_SCALE;
      const remInOldTier = Math.max(1, Math.ceil((held * (nextTierMilli - curMilli)) / FIXED_SCALE));
      const wantSwap = Math.min(dailyCap, remInOldTier);

      const res = hooks.consumeStrictlyNewer(b.owner, req.type, wantSwap, curMilli);
      if (res.taken <= 0) continue;

      hooks.refundAtGen(b.owner, req.type, res.taken, oldGenBucket);
      const genStep = Math.max(0, res.avgGenMilli - oldGenBucket * FIXED_SCALE);
      const deltaMilli = Math.floor((res.taken * genStep + (held >> 1)) / held);
      const nextMilli = Math.min(res.avgGenMilli, curMilli + Math.max(1, deltaMilli));
      b.eqGenMilli[req.type] = clampInt(nextMilli, 0, maxMilli);
      upgradedThisBrig = true;
    }
    if (upgradedThisBrig) retrofittedBrigades += 1;
  }

  return retrofittedBrigades;
}
