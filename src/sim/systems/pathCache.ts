/**
 * Deterministic Pathfinding Cache & Division-Shared Path Lookup (Sandbox Batch S2).
 * Keyed by (startProvId, goalProvId, ownerTag, rulesVersion, effSpeedTenth, access/hostile/forbid).
 * Invalidates deterministically whenever controller, war, access, or DMZ rules change.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import {
  calcEffectiveSpeedTenth,
  findLandPath,
  findMultiLegLandPath,
  type FindMultiLegPathOptions,
  type FindPathOptions,
  type MultiLegPathResult,
  type PathResult,
} from './pathfinding';

export interface PathCacheStats {
  rulesVersion: number;
  hits: number;
  misses: number;
  invalidations: number;
  entries: number;
}

const MAX_CACHE_ENTRIES = 4096;

function setToSortedKey(set?: ReadonlySet<string | number>): string {
  if (!set || set.size === 0) return '';
  if (set.size === 1) {
    for (const v of set) return String(v);
  }
  const arr: Array<string | number> = [];
  for (const v of set) arr.push(v);
  arr.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return arr.join(',');
}

export class DeterministicPathCache {
  private rulesVersion = 1;
  private cache = new Map<string, PathResult | null>();
  private hits = 0;
  private misses = 0;
  private invalidations = 0;
  /** When true, bypasses cache & runs raw A* directly (used for equivalence testing). */
  legacyBypass = false;

  getRulesVersion(): number {
    return this.rulesVersion;
  }

  /** Invalidate all cached paths (call on province controller, terrain, war, access, or DMZ changes). */
  invalidate(): void {
    this.rulesVersion += 1;
    this.cache.clear();
    this.invalidations += 1;
  }

  reset(): void {
    this.rulesVersion = 1;
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
    this.invalidations = 0;
  }

  getStats(): PathCacheStats {
    return {
      rulesVersion: this.rulesVersion,
      hits: this.hits,
      misses: this.misses,
      invalidations: this.invalidations,
      entries: this.cache.size,
    };
  }

  private makeKey(opts: FindPathOptions): string {
    const effSpd = calcEffectiveSpeedTenth(opts.speedTenth, opts.speedModPermille ?? 0);
    const hKey = setToSortedKey(opts.hostileTags);
    const aKey = setToSortedKey(opts.accessTags);
    const fKey = setToSortedKey(opts.forbiddenProvIds);
    return `${this.rulesVersion}|${opts.ownerTag}|${opts.startProvId}|${opts.goalProvId}|${effSpd}|${hKey}|${aKey}|${fKey}`;
  }

  findLandPath(opts: FindPathOptions): PathResult | null {
    if (this.legacyBypass) {
      this.misses += 1;
      return findLandPath(opts);
    }
    const key = this.makeKey(opts);
    const cached = this.cache.get(key);
    if (cached !== undefined) {
      this.hits += 1;
      return cached ? { path: cached.path.slice(), totalTicksFixed: cached.totalTicksFixed } : null;
    }
    this.misses += 1;
    const res = findLandPath(opts);
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      this.cache.clear();
    }
    this.cache.set(key, res ? { path: res.path.slice(), totalTicksFixed: res.totalTicksFixed } : null);
    return res;
  }

  findMultiLegLandPath(opts: FindMultiLegPathOptions): MultiLegPathResult | null {
    if (this.legacyBypass) {
      return findMultiLegLandPath(opts);
    }
    const { startProvId, waypointProvIds, ownerTag, speedTenth, speedModPermille = 0, hostileTags, accessTags, getController, forbiddenProvIds } = opts;
    if (waypointProvIds.length === 0) return null;
    const cleanedTargets: number[] = [];
    let prev = startProvId;
    for (const wp of waypointProvIds) {
      if (wp === prev) continue;
      cleanedTargets.push(wp);
      prev = wp;
    }
    if (cleanedTargets.length === 0) {
      return { path: [], legs: [], totalTicksFixed: 0, totalTicks: 0, totalDays: 0 };
    }
    const combinedPath: number[] = [];
    const legs: MultiLegPathResult['legs'] = [];
    let totalTicksFixed = 0;
    let cur = startProvId;
    for (const target of cleanedTargets) {
      const leg = this.findLandPath({
        startProvId: cur, goalProvId: target, ownerTag, speedTenth, speedModPermille,
        hostileTags, accessTags, getController, forbiddenProvIds,
      });
      if (!leg) return null;
      combinedPath.push(...leg.path);
      totalTicksFixed += leg.totalTicksFixed;
      const legTicks = Math.ceil(leg.totalTicksFixed / 1000);
      legs.push({
        fromProvId: cur, toProvId: target, path: leg.path,
        ticksFixed: leg.totalTicksFixed, ticks: legTicks,
        days: legTicks > 0 ? Math.max(1, Math.ceil(legTicks / 4)) : 0,
      });
      cur = target;
    }
    const totalTicks = Math.ceil(totalTicksFixed / 1000);
    return {
      path: combinedPath, legs, totalTicksFixed, totalTicks,
      totalDays: totalTicks > 0 ? Math.max(1, Math.ceil(totalTicks / 4)) : 0,
    };
  }
}
