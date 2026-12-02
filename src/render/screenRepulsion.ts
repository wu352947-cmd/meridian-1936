/**
 * Deterministic O(n) average / O(n log n) spatial-hash screen-space repulsion &
 * camera pan fast-path helpers for Sandbox Batch S2. Pure TypeScript (zero Pixi deps).
 */
import { LOD_THRESHOLDS, type CameraViewport, type UnitLodTier } from './lodDefines';

export interface RepulsionBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RepulsionOptions {
  padX?: number;
  padY?: number;
  maxIter?: number;
}

/**
 * Resolve screen-space overlaps among visible counter boxes using a deterministic spatial hash grid.
 * Because boxes are inserted in index order 0..n-1 and each box i checks only j > i via a
 * generation-stamped dedup buffer, results are 100% deterministic with O(n) average cost.
 */
export function applySpatialGridRepulsion(
  boxes: RepulsionBox[],
  opts?: RepulsionOptions,
): number {
  const n = boxes.length;
  if (n < 2) return 0;

  const padX = opts?.padX ?? 5;
  const padY = opts?.padY ?? 6;
  const maxIter = opts?.maxIter ?? 12;

  let maxW = 46;
  let maxH = 31;
  for (let i = 0; i < n; i++) {
    const b = boxes[i]!;
    if (b.w > maxW) maxW = b.w;
    if (b.h > maxH) maxH = b.h;
  }
  const cellW = Math.max(32, maxW + padX + 4);
  const cellH = Math.max(24, maxH + padY + 4);
  const invW = 1 / cellW;
  const invH = 1 / cellH;

  const cells = new Map<number, number[]>();
  const seenStamp = new Int32Array(n);
  let stamp = 0;
  let iterations = 0;

  for (let iter = 0; iter < maxIter; iter++) {
    iterations += 1;
    cells.clear();

    // Populate grid in strictly ascending index order (0..n-1)
    for (let i = 0; i < n; i++) {
      const b = boxes[i]!;
      const halfW = b.w * 0.5 + padX * 0.5;
      const halfH = b.h * 0.5 + padY * 0.5;
      const cx0 = Math.floor((b.x - halfW) * invW);
      const cx1 = Math.floor((b.x + halfW) * invW);
      const cy0 = Math.floor((b.y - halfH) * invH);
      const cy1 = Math.floor((b.y + halfH) * invH);
      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const key = (cx + 16384) * 65536 + (cy + 16384);
          let list = cells.get(key);
          if (!list) {
            list = [];
            cells.set(key, list);
          }
          list.push(i);
        }
      }
    }

    let movedAny = false;
    for (let i = 0; i < n; i++) {
      const a = boxes[i]!;
      const halfW = a.w * 0.5 + padX * 0.5;
      const halfH = a.h * 0.5 + padY * 0.5;
      const cx0 = Math.floor((a.x - halfW) * invW);
      const cx1 = Math.floor((a.x + halfW) * invW);
      const cy0 = Math.floor((a.y - halfH) * invH);
      const cy1 = Math.floor((a.y + halfH) * invH);
      stamp += 1;

      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const list = cells.get((cx + 16384) * 65536 + (cy + 16384));
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const j = list[k]!;
            if (j <= i || seenStamp[j] === stamp) continue;
            seenStamp[j] = stamp;

            const b = boxes[j]!;
            const minDx = (a.w + b.w) * 0.5 + padX;
            const minDy = (a.h + b.h) * 0.5 + padY;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const ox = minDx - Math.abs(dx);
            const oy = minDy - Math.abs(dy);
            if (ox > 0 && oy > 0) {
              movedAny = true;
              if (ox < oy) {
                const dir = dx === 0 ? ((i + j) % 2 === 0 ? 1 : -1) : Math.sign(dx);
                a.x -= dir * ox * 0.52;
                b.x += dir * ox * 0.52;
              } else {
                const dir = dy === 0 ? ((i + j) % 2 === 0 ? 1 : -1) : Math.sign(dy);
                a.y -= dir * oy * 0.52;
                b.y += dir * oy * 0.52;
              }
            }
          }
        }
      }
    }
    if (!movedAny) break;
  }
  return iterations;
}

export interface PanDecision {
  kind: 'skip' | 'pan_shift' | 'full_rebuild';
  dxScreen: number;
  dyScreen: number;
}

/** Decide whether a camera update can be skipped, handled via O(1) container pan shift, or needs full rebuild. */
export function evaluateCameraRebuildPolicy(
  hasBuilt: boolean,
  dataDirty: boolean,
  builtCam: CameraViewport,
  prevCam: CameraViewport,
  nextCam: CameraViewport,
  builtLod: UnitLodTier | null,
  nextLod: UnitLodTier,
  panMarginPx = LOD_THRESHOLDS.PAN_FAST_PATH_MARGIN_PX,
): PanDecision {
  if (!hasBuilt || dataDirty || builtLod !== nextLod) {
    return { kind: 'full_rebuild', dxScreen: 0, dyScreen: 0 };
  }
  if (builtCam.zoom !== nextCam.zoom || builtCam.vw !== nextCam.vw || builtCam.vh !== nextCam.vh) {
    return { kind: 'full_rebuild', dxScreen: 0, dyScreen: 0 };
  }
  if (prevCam.x === nextCam.x && prevCam.y === nextCam.y && prevCam.zoom === nextCam.zoom) {
    return { kind: 'skip', dxScreen: 0, dyScreen: 0 };
  }
  const dxScreen = (builtCam.x - nextCam.x) * nextCam.zoom;
  const dyScreen = (builtCam.y - nextCam.y) * nextCam.zoom;
  if (Math.abs(dxScreen) <= panMarginPx && Math.abs(dyScreen) <= panMarginPx) {
    return { kind: 'pan_shift', dxScreen, dyScreen };
  }
  return { kind: 'full_rebuild', dxScreen: 0, dyScreen: 0 };
}
