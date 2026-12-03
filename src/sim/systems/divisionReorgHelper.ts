/**
 * Pure Division Reorganization Diff, Refund & Validation Helpers (Sandbox Batch S3).
 * Computes deterministic brigade keep/disband/missing sets, 50% manpower & equipment refunds,
 * and precondition guards (rejecting in-combat, encircled, or manpower-short divisions).
 * Zero DOM/PIXI dependencies.
 */
import { FIXED_SCALE } from '../core/FixedMath';
import { BRIGADE_TEMPLATES, type BrigadeType } from '../data/brigadeTemplates';
import { DIVISION_TEMPLATE_RULES } from '../data/divisionTemplateRules';
import type { BrigadeState } from './armyTypes';
import type { EquipmentType } from './industryTypes';

export interface DivisionReorgDiff {
  keepIds: number[];
  disbandIds: number[];
  missingTypes: BrigadeType[];
  /** Total currently deployed manpower across disbanded excess brigades. */
  disbandDeployedManpower: number;
  /** Manpower refunded to available pool (REORG_DISBAND_REFUND_PERMILLE of deployed). */
  refundManpower: number;
  /** Non-refunded demobilization manpower loss recorded on disband. */
  disbandManpowerLoss: number;
  /** Equipment refunded to nation stockpile (REORG_DISBAND_REFUND_PERMILLE of held). */
  refundEquipment: Partial<Record<EquipmentType, number>>;
  /** Total manpower needed to queue all missing brigades. */
  missingManpower: number;
}

export interface ReorgCheckResult {
  ok: boolean;
  reasonZh?: string;
}

export function computeDivisionReorgDiff(
  currentBrigades: readonly Pick<BrigadeState, 'id' | 'template' | 'strengthPermille'>[],
  targetSlots: readonly BrigadeType[],
): DivisionReorgDiff {
  const byType = new Map<BrigadeType, Array<Pick<BrigadeState, 'id' | 'template' | 'strengthPermille'>>>();
  for (const b of currentBrigades) {
    let arr = byType.get(b.template);
    if (!arr) {
      arr = [];
      byType.set(b.template, arr);
    }
    arr.push(b);
  }
  // Prefer keeping highest-strength (tie-break lowest ID) brigades of each matching type
  for (const arr of byType.values()) {
    arr.sort((a, b) => (b.strengthPermille - a.strengthPermille) || (a.id - b.id));
  }

  const keepSet = new Set<number>();
  const keepIds: number[] = [];
  const missingTypes: BrigadeType[] = [];

  for (const want of targetSlots) {
    const pool = byType.get(want);
    if (pool && pool.length > 0) {
      const kept = pool.shift()!;
      keepSet.add(kept.id);
      keepIds.push(kept.id);
    } else {
      missingTypes.push(want);
    }
  }

  const disbandList = currentBrigades
    .filter((b) => !keepSet.has(b.id))
    .sort((a, b) => a.id - b.id);
  const disbandIds = disbandList.map((b) => b.id);

  let disbandDeployedManpower = 0;
  let refundManpower = 0;
  let disbandManpowerLoss = 0;
  const refundEquipment: Partial<Record<EquipmentType, number>> = {};
  const refundPermille = DIVISION_TEMPLATE_RULES.REORG_DISBAND_REFUND_PERMILLE;

  for (const b of disbandList) {
    const spec = BRIGADE_TEMPLATES[b.template];
    const deployedMen = Math.floor((spec.manpower * b.strengthPermille) / FIXED_SCALE);
    const retMen = Math.floor((deployedMen * refundPermille) / FIXED_SCALE);
    disbandDeployedManpower += deployedMen;
    refundManpower += retMen;
    disbandManpowerLoss += deployedMen - retMen;

    for (const req of spec.equipment) {
      const held = Math.floor((req.amount * b.strengthPermille) / FIXED_SCALE);
      const retEq = Math.floor((held * refundPermille) / FIXED_SCALE);
      if (retEq > 0) {
        refundEquipment[req.type] = (refundEquipment[req.type] ?? 0) + retEq;
      }
    }
  }

  let missingManpower = 0;
  for (const t of missingTypes) {
    missingManpower += BRIGADE_TEMPLATES[t].manpower;
  }

  return {
    keepIds,
    disbandIds,
    missingTypes,
    disbandDeployedManpower,
    refundManpower,
    disbandManpowerLoss,
    refundEquipment,
    missingManpower,
  };
}

export function validateDivisionReorgState(
  brigades: readonly Pick<BrigadeState, 'inCombatBattleId' | 'retreating' | 'encircled'>[],
  pendingReorgCount: number,
): ReorgCheckResult {
  if (pendingReorgCount > 0) {
    return { ok: false, reasonZh: '该师正在改组补齐中，请等待或取消待补队列' };
  }
  for (const b of brigades) {
    if (b.inCombatBattleId !== null || b.retreating) {
      return { ok: false, reasonZh: '交战或撤退中的师不可改组' };
    }
    if (b.encircled) {
      return { ok: false, reasonZh: '被围中的师不可改组' };
    }
  }
  return { ok: true };
}
