/**
 * PixiJS dashed route preview & Shift-waypoint layer (world-space dashed line + screen-space crisp day pills).
 */
import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { EuropeMapMeta, ProvinceRecord } from '../types/map';
import type { RoutePreviewSpec } from '../ui/combatOrderHelper';

const TOTAL_LABEL_STYLE = new TextStyle({
  fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif',
  fontSize: 11.5,
  fontWeight: '700',
  fill: '#FFF6DF',
});

const LEG_LABEL_STYLE = new TextStyle({
  fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif',
  fontSize: 10,
  fontWeight: '600',
  fill: '#F4DFB0',
});

const WP_NUM_STYLE = new TextStyle({
  fontFamily: 'MeridianMono, "JetBrains Mono", monospace',
  fontSize: 9.5,
  fontWeight: '700',
  fill: '#1D1712',
});

export class RoutePreviewLayer {
  readonly worldRoot = new Container();
  readonly screenRoot = new Container();

  private readonly routeG = new Graphics();
  private readonly badgeGroup = new Container();
  private readonly provById = new Map<number, ProvinceRecord>();
  private spec: RoutePreviewSpec | null = null;
  private hideTargetPill = false;
  private cam = { x: 1880, y: 1580, zoom: 1.0, vw: 1440, vh: 900 };

  constructor(meta: EuropeMapMeta) {
    for (const p of meta.provinces) this.provById.set(p.id, p);
    this.worldRoot.addChild(this.routeG);
    this.screenRoot.addChild(this.badgeGroup);
  }

  setVisible(visible: boolean): void {
    this.worldRoot.visible = visible;
    this.screenRoot.visible = visible;
  }

  setPreview(spec: RoutePreviewSpec | null, hideTargetPill = false): void {
    this.spec = spec;
    this.hideTargetPill = hideTargetPill;
    this.redrawWorld();
    this.redrawBadges();
  }

  updateCamera(camX: number, camY: number, zoom: number, vw: number, vh: number): void {
    const zoomChanged = Math.abs(zoom - this.cam.zoom) >= 0.015;
    this.cam = { x: camX, y: camY, zoom, vw, vh };
    if (this.spec) {
      if (zoomChanged) this.redrawWorld();
      this.redrawBadges();
    }
  }

  private toScreen(wx: number, wy: number): [number, number] {
    const { x, y, zoom, vw, vh } = this.cam;
    return [vw * 0.5 + (wx - x) * zoom, vh * 0.5 + (wy - y) * zoom];
  }

  private drawDashedPolyline(pts: Array<[number, number]>, color: number, inv: number): void {
    const dashLen = 10 * inv;
    const gapLen = 6 * inv;
    const drawPass = (width: number, col: number, alpha: number) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, y0] = pts[i]!;
        const [x1, y1] = pts[i + 1]!;
        const segLen = Math.hypot(x1 - x0, y1 - y0);
        if (segLen < 1) continue;
        const ux = (x1 - x0) / segLen;
        const uy = (y1 - y0) / segLen;
        let d = 0;
        while (d < segLen) {
          const dEnd = Math.min(segLen, d + dashLen);
          this.routeG.moveTo(x0 + ux * d, y0 + uy * d).lineTo(x0 + ux * dEnd, y0 + uy * dEnd);
          d += dashLen + gapLen;
        }
      }
      this.routeG.stroke({ width, color: col, alpha, cap: 'round' });
    };
    drawPass(5.2 * inv, 0x18130e, 0.72);
    drawPass(2.7 * inv, color, 0.96);
  }

  private redrawWorld(): void {
    this.routeG.clear();
    if (!this.spec || this.spec.fullPathProvIds.length < 2) return;
    const inv = 1 / Math.max(0.75, Math.min(3.2, this.cam.zoom));
    const pts: Array<[number, number]> = [];
    for (const pid of this.spec.fullPathProvIds) {
      const p = this.provById.get(pid);
      if (p) pts.push([p.cx, p.cy]);
    }
    if (pts.length < 2) return;

    const lineCol = this.spec.isAttack ? 0xd94b3b : 0xf0c96d;
    this.drawDashedPolyline(pts, lineCol, inv);

    // Arrowhead at final target
    const prev = pts[pts.length - 2]!;
    const end = pts[pts.length - 1]!;
    const dx = end[0] - prev[0];
    const dy = end[1] - prev[1];
    const len = Math.max(1, Math.hypot(dx, dy));
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const hs = 10.5 * inv;
    this.routeG
      .poly([
        end[0] + ux * 2 * inv, end[1] + uy * 2 * inv,
        end[0] - ux * hs + nx * hs * 0.62, end[1] - uy * hs + ny * hs * 0.62,
        end[0] - ux * hs - nx * hs * 0.62, end[1] - uy * hs - ny * hs * 0.62,
      ])
      .fill({ color: lineCol, alpha: 0.98 })
      .stroke({ width: 1.4 * inv, color: 0x1a1511, alpha: 0.9 });

    // Intermediate Shift waypoint rings
    for (const wpId of this.spec.waypointProvIds) {
      const wp = this.provById.get(wpId);
      if (!wp) continue;
      this.routeG.circle(wp.cx, wp.cy, 6.5 * inv).fill(0xf2c86b).stroke({ width: 1.8 * inv, color: 0x1a1511 });
    }
  }

  private redrawBadges(): void {
    this.badgeGroup.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (!this.spec) return;

    const multiLeg = this.spec.legs.length > 1;
    // Per-leg waypoint pins + leg duration badges
    if (multiLeg) {
      for (let i = 0; i < this.spec.legs.length - 1; i++) {
        const leg = this.spec.legs[i]!;
        const wp = this.provById.get(leg.toProvId);
        if (!wp) continue;
        const [sx, sy] = this.toScreen(wp.cx, wp.cy);
        const cont = new Container();
        const g = new Graphics();
        g.circle(0, 0, 8).fill(0xf2c86b).stroke({ width: 1.4, color: 0x1a1511 });
        const num = new Text({ text: String(i + 1), style: WP_NUM_STYLE });
        num.resolution = 2;
        num.anchor.set(0.5, 0.5);

        const legTxt = `途经${i + 1} · 约${leg.days}天`;
        const bw = Math.max(66, legTxt.length * 8.6 + 12);
        g.roundRect(-bw * 0.5, -28, bw, 17, 4)
          .fill({ color: 0x1e1812, alpha: 0.93 })
          .stroke({ width: 1.0, color: 0xc9a455 });
        const label = new Text({ text: legTxt, style: LEG_LABEL_STYLE });
        label.resolution = 2;
        label.anchor.set(0.5, 0.5);
        label.position.set(0, -19.5);
        cont.addChild(g, num, label);
        cont.position.set(Math.round(sx), Math.round(sy));
        this.badgeGroup.addChild(cont);
      }
    }

    // Final destination ETA badge ("约 N 天" / "共约 N 天 · 再点确认"), lifted clear above province counters
    if (this.hideTargetPill) return;
    const tgt = this.provById.get(this.spec.targetProvId);
    if (!tgt) return;
    const [tx, ty] = this.toScreen(tgt.cx, tgt.cy);
    const prefix = multiLeg ? `共约 ${this.spec.totalDays} 天` : `约 ${this.spec.totalDays} 天`;
    const suffix = this.spec.awaitingConfirm ? ' · 再点确认' : '';
    const text = `${this.spec.isAttack ? '进攻 ' : ''}${prefix}${suffix}`;
    const pillW = Math.max(68, text.length * 9.8 + 16);
    const cont = new Container();
    const g = new Graphics();
    const borderCol = this.spec.isAttack ? 0xd95745 : 0xe5c068;
    const pillTop = -54;
    g.moveTo(0, pillTop + 22).lineTo(0, -28).stroke({ width: 1.25, color: borderCol, alpha: 0.85 });
    g.roundRect(-pillW * 0.5, pillTop, pillW, 22, 5)
      .fill({ color: 0x1b1510, alpha: 0.95 })
      .stroke({ width: 1.35, color: borderCol });
    const lbl = new Text({ text, style: TOTAL_LABEL_STYLE });
    lbl.resolution = 2;
    lbl.anchor.set(0.5, 0.5);
    lbl.position.set(0, pillTop + 11);
    cont.addChild(g, lbl);
    cont.position.set(Math.round(tx), Math.round(ty));
    this.badgeGroup.addChild(cont);
  }
}
