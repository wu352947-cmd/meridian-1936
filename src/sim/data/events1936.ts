/**
 * Static loader for the 28 chained European 1936-1945 Urgent Dispatch Events.
 * Pure static JSON import — safe in Web Worker, Node Vitest, and main thread UI.
 */
import rawEvents from '../../../public/data/europe_1936/events.json';
import type { DispatchEventDef } from '../schema/directiveEventSchema';

interface RawEventsBundle {
  version: number;
  events: readonly DispatchEventDef[];
}

const BUNDLE = rawEvents as unknown as RawEventsBundle;

export const DISPATCH_EVENTS_1936: readonly DispatchEventDef[] = BUNDLE.events;

const EVENT_BY_ID = new Map<string, DispatchEventDef>();
for (const ev of DISPATCH_EVENTS_1936) {
  EVENT_BY_ID.set(ev.id, ev);
}

export function getDispatchEventDef(id: string): DispatchEventDef | null {
  return EVENT_BY_ID.get(id) ?? null;
}
