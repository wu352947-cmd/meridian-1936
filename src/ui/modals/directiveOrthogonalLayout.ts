/**
 * Declarative (col, row) grid geometry & guaranteed non-crossing orthogonal SVG connector router
 * for DirectiveTreeModal (Carbon §11 Batch 08: lines NEVER cut across card text).
 */
import type { DirectiveNodeDef } from '../../sim/schema/directiveEventSchema';

export const DIR_CARD_W = 168;
export const DIR_CARD_H = 60;
export const DIR_COL_GAP = 16;
export const DIR_ROW_GAP = 24;
export const DIR_PAD_X = 14;
export const DIR_PAD_Y = 28;
export const DIR_COL_PITCH = DIR_CARD_W + DIR_COL_GAP;
export const DIR_ROW_PITCH = DIR_CARD_H + DIR_ROW_GAP;

export interface CardBox {
  id: string;
  col: number;
  row: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OrthogonalEdge {
  key: string;
  fromId: string;
  toId: string;
  isAnyOf: boolean;
  points: Array<[number, number]>;
  d: string;
}

export interface MutexLink {
  key: string;
  aId: string;
  bId: string;
  x1: number;
  x2: number;
  y: number;
  midX: number;
}

export interface DirectiveTreeGeometry {
  width: number;
  height: number;
  maxCol: number;
  maxRow: number;
  boxes: Map<string, CardBox>;
  edges: OrthogonalEdge[];
  mutexLinks: MutexLink[];
}

export function cardPos(col: number, row: number): { x: number; y: number } {
  return {
    x: DIR_PAD_X + col * DIR_COL_PITCH,
    y: DIR_PAD_Y + row * DIR_ROW_PITCH,
  };
}

function pointsToPath(pts: Array<[number, number]>): string {
  return pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

export function buildDirectiveTreeGeometry(nodes: readonly DirectiveNodeDef[]): DirectiveTreeGeometry {
  let maxCol = 0;
  let maxRow = 0;
  const boxes = new Map<string, CardBox>();
  const occupied = new Set<string>();

  for (const n of nodes) {
    if (n.col > maxCol) maxCol = n.col;
    if (n.row > maxRow) maxRow = n.row;
    const { x, y } = cardPos(n.col, n.row);
    boxes.set(n.id, { id: n.id, col: n.col, row: n.row, x, y, w: DIR_CARD_W, h: DIR_CARD_H });
    occupied.add(`${n.col},${n.row}`);
  }

  const width = DIR_PAD_X * 2 + maxCol * DIR_COL_PITCH + DIR_CARD_W;
  const height = DIR_PAD_Y + maxRow * DIR_ROW_PITCH + DIR_CARD_H + 14;
  const edges: OrthogonalEdge[] = [];

  // Track horizontal gutter lane usage per row so parallel horizontal segments never stack on each other
  const rowLaneCount = new Map<number, number>();
  const allocGutterY = (aboveRow: number): number => {
    const idx = rowLaneCount.get(aboveRow) ?? 0;
    rowLaneCount.set(aboveRow, idx + 1);
    const base = DIR_PAD_Y + aboveRow * DIR_ROW_PITCH + DIR_CARD_H + DIR_ROW_GAP * 0.5;
    const offsets = [0, -4, 4, -8, 8];
    return base + (offsets[idx % offsets.length] ?? 0);
  };

  const hasVerticalObstacle = (col: number, fromRow: number, toRow: number): boolean => {
    for (let r = fromRow + 1; r < toRow; r++) {
      if (occupied.has(`${col},${r}`)) return true;
    }
    return false;
  };

  const addEdge = (fromId: string, toId: string, isAnyOf: boolean): void => {
    const src = boxes.get(fromId);
    const dst = boxes.get(toId);
    if (!src || !dst) return;

    const x1 = src.x + src.w * 0.5;
    const y1 = src.y + src.h;
    const x2 = dst.x + dst.w * 0.5;
    const y2 = dst.y;

    let pts: Array<[number, number]>;
    if (src.col === dst.col && !hasVerticalObstacle(src.col, src.row, dst.row)) {
      pts = [[x1, y1], [x2, y2]];
    } else if (dst.row === src.row + 1) {
      const gy = allocGutterY(src.row);
      pts = [[x1, y1], [x1, gy], [x2, gy], [x2, y2]];
    } else {
      // Multi-row jump: route safely through dedicated empty vertical column corridor if obstructed
      const gyTop = allocGutterY(src.row);
      const gyBot = allocGutterY(dst.row - 1);
      if (!hasVerticalObstacle(dst.col, src.row, dst.row)) {
        pts = [[x1, y1], [x1, gyTop], [x2, gyTop], [x2, y2]];
      } else if (!hasVerticalObstacle(src.col, src.row, dst.row)) {
        pts = [[x1, y1], [x1, gyBot], [x2, gyBot], [x2, y2]];
      } else {
        const goRight = dst.col >= src.col;
        const corridorX = goRight
          ? src.x + src.w + DIR_COL_GAP * 0.5
          : src.x - DIR_COL_GAP * 0.5;
        pts = [[x1, y1], [x1, gyTop], [corridorX, gyTop], [corridorX, gyBot], [x2, gyBot], [x2, y2]];
      }
    }

    edges.push({ key: `${fromId}->${toId}`, fromId, toId, isAnyOf, points: pts, d: pointsToPath(pts) });
  };

  for (const n of nodes) {
    for (const pre of n.prerequisites) addEdge(pre, n.id, false);
    for (const pre of n.anyOfPrerequisites ?? []) addEdge(pre, n.id, true);
  }

  // Unique mutually-exclusive pairs (draw vermilion [!] bridge between cards on same row)
  const seenMutex = new Set<string>();
  const mutexLinks: MutexLink[] = [];
  for (const n of nodes) {
    for (const ex of n.mutuallyExclusive) {
      const k = n.id < ex ? `${n.id}|${ex}` : `${ex}|${n.id}`;
      if (seenMutex.has(k)) continue;
      seenMutex.add(k);
      const ba = boxes.get(n.id);
      const bb = boxes.get(ex);
      if (!ba || !bb) continue;
      const left = ba.x <= bb.x ? ba : bb;
      const right = ba.x <= bb.x ? bb : ba;
      const x1 = left.x + left.w;
      const x2 = right.x;
      const y = left.y + left.h * 0.5;
      mutexLinks.push({ key: k, aId: left.id, bId: right.id, x1, x2, y, midX: (x1 + x2) * 0.5 });
    }
  }

  return { width, height, maxCol, maxRow, boxes, edges, mutexLinks };
}
