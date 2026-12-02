/**
 * Frontline extraction, even brigade distribution (no gaps), and offensive arrow planning.
 * Respects `manualOverride`: army AI never overwrites player-locked brigades until arrival.
 * Pure TypeScript, zero DOM/PIXI.
 */
import { BRIGADE_TEMPLATES } from '../data/brigadeTemplates';
import { getSimProvince, SIM_PROVINCES } from '../data/provinces1936';
import type { ArmyState, BrigadeState, FrontlineBorderPair, FrontlineOrder, OffensiveArrowOrder } from './armyTypes';
import { findLandPath } from './pathfinding';

export type ControllerResolver = (provId: number) => string;

const defaultController: ControllerResolver = (id) => getSimProvince(id)?.owner ?? '';

/** Build ordered frontline provinces + border pairs between ownerTag and targetTag using live controllers. */
export function buildFrontlineOrder(
  ownerTag: string,
  targetTag: string,
  getController: ControllerResolver = defaultController,
): FrontlineOrder | null {
  if (ownerTag === targetTag) return null;
  const friendlySet = new Set<number>();
  const borderPairs: FrontlineBorderPair[] = [];

  for (const p of SIM_PROVINCES) {
    if (getController(p.id) !== ownerTag) continue;
    for (const nid of p.neighbors) {
      const nb = getSimProvince(nid);
      if (nb && getController(nb.id) === targetTag) {
        friendlySet.add(p.id);
        borderPairs.push({ friendlyProvId: p.id, enemyProvId: nb.id });
      }
    }
  }
  if (friendlySet.size === 0) return null;

  // Order friendly border provinces along contiguous adjacency chains (north-west start)
  const remaining = new Set<number>(friendlySet);
  const ordered: number[] = [];

  while (remaining.size > 0) {
    // Pick endpoint (degree <= 1 inside remaining) or northernmost/westernmost node
    const cands = [...remaining].map((id) => {
      const p = getSimProvince(id)!;
      const deg = p.neighbors.filter((n) => remaining.has(n)).length;
      return { id, deg, cy: p.cy, cx: p.cx };
    });
    cands.sort((a, b) => (a.deg <= 1 ? 0 : 1) - (b.deg <= 1 ? 0 : 1) || a.cy - b.cy || a.cx - b.cx || a.id - b.id);

    let cur: number | undefined = cands[0]!.id;
    while (cur !== undefined) {
      remaining.delete(cur);
      ordered.push(cur);
      const curProv = getSimProvince(cur);
      if (!curProv) break;
      const nexts: number[] = curProv.neighbors
        .filter((n: number) => remaining.has(n))
        .sort((a: number, b: number) => {
          const pa = getSimProvince(a)!;
          const pb = getSimProvince(b)!;
          return pa.cy - pb.cy || pa.cx - pb.cx || a - b;
        });
      cur = nexts[0];
    }
  }

  borderPairs.sort((a, b) => a.friendlyProvId - b.friendlyProvId || a.enemyProvId - b.enemyProvId);
  return { targetTag, friendlyProvIds: ordered, borderPairs };
}

/** Order a set of friendly border province IDs along contiguous adjacency chains (deterministic). */
function orderBorderProvChain(provSet: ReadonlySet<number>): number[] {
  const remaining = new Set<number>(provSet);
  const ordered: number[] = [];
  while (remaining.size > 0) {
    const cands = [...remaining].map((id) => {
      const p = getSimProvince(id);
      const deg = p ? p.neighbors.filter((n) => remaining.has(n)).length : 0;
      return { id, deg, cy: p?.cy ?? 0, cx: p?.cx ?? 0 };
    });
    cands.sort((a, b) => (a.deg <= 1 ? 0 : 1) - (b.deg <= 1 ? 0 : 1) || a.cy - b.cy || a.cx - b.cx || a.id - b.id);
    let cur: number | undefined = cands[0]!.id;
    while (cur !== undefined) {
      remaining.delete(cur);
      ordered.push(cur);
      const curProv = getSimProvince(cur);
      if (!curProv) break;
      const nexts = curProv.neighbors
        .filter((n) => remaining.has(n))
        .sort((a, b) => {
          const pa = getSimProvince(a)!;
          const pb = getSimProvince(b)!;
          return pa.cy - pb.cy || pa.cx - pb.cx || a - b;
        });
      cur = nexts[0];
    }
  }
  return ordered;
}

/** Split a frontline's friendly provinces into contiguous overland-adjacent chains. */
export function splitFrontlineComponents(provIds: readonly number[]): number[][] {
  const set = new Set<number>(provIds);
  const visited = new Set<number>();
  const comps: number[][] = [];
  const sorted = [...set].sort((a, b) => a - b);
  for (const start of sorted) {
    if (visited.has(start)) continue;
    const compSet = new Set<number>([start]);
    visited.add(start);
    const q = [start];
    while (q.length > 0) {
      const cur = getSimProvince(q.shift()!);
      if (!cur) continue;
      for (const nb of cur.neighbors) {
        if (set.has(nb) && !visited.has(nb)) {
          visited.add(nb);
          compSet.add(nb);
          q.push(nb);
        }
      }
    }
    comps.push(orderBorderProvChain(compSet));
  }
  return comps;
}

/**
 * Enforce single continuous frontline per army (Combat Batch B): if border spans disconnected
 * exclaves/segments, pick the single primary contiguous chain (preferring army's live brigades).
 */
export function extractSingleFrontlineChain(
  fl: FrontlineOrder,
  preferredProvIds?: ReadonlySet<number>,
): FrontlineOrder {
  const comps = splitFrontlineComponents(fl.friendlyProvIds);
  if (comps.length <= 1) {
    const ordered = comps[0] ?? [];
    const keep = new Set(ordered);
    return {
      targetTag: fl.targetTag,
      friendlyProvIds: ordered,
      borderPairs: fl.borderPairs
        .filter((bp) => keep.has(bp.friendlyProvId))
        .sort((a, b) => a.friendlyProvId - b.friendlyProvId || a.enemyProvId - b.enemyProvId),
    };
  }
  const scored = comps.map((c) => {
    const cSet = new Set(c);
    let prefHits = 0;
    if (preferredProvIds) {
      for (const pid of c) if (preferredProvIds.has(pid)) prefHits += 1;
    }
    let pairCount = 0;
    for (const bp of fl.borderPairs) if (cSet.has(bp.friendlyProvId)) pairCount += 1;
    const minId = Math.min(...c);
    return { c, cSet, prefHits, pairCount, minId };
  });
  scored.sort(
    (a, b) =>
      b.prefHits - a.prefHits ||
      b.pairCount - a.pairCount ||
      b.c.length - a.c.length ||
      a.minId - b.minId,
  );
  const best = scored[0]!;
  return {
    targetTag: fl.targetTag,
    friendlyProvIds: best.c,
    borderPairs: fl.borderPairs
      .filter((bp) => best.cSet.has(bp.friendlyProvId))
      .sort((a, b) => a.friendlyProvId - b.friendlyProvId || a.enemyProvId - b.enemyProvId),
  };
}

/** Merge legacy multi-segment frontlines of an army into a single deduplicated frontline order. */
export function mergeLegacyFrontlines(
  segments: readonly FrontlineOrder[],
  preferredProvIds?: ReadonlySet<number>,
): FrontlineOrder | null {
  if (segments.length === 0) return null;
  // Group by targetTag and select dominant targetTag (most friendly provinces, tie-break alphabetically)
  const byTarget = new Map<string, { provs: Set<number>; pairs: Map<string, FrontlineBorderPair> }>();
  for (const seg of segments) {
    if (!seg || !seg.targetTag) continue;
    let bucket = byTarget.get(seg.targetTag);
    if (!bucket) {
      bucket = { provs: new Set<number>(), pairs: new Map<string, FrontlineBorderPair>() };
      byTarget.set(seg.targetTag, bucket);
    }
    for (const pid of seg.friendlyProvIds) bucket.provs.add(pid);
    for (const bp of seg.borderPairs) {
      bucket.provs.add(bp.friendlyProvId);
      bucket.pairs.set(`${bp.friendlyProvId}:${bp.enemyProvId}`, {
        friendlyProvId: bp.friendlyProvId,
        enemyProvId: bp.enemyProvId,
      });
    }
  }
  if (byTarget.size === 0) return null;
  const ranked = [...byTarget.entries()].sort(
    (a, b) => b[1].provs.size - a[1].provs.size || a[0].localeCompare(b[0]),
  );
  const [targetTag, best] = ranked[0]!;
  if (best.provs.size === 0) return null;
  const merged: FrontlineOrder = {
    targetTag,
    friendlyProvIds: orderBorderProvChain(best.provs),
    borderPairs: [...best.pairs.values()].sort(
      (a, b) => a.friendlyProvId - b.friendlyProvId || a.enemyProvId - b.enemyProvId,
    ),
  };
  return extractSingleFrontlineChain(merged, preferredProvIds);
}

/** Short army label for compact midpoint arrow tags (e.g. "第1东方集团军" -> "第1东方"). */
export function shortenArmyNameZh(nameZh: string): string {
  const trimmed = nameZh.trim().replace(/(野战)?(集团军|方面军|集群|军团|先锋)$/, '');
  return trimmed.length > 0 ? trimmed.slice(0, 6) : nameZh.slice(0, 6);
}

/** Partition owner's provinces into overland-connected components using live controllers. */
function getFriendlyComponentMap(
  ownerTag: string,
  getController: ControllerResolver = defaultController,
): Map<number, number> {
  const comp = new Map<number, number>();
  let cid = 0;
  for (let i = 0; i < SIM_PROVINCES.length; i++) {
    const p = SIM_PROVINCES[i]!;
    if (getController(p.id) !== ownerTag || comp.has(p.id)) continue;
    const q = [p.id];
    let qHead = 0;
    comp.set(p.id, cid);
    while (qHead < q.length) {
      const cur = getSimProvince(q[qHead++]!)!;
      for (const nbId of cur.neighbors) {
        if (comp.has(nbId)) continue;
        const nb = getSimProvince(nbId);
        if (nb && getController(nb.id) === ownerTag) {
          comp.set(nbId, cid);
          q.push(nbId);
        }
      }
    }
    cid += 1;
  }
  return comp;
}

/**
 * Evenly assign non-manualOverride brigades of an army to frontline provinces within each
 * reachable land component so no border province is left empty when brigades >= provinces.
 */
export function computeFrontlineAssignments(
  frontline: FrontlineOrder,
  armyBrigades: readonly BrigadeState[],
  ownerTag: string,
  getController: ControllerResolver = defaultController,
  getSupplyCap?: (provId: number) => number,
  compCache?: Map<string, Map<number, number>>,
): Map<number, number> {
  const assignments = new Map<number, number>();
  const eligible = armyBrigades.filter((b) => !b.manualOverride && b.inCombatBattleId === null && !b.retreating);
  if (eligible.length === 0 || frontline.friendlyProvIds.length === 0) return assignments;

  let compMap = compCache?.get(ownerTag);
  if (!compMap) {
    compMap = getFriendlyComponentMap(ownerTag, getController);
    compCache?.set(ownerTag, compMap);
  }
  const provsByComp = new Map<number, number[]>();
  for (const pid of frontline.friendlyProvIds) {
    const c = compMap.get(pid) ?? -1;
    const arr = provsByComp.get(c) ?? [];
    arr.push(pid);
    provsByComp.set(c, arr);
  }

  const brigsByComp = new Map<number, BrigadeState[]>();
  for (const b of eligible) {
    const c = compMap.get(b.provinceId) ?? -1;
    const arr = brigsByComp.get(c) ?? [];
    arr.push(b);
    brigsByComp.set(c, arr);
  }

  for (const [c, frontProvs] of provsByComp.entries()) {
    const brigs = brigsByComp.get(c);
    if (!brigs || brigs.length === 0) continue;

    // Build supply-cap-aware target slot list: round-robin spread without overfilling N >= Cap_p
    const slots: number[] = [];
    if (brigs.length >= frontProvs.length) {
      const assignedCount = new Map<number, number>();
      let round = 0;
      while (slots.length < brigs.length) {
        let addedAny = false;
        for (const pid of frontProvs) {
          if (slots.length >= brigs.length) break;
          const cap = getSupplyCap ? Math.max(1, getSupplyCap(pid)) : 999;
          const cur = assignedCount.get(pid) ?? 0;
          if (cur < cap) {
            slots.push(pid);
            assignedCount.set(pid, cur + 1);
            addedAny = true;
          }
        }
        if (!addedAny) break; // All frontline provinces reached Cap_p; do NOT keep stacking overflow
        round += 1;
        if (round > 32) break;
      }
    } else {
      for (let i = 0; i < brigs.length; i++) {
        const idx = Math.floor((i * frontProvs.length) / brigs.length);
        slots.push(frontProvs[idx]!);
      }
    }

    // Deterministic nearest-distance matching (minimizes travel while strictly respecting supply cap)
    const freeBrigs = [...brigs].sort((a, b) => a.id - b.id);
    for (const targetProvId of slots) {
      if (freeBrigs.length === 0) break;
      const tp = getSimProvince(targetProvId)!;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < freeBrigs.length; i++) {
        const bp = getSimProvince(freeBrigs[i]!.provinceId)!;
        const d = Math.hypot(bp.cx - tp.cx, bp.cy - tp.cy);
        if (d < bestDist || (d === bestDist && freeBrigs[i]!.id < freeBrigs[bestIdx]!.id)) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const chosen = freeBrigs.splice(bestIdx, 1)[0]!;
      assignments.set(chosen.id, targetProvId);
    }
  }
  return assignments;
}

export function buildOffensiveArrowOrder(
  id: number,
  army: ArmyState,
  startProvId: number | null,
  targetProvId: number,
  bendOffsetX?: number,
  bendOffsetY?: number,
  getController: ControllerResolver = defaultController,
): OffensiveArrowOrder | null {
  const target = getSimProvince(targetProvId);
  const targetCtrl = target ? getController(target.id) : '';
  if (!target || targetCtrl === army.owner) return null;

  let resolvedStart = startProvId;
  if (resolvedStart === null || getController(resolvedStart) !== army.owner) {
    const candidates = army.frontline?.friendlyProvIds ?? [];
    if (candidates.length === 0) return null;
    resolvedStart = [...candidates].sort((a, b) => {
      const pa = getSimProvince(a)!;
      const pb = getSimProvince(b)!;
      return Math.hypot(pa.cx - target.cx, pa.cy - target.cy) - Math.hypot(pb.cx - target.cx, pb.cy - target.cy) || a - b;
    })[0]!;
  }

  // Compute planning waypoint chain across target nation (strictly for arrow geometry & execution)
  const plan = findLandPath({
    startProvId: resolvedStart,
    goalProvId: targetProvId,
    ownerTag: army.owner,
    speedTenth: BRIGADE_TEMPLATES.INF.speedTenth,
    hostileTags: new Set([targetCtrl]),
    getController,
  });

  return {
    id,
    armyId: army.id,
    targetTag: targetCtrl,
    startProvId: resolvedStart,
    targetProvId,
    waypointProvIds: plan ? [resolvedStart, ...plan.path] : [resolvedStart, targetProvId],
    bendOffsetX,
    bendOffsetY,
    active: true,
  };
}
