/**
 * Sandbox Batch S4: Deterministic Per-Generation Stockpile Bucket Operations.
 * All arithmetic is integer fixed-point (x1000); invariant sum(stockByGen) === stockpileFixed.
 */
import { clampInt, FIXED_SCALE } from '../core/FixedMath';
import { getEquipmentGenList } from '../data/equipmentGenerations';
import type { EquipmentType } from './industryTypes';

export interface GenConsumeResult {
  taken: number;
  /** Weighted average generation index in milli (genIndex * 1000), 0 when taken === 0. */
  avgGenMilli: number;
  /** Whole or effective units drawn per generation index. */
  byGen: number[];
}

export function createStockByGen(eqType: EquipmentType, gen0Fixed: number): number[] {
  const len = getEquipmentGenList(eqType).length;
  const arr = new Array<number>(len).fill(0);
  arr[0] = Math.max(0, Math.trunc(gen0Fixed));
  return arr;
}

export function sumStockByGen(stockByGen: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < stockByGen.length; i++) s += stockByGen[i]!;
  return s;
}

export function addStockAtGen(stockByGen: number[], genIndex: number, deltaFixed: number): number {
  const g = clampInt(Math.trunc(genIndex), 0, stockByGen.length - 1);
  stockByGen[g] = Math.max(0, stockByGen[g]! + Math.trunc(deltaFixed));
  return sumStockByGen(stockByGen);
}

/**
 * Consume up to `reqUnits` whole pieces starting from the highest generation down to `minGenInclusive`.
 * Maintains exact fixed-point conservation across buckets.
 */
export function consumeNewestFromBuckets(
  stockByGen: number[],
  reqUnits: number,
  minGenInclusive = 0,
): GenConsumeResult {
  const len = stockByGen.length;
  const byGen = new Array<number>(len).fill(0);
  const req = Math.max(0, Math.trunc(reqUnits));
  const minG = clampInt(Math.trunc(minGenInclusive), 0, len - 1);
  if (req <= 0) return { taken: 0, avgGenMilli: 0, byGen };

  let availFixed = 0;
  for (let g = minG; g < len; g++) availFixed += stockByGen[g]!;
  const maxTake = Math.min(req, Math.floor(availFixed / FIXED_SCALE));
  if (maxTake <= 0) return { taken: 0, avgGenMilli: 0, byGen };

  let remUnits = maxTake;
  let weightedGenFixed = 0;

  // Pass 1: take whole units from newest generation down
  for (let g = len - 1; g >= minG && remUnits > 0; g--) {
    const whole = Math.floor(stockByGen[g]! / FIXED_SCALE);
    if (whole <= 0) continue;
    const take = Math.min(whole, remUnits);
    stockByGen[g] = stockByGen[g]! - take * FIXED_SCALE;
    byGen[g] = byGen[g]! + take;
    weightedGenFixed += g * take * FIXED_SCALE;
    remUnits -= take;
  }

  // Pass 2: if fractional remainders across >=2 buckets sum to >=1 whole unit, drain newest down
  if (remUnits > 0) {
    let remFixed = remUnits * FIXED_SCALE;
    for (let g = len - 1; g >= minG && remFixed > 0; g--) {
      const avail = stockByGen[g]!;
      if (avail <= 0) continue;
      const takeFixed = Math.min(avail, remFixed);
      stockByGen[g] = avail - takeFixed;
      weightedGenFixed += g * takeFixed;
      remFixed -= takeFixed;
    }
    // Attribute combined fractional whole units to highest contributing bucket for refund bookkeeping
    byGen[minG] = byGen[minG]! + remUnits;
  }

  const avgGenMilli = Math.floor((weightedGenFixed + (maxTake >> 1)) / maxTake);
  return { taken: maxTake, avgGenMilli, byGen };
}

/**
 * Consume up to `reqUnits` whole pieces strictly newer than `currentGenMilli` (i.e. genIndex * 1000 > currentGenMilli).
 * Only takes whole units from eligible newer buckets so old buckets remain untouched.
 */
export function consumeStrictlyNewerWhole(
  stockByGen: number[],
  reqUnits: number,
  currentGenMilli: number,
): GenConsumeResult {
  const len = stockByGen.length;
  const byGen = new Array<number>(len).fill(0);
  const req = Math.max(0, Math.trunc(reqUnits));
  if (req <= 0) return { taken: 0, avgGenMilli: 0, byGen };

  const minGen = Math.floor(Math.max(0, Math.trunc(currentGenMilli)) / FIXED_SCALE) + 1;
  if (minGen >= len) return { taken: 0, avgGenMilli: 0, byGen };

  let rem = req;
  let taken = 0;
  let weightedGenSum = 0;
  for (let g = len - 1; g >= minGen && rem > 0; g--) {
    const whole = Math.floor(stockByGen[g]! / FIXED_SCALE);
    if (whole <= 0) continue;
    const take = Math.min(whole, rem);
    stockByGen[g] = stockByGen[g]! - take * FIXED_SCALE;
    byGen[g] = take;
    taken += take;
    weightedGenSum += g * take;
    rem -= take;
  }
  const avgGenMilli = taken > 0 ? Math.floor((weightedGenSum * FIXED_SCALE + (taken >> 1)) / taken) : 0;
  return { taken, avgGenMilli, byGen };
}

/** Highest generation index currently having >= 1 whole unit in stockpile (or 0 if empty). */
export function getHighestStockedGen(stockByGen: readonly number[]): number {
  for (let g = stockByGen.length - 1; g >= 0; g--) {
    if (stockByGen[g]! >= FIXED_SCALE) return g;
  }
  return 0;
}
