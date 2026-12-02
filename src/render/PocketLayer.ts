/**
 * World-space PixiJS PocketLayer: draws ONE clean dashed perimeter ring around each
 * encircled pocket block plus a single handwritten 「被围」 staff seal — zero arrow clutter.
 */
import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { EncircledPocketSnap, EncirclementWarningSnap } from '../sim/systems/combatTypes';
import type { DecodedArc } from './BorderMeshBuilder';
import { extractRegionBoundaryPolylines, type Pt } from './frontlineGeometry';
import { drawPolygonPencilHatch, screenBoxOverlapArea, type ScreenBox } from './FrontlineLabelHelper';

const POCKET_LABEL_STYLE = new TextStyle({
  fontFamily: 'MeridianWenKai, "LXGW WenKai Screen", serif',
  fontSize: 12.5,
  fontWeight: '700',
  fill: '#FDF3E2',
  stroke: { color: '#261411', width: 2.2, join: 'round' },
});

const WARN_LABEL_STYLE = new TextStyle({
  fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif',
  fontSize: 11.5,
  fontWeight: '700',
  fill: '#FFF4D4',
});

function strokeDashedRing(g: Graphics, pts: readonly Pt[], dashLen: number, gapLen: number): void {
  if (pts.length < 2) return;
  let draw = true;
  let rem = dashLen;
  let px = pts[0]![0];
  let py = pts[0]![1];

  for (let i = 1; i < pts.length; i++) {
    const nx = pts[i]![0];
    const ny = pts[i]![1];
    const dx = nx - px;
    const dy = ny - py;
    let segLen = Math.hypot(dx, dy);
    if (segLen < 0.05) continue;
    const ux = dx / segLen;
    const uy = dy / segLen;

    while (segLen > 0) {
      const step = Math.min(rem, segLen);
      const ex = px + ux * step;
      const ey = py + uy * step;
      if (draw) g.moveTo(px, py).lineTo(ex, ey);
      px = ex;
      py = ey;
      segLen -= step;
      rem -= step;
      if (rem <= 0.05) {
        draw = !draw;
        rem = draw ? dashLen : gapLen;
      }
    }
  }
}

export class PocketLayer {
  readonly root = new Container();
  private readonly warningG = new Graphics();
  private readonly ringG = new Graphics();
  private readonly badgeGroup = new Container();
  private readonly arcs: readonly DecodedArc[];
  private pockets: EncircledPocketSnap[] = [];
  private warnings: EncirclementWarningSnap[] = [];
  private playerTag = 'GER';
  private zoom = 1.0;
  private cam = { x: 1880, y: 1580, vw: 1440, vh: 900 };
  private avoidBoxes: readonly ScreenBox[] = [];
  private pulsePhase = Math.PI * 0.5; // Peak brightness in autotest / initial frame

  constructor(arcs: readonly DecodedArc[]) {
    this.arcs = arcs;
    this.root.addChild(this.warningG, this.ringG, this.badgeGroup);
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  setData(
    pockets: EncircledPocketSnap[],
    warnings: EncirclementWarningSnap[] = [],
    playerTag = 'GER',
    avoidBoxes: readonly ScreenBox[] = [],
  ): void {
    this.pockets = pockets;
    this.warnings = warnings;
    this.playerTag = playerTag;
    this.avoidBoxes = avoidBoxes;
    this.redraw();
  }

  updateLod(zoom: number, cam?: { x: number; y: number; vw: number; vh: number }, avoidBoxes?: readonly ScreenBox[]): void {
    const zoomChanged = Math.abs(zoom - this.zoom) >= 0.015;
    this.zoom = zoom;
    if (cam) this.cam = cam;
    if (avoidBoxes) this.avoidBoxes = avoidBoxes;
    if (zoomChanged || avoidBoxes) this.redraw();
  }

  advancePulse(dtSec: number): void {
    if (!this.root.visible || this.warnings.length === 0) return;
    this.pulsePhase = (this.pulsePhase + dtSec * 3.2) % (Math.PI * 2);
    this.redrawWarningsOnly();
  }

  private toScreen(wx: number, wy: number): [number, number] {
    return [this.cam.vw * 0.5 + (wx - this.cam.x) * this.zoom, this.cam.vh * 0.5 + (wy - this.cam.y) * this.zoom];
  }

  private pickBadgeWorldPos(
    cx: number,
    cy: number,
    bw: number,
    bh: number,
    used: ScreenBox[],
    preferCenter = false,
  ): [number, number] {
    const [sx0, sy0] = this.toScreen(cx, cy);
    const inv = 1 / Math.max(0.42, this.zoom);
    const offs: Array<[number, number]> = preferCenter
      ? [
          [0, 0],
          [0, -28],
          [0, 28],
          [bw * 0.5 + 24, 0],
          [-bw * 0.5 - 24, 0],
          [0, -54],
          [0, 54],
          [bw * 0.5 + 36, -32],
          [-bw * 0.5 - 36, -32],
          [bw * 0.5 + 36, 32],
          [-bw * 0.5 - 36, 32],
        ]
      : [
          [0, -34],
          [0, 34],
          [bw * 0.5 + 34, -22],
          [-bw * 0.5 - 34, -22],
          [bw * 0.5 + 34, 24],
          [-bw * 0.5 - 34, 24],
          [0, -64],
          [0, 64],
          [bw * 0.5 + 52, -48],
          [-bw * 0.5 - 52, -48],
        ];
    let bestWx = cx;
    let bestWy = preferCenter ? cy : cy - 34 * inv;
    let bestBox: ScreenBox = [sx0 - bw * 0.5, sy0 - 34 - bh * 0.5, sx0 + bw * 0.5, sy0 - 34 + bh * 0.5];
    let bestCost = Infinity;
    for (const [ox, oy] of offs) {
      const sx = sx0 + ox;
      const sy = sy0 + oy;
      const box: ScreenBox = [sx - bw * 0.5, sy - bh * 0.5, sx + bw * 0.5, sy + bh * 0.5];
      let cost = Math.hypot(ox, oy) * 0.4;
      if (box[0] < 18 || box[2] > this.cam.vw - 18 || box[1] < 72 || box[3] > this.cam.vh - 110) cost += 24000;
      for (const ab of this.avoidBoxes) {
        const a = screenBoxOverlapArea(box, ab, 6);
        if (a > 0) cost += 100000 + a * 120;
      }
      for (const ub of used) {
        const a = screenBoxOverlapArea(box, ub, 5);
        if (a > 0) cost += 90000 + a * 100;
      }
      if (cost < bestCost) {
        bestCost = cost;
        bestBox = box;
        bestWx = cx + ox * inv;
        bestWy = cy + oy * inv;
      }
    }
    used.push(bestBox);
    return [bestWx, bestWy];
  }

  private redrawWarningsOnly(): void {
    this.warningG.clear();
    if (!this.root.visible || this.warnings.length === 0) return;
    const s = 1 / Math.pow(Math.max(0.55, this.zoom), 0.58);
    const pulse = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(this.pulsePhase));
    const relevant = this.warnings.filter((w) => w.victimTag === this.playerTag || w.attackerTag === this.playerTag);

    for (const w of relevant) {
      const rings = extractRegionBoundaryPolylines(this.arcs, new Set([w.gapProvId]), true);
      for (const pts of rings) {
        if (pts.length < 3) continue;
        const flat: number[] = [];
        for (const [x, y] of pts) flat.push(x, y);
        // Soft amber pulse wash inside bottleneck province
        this.warningG.poly(flat).fill({ color: 0xf0a629, alpha: 0.14 + 0.12 * pulse });
        // Bold dark-ink + pulsing amber perimeter outline
        this.warningG.poly(flat).stroke({ width: (7.4 + 2.4 * pulse) * s, color: 0x1a120a, alpha: 0.82, join: 'round' });
        this.warningG.poly(flat).stroke({ width: (4.4 + 1.8 * pulse) * s, color: 0xf4ae32, alpha: 0.78 + 0.22 * pulse, join: 'round' });
        this.warningG.poly(flat).stroke({ width: 1.4 * s, color: 0xfff0c2, alpha: 0.72 * pulse, join: 'round' });
      }
    }
  }

  private redraw(): void {
    this.warningG.clear();
    this.ringG.clear();
    this.badgeGroup.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (!this.root.visible || (this.pockets.length === 0 && this.warnings.length === 0)) return;

    this.redrawWarningsOnly();

    const s = 1 / Math.pow(Math.max(0.65, this.zoom), 0.55);
    const inv = 1 / Math.max(0.55, this.zoom);
    const usedBadges: ScreenBox[] = [];

    // Warning map tags for bottleneck provinces relevant to player
    const relevantWarnings = this.warnings.filter(
      (w) => w.victimTag === this.playerTag || w.attackerTag === this.playerTag,
    );
    for (const w of relevantWarnings) {
      const isDef = w.victimTag === this.playerTag;
      const labelStr = isDef
        ? `再失 ${w.gapCount} 省（${w.gapProvNameZh}），${w.brigadeCount} 旅将被合围`
        : `再占 ${w.gapCount} 省（${w.gapProvNameZh}）即合围 ${w.brigadeCount} 旅`;
      const bw = Math.max(150, labelStr.length * 10.6 + 20);
      const bh = 23;
      const [wx, wy] = this.pickBadgeWorldPos(w.cx, w.cy, bw, bh, usedBadges);
      const badge = new Container();
      const bg = new Graphics();
      bg.roundRect(-bw * 0.5 + 1.2, -bh * 0.5 + 1.8, bw, bh, 4.5).fill({ color: 0x120c07, alpha: 0.58 });
      bg.roundRect(-bw * 0.5, -bh * 0.5, bw, bh, 4.5)
        .fill({ color: isDef ? 0x6b2f10 : 0x5c3e0d, alpha: 0.96 })
        .stroke({ width: 1.6, color: 0xf7b93c });
      const txt = new Text({ text: labelStr, style: WARN_LABEL_STYLE });
      txt.resolution = 2;
      txt.anchor.set(0.5, 0.5);
      badge.addChild(bg, txt);
      badge.position.set(wx, wy);
      badge.scale.set(inv);
      this.badgeGroup.addChild(badge);
    }

    for (const pocket of this.pockets) {
      const rings = extractRegionBoundaryPolylines(this.arcs, new Set(pocket.provinceIds), true);
      // 1. Diagonal staff-ink hatching fill + faint vermilion pressure wash inside pocket
      for (const pts of rings) {
        if (pts.length < 3) continue;
        const flat: number[] = [];
        for (const [x, y] of pts) flat.push(x, y);
        this.ringG.poly(flat).fill({ color: 0x9c281e, alpha: 0.12 });
      }
      drawPolygonPencilHatch(this.ringG, rings, 0x1e1410, 7.2 * s, 1.35 * s, 0.46);

      // 2. Bold vermilion coarse-dashed perimeter ring with ink backing
      for (const pts of rings) {
        strokeDashedRing(this.ringG, pts, 11.5 * s, 6.2 * s);
        this.ringG.stroke({ width: 6.4 * s, color: 0x1a120f, alpha: 0.86, cap: 'round' });
        strokeDashedRing(this.ringG, pts, 11.5 * s, 6.2 * s);
        this.ringG.stroke({ width: 3.8 * s, color: 0xc93828, alpha: 0.98, cap: 'round' });
        strokeDashedRing(this.ringG, pts, 11.5 * s, 6.2 * s);
        this.ringG.stroke({ width: 1.0 * s, color: 0xfae1c4, alpha: 0.62, cap: 'round' });
      }

      // 3. Center countdown badge (perspective-aware: defender "被围 · N 旅 · 剩余 D 天" vs attacker "合围中 · N 旅 · D 天")
      const isAttackerView = pocket.owner !== this.playerTag && pocket.surroundingTag === this.playerTag;
      const bCount = pocket.brigadeCount ?? pocket.brigadeIds.length;
      const remDays = pocket.remainingDays ?? 6;
      const labelStr = isAttackerView
        ? `合围中 · ${bCount} 旅 · ${remDays} 天`
        : `被围 · ${bCount} 旅 · 剩余 ${remDays} 天`;
      const bw = Math.max(126, labelStr.length * 9.8 + 18);
      const bh = 23;
      const [bx, by] = this.pickBadgeWorldPos(pocket.cx, pocket.cy, bw, bh, usedBadges, true);

      const badge = new Container();
      const bg = new Graphics();
      bg.roundRect(-bw * 0.5 + 1.2, -bh * 0.5 + 1.8, bw, bh, 4.5).fill({ color: 0x120c09, alpha: 0.58 });
      bg.roundRect(-bw * 0.5, -bh * 0.5, bw, bh, 4.5)
        .fill({ color: isAttackerView ? 0x2a1d14 : 0x94261c, alpha: 0.96 })
        .stroke({ width: 1.5, color: isAttackerView ? 0xebba5d : 0xf4cc7a });

      const txt = new Text({ text: labelStr, style: POCKET_LABEL_STYLE });
      txt.resolution = 2;
      txt.anchor.set(0.5, 0.5);
      badge.addChild(bg, txt);
      badge.position.set(bx, by);
      badge.scale.set(inv);
      this.badgeGroup.addChild(badge);
    }
  }
}
