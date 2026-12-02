/**
 * Pure read-only Attack Odds Appraisal helper (Combat Batch A §3).
 * Calls existing combatMath pure functions read-only without mutating any simulation state.
 * Never exposes fake win-rate percentages or casualty estimates — only qualitative bands & key factors.
 */
import { tickToDate } from '../sim/core/ClockCalendar';
import { FIXED_SCALE } from '../sim/core/FixedMath';
import { BRIGADE_TEMPLATES, getCombatSlotsForBattle } from '../sim/data/brigadeTemplates';
import { COMBAT_DEFINES, getProvinceFortLevel, RIVER_ZH, TERRAIN_ZH } from '../sim/data/combatDefines';
import { getSimProvince } from '../sim/data/provinces1936';
import { getRiverCrossing, worstRiverCrossing } from '../sim/data/riverCrossings1936';
import type { ArmySnap, BrigadeSnap } from '../sim/systems/armyTypes';
import {
  computeAdvantageScore,
  computeUnitCombatBreakdown,
  partitionCombatSlots,
} from '../sim/systems/combatMath';
import {
  BREAKOUT_ATTACK_BONUS_PERMILLE,
  BREAKOUT_FAIL_EXTRA_LOSS_PERMILLE,
} from '../sim/systems/encirclementDefines';
import { createEmptyModifiers } from '../sim/systems/modifierTypes';
import { getWeatherCombatEffect } from '../sim/systems/weatherSystem';
import type { OrderAccessContext } from './combatOrderHelper';

export type OddsBandId = 'decisive_adv' | 'advantage' | 'even' | 'disadvantage' | 'decisive_disadv';

export interface OddsBandDef {
  id: OddsBandId;
  minScore: number;
  labelZh: string;
  tone: 'good' | 'mid' | 'bad';
}

/** Stable qualitative band thresholds over `computeAdvantageScore` in [-99, +99]. */
export const ODDS_BANDS: readonly OddsBandDef[] = [
  { id: 'decisive_adv', minScore: 35, labelZh: '大优', tone: 'good' },
  { id: 'advantage', minScore: 12, labelZh: '优势', tone: 'good' },
  { id: 'even', minScore: -11, labelZh: '均势', tone: 'mid' },
  { id: 'disadvantage', minScore: -34, labelZh: '劣势', tone: 'bad' },
  { id: 'decisive_disadv', minScore: -100, labelZh: '大劣', tone: 'bad' },
] as const;

export function mapScoreToOddsBand(score: number): OddsBandDef {
  for (const band of ODDS_BANDS) {
    if (score >= band.minScore) return band;
  }
  return ODDS_BANDS[ODDS_BANDS.length - 1]!;
}

export interface OddsFactorItem {
  labelZh: string;
  tone: 'good' | 'bad' | 'neutral';
  weight: number;
}

export interface AttackOddsEstimate {
  targetProvId: number;
  targetNameZh: string;
  defenderTag: string;
  band: OddsBandDef;
  score: number;
  attackerCount: number;
  defenderCount: number;
  attackDirections: number;
  etaDays: number;
  isBreakout?: boolean;
  factors: OddsFactorItem[];
}

export interface EvaluateAttackOddsInput {
  selectedBrigades: readonly BrigadeSnap[];
  allBrigades: readonly BrigadeSnap[];
  armies: readonly ArmySnap[];
  targetProvId: number;
  playerTag: string;
  ctx: OrderAccessContext;
  simTick: number;
  etaDays: number;
  /** Optional first-hop entry province when marching remotely into target. */
  approachProvId?: number;
  /** True when evaluating an encircled Breakout assault (+25% attack). */
  isBreakout?: boolean;
}

function approxSupplyMult(b: BrigadeSnap): number {
  if (b.supplyStatus === 'starving') return 650;
  if (b.supplyStatus === 'low') return 850;
  return FIXED_SCALE;
}

export function evaluateAttackOdds(inp: EvaluateAttackOddsInput): AttackOddsEstimate | null {
  const target = getSimProvince(inp.targetProvId);
  if (!target) return null;
  const defTag = inp.ctx.getController(inp.targetProvId);
  if (!inp.ctx.hostileTags.has(defTag)) return null;

  const attackers = inp.selectedBrigades.filter((b) => b.owner === inp.playerTag && !b.retreating && b.orgPermille > 0);
  if (attackers.length === 0) return null;

  const defenders = inp.allBrigades.filter(
    (b) => b.provinceId === inp.targetProvId && inp.ctx.hostileTags.has(b.owner) && !b.retreating && b.orgPermille > 0,
  );

  // Count distinct adjacent attacking origin provinces
  const adjOrigins = new Set<number>();
  for (const a of attackers) {
    if (target.neighbors.includes(a.provinceId)) adjOrigins.add(a.provinceId);
  }
  if (adjOrigins.size === 0 && inp.approachProvId !== undefined && target.neighbors.includes(inp.approachProvId)) {
    adjOrigins.add(inp.approachProvId);
  }
  const attackDirections = Math.max(1, adjOrigins.size);

  if (defenders.length === 0) {
    const band = mapScoreToOddsBand(80);
    return {
      targetProvId: target.id,
      targetNameZh: target.nameZh,
      defenderTag: defTag,
      band,
      score: 80,
      attackerCount: attackers.length,
      defenderCount: 0,
      attackDirections,
      etaDays: inp.etaDays,
      isBreakout: Boolean(inp.isBreakout),
      factors: ([
        ...(inp.isBreakout
          ? [{ labelZh: `突围 +${Math.round(BREAKOUT_ATTACK_BONUS_PERMILLE / 10)}%（占领即打通退路）`, tone: 'good' as const, weight: 120 }]
          : []),
        { labelZh: '无敌军守备，可直接推进', tone: 'good' as const, weight: 100 },
        { labelZh: `地形：${TERRAIN_ZH[target.terrain]}`, tone: 'neutral' as const, weight: 10 },
      ] as OddsFactorItem[]).slice(0, 3),
    };
  }

  const slotCap = getCombatSlotsForBattle(target.terrain, attackDirections);
  const baseCap = getCombatSlotsForBattle(target.terrain, 1);
  const brigMap = new Map<number, BrigadeSnap>();
  for (const b of attackers) brigMap.set(b.id, b);
  for (const b of defenders) brigMap.set(b.id, b);

  const atkSlots = partitionCombatSlots(
    attackers.map((b) => b.id),
    (id) => BRIGADE_TEMPLATES[brigMap.get(id)!.template].role,
    slotCap.frontline,
    slotCap.support,
  );
  const defSlots = partitionCombatSlots(
    defenders.map((b) => b.id),
    (id) => BRIGADE_TEMPLATES[brigMap.get(id)!.template].role,
    slotCap.frontline,
    slotCap.support,
  );

  const atkActive = [...atkSlots.frontline, ...atkSlots.support];
  const defActive = [...defSlots.frontline, ...defSlots.support];
  const zeroMods = createEmptyModifiers();
  const armyById = new Map(inp.armies.map((a) => [a.id, a]));
  const fortLevel = getProvinceFortLevel(target.id);
  const hasAtkArt = atkSlots.support.some((id) => brigMap.get(id)?.template === 'ART');
  const atkMaxPrc = Math.max(0, ...atkActive.map((id) => BRIGADE_TEMPLATES[brigMap.get(id)!.template].piercing));
  const defMaxPrc = Math.max(0, ...defActive.map((id) => BRIGADE_TEMPLATES[brigMap.get(id)!.template].piercing));
  const isNight = tickToDate(inp.simTick).isNight;
  const fallbackFrom = adjOrigins.values().next().value ?? attackers[0]!.provinceId;

  let atkPow = 0, defPow = 0, atkOrg = 0, defOrg = 0;
  let atkArmorAdv = false, defArmorAdv = false;
  let atkTerrainSum = 0, defTerrainSum = 0, riverMin = FIXED_SCALE;
  let atkSupplyBad = false, defSupplyBad = false;
  let weatherMin = FIXED_SCALE, weatherLabel = '';

  for (const id of atkActive) {
    const b = brigMap.get(id)!;
    const fromPid = target.neighbors.includes(b.provinceId) ? b.provinceId : fallbackFrom;
    const river = getRiverCrossing(fromPid, target.id);
    const wfx = getWeatherCombatEffect(target.id, b.owner, b.template, true, inp.simTick);
    const supMult = approxSupplyMult(b);
    if (supMult < FIXED_SCALE) atkSupplyBad = true;
    const bd = computeUnitCombatBreakdown({
      brigadeId: b.id, nameZh: b.nameZh, template: b.template,
      strengthPermille: b.strengthPermille, entrenchPermille: b.entrenchPermille, planPermille: b.planPermille,
      isAttacking: true, terrain: target.terrain, river, fortLevel, hasAttackerArtillery: hasAtkArt,
      hasFrontlineCover: atkSlots.frontline.length > 0, enemyMaxPiercing: defMaxPrc,
      commanderId: (b.armyId !== null ? armyById.get(b.armyId)?.commanderId : null) ?? null,
      nationMods: zeroMods,
      supply: { multPermille: supMult, supplyValue: b.supplyValue, status: b.supplyStatus },
      weather: { multPermille: wfx.attackMultPermille, labelZh: wfx.labelZh, noteZh: wfx.noteZh },
      isNight,
      breakoutBonusPermille: inp.isBreakout && b.encircled ? BREAKOUT_ATTACK_BONUS_PERMILLE : undefined,
    });
    if (bd.armorAdvantage) atkArmorAdv = true;
    const armScale = bd.armorAdvantage ? 1.2 : 1;
    atkPow += Math.round(bd.effAtkFixed * armScale);
    atkOrg += b.orgPermille;
    atkTerrainSum += bd.factors.find((f) => f.key === 'terrain')?.multPermille ?? FIXED_SCALE;
    const rMult = bd.factors.find((f) => f.key === 'river')?.multPermille ?? FIXED_SCALE;
    if (rMult < riverMin) riverMin = rMult;
    if (wfx.attackMultPermille < weatherMin) {
      weatherMin = wfx.attackMultPermille;
      weatherLabel = wfx.labelZh;
    }
  }

  for (const id of defActive) {
    const b = brigMap.get(id)!;
    const wfx = getWeatherCombatEffect(target.id, b.owner, b.template, false, inp.simTick);
    const supMult = approxSupplyMult(b);
    if (supMult < FIXED_SCALE) defSupplyBad = true;
    const bd = computeUnitCombatBreakdown({
      brigadeId: b.id, nameZh: b.nameZh, template: b.template,
      strengthPermille: b.strengthPermille, entrenchPermille: b.entrenchPermille, planPermille: b.planPermille,
      isAttacking: false, terrain: target.terrain, river: 'none', fortLevel, hasAttackerArtillery: false,
      hasFrontlineCover: defSlots.frontline.length > 0, enemyMaxPiercing: atkMaxPrc,
      commanderId: (b.armyId !== null ? armyById.get(b.armyId)?.commanderId : null) ?? null,
      nationMods: zeroMods,
      supply: { multPermille: supMult, supplyValue: b.supplyValue, status: b.supplyStatus },
      weather: { multPermille: wfx.attackMultPermille, labelZh: wfx.labelZh, noteZh: wfx.noteZh },
      isNight,
    });
    if (bd.armorAdvantage) defArmorAdv = true;
    const armScale = bd.armorAdvantage ? 1.2 : 1;
    defPow += Math.round((bd.effAtkFixed + (bd.effGuardFixed >> 2)) * armScale);
    defOrg += b.orgPermille;
    defTerrainSum += bd.factors.find((f) => f.key === 'terrain')?.multPermille ?? FIXED_SCALE;
  }

  const score = computeAdvantageScore(atkPow, atkOrg, defPow, defOrg);
  const band = mapScoreToOddsBand(score);

  const factors: OddsFactorItem[] = [];
  if (inp.isBreakout) {
    const bonPct = Math.round(BREAKOUT_ATTACK_BONUS_PERMILLE / 10);
    const failPct = Math.round(BREAKOUT_FAIL_EXTRA_LOSS_PERMILLE / 10);
    factors.push({ labelZh: `突围 +${bonPct}%（失败额外损 ${failPct}%）`, tone: 'good', weight: 120 });
  }
  if (attackDirections >= 2) {
    const addF = slotCap.frontline - baseCap.frontline;
    const addS = slotCap.support - baseCap.support;
    factors.push({ labelZh: `${attackDirections}向夹击 · 宽度+${addF}/+${addS}`, tone: 'good', weight: 42 + addF * 8 });
  }
  const worstRiv = worstRiverCrossing([...adjOrigins].map((fp) => getRiverCrossing(fp, target.id)));
  if (worstRiv !== 'none' && riverMin < FIXED_SCALE) {
    const pct = Math.round((FIXED_SCALE - riverMin) / 10);
    factors.push({ labelZh: `${RIVER_ZH[worstRiv]}进攻 −${pct}%`, tone: 'bad', weight: pct + 20 });
  }
  if (atkArmorAdv) factors.push({ labelZh: '装甲压制（敌穿甲不足）', tone: 'good', weight: 46 });
  if (defArmorAdv) factors.push({ labelZh: '敌方装甲优势', tone: 'bad', weight: 46 });
  if (atkSupplyBad) factors.push({ labelZh: '我军补给不足', tone: 'bad', weight: 44 });
  if (defSupplyBad) factors.push({ labelZh: '敌军补给吃紧', tone: 'good', weight: 38 });
  if (fortLevel > 0) {
    const effFort = Math.max(0, fortLevel - (hasAtkArt ? COMBAT_DEFINES.artFortReductionLevels : 0));
    factors.push({ labelZh: `敌方要塞 ${effFort} 级`, tone: 'bad', weight: effFort * 15 + 15 });
  }
  const avgAtkTer = atkActive.length > 0 ? Math.round(atkTerrainSum / atkActive.length) : FIXED_SCALE;
  const avgDefTer = defActive.length > 0 ? Math.round(defTerrainSum / defActive.length) : FIXED_SCALE;
  if (avgAtkTer < 950 || avgDefTer > 1050) {
    const pen = Math.max(Math.round((FIXED_SCALE - avgAtkTer) / 10), Math.round((avgDefTer - FIXED_SCALE) / 10));
    factors.push({ labelZh: `${TERRAIN_ZH[target.terrain]}利守 −${pen}%`, tone: 'bad', weight: pen + 12 });
  } else if (avgAtkTer > 1050) {
    const bon = Math.round((avgAtkTer - FIXED_SCALE) / 10);
    factors.push({ labelZh: `${TERRAIN_ZH[target.terrain]}装甲突击 +${bon}%`, tone: 'good', weight: bon + 12 });
  }
  const avgDefEnt = Math.round(defActive.reduce((s, id) => s + brigMap.get(id)!.entrenchPermille, 0) / Math.max(1, defActive.length));
  if (avgDefEnt >= 80) {
    factors.push({ labelZh: `敌军堑壕 +${Math.round(avgDefEnt / 10)}%`, tone: 'bad', weight: Math.round(avgDefEnt / 10) + 10 });
  }
  const avgAtkPlan = Math.round(atkActive.reduce((s, id) => s + brigMap.get(id)!.planPermille, 0) / Math.max(1, atkActive.length));
  if (avgAtkPlan >= 80) {
    factors.push({ labelZh: `攻势筹备 +${Math.round(avgAtkPlan / 10)}%`, tone: 'good', weight: Math.round(avgAtkPlan / 10) + 10 });
  }
  if (weatherMin < 950 && weatherLabel) {
    factors.push({ labelZh: `${weatherLabel} −${Math.round((FIXED_SCALE - weatherMin) / 10)}%`, tone: 'bad', weight: 28 });
  }
  if (factors.length < 2) {
    const diff = attackers.length - defenders.length;
    factors.push({
      labelZh: diff > 0 ? `兵力占优（${attackers.length}旅对${defenders.length}旅）` : diff < 0 ? `敌众我寡（${attackers.length}旅对${defenders.length}旅）` : `兵力相当（${attackers.length}旅对${defenders.length}旅）`,
      tone: diff > 0 ? 'good' : diff < 0 ? 'bad' : 'neutral',
      weight: 18,
    });
  }

  factors.sort((a, b) => b.weight - a.weight);
  return {
    targetProvId: target.id,
    targetNameZh: target.nameZh,
    defenderTag: defTag,
    band,
    score,
    attackerCount: attackers.length,
    defenderCount: defenders.length,
    attackDirections,
    etaDays: inp.etaDays,
    isBreakout: Boolean(inp.isBreakout),
    factors: factors.slice(0, 3),
  };
}
