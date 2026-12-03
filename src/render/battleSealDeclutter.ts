/**
 * Pure screen-space battle seal decluttering for dense multi-front campaigns (Sandbox S3 §0).
 * Clusters non-pinned battle seals by screen grid when visible battles exceed threshold;
 * player-involved battles and selected-unit/selected-battle provinces always stay individual.
 * Zero DOM/PIXI dependencies.
 */
import type { ProvinceBattleSnap } from '../sim/systems/combatTypes';
import { LOD_THRESHOLDS } from './lodDefines';

export const BATTLE_SEAL_DECLUTTER = {
  /** Cluster non-pinned seals when on-screen battle count exceeds this threshold. */
  SCREEN_COUNT_THRESHOLD: 24,
  /** Screen-space grid cell size (px) for grouping dense battles. */
  GRID_CELL_PX: 112,
  /** Auto-expand all clusters once zoom enters L2 tactical tier. */
  EXPAND_ZOOM_MIN: LOD_THRESHOLDS.L1_MAX,
  /** Extra px margin around expanded cluster bounds to keep hover stable. */
  HOVER_HOLD_PAD_PX: 48,
} as const;

export interface BattleScreenItem {
  battle: ProvinceBattleSnap;
  px: number;
  py: number;
  pinned: boolean;
}

export interface SingleBattleSealEntry {
  kind: 'single';
  battle: ProvinceBattleSnap;
  px: number;
  py: number;
  pinned: boolean;
}

export interface ClusterBattleSealEntry {
  kind: 'cluster';
  key: string;
  battles: ProvinceBattleSnap[];
  sx: number;
  sy: number;
}

export type BattleSealEntry = SingleBattleSealEntry | ClusterBattleSealEntry;

export interface ClusterHoverBounds {
  key: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ClusterDeclutterResult {
  entries: BattleSealEntry[];
  activeClusterCount: number;
  expandedHoverBounds: ClusterHoverBounds | null;
}

function battleHasAnyBrigade(battle: ProvinceBattleSnap, selectedIds: ReadonlySet<number>): boolean {
  if (selectedIds.size === 0) return false;
  const groups = [
    battle.attackerFront,
    battle.attackerSupport,
    battle.attackerReserves,
    battle.defenderFront,
    battle.defenderSupport,
    battle.defenderReserves,
  ];
  for (const grp of groups) {
    for (let i = 0; i < grp.length; i++) {
      if (selectedIds.has(grp[i]!.brigadeId)) return true;
    }
  }
  return false;
}

export function isBattleSealPinned(
  battle: ProvinceBattleSnap,
  playerTag: string,
  selectedBattleProvId: number | null,
  selectedBrigadeIds: ReadonlySet<number>,
  selectedUnitProvIds: ReadonlySet<number>,
): boolean {
  if (battle.attackerTag === playerTag || battle.defenderTag === playerTag) return true;
  if (selectedBattleProvId !== null && battle.provinceId === selectedBattleProvId) return true;
  if (selectedUnitProvIds.has(battle.provinceId)) return true;
  return battleHasAnyBrigade(battle, selectedBrigadeIds);
}

export function clusterBattleSeals(
  items: readonly BattleScreenItem[],
  opts: {
    zoom: number;
    hoveredClusterKey: string | null;
    threshold?: number;
    cellPx?: number;
  },
): ClusterDeclutterResult {
  const threshold = opts.threshold ?? BATTLE_SEAL_DECLUTTER.SCREEN_COUNT_THRESHOLD;
  const cellPx = Math.max(32, opts.cellPx ?? BATTLE_SEAL_DECLUTTER.GRID_CELL_PX);

  if (opts.zoom > BATTLE_SEAL_DECLUTTER.EXPAND_ZOOM_MIN || items.length <= threshold) {
    return {
      entries: items.map((it) => ({
        kind: 'single',
        battle: it.battle,
        px: it.px,
        py: it.py,
        pinned: it.pinned,
      })),
      activeClusterCount: 0,
      expandedHoverBounds: null,
    };
  }

  const entries: BattleSealEntry[] = [];
  const buckets = new Map<string, BattleScreenItem[]>();

  for (const it of items) {
    if (it.pinned) {
      entries.push({ kind: 'single', battle: it.battle, px: it.px, py: it.py, pinned: true });
      continue;
    }
    const gx = Math.floor(it.px / cellPx);
    const gy = Math.floor(it.py / cellPx);
    const key = `${gx}:${gy}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(it);
  }

  let activeClusterCount = 0;
  let expandedHoverBounds: ClusterHoverBounds | null = null;
  const sortedKeys = [...buckets.keys()].sort();

  for (const key of sortedKeys) {
    const list = buckets.get(key)!;
    if (list.length <= 1) {
      const only = list[0]!;
      entries.push({ kind: 'single', battle: only.battle, px: only.px, py: only.py, pinned: false });
      continue;
    }
    if (opts.hoveredClusterKey === key) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const it of list) {
        entries.push({ kind: 'single', battle: it.battle, px: it.px, py: it.py, pinned: false });
        if (it.px < minX) minX = it.px;
        if (it.py < minY) minY = it.py;
        if (it.px > maxX) maxX = it.px;
        if (it.py > maxY) maxY = it.py;
      }
      const pad = BATTLE_SEAL_DECLUTTER.HOVER_HOLD_PAD_PX;
      expandedHoverBounds = { key, minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
      continue;
    }
    let sumX = 0;
    let sumY = 0;
    for (const it of list) {
      sumX += it.px;
      sumY += it.py;
    }
    entries.push({
      kind: 'cluster',
      key,
      battles: list.map((it) => it.battle),
      sx: Math.round(sumX / list.length),
      sy: Math.round(sumY / list.length),
    });
    activeClusterCount += 1;
  }

  return { entries, activeClusterCount, expandedHoverBounds };
}
