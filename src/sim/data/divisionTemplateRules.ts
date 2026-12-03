/**
 * Centralized Division Template Rules, Builtin Presets & Pure Slot Validation (Sandbox Batch S3).
 * Pure TypeScript — zero DOM/PIXI dependencies. Does not alter any combat math or brigade stats.
 */
import { BRIGADE_TEMPLATES, type BrigadeType } from './brigadeTemplates';
import { DIVISION_KIND_SPECS, inferDivisionKindFromTemplates, type DivisionKind } from './divisionKinds';

export const DIVISION_TEMPLATE_RULES = {
  MIN_SLOTS: 1,
  MAX_SLOTS: 4,
  MIN_FRONTLINE: 1,
  MAX_SUPPORT: 2,
  MAX_ARM: 2,
  MAX_CUSTOM_PER_NATION: 12,
  /** Extra training days added per brigade slot beyond the first slot. */
  EXTRA_TRAIN_DAYS_PER_SLOT: 5,
  /** Manpower & equipment refund ratio on disbanding excess brigades during reorganization (50%). */
  REORG_DISBAND_REFUND_PERMILLE: 500,
  /** Org cap penalty during reorganization (-25% => 750 permille cap until missing brigades complete). */
  REORG_ORG_CAP_PENALTY_PERMILLE: 250,
  REORG_ORG_CAP_PERMILLE: 750,
  /** Max display length of a template name. */
  MAX_NAME_LEN: 18,
} as const;

export interface BuiltinTemplateSpec {
  key: string;
  nameZh: string;
  kind: DivisionKind;
  slots: readonly BrigadeType[];
}

export const BUILTIN_DIVISION_TEMPLATE_SPECS: readonly BuiltinTemplateSpec[] = [
  { key: 'inf', nameZh: '步兵师', kind: 'INF_DIV', slots: ['INF', 'ART'] },
  { key: 'pz', nameZh: '装甲师', kind: 'PZ_DIV', slots: ['ARM', 'MOT'] },
  { key: 'mot', nameZh: '摩托化师', kind: 'MOT_DIV', slots: ['MOT', 'ART'] },
  { key: 'mtn', nameZh: '山地师', kind: 'MTN_DIV', slots: ['MTN'] },
  { key: 'cav', nameZh: '骑兵师', kind: 'CAV_DIV', slots: ['INF'] },
] as const;

export type TemplateValidationErrorCode =
  | 'INVALID_BRIGADE'
  | 'EMPTY_SLOTS'
  | 'TOO_MANY_SLOTS'
  | 'NO_FRONTLINE'
  | 'TOO_MANY_SUPPORT'
  | 'TOO_MANY_ARM';

export interface TemplateValidationError {
  code: TemplateValidationErrorCode;
  reasonZh: string;
}

export interface TemplateValidationResult {
  ok: boolean;
  errors: TemplateValidationError[];
  frontlineCount: number;
  supportCount: number;
  armCount: number;
}

export function validateDivisionTemplateSlots(slots: readonly BrigadeType[]): TemplateValidationResult {
  const errors: TemplateValidationError[] = [];
  let frontlineCount = 0;
  let supportCount = 0;
  let armCount = 0;

  for (const t of slots) {
    const spec = BRIGADE_TEMPLATES[t];
    if (!spec) {
      errors.push({ code: 'INVALID_BRIGADE', reasonZh: `未知旅编制类型：${String(t)}` });
      continue;
    }
    if (spec.role === 'support') supportCount += 1;
    else frontlineCount += 1;
    if (t === 'ARM') armCount += 1;
  }

  if (slots.length < DIVISION_TEMPLATE_RULES.MIN_SLOTS) {
    errors.push({ code: 'EMPTY_SLOTS', reasonZh: `至少保留 ${DIVISION_TEMPLATE_RULES.MIN_SLOTS} 个旅槽` });
  }
  if (slots.length > DIVISION_TEMPLATE_RULES.MAX_SLOTS) {
    errors.push({ code: 'TOO_MANY_SLOTS', reasonZh: `每师最多 ${DIVISION_TEMPLATE_RULES.MAX_SLOTS} 个旅槽` });
  }
  if (slots.length > 0 && frontlineCount < DIVISION_TEMPLATE_RULES.MIN_FRONTLINE) {
    errors.push({ code: 'NO_FRONTLINE', reasonZh: `至少需要 ${DIVISION_TEMPLATE_RULES.MIN_FRONTLINE} 个前线旅` });
  }
  if (supportCount > DIVISION_TEMPLATE_RULES.MAX_SUPPORT) {
    errors.push({ code: 'TOO_MANY_SUPPORT', reasonZh: `支援槽已满（上限 ${DIVISION_TEMPLATE_RULES.MAX_SUPPORT}）` });
  }
  if (armCount > DIVISION_TEMPLATE_RULES.MAX_ARM) {
    errors.push({ code: 'TOO_MANY_ARM', reasonZh: `装甲旅已达上限（${DIVISION_TEMPLATE_RULES.MAX_ARM}）` });
  }

  return { ok: errors.length === 0, errors, frontlineCount, supportCount, armCount };
}

export function canAddBrigadeToSlots(
  slots: readonly BrigadeType[],
  type: BrigadeType,
): { ok: boolean; reasonZh: string | null } {
  const spec = BRIGADE_TEMPLATES[type];
  if (!spec) return { ok: false, reasonZh: '未知旅类型' };
  if (slots.length >= DIVISION_TEMPLATE_RULES.MAX_SLOTS) {
    return { ok: false, reasonZh: `旅槽已满（上限 ${DIVISION_TEMPLATE_RULES.MAX_SLOTS}）` };
  }
  const next = [...slots, type];
  const check = validateDivisionTemplateSlots(next);
  if (!check.ok) {
    return { ok: false, reasonZh: check.errors[0]?.reasonZh ?? '超出编制约束' };
  }
  return { ok: true, reasonZh: null };
}

export function canRemoveSlotAt(
  slots: readonly BrigadeType[],
  index: number,
): { ok: boolean; reasonZh: string | null } {
  if (index < 0 || index >= slots.length) return { ok: false, reasonZh: '无效槽位' };
  const next = slots.filter((_, i) => i !== index);
  const check = validateDivisionTemplateSlots(next);
  if (!check.ok) {
    return { ok: false, reasonZh: check.errors[0]?.reasonZh ?? '移除后违反编制约束' };
  }
  return { ok: true, reasonZh: null };
}

export function resolveDivisionKindForTemplate(
  slots: readonly BrigadeType[],
  requestedKind?: DivisionKind | null,
): DivisionKind {
  if (requestedKind && requestedKind in DIVISION_KIND_SPECS) {
    if (requestedKind === 'CAV_DIV' || requestedKind === 'CAV_BDE') {
      const hasMechOrMtn = slots.some((s) => s === 'ARM' || s === 'MOT' || s === 'MTN');
      if (!hasMechOrMtn && slots.includes('INF')) return requestedKind;
    } else {
      return requestedKind;
    }
  }
  return inferDivisionKindFromTemplates(slots);
}

/**
 * Resolve division slot capacity:
 * - Template-linked divisions follow their template slot count (clamped 1..MAX_SLOTS).
 * - Historical S1 divisions (templateId === null) preserve original DIVISION_KIND_SPECS maxSlots (2 / 1).
 */
export function getDivisionMaxSlots(
  kind: DivisionKind,
  templateId: number | null | undefined,
  templateSlotsLen?: number | null,
): number {
  if (templateId != null && typeof templateSlotsLen === 'number' && templateSlotsLen >= 1) {
    return Math.min(DIVISION_TEMPLATE_RULES.MAX_SLOTS, Math.max(DIVISION_TEMPLATE_RULES.MIN_SLOTS, templateSlotsLen));
  }
  return DIVISION_KIND_SPECS[kind].maxSlots;
}
