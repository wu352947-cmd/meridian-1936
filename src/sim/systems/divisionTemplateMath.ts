/**
 * Pure Read-Only Division Template Estimation Math (Sandbox Batch S3).
 * Shared by Staff TO&E Desk UI and Vitest. Deterministic integer/fixed-point only.
 * Reuses existing brigade templates, supply stacking rule (SUPPLY_DEFINES.supplyPerBrigade),
 * and Combat Batch A math (computeUnitCombatBreakdown / computeAdvantageScore / mapScoreToOddsBand).
 * Never invents new combat or supply numbers. Zero DOM/PIXI dependencies.
 */
import { clampInt, FIXED_SCALE, mulFixed } from '../core/FixedMath';
import { BRIGADE_TEMPLATES, getCombatSlotsForBattle, type BrigadeType } from '../data/brigadeTemplates';
import {
  DIVISION_TEMPLATE_RULES,
  validateDivisionTemplateSlots,
  type TemplateValidationResult,
} from '../data/divisionTemplateRules';
import { computeAdvantageScore, computeUnitCombatBreakdown, partitionCombatSlots } from './combatMath';
import { EQUIPMENT_LIST, type EquipmentType } from './industryTypes';
import { createEmptyModifiers, type NationModifiers } from './modifierTypes';
import { mapScoreToOddsBand, type OddsBandDef } from './oddsBand';
import {
  calcBrigadeSupplyLoadMilli,
  getBrigadeSupplyWeightPermille,
  SUPPLY_DEFINES,
} from './supplyTypes';

/** Reference target: 1936 standard infantry division [INF, ART] on open plains. */
export const REFERENCE_INFANTRY_SLOTS: readonly BrigadeType[] = ['INF', 'ART'] as const;

export interface TemplateEquipmentItem {
  type: EquipmentType;
  amount: number;
}

export interface DivisionTemplateEstimate {
  valid: boolean;
  validation: TemplateValidationResult;
  slotCount: number;
  frontlineCount: number;
  supportCount: number;
  armCount: number;
  manpower: number;
  equipment: TemplateEquipmentItem[];
  equipmentByType: Partial<Record<EquipmentType, number>>;
  baseTrainDays: number;
  trainDays: number;
  targetDaysFixed: number;
  /** Number of brigade slots in template. */
  supplyBrigadeSlots: number;
  /** Sandbox S4: total brigade supply weight in permille (1000 = 1 INF brigade = 15 pts). */
  supplyWeightPermille: number;
  /** Sandbox S4: exact supply load in milli-points (15_000 = 15.0 pts). */
  supplyLoadMilli: number;
  /** Weighted supply load in points (e.g. 70.5 for [ARM, MOT, ART], or uniform N*15 when useSupplyWeights=false). */
  supplyLoadPoints: number;
  minSpeedTenth: number;
  attackScore: number;
  attackBand: OddsBandDef;
  defenseScore: number;
  defenseBand: OddsBandDef;
}

export function calcTemplateBaseTrainDays(slots: readonly BrigadeType[]): number {
  if (slots.length === 0) return 0;
  let maxDays = 0;
  for (let i = 0; i < slots.length; i++) {
    const spec = BRIGADE_TEMPLATES[slots[i]!];
    if (spec && spec.baseTrainDays > maxDays) maxDays = spec.baseTrainDays;
  }
  return maxDays + Math.max(0, slots.length - 1) * DIVISION_TEMPLATE_RULES.EXTRA_TRAIN_DAYS_PER_SLOT;
}

export function calcTemplateTrainDaysFixed(
  slots: readonly BrigadeType[],
  trainingTimeModPermille = 0,
): number {
  const base = calcTemplateBaseTrainDays(slots);
  if (base <= 0) return 0;
  const mult = clampInt(FIXED_SCALE + trainingTimeModPermille, 200, 3000);
  return Math.max(FIXED_SCALE, mulFixed(base * FIXED_SCALE, mult));
}

/**
 * Evaluate raw attacker-perspective advantage score in [-99, +99] between two brigade slot lists
 * on open plains (no river, no fort, 0 entrench/plan, 1000 org & strength, full supply, clear day).
 * Uses the exact same power aggregation formula as `evaluateAttackOdds` (Combat Batch A).
 */
export function evaluateSlotsMatchupScore(
  attackerSlots: readonly BrigadeType[],
  defenderSlots: readonly BrigadeType[],
  nationMods?: Readonly<NationModifiers>,
): number {
  if (attackerSlots.length === 0) return -99;
  if (defenderSlots.length === 0) return 80;

  const mods = nationMods ?? createEmptyModifiers();
  const slotCap = getCombatSlotsForBattle('plains', 1);
  const atkIds = attackerSlots.map((_, idx) => idx + 1);
  const defIds = defenderSlots.map((_, idx) => idx + 101);

  const atkPart = partitionCombatSlots(
    atkIds,
    (id) => BRIGADE_TEMPLATES[attackerSlots[id - 1]!].role,
    slotCap.frontline,
    slotCap.support,
  );
  const defPart = partitionCombatSlots(
    defIds,
    (id) => BRIGADE_TEMPLATES[defenderSlots[id - 101]!].role,
    slotCap.frontline,
    slotCap.support,
  );

  const atkActive = [...atkPart.frontline, ...atkPart.support];
  const defActive = [...defPart.frontline, ...defPart.support];
  const hasAtkArt = atkPart.support.some((id) => attackerSlots[id - 1] === 'ART');
  const atkMaxPrc = Math.max(0, ...atkActive.map((id) => BRIGADE_TEMPLATES[attackerSlots[id - 1]!].piercing));
  const defMaxPrc = Math.max(0, ...defActive.map((id) => BRIGADE_TEMPLATES[defenderSlots[id - 101]!].piercing));

  let atkPow = 0;
  let atkOrg = 0;
  for (const id of atkActive) {
    const tmpl = attackerSlots[id - 1]!;
    const bd = computeUnitCombatBreakdown({
      brigadeId: id,
      nameZh: BRIGADE_TEMPLATES[tmpl].nameZh,
      template: tmpl,
      strengthPermille: FIXED_SCALE,
      entrenchPermille: 0,
      planPermille: 0,
      isAttacking: true,
      terrain: 'plains',
      river: 'none',
      fortLevel: 0,
      hasAttackerArtillery: hasAtkArt,
      hasFrontlineCover: atkPart.frontline.length > 0,
      enemyMaxPiercing: defMaxPrc,
      commanderId: null,
      nationMods: mods,
      supply: { multPermille: FIXED_SCALE, supplyValue: 100, status: 'ok' },
      weather: { multPermille: FIXED_SCALE, labelZh: '晴朗', noteZh: '气候正常' },
      isNight: false,
    });
    const armScale = bd.armorAdvantage ? 1.2 : 1;
    atkPow += Math.round(bd.effAtkFixed * armScale);
    atkOrg += FIXED_SCALE;
  }

  let defPow = 0;
  let defOrg = 0;
  for (const id of defActive) {
    const tmpl = defenderSlots[id - 101]!;
    const bd = computeUnitCombatBreakdown({
      brigadeId: id,
      nameZh: BRIGADE_TEMPLATES[tmpl].nameZh,
      template: tmpl,
      strengthPermille: FIXED_SCALE,
      entrenchPermille: 0,
      planPermille: 0,
      isAttacking: false,
      terrain: 'plains',
      river: 'none',
      fortLevel: 0,
      hasAttackerArtillery: false,
      hasFrontlineCover: defPart.frontline.length > 0,
      enemyMaxPiercing: atkMaxPrc,
      commanderId: null,
      nationMods: mods,
      supply: { multPermille: FIXED_SCALE, supplyValue: 100, status: 'ok' },
      weather: { multPermille: FIXED_SCALE, labelZh: '晴朗', noteZh: '气候正常' },
      isNight: false,
    });
    const armScale = bd.armorAdvantage ? 1.2 : 1;
    defPow += Math.round((bd.effAtkFixed + (bd.effGuardFixed >> 2)) * armScale);
    defOrg += FIXED_SCALE;
  }

  return computeAdvantageScore(atkPow, atkOrg, defPow, defOrg);
}

export function estimateDivisionTemplate(
  slots: readonly BrigadeType[],
  opts?: {
    trainingTimeModPermille?: number;
    nationMods?: Readonly<NationModifiers>;
    useSupplyWeights?: boolean;
  },
): DivisionTemplateEstimate {
  const validation = validateDivisionTemplateSlots(slots);
  const useWeights = opts?.useSupplyWeights ?? true;
  const supConsMod = useWeights ? (opts?.nationMods?.supply_consumption ?? 0) : 0;
  let manpower = 0;
  let minSpeedTenth = slots.length > 0 ? Infinity : 0;
  let supplyWeightPermille = 0;
  let supplyLoadMilli = 0;
  const eqTotals: Partial<Record<EquipmentType, number>> = {};

  for (let i = 0; i < slots.length; i++) {
    const slotType = slots[i]!;
    const spec = BRIGADE_TEMPLATES[slotType];
    if (!spec) continue;
    manpower += spec.manpower;
    if (spec.speedTenth < minSpeedTenth) minSpeedTenth = spec.speedTenth;
    supplyWeightPermille += getBrigadeSupplyWeightPermille(slotType, useWeights, supConsMod);
    supplyLoadMilli += calcBrigadeSupplyLoadMilli(slotType, useWeights, supConsMod);
    for (const req of spec.equipment) {
      eqTotals[req.type] = (eqTotals[req.type] ?? 0) + req.amount;
    }
  }
  if (!Number.isFinite(minSpeedTenth)) minSpeedTenth = 0;

  const equipment: TemplateEquipmentItem[] = [];
  for (const eqType of EQUIPMENT_LIST) {
    const amt = eqTotals[eqType];
    if (amt && amt > 0) equipment.push({ type: eqType, amount: amt });
  }

  const baseTrainDays = calcTemplateBaseTrainDays(slots);
  const targetDaysFixed = calcTemplateTrainDaysFixed(slots, opts?.trainingTimeModPermille ?? 0);
  const trainDays = Math.ceil(targetDaysFixed / FIXED_SCALE);
  const supplyBrigadeSlots = slots.length;
  const supplyLoadPoints = useWeights
    ? Math.round(supplyLoadMilli / 100) / 10
    : supplyBrigadeSlots * SUPPLY_DEFINES.supplyPerBrigade;

  const attackScore = evaluateSlotsMatchupScore(slots, REFERENCE_INFANTRY_SLOTS, opts?.nationMods);
  const refVsUsScore = evaluateSlotsMatchupScore(REFERENCE_INFANTRY_SLOTS, slots, opts?.nationMods);
  const defenseScore = -refVsUsScore;

  return {
    valid: validation.ok,
    validation,
    slotCount: slots.length,
    frontlineCount: validation.frontlineCount,
    supportCount: validation.supportCount,
    armCount: validation.armCount,
    manpower,
    equipment,
    equipmentByType: eqTotals,
    baseTrainDays,
    trainDays,
    targetDaysFixed,
    supplyBrigadeSlots,
    supplyWeightPermille,
    supplyLoadMilli,
    supplyLoadPoints,
    minSpeedTenth,
    attackScore,
    attackBand: mapScoreToOddsBand(attackScore),
    defenseScore,
    defenseBand: mapScoreToOddsBand(defenseScore),
  };
}
