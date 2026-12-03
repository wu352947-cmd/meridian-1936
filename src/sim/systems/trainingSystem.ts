/**
 * Deterministic Brigade Training & Deployment Queue helpers (Carbon §4.9 + Batch 05 §2).
 * Rule on equipment shortage: training IS permitted to start, consuming available stockpile;
 * deployed strength ratio equals the minimum equipment coverage ratio across required types
 * (floored at 10% cadre strength so brigades never spawn at 0%). Pure TS, zero DOM/PIXI.
 */
import { clampInt, FIXED_SCALE, mulFixed } from '../core/FixedMath';
import { BRIGADE_TEMPLATES, type BrigadeType } from '../data/brigadeTemplates';
import { validateDivisionTemplateSlots } from '../data/divisionTemplateRules';
import { getCapitalProvince, getSimProvince } from '../data/provinces1936';
import type { DivisionTemplate, TrainingOrderSnap, TrainingOrderState } from './armyTypes';
import { calcTemplateTrainDaysFixed } from './divisionTemplateMath';
import type { GenConsumeResult } from './industryGenHelper';
import type { EquipmentType } from './industryTypes';

export const MIN_DEPLOY_STRENGTH_PERMILLE = 100; // 10% minimum cadre strength
export const MIN_DEPLOY_ORG_PERMILLE = 250;      // 25% minimum opening org when under-equipped

export interface TrainingResourceAdapter {
  getAvailableManpower: (tag: string) => number;
  consumeEquipment: (tag: string, eqType: EquipmentType, units: number) => number;
  refundEquipment: (tag: string, eqType: EquipmentType, units: number) => void;
  /** Sandbox S4 optional newest-first equipment consumer & per-generation refunder. */
  consumeEquipmentNewest?: (tag: string, eqType: EquipmentType, units: number) => GenConsumeResult;
  refundEquipmentAtGen?: (tag: string, eqType: EquipmentType, units: number, genIndex: number) => void;
}

export function calcTargetTrainDaysFixed(template: BrigadeType, trainingTimeModPermille: number): number {
  const base = BRIGADE_TEMPLATES[template].baseTrainDays;
  const mult = clampInt(FIXED_SCALE + trainingTimeModPermille, 200, 3000);
  return Math.max(FIXED_SCALE, mulFixed(base * FIXED_SCALE, mult));
}

export function resolveDeployProvince(tag: string, requestedProvId?: number | null): number | null {
  if (typeof requestedProvId === 'number') {
    const p = getSimProvince(requestedProvId);
    if (p && p.owner === tag) return p.id;
  }
  return getCapitalProvince(tag)?.id ?? null;
}

export function createTrainingOrder(
  id: number,
  owner: string,
  template: BrigadeType,
  deployProvId: number | null | undefined,
  armyId: number | null,
  trainingTimeModPermille: number,
  res: TrainingResourceAdapter,
  divisionId: number | null = null,
): TrainingOrderState | null {
  const spec = BRIGADE_TEMPLATES[template];
  if (!spec) return null;
  if (res.getAvailableManpower(owner) < spec.manpower) return null;

  const resolvedProv = resolveDeployProvince(owner, deployProvId);
  if (resolvedProv === null) return null;

  const equipmentTaken: Partial<Record<EquipmentType, number>> = {};
  const equipmentTakenByGen: Partial<Record<EquipmentType, number[]>> = {};
  const equipmentGenMilli: Partial<Record<EquipmentType, number>> = {};
  let worstRatio = FIXED_SCALE;
  let shortageType: EquipmentType | null = null;

  for (const req of spec.equipment) {
    let taken: number;
    let avgGenMilli = 0;
    if (res.consumeEquipmentNewest) {
      const c = res.consumeEquipmentNewest(owner, req.type, req.amount);
      taken = c.taken;
      avgGenMilli = c.avgGenMilli;
      equipmentTakenByGen[req.type] = c.byGen.slice();
    } else {
      taken = res.consumeEquipment(owner, req.type, req.amount);
    }
    equipmentTaken[req.type] = taken;
    equipmentGenMilli[req.type] = avgGenMilli;
    const ratio = req.amount > 0 ? Math.min(FIXED_SCALE, Math.floor((taken * FIXED_SCALE) / req.amount)) : FIXED_SCALE;
    if (ratio < worstRatio) {
      worstRatio = ratio;
      shortageType = req.type;
    }
  }

  return {
    id,
    owner,
    template,
    deployProvId: resolvedProv,
    armyId,
    divisionId,
    progressDaysFixed: 0,
    targetDaysFixed: calcTargetTrainDaysFixed(template, trainingTimeModPermille),
    manpowerAllocated: spec.manpower,
    equipmentTaken,
    ...(res.consumeEquipmentNewest ? { equipmentTakenByGen, equipmentGenMilli } : {}),
    equipmentRatioPermille: worstRatio,
    shortageType,
  };
}

export function createDivisionTrainingOrder(
  id: number,
  owner: string,
  divTemplate: DivisionTemplate,
  deployProvId: number | null | undefined,
  armyId: number | null,
  trainingTimeModPermille: number,
  res: TrainingResourceAdapter,
): TrainingOrderState | null {
  if (divTemplate.owner !== owner) return null;
  const check = validateDivisionTemplateSlots(divTemplate.slots);
  if (!check.ok || divTemplate.slots.length === 0) return null;

  let totalManpower = 0;
  for (const t of divTemplate.slots) totalManpower += BRIGADE_TEMPLATES[t].manpower;
  if (res.getAvailableManpower(owner) < totalManpower) return null;

  const resolvedProv = resolveDeployProvince(owner, deployProvId);
  if (resolvedProv === null) return null;

  const equipmentTaken: Partial<Record<EquipmentType, number>> = {};
  const equipmentTakenByGen: Partial<Record<EquipmentType, number[]>> = {};
  const slotEquipRatioPermille: number[] = [];
  const slotEquipGenMilli: Array<Partial<Record<EquipmentType, number>>> = [];
  let worstRatio = FIXED_SCALE;
  let shortageType: EquipmentType | null = null;

  for (const slotType of divTemplate.slots) {
    const spec = BRIGADE_TEMPLATES[slotType];
    let slotWorst = FIXED_SCALE;
    const slotGen: Partial<Record<EquipmentType, number>> = {};
    for (const req of spec.equipment) {
      let taken: number;
      let avgGenMilli = 0;
      if (res.consumeEquipmentNewest) {
        const c = res.consumeEquipmentNewest(owner, req.type, req.amount);
        taken = c.taken;
        avgGenMilli = c.avgGenMilli;
        const prevArr = equipmentTakenByGen[req.type] ?? new Array<number>(c.byGen.length).fill(0);
        for (let g = 0; g < c.byGen.length; g++) prevArr[g] = (prevArr[g] ?? 0) + c.byGen[g]!;
        equipmentTakenByGen[req.type] = prevArr;
      } else {
        taken = res.consumeEquipment(owner, req.type, req.amount);
      }
      equipmentTaken[req.type] = (equipmentTaken[req.type] ?? 0) + taken;
      slotGen[req.type] = avgGenMilli;
      const ratio = req.amount > 0 ? Math.min(FIXED_SCALE, Math.floor((taken * FIXED_SCALE) / req.amount)) : FIXED_SCALE;
      if (ratio < slotWorst) slotWorst = ratio;
      if (ratio < worstRatio) {
        worstRatio = ratio;
        shortageType = req.type;
      }
    }
    slotEquipRatioPermille.push(slotWorst);
    slotEquipGenMilli.push(slotGen);
  }

  return {
    id,
    owner,
    template: divTemplate.slots[0]!,
    deployProvId: resolvedProv,
    armyId,
    divisionId: null,
    divisionTemplateId: divTemplate.id,
    divisionTemplateNameZh: divTemplate.nameZh,
    divisionKind: divTemplate.kind,
    divisionSlots: [...divTemplate.slots],
    slotEquipRatioPermille,
    ...(res.consumeEquipmentNewest ? { equipmentTakenByGen, slotEquipGenMilli } : {}),
    progressDaysFixed: 0,
    targetDaysFixed: calcTemplateTrainDaysFixed(divTemplate.slots, trainingTimeModPermille),
    manpowerAllocated: totalManpower,
    equipmentTaken,
    equipmentRatioPermille: worstRatio,
    shortageType,
  };
}

export function refundTrainingOrder(order: TrainingOrderState, res: TrainingResourceAdapter): void {
  if (order.equipmentTakenByGen && res.refundEquipmentAtGen) {
    for (const [k, arr] of Object.entries(order.equipmentTakenByGen)) {
      if (!arr) continue;
      for (let g = 0; g < arr.length; g++) {
        const qty = arr[g] ?? 0;
        if (qty > 0) res.refundEquipmentAtGen(order.owner, k as EquipmentType, qty, g);
      }
    }
    return;
  }
  for (const [k, qty] of Object.entries(order.equipmentTaken)) {
    if (qty && qty > 0) {
      res.refundEquipment(order.owner, k as EquipmentType, qty);
    }
  }
}

export function advanceTrainingOrdersDaily(
  orders: TrainingOrderState[],
  getTrainingTimeMod: (tag: string) => number,
): { remaining: TrainingOrderState[]; completed: TrainingOrderState[] } {
  const remaining: TrainingOrderState[] = [];
  const completed: TrainingOrderState[] = [];
  for (const o of orders) {
    const mod = getTrainingTimeMod(o.owner);
    o.targetDaysFixed =
      o.divisionSlots && o.divisionSlots.length > 0
        ? calcTemplateTrainDaysFixed(o.divisionSlots, mod)
        : calcTargetTrainDaysFixed(o.template, mod);
    o.progressDaysFixed += FIXED_SCALE;
    if (o.progressDaysFixed >= o.targetDaysFixed) {
      completed.push(o);
    } else {
      remaining.push(o);
    }
  }
  return { remaining, completed };
}

export function toTrainingOrderSnap(
  o: TrainingOrderState,
  getDivisionName?: (divisionId: number) => string | null,
): TrainingOrderSnap {
  const prov = getSimProvince(o.deployProvId);
  const remFixed = Math.max(0, o.targetDaysFixed - o.progressDaysFixed);
  const remainingDays = Math.ceil(remFixed / FIXED_SCALE);
  const totalDays = Math.ceil(o.targetDaysFixed / FIXED_SCALE);
  const progressPermille = Math.min(
    FIXED_SCALE,
    Math.floor((o.progressDaysFixed * FIXED_SCALE) / Math.max(1, o.targetDaysFixed)),
  );
  return {
    id: o.id,
    template: o.template,
    deployProvId: o.deployProvId,
    deployProvNameZh: prov?.nameZh ?? `#${o.deployProvId}`,
    armyId: o.armyId,
    divisionId: o.divisionId ?? null,
    divisionNameZh: o.divisionId != null && getDivisionName ? getDivisionName(o.divisionId) : null,
    isReorg: Boolean(o.isReorg),
    divisionTemplateId: o.divisionTemplateId ?? null,
    divisionTemplateNameZh: o.divisionTemplateNameZh ?? null,
    divisionKind: o.divisionKind ?? null,
    divisionSlots: o.divisionSlots ? [...o.divisionSlots] : undefined,
    progressPermille,
    remainingDays,
    totalDays,
    manpowerAllocated: o.manpowerAllocated,
    equipmentRatioPermille: o.equipmentRatioPermille,
    shortageType: o.shortageType,
  };
}
