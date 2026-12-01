/**
 * Pure TypeScript helpers for Combat Batch A stack selection, split/merge, and Ctrl+1..9 control groups.
 * UI-only selection/group state never enters simulation snapshots (zero impact on determinism).
 */
import { MAX_ARMY_BRIGADES, type BrigadeType } from '../sim/data/brigadeTemplates';
import { getSimProvince } from '../sim/data/provinces1936';
import type { ArmySnap, BrigadeSnap } from '../sim/systems/armyTypes';

export type ControlGroupMap = Record<number, number[]>;

export interface ArmyAssignmentOp {
  brigadeId: number;
  armyId: number | null;
}

export interface SplitPlan {
  groupA: number[];
  groupB: number[];
  assignments: ArmyAssignmentOp[];
  targetArmyIdForB: number | null;
}

/**
 * Split the selected own brigades in half by count into two independently orderable stacks.
 * Conserves total brigade count; moves the second half to an independent stack (`null`) or
 * another army with capacity so both halves render & accept orders separately.
 */
export function planSplitBrigades(
  selectedIds: readonly number[],
  brigades: readonly Pick<BrigadeSnap, 'id' | 'owner' | 'armyId' | 'provinceId'>[],
  armies: readonly Pick<ArmySnap, 'id' | 'owner' | 'brigadeIds'>[],
  playerTag: string,
): SplitPlan | null {
  const selSet = new Set(selectedIds);
  const own = brigades
    .filter((b) => b.owner === playerTag && selSet.has(b.id))
    .sort((a, b) => a.id - b.id);
  if (own.length < 2) return null;

  const half = Math.ceil(own.length / 2);
  const firstHalf = own.slice(0, half);
  const secondHalf = own.slice(half);
  const groupA = firstHalf.map((b) => b.id);
  const groupB = secondHalf.map((b) => b.id);

  const primaryArmyId = firstHalf[0]!.armyId;
  let targetArmyIdForB: number | null = null;
  if (primaryArmyId === null) {
    // Already independent: assign second half to an existing own army with enough spare slots if available
    const candidate = armies.find(
      (a) => a.owner === playerTag && a.brigadeIds.length + groupB.length <= MAX_ARMY_BRIGADES,
    );
    targetArmyIdForB = candidate ? candidate.id : null;
  } else {
    // Detach second half into an independent stack (armyId = null) so it splits cleanly without adding army clutter
    targetArmyIdForB = null;
  }

  const assignments: ArmyAssignmentOp[] = [];
  for (const b of secondHalf) {
    if (b.armyId !== targetArmyIdForB) {
      assignments.push({ brigadeId: b.id, armyId: targetArmyIdForB });
    }
  }
  return { groupA, groupB, assignments, targetArmyIdForB };
}

export interface MergePlan {
  mergedBrigadeIds: number[];
  targetArmyId: number | null;
  assignments: ArmyAssignmentOp[];
}

/**
 * Merge a set of own brigades (e.g. from drag-drop onto another stack in the same province, or Merge button)
 * into a single army using `AssignBrigadeArmy`. Conserves brigade count and enforces MAX_ARMY_BRIGADES.
 */
export function planMergeBrigades(
  brigadeIds: readonly number[],
  preferredArmyId: number | null,
  brigades: readonly Pick<BrigadeSnap, 'id' | 'owner' | 'armyId'>[],
  armies: readonly Pick<ArmySnap, 'id' | 'owner' | 'brigadeIds'>[],
  playerTag: string,
): MergePlan | null {
  const idSet = new Set(brigadeIds);
  const own = brigades
    .filter((b) => b.owner === playerTag && idSet.has(b.id))
    .sort((a, b) => a.id - b.id);
  if (own.length < 2) return null;

  const ownArmies = armies.filter((a) => a.owner === playerTag);
  let targetArmyId: number | null =
    preferredArmyId !== null && ownArmies.some((a) => a.id === preferredArmyId) ? preferredArmyId : null;
  if (targetArmyId === null) {
    const existing = own.find((b) => b.armyId !== null)?.armyId ?? null;
    targetArmyId = existing !== null && ownArmies.some((a) => a.id === existing) ? existing : (ownArmies[0]?.id ?? null);
  }

  const targetArmy = targetArmyId !== null ? ownArmies.find((a) => a.id === targetArmyId) : undefined;
  let currentCount = targetArmy ? targetArmy.brigadeIds.length : 0;

  const assignments: ArmyAssignmentOp[] = [];
  for (const b of own) {
    if (b.armyId === targetArmyId) continue;
    if (targetArmyId !== null && currentCount >= MAX_ARMY_BRIGADES) continue;
    assignments.push({ brigadeId: b.id, armyId: targetArmyId });
    currentCount += 1;
  }

  return {
    mergedBrigadeIds: own.map((b) => b.id),
    targetArmyId,
    assignments,
  };
}

/** Select all own brigades of the same template inside a given province (double-click counter). */
export function selectSameTypeInProvince(
  brigades: readonly Pick<BrigadeSnap, 'id' | 'owner' | 'provinceId' | 'template'>[],
  playerTag: string,
  provinceId: number,
  template: BrigadeType,
): number[] {
  return brigades
    .filter((b) => b.owner === playerTag && b.provinceId === provinceId && b.template === template)
    .map((b) => b.id)
    .sort((a, b) => a - b);
}

/** Save a control group (slots 1..9). Pure immutable update. */
export function saveControlGroup(
  groups: ControlGroupMap,
  slot: number,
  brigadeIds: readonly number[],
): ControlGroupMap {
  if (slot < 1 || slot > 9) return groups;
  const unique = Array.from(new Set(brigadeIds)).sort((a, b) => a - b);
  const next: ControlGroupMap = { ...groups };
  if (unique.length === 0) delete next[slot];
  else next[slot] = unique;
  return next;
}

/** Recall live own brigade IDs from a saved control group (slots 1..9). */
export function recallControlGroup(
  groups: ControlGroupMap,
  slot: number,
  liveBrigades: readonly Pick<BrigadeSnap, 'id' | 'owner'>[],
  playerTag: string,
): number[] {
  const saved = groups[slot];
  if (!saved || saved.length === 0) return [];
  const liveOwn = new Set(liveBrigades.filter((b) => b.owner === playerTag).map((b) => b.id));
  return saved.filter((id) => liveOwn.has(id));
}

/** Compute world-space centroid for camera jump on double-press of a control group key. */
export function computeGroupCentroid(
  brigadeIds: readonly number[],
  liveBrigades: readonly Pick<BrigadeSnap, 'id' | 'provinceId'>[],
): { x: number; y: number } | null {
  const idSet = new Set(brigadeIds);
  let sx = 0;
  let sy = 0;
  let cnt = 0;
  for (const b of liveBrigades) {
    if (!idSet.has(b.id)) continue;
    const p = getSimProvince(b.provinceId);
    if (!p) continue;
    sx += p.cx;
    sy += p.cy;
    cnt += 1;
  }
  return cnt > 0 ? { x: sx / cnt, y: sy / cnt } : null;
}
