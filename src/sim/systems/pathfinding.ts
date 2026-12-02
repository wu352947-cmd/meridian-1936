/**
 * Deterministic Land A* Shortest Travel-Time Pathfinding (Carbon §4.9.4 + Batch 05 §3).
 * Uses fixed-point tick-permille costs with terrain march speed multipliers and strict
 * prohibition against entering non-hostile foreign territory. Pure TS, zero DOM/PIXI.
 */
import { clampInt, FIXED_SCALE } from '../core/FixedMath';
import { TERRAIN_MARCH_MULT_PERMILLE } from '../data/brigadeTemplates';
import { getSimProvince, type SimProvince } from '../data/provinces1936';

export interface PathResult {
  /** Sequence of province IDs to traverse (excludes startProvId, includes goalProvId). */
  path: number[];
  /** Total march duration in tick-permille (1000 = 1 six-hour tick). */
  totalTicksFixed: number;
}

export interface LegPathSegment {
  fromProvId: number;
  toProvId: number;
  path: number[];
  ticksFixed: number;
  ticks: number;
  days: number;
}

export interface MultiLegPathResult {
  /** Concatenated province sequence (excludes startProvId, includes all waypoints & final goal). */
  path: number[];
  /** Individual leg breakdowns from start through each waypoint to final destination. */
  legs: LegPathSegment[];
  /** Total march duration in tick-permille (1000 = 1 six-hour tick). */
  totalTicksFixed: number;
  /** Exact 6-hour tick count under nominal supply & weather (matches movement overflow). */
  totalTicks: number;
  /** Rounded-up display days (ceil(totalTicks / 4)). */
  totalDays: number;
}

export interface FindMultiLegPathOptions extends Omit<FindPathOptions, 'goalProvId'> {
  waypointProvIds: readonly number[];
}

export interface FindPathOptions {
  startProvId: number;
  goalProvId: number;
  ownerTag: string;
  speedTenth: number;
  speedModPermille?: number;
  /** Optional hostile tags that units are permitted to enter (default: none — own territory only). */
  hostileTags?: ReadonlySet<string>;
  /** Optional military access / allied tags permitting peaceful transit (cannot attack enemies from neutral transit). */
  accessTags?: ReadonlySet<string>;
  /** Optional dynamic province controller resolver (defaults to static 1936 owner). */
  getController?: (provId: number) => string;
  /** Optional forbidden provinces (e.g. Rhineland DMZ prior to ger_rhineland completion). */
  forbiddenProvIds?: ReadonlySet<number>;
}

const DIST_TIME_FACTOR = 2600;

export function calcEffectiveSpeedTenth(speedTenth: number, speedModPermille = 0): number {
  const mult = clampInt(FIXED_SCALE + speedModPermille, 500, 3000);
  return Math.max(10, Math.floor((Math.max(10, speedTenth) * mult) / FIXED_SCALE));
}

export function calcEdgeMarchTicksFixed(
  from: SimProvince,
  to: SimProvince,
  speedTenth: number,
  speedModPermille = 0,
): number {
  const dist = Math.max(10, Math.round(Math.hypot(to.cx - from.cx, to.cy - from.cy)));
  const effSpd = calcEffectiveSpeedTenth(speedTenth, speedModPermille);
  const terrainMult = TERRAIN_MARCH_MULT_PERMILLE[to.terrain] ?? FIXED_SCALE;
  const effRate = Math.max(1, Math.floor((effSpd * terrainMult) / FIXED_SCALE));
  return Math.max(FIXED_SCALE, Math.floor((dist * DIST_TIME_FACTOR) / effRate));
}

function canTraverse(
  prov: SimProvince,
  ownerTag: string,
  hostileTags?: ReadonlySet<string>,
  accessTags?: ReadonlySet<string>,
  getController?: (provId: number) => string,
  forbiddenProvIds?: ReadonlySet<number>,
): boolean {
  if (forbiddenProvIds && forbiddenProvIds.has(prov.id)) return false;
  const ctrl = getController ? getController(prov.id) : prov.owner;
  if (ctrl === ownerTag) return true;
  if (hostileTags && hostileTags.has(ctrl)) return true;
  if (accessTags && accessTags.has(ctrl)) return true;
  return false;
}

export function findLandPath(opts: FindPathOptions): PathResult | null {
  const { startProvId, goalProvId, ownerTag, speedTenth, speedModPermille = 0, hostileTags, accessTags, getController, forbiddenProvIds } = opts;
  const start = getSimProvince(startProvId);
  const goal = getSimProvince(goalProvId);
  if (!start || !goal) return null;
  if (startProvId === goalProvId) {
    return canTraverse(goal, ownerTag, hostileTags, accessTags, getController, forbiddenProvIds) ? { path: [], totalTicksFixed: 0 } : null;
  }
  if (!canTraverse(goal, ownerTag, hostileTags, accessTags, getController, forbiddenProvIds)) return null;

  const maxSpeedTenth = calcEffectiveSpeedTenth(speedTenth, speedModPermille);
  const heuristic = (p: SimProvince): number => {
    const d = Math.round(Math.hypot(goal.cx - p.cx, goal.cy - p.cy));
    return Math.floor((d * DIST_TIME_FACTOR) / maxSpeedTenth);
  };

  const gScore = new Map<number, number>([[startProvId, 0]]);
  const fScore = new Map<number, number>([[startProvId, heuristic(start)]]);
  const cameFrom = new Map<number, number>();
  const closed = new Set<number>();
  const open: number[] = [startProvId];
  const inOpen = new Set<number>([startProvId]);

  while (open.length > 0) {
    // Deterministic min extraction: smallest f, then smallest g, then smallest provId
    let bestIdx = 0;
    let curId = open[0]!;
    let bestF = fScore.get(curId) ?? Infinity;
    let bestG = gScore.get(curId) ?? Infinity;
    for (let i = 1; i < open.length; i++) {
      const id = open[i]!;
      const f = fScore.get(id) ?? Infinity;
      const g = gScore.get(id) ?? Infinity;
      if (f < bestF || (f === bestF && (g < bestG || (g === bestG && id < curId)))) {
        bestIdx = i;
        curId = id;
        bestF = f;
        bestG = g;
      }
    }

    open.splice(bestIdx, 1);
    inOpen.delete(curId);

    if (curId === goalProvId) {
      const path: number[] = [];
      let trace: number | undefined = goalProvId;
      while (trace !== undefined && trace !== startProvId) {
        path.push(trace);
        trace = cameFrom.get(trace);
      }
      path.reverse();
      return { path, totalTicksFixed: gScore.get(goalProvId) ?? 0 };
    }

    closed.add(curId);
    const curProv = getSimProvince(curId)!;
    const curG = gScore.get(curId) ?? 0;

    const curCtrl = getController ? getController(curProv.id) : curProv.owner;
    const inNeutralTransit = curCtrl !== ownerTag && Boolean(accessTags?.has(curCtrl)) && !hostileTags?.has(curCtrl);

    for (const nbId of curProv.neighbors) {
      if (closed.has(nbId)) continue;
      const nb = getSimProvince(nbId);
      if (!nb || !canTraverse(nb, ownerTag, hostileTags, accessTags, getController, forbiddenProvIds)) continue;
      const nbCtrl = getController ? getController(nb.id) : nb.owner;
      // Carbon §4.3: strictly forbid attacking an enemy directly from a neutral transit country
      if (inNeutralTransit && hostileTags?.has(nbCtrl)) continue;

      const stepCost = calcEdgeMarchTicksFixed(curProv, nb, speedTenth, speedModPermille);
      const tentG = curG + stepCost;
      const prevG = gScore.get(nbId);
      if (prevG === undefined || tentG < prevG) {
        cameFrom.set(nbId, curId);
        gScore.set(nbId, tentG);
        fScore.set(nbId, tentG + heuristic(nb));
        if (!inOpen.has(nbId)) {
          open.push(nbId);
          inOpen.add(nbId);
        }
      }
    }
  }

  return null;
}

/**
 * Deterministically splice a multi-waypoint land route via consecutive A* legs.
 * Total ticks (`ceil(totalTicksFixed / 1000)`) matches `stepBrigadesMovementTick` arrival under nominal supply/weather.
 */
export function findMultiLegLandPath(opts: FindMultiLegPathOptions): MultiLegPathResult | null {
  const { startProvId, waypointProvIds, ownerTag, speedTenth, speedModPermille = 0, hostileTags, accessTags, getController, forbiddenProvIds } = opts;
  if (waypointProvIds.length === 0) return null;

  const cleanedTargets: number[] = [];
  let prevTarget = startProvId;
  for (const wp of waypointProvIds) {
    if (wp === prevTarget) continue;
    cleanedTargets.push(wp);
    prevTarget = wp;
  }
  if (cleanedTargets.length === 0) {
    return { path: [], legs: [], totalTicksFixed: 0, totalTicks: 0, totalDays: 0 };
  }

  const combinedPath: number[] = [];
  const legs: LegPathSegment[] = [];
  let totalTicksFixed = 0;
  let cur = startProvId;

  for (const target of cleanedTargets) {
    const leg = findLandPath({
      startProvId: cur,
      goalProvId: target,
      ownerTag,
      speedTenth,
      speedModPermille,
      hostileTags,
      accessTags,
      getController,
      forbiddenProvIds,
    });
    if (!leg) return null;
    combinedPath.push(...leg.path);
    totalTicksFixed += leg.totalTicksFixed;
    const legTicks = Math.ceil(leg.totalTicksFixed / FIXED_SCALE);
    legs.push({
      fromProvId: cur,
      toProvId: target,
      path: leg.path,
      ticksFixed: leg.totalTicksFixed,
      ticks: legTicks,
      days: legTicks > 0 ? Math.max(1, Math.ceil(legTicks / 4)) : 0,
    });
    cur = target;
  }

  const totalTicks = Math.ceil(totalTicksFixed / FIXED_SCALE);
  return {
    path: combinedPath,
    legs,
    totalTicksFixed,
    totalTicks,
    totalDays: totalTicks > 0 ? Math.max(1, Math.ceil(totalTicks / 4)) : 0,
  };
}

/** Estimate total remaining march ticks (ceil integer) for a brigade already mid-path. */
export function estimateRemainingTicks(
  currentProvId: number,
  path: readonly number[],
  moveProgressFixed: number,
  moveEdgeCostFixed: number,
  speedTenth: number,
  speedModPermille = 0,
): number {
  if (path.length === 0) return 0;
  let totalFixed = Math.max(0, moveEdgeCostFixed - moveProgressFixed);
  let prev = getSimProvince(path[0]!);
  for (let i = 1; i < path.length; i++) {
    const next = getSimProvince(path[i]!);
    if (prev && next) {
      totalFixed += calcEdgeMarchTicksFixed(prev, next, speedTenth, speedModPermille);
    }
    prev = next;
  }
  if (totalFixed === 0 && moveEdgeCostFixed === 0) {
    const cur = getSimProvince(currentProvId);
    const first = getSimProvince(path[0]!);
    if (cur && first) totalFixed = calcEdgeMarchTicksFixed(cur, first, speedTenth, speedModPermille);
  }
  return Math.ceil(totalFixed / FIXED_SCALE);
}
