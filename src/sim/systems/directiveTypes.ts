/**
 * Types & constants for the State Directives engine (Carbon §4.4).
 * Pure TypeScript — zero DOM/PIXI references.
 */

export const DIRECTIVE_DAILY_AP_PERMILLE = 500; // 0.5 AP / day
export const STANDING_UNLOCK_THRESHOLD = 10; // >= 10 completed directives

export type DirectiveVisualStatus =
  | 'completed'
  | 'active'
  | 'available'
  | 'locked'
  | 'excluded';

export interface ActiveDirectiveSnapshot {
  id: string;
  elapsedDays: number;
  totalDays: 28 | 42;
  progressPermille: number;
  pausedForAp: boolean;
}

export interface DirectiveNodeStatusSnap {
  id: string;
  status: DirectiveVisualStatus;
  blockReasonZh: string | null;
}

export interface DirectiveSystemSnapshot {
  tag: string;
  treeId: string;
  active: ActiveDirectiveSnapshot | null;
  bankedDays: number;
  completedIds: string[];
  standingUnlocked: boolean;
  activeStandingId: string | null;
  historicalAi: boolean;
  nodeStatuses: Record<string, DirectiveNodeStatusSnap>;
}

export interface CompletedDirectiveEvent {
  tag: string;
  directiveId: string;
  titleZh: string;
}
