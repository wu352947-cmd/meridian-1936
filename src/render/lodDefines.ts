/**
 * Centralized 3-Tier Semantic Zoom LOD Constants, Hysteresis Resolver & Viewport Culling (Sandbox Batch S2).
 * Pure TypeScript — zero PIXI/DOM dependencies so Vitest can test LOD & culling directly.
 */
import type { BrigadeType } from '../sim/data/brigadeTemplates';
import type { DivisionKind } from '../sim/data/divisionKinds';

export type UnitLodTier = 0 | 1 | 2;

export const LOD_THRESHOLDS = {
  /** Far overview L0: zoom < 0.90 (ArmyGroup / Army badges). */
  L0_MAX: 0.9,
  /** Campaign L1: 0.90 <= zoom <= 1.80 (Division cards & ×N师 stacks). */
  L1_MAX: 1.8,
  /** Hysteresis half-band (±0.05) preventing jitter across tier boundaries. */
  HYSTERESIS: 0.05,
  /** Smooth fade-in duration on LOD tier transitions (ms). */
  FADE_MS: 180,
  /** Screen-space margin (px) around viewport for province culling. */
  CULL_MARGIN_PX: 96,
  /** Maximum pan delta (px) before pan fast-path triggers a fresh culled rebuild. */
  PAN_FAST_PATH_MARGIN_PX: 64,
} as const;

/**
 * Resolve semantic zoom tier with ±0.05 hysteresis anti-jitter:
 * - L0 -> L1 when zoom >= 0.95; L1 -> L0 when zoom < 0.85
 * - L1 -> L2 when zoom >  1.85; L2 -> L1 when zoom <= 1.75
 * - Direct jump L0 <-> L2 handled cleanly when zoom crosses both thresholds.
 */
export function resolveUnitLod(zoom: number, prev: UnitLodTier | null): UnitLodTier {
  const { L0_MAX, L1_MAX, HYSTERESIS } = LOD_THRESHOLDS;
  if (prev === null) {
    if (zoom < L0_MAX) return 0;
    if (zoom <= L1_MAX) return 1;
    return 2;
  }
  if (prev === 0) {
    if (zoom > L1_MAX + HYSTERESIS) return 2;
    if (zoom >= L0_MAX + HYSTERESIS) return 1;
    return 0;
  }
  if (prev === 2) {
    if (zoom < L0_MAX - HYSTERESIS) return 0;
    if (zoom <= L1_MAX - HYSTERESIS) return 1;
    return 2;
  }
  // prev === 1
  if (zoom < L0_MAX - HYSTERESIS) return 0;
  if (zoom > L1_MAX + HYSTERESIS) return 2;
  return 1;
}

export function getLodLabelZh(tier: UnitLodTier): string {
  if (tier === 0) return '远景层';
  if (tier === 1) return '战役层';
  return '战术层';
}

export interface CameraViewport {
  x: number;
  y: number;
  zoom: number;
  vw: number;
  vh: number;
}

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Expand viewport into world-space AABB including screen-pixel culling margin. */
export function computeWorldViewportBounds(
  cam: CameraViewport,
  marginPx: number = LOD_THRESHOLDS.CULL_MARGIN_PX,
): WorldBounds {
  const safeZoom = Math.max(0.1, cam.zoom);
  const halfW = (cam.vw * 0.5 + marginPx) / safeZoom;
  const halfH = (cam.vh * 0.5 + marginPx) / safeZoom;
  return {
    minX: cam.x - halfW,
    minY: cam.y - halfH,
    maxX: cam.x + halfW,
    maxY: cam.y + halfH,
  };
}

export function isPointInWorldBounds(wx: number, wy: number, bounds: WorldBounds): boolean {
  return wx >= bounds.minX && wx <= bounds.maxX && wy >= bounds.minY && wy <= bounds.maxY;
}

const KIND_SINGLE_CHAR: Readonly<Record<DivisionKind, string>> = {
  INF_DIV: '步',
  PZ_DIV: '装',
  MOT_DIV: '摩',
  CAV_DIV: '骑',
  MTN_DIV: '山',
  CAV_BDE: '骑',
};

const TYPE_SINGLE_CHAR: Readonly<Record<BrigadeType, string>> = {
  INF: '步',
  ARM: '装',
  MOT: '摩',
  MTN: '山',
  ART: '炮',
  GAR: '守',
};

/** Compact corner designation for L1 division cards (e.g. "第2步兵师" -> "2步", "第1装甲师" -> "1装"). */
export function formatDivisionCornerCode(
  nameZh: string,
  kind?: DivisionKind | null,
  leadType: BrigadeType = 'INF',
): string {
  const suffix = kind ? KIND_SINGLE_CHAR[kind] : TYPE_SINGLE_CHAR[leadType];
  const m = /(\d+)/.exec(nameZh);
  if (m) return `${m[1]}${suffix}`;
  return suffix;
}

/** Deterministic staff-map color palette for L2 same-division brigade grouping outlines & connectors. */
const DIVISION_GROUP_PALETTE: readonly number[] = [
  0xd49b38, // antique brass
  0x4f90b8, // Prussian steel
  0x66a36b, // field olive
  0xc85d46, // staff cinnabar
  0x9a6eb5, // plum ink
  0x3f9a98, // map teal
  0xc97b3e, // sienna ochre
  0x6e85c4, // cobalt ink
];

export function getDivisionGroupColor(divisionId: number): number {
  const idx = Math.abs(divisionId) % DIVISION_GROUP_PALETTE.length;
  return DIVISION_GROUP_PALETTE[idx]!;
}
