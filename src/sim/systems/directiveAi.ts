/**
 * Deterministic AI directive selector (historical preset queue vs alt-history weighted RNG).
 * Pure TypeScript — zero DOM/PIXI references.
 */
import type { SeededRng } from '../core/SeededRng';
import { HISTORICAL_AI_QUEUES } from '../data/directives1936';
import type { DirectiveNodeDef } from '../schema/directiveEventSchema';

export function pickNextAiDirective(
  tag: string,
  availableNodes: readonly DirectiveNodeDef[],
  historicalAi: boolean,
  rng: SeededRng,
): DirectiveNodeDef | null {
  if (availableNodes.length === 0) return null;

  if (historicalAi) {
    const queue = HISTORICAL_AI_QUEUES[tag];
    if (queue) {
      const availById = new Map(availableNodes.map((n) => [n.id, n]));
      for (const id of queue) {
        const hit = availById.get(id);
        if (hit) return hit;
      }
    }
    // Fallback for generic/post-queue nations: highest historical weight, tie-break by id
    let best: DirectiveNodeDef | null = null;
    for (const n of availableNodes) {
      if (n.aiWeight.historical <= 0) continue;
      if (!best || n.aiWeight.historical > best.aiWeight.historical ||
        (n.aiWeight.historical === best.aiWeight.historical && n.id < best.id)) {
        best = n;
      }
    }
    // In historical mode, wait rather than picking alt-history (historical weight <= 0) branches
    return best;
  }

  // Alt-history weighted deterministic RNG roll using aiWeight.alt
  let totalW = 0;
  for (const n of availableNodes) {
    totalW += Math.max(1, n.aiWeight.alt);
  }
  let roll = rng.nextInt(0, Math.max(0, totalW - 1));
  for (const n of availableNodes) {
    roll -= Math.max(1, n.aiWeight.alt);
    if (roll < 0) return n;
  }
  return availableNodes[0] ?? null;
}
