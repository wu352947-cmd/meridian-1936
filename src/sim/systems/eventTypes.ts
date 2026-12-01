/**
 * Types & snapshots for the Urgent Dispatch Event Engine (Carbon §4.5).
 * Pure TypeScript — zero DOM/PIXI references.
 */
import type { DispatchOptionDef } from '../schema/directiveEventSchema';

export interface ActiveDispatchModalSnap {
  eventId: string;
  code: string;
  title: string;
  dateIso: string;
  dateHint: string;
  locationZh: string;
  targetTag: string;
  stampZh: string;
  bodyZh: string;
  options: readonly DispatchOptionDef[];
}

export interface ResolvedEventRecord {
  eventId: string;
  tick: number;
  actorTag: string;
  optionId: string;
}

export interface EventEngineSnapshot {
  pending: ActiveDispatchModalSnap | null;
  pendingCount: number;
  firedIds: string[];
  recentResolved: ResolvedEventRecord[];
}
