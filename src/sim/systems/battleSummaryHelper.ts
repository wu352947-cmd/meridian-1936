/**
 * Pure deterministic read-only Battle Result Summary & Top-3 Decisive Factor extractor (Combat Batch A §4).
 * Zero DOM/PIXI dependencies; never modifies combat math or resolution order.
 */
import { getCombatSlotsForBattle, type LandTerrainType } from '../data/brigadeTemplates';
import type { BattleResultSummary, BattleSummaryFactor, ProvinceBattleSnap } from './combatTypes';

export interface PincerWidthBonus {
  attackDirections: number;
  extraFrontline: number;
  extraSupport: number;
  extraTotal: number;
  badgeTextZh: string;
}

/** Compute exact flanking slot widening consistent with `getCombatSlotsForBattle` / `combatMath`. */
export function computePincerWidthBonus(terrain: LandTerrainType, attackDirections: number): PincerWidthBonus {
  const dirs = Math.max(1, Math.trunc(attackDirections));
  const base = getCombatSlotsForBattle(terrain, 1);
  const actual = getCombatSlotsForBattle(terrain, dirs);
  const extraFrontline = actual.frontline - base.frontline;
  const extraSupport = actual.support - base.support;
  const extraTotal = extraFrontline + extraSupport;
  return {
    attackDirections: dirs,
    extraFrontline,
    extraSupport,
    extraTotal,
    badgeTextZh: dirs >= 2 ? `${dirs}向夹击 · 宽度 +${extraFrontline}/+${extraSupport}` : '',
  };
}

function avg(nums: readonly number[]): number {
  if (nums.length === 0) return 0;
  let s = 0;
  for (const n of nums) s += n;
  return Math.round(s / nums.length);
}

/**
 * Extract the top 3 decisive combat factors by |deltaPermille| descending from a finished battle snapshot.
 * `perspectiveTag` determines green (favorable) vs red (unfavorable); defaults to attackerTag.
 */
export function extractTopBattleFactors(
  snap: ProvinceBattleSnap | null,
  perspectiveTag?: string,
): BattleSummaryFactor[] {
  if (!snap) return [];
  const isAtkView = !perspectiveTag || perspectiveTag === snap.attackerTag;
  const atkUnits = [...snap.attackerFront, ...snap.attackerSupport];
  const defUnits = [...snap.defenderFront, ...snap.defenderSupport];

  // Aggregate enabled multiplier factors on attacker units (deviation from 1000)
  const atkBuckets = new Map<string, { labelZh: string; vals: number[] }>();
  for (const u of atkUnits) {
    for (const f of u.breakdown.factors) {
      if (!f.enabled || f.multPermille === 1000) continue;
      const b = atkBuckets.get(f.key) ?? { labelZh: f.labelZh, vals: [] };
      b.vals.push(f.multPermille - 1000);
      atkBuckets.set(f.key, b);
    }
  }

  // Also include defender's entrenchment / terrain advantage / supply deficit as opposite-signed deltas
  const defEntVals: number[] = [];
  const defSupVals: number[] = [];
  for (const u of defUnits) {
    for (const f of u.breakdown.factors) {
      if (!f.enabled || f.multPermille === 1000) continue;
      if (f.key === 'entrench' && f.multPermille > 1000) defEntVals.push(f.multPermille - 1000);
      if (f.key === 'supply' && f.multPermille < 1000) defSupVals.push(1000 - f.multPermille);
    }
  }

  const candidates: BattleSummaryFactor[] = [];
  for (const [key, b] of atkBuckets.entries()) {
    const rawDelta = avg(b.vals); // >0 helps attacker, <0 hurts attacker
    if (rawDelta === 0) continue;
    const signed = isAtkView ? rawDelta : -rawDelta;
    candidates.push({
      key,
      labelZh: b.labelZh,
      deltaPermille: signed,
      favorable: signed > 0,
    });
  }

  if (defEntVals.length > 0) {
    const d = avg(defEntVals);
    const signed = isAtkView ? -d : d;
    candidates.push({
      key: 'def_entrench',
      labelZh: isAtkView ? '敌军堑壕' : '我军堑壕',
      deltaPermille: signed,
      favorable: signed > 0,
    });
  }

  if (defSupVals.length > 0) {
    const d = avg(defSupVals);
    const signed = isAtkView ? d : -d;
    candidates.push({
      key: 'def_supply',
      labelZh: isAtkView ? '敌军补给不足' : '我军补给不足',
      deltaPermille: signed,
      favorable: signed > 0,
    });
  }

  if (atkUnits.some((u) => u.breakdown.armorAdvantage)) {
    const signed = isAtkView ? 350 : -350;
    candidates.push({
      key: 'armor_adv',
      labelZh: isAtkView ? '装甲压制' : '敌方装甲压制',
      deltaPermille: signed,
      favorable: signed > 0,
    });
  } else if (defUnits.some((u) => u.breakdown.armorAdvantage)) {
    const signed = isAtkView ? -350 : 350;
    candidates.push({
      key: 'armor_adv_def',
      labelZh: isAtkView ? '敌方装甲阻击' : '装甲防御优势',
      deltaPermille: signed,
      favorable: signed > 0,
    });
  }

  if (snap.attackDirections >= 2) {
    const flankDelta = Math.min(2, snap.attackDirections - 1) * 200;
    const signed = isAtkView ? flankDelta : -flankDelta;
    candidates.push({
      key: 'flank_pincer',
      labelZh: `${snap.attackDirections}向夹击`,
      deltaPermille: signed,
      favorable: signed > 0,
    });
  }

  // Sort strictly by absolute multiplier magnitude descending, deterministic key tie-break
  candidates.sort((a, b) => Math.abs(b.deltaPermille) - Math.abs(a.deltaPermille) || a.key.localeCompare(b.key));
  return candidates.slice(0, 3);
}

export function buildWipeoutReasons(
  snap: ProvinceBattleSnap | null,
  defHadZeroSupply: boolean,
  encircledDays = 0,
): string[] {
  const reasons: string[] = [];
  if (encircledDays > 0) reasons.push(`合围 ${encircledDays} 天`);
  if (snap && snap.attackDirections >= 2) reasons.push(`${snap.attackDirections}向夹击`);
  if (defHadZeroSupply) reasons.push('断补给');
  reasons.push('无路可退');
  return reasons;
}

/** Re-orient a stored attacker-perspective BattleResultSummary for a given playerTag (pure UI view helper). */
export function getFactorsForPerspective(summary: BattleResultSummary, playerTag: string): BattleSummaryFactor[] {
  if (summary.finalBattleSnap) {
    return extractTopBattleFactors(summary.finalBattleSnap, playerTag);
  }
  const flip = playerTag === summary.defenderTag;
  return summary.topFactors.map((f) => ({
    ...f,
    deltaPermille: flip ? -f.deltaPermille : f.deltaPermille,
    favorable: flip ? !f.favorable : f.favorable,
  }));
}
