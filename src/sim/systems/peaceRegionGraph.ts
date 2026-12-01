/**
 * Deterministic Region-Level Adjacency & Zero-Landlocked-Enclave Contiguity Checker (Carbon §4.14).
 * Built once from static 1936 province adjacency & region definitions.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { getSimProvince } from '../data/provinces1936';
import { getRegionDef, getRegionDefByProvince, REGIONS_1936 } from '../data/regions1936';

const REGION_ADJ = new Map<number, Set<number>>();
const REGION_VP = new Map<number, number>();
const REGION_COASTAL = new Map<number, boolean>();

function ensureGraph(): void {
  if (REGION_ADJ.size > 0) return;
  for (const r of REGIONS_1936) {
    REGION_ADJ.set(r.id, new Set<number>());
    let vpSum = 0;
    let coastal = r.isCoastal;
    for (const pid of r.provinceIds) {
      const p = getSimProvince(pid);
      if (!p) continue;
      vpSum += p.vp;
      if (p.isCoastal) coastal = true;
    }
    REGION_VP.set(r.id, vpSum);
    REGION_COASTAL.set(r.id, coastal);
  }
  for (const r of REGIONS_1936) {
    const adj = REGION_ADJ.get(r.id)!;
    for (const pid of r.provinceIds) {
      const p = getSimProvince(pid);
      if (!p) continue;
      for (const nid of p.neighbors) {
        const nbReg = getRegionDefByProvince(nid);
        if (nbReg && nbReg.id !== r.id) adj.add(nbReg.id);
      }
    }
  }
}

export function getRegionNeighbors(regionId: number): ReadonlySet<number> {
  ensureGraph();
  return REGION_ADJ.get(regionId) ?? new Set<number>();
}

export function getRegionVp(regionId: number): number {
  ensureGraph();
  return REGION_VP.get(regionId) ?? 0;
}

export function isRegionCoastal(regionId: number): boolean {
  ensureGraph();
  return REGION_COASTAL.get(regionId) ?? false;
}

/**
 * Strict contiguity rule for annexing regionId:
 * Permitted iff (a) adjacent to a region already owned/claimed by victorTag, OR
 * (b) regionId is coastal AND victorTag already owns/claims at least one coastal region.
 * Strictly forbids inland landlocked enclaves (Border Gore).
 */
export function canVictorAnnexContiguously(
  victorTag: string,
  regionId: number,
  plannedOwnerByRegion: ReadonlyMap<number, string>,
): boolean {
  ensureGraph();
  const adj = REGION_ADJ.get(regionId);
  if (adj) {
    for (const nbId of adj) {
      if (plannedOwnerByRegion.get(nbId) === victorTag) return true;
    }
  }
  if (isRegionCoastal(regionId)) {
    for (const [rid, owner] of plannedOwnerByRegion.entries()) {
      if (owner === victorTag && isRegionCoastal(rid)) return true;
    }
  }
  return false;
}

/**
 * Audit helper: returns IDs of any disconnected landlocked enclave regions owned by `tag`.
 * A connected component is valid if it is the largest (homeland) component OR has coastal port access.
 */
export function findLandlockedEnclaves(
  tag: string,
  ownerByRegion: ReadonlyMap<number, string>,
): number[] {
  ensureGraph();
  const owned: number[] = [];
  for (const [rid, ow] of ownerByRegion.entries()) {
    if (ow === tag) owned.push(rid);
  }
  if (owned.length <= 1) return [];
  const ownedSet = new Set(owned);
  const visited = new Set<number>();
  const comps: number[][] = [];

  for (const start of owned.sort((a, b) => a - b)) {
    if (visited.has(start)) continue;
    const comp: number[] = [];
    const stack = [start];
    visited.add(start);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      comp.push(cur);
      for (const nb of getRegionNeighbors(cur)) {
        if (ownedSet.has(nb) && !visited.has(nb)) {
          visited.add(nb);
          stack.push(nb);
        }
      }
    }
    comps.push(comp);
  }

  if (comps.length <= 1) return [];
  comps.sort((a, b) => b.length - a.length || a[0]! - b[0]!);
  const enclaves: number[] = [];
  for (let i = 1; i < comps.length; i++) {
    const comp = comps[i]!;
    const hasPort = comp.some((rid) => isRegionCoastal(rid));
    if (!hasPort) enclaves.push(...comp);
  }
  return enclaves.sort((a, b) => a - b);
}

export function calcRegionAnnexCost(regionId: number, hasCore: boolean): number {
  ensureGraph();
  const r = getRegionDef(regionId);
  if (!r) return 40;
  const facs = r.civ + r.mil + r.doc;
  const vp = getRegionVp(regionId);
  const base = Math.max(16, 18 + facs * 2 + Math.floor(vp / 2));
  return hasCore ? Math.max(8, Math.floor(base / 2)) : base;
}
