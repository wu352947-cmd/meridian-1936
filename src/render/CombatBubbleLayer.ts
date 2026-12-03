/**
 * Screen-space PixiJS CombatBubbleLayer: original vermilion & deep-ink octagonal wax seals
 * bearing hand-coded SVG crossed bayonet rifles and bottom advantage pill, placed cleanly
 * beside unit counters (never covering counters or city names). Click opens BattleReportDrawer.
 */
import { Container, Graphics, Rectangle, Sprite, Text, TextStyle, type Renderer, type Texture } from 'pixi.js';
import { BATTLE_SEAL_SVG_SIZE, CROSSED_BAYONET_RIFLES_SVG } from '../assets/icons/combatIcons';
import { computePincerWidthBonus } from '../sim/systems/battleSummaryHelper';
import type { ProvinceBattleSnap } from '../sim/systems/combatTypes';
import {
  clusterBattleSeals,
  isBattleSealPinned,
  type BattleScreenItem,
  type ClusterHoverBounds,
} from './battleSealDeclutter';
import { LOD_THRESHOLDS } from './lodDefines';
import type { EuropeMapMeta, ProvinceRecord } from '../types/map';

type ScreenBox = [number, number, number, number];
export interface CounterAnchor { sx: number; sy: number; w: number; h: number }

const SCORE_STYLE = new TextStyle({
  fontFamily: 'MeridianMono, "JetBrains Mono", monospace',
  fontSize: 10.5,
  fontWeight: '700',
  fill: '#FAF3E4',
});

const PINCER_BADGE_STYLE = new TextStyle({
  fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif',
  fontSize: 10,
  fontWeight: '700',
  fill: '#FCE8AE',
});

const SEAL_R = 18;
const RIFLE_SCALE = 30.5 / BATTLE_SEAL_SVG_SIZE;
const SEAL_TEX_FRAME = new Rectangle(-26, -26, 52, 52);

interface PooledSealNode {
  root: Container;
  sealSprite: Sprite;
  fallbackWrap: Container;
  overlayG: Graphics;
  scoreTxt: Text;
  pincerTxt: Text;
  lastScoreText: string;
  lastPincerText: string;
}

function octPoints(r: number, ox = 0, oy = 0): number[] {
  const pts: number[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    pts.push(ox + Math.cos(a) * r, oy + Math.sin(a) * r);
  }
  return pts;
}

function overlapArea(a: ScreenBox, b: ScreenBox, pad = 0): number {
  const ox = Math.min(a[2], b[2] + pad) - Math.max(a[0], b[0] - pad);
  const oy = Math.min(a[3], b[3] + pad) - Math.max(a[1], b[1] - pad);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

interface StampHitBox { battle: ProvinceBattleSnap; sx: number; sy: number; r: number }
export interface ClusterHitBox { key: string; battles: ProvinceBattleSnap[]; sx: number; sy: number; r: number }

export class CombatBubbleLayer {
  readonly root = new Container();
  readonly worldPincerRoot = new Container();
  private readonly pincerG = new Graphics();
  private readonly tetherG = new Graphics();
  private readonly sealGroup = new Container();
  private readonly provById = new Map<number, ProvinceRecord>();
  private readonly sealTexCache = new Map<string, Texture>();
  private readonly sealPool: PooledSealNode[] = [];
  private activeSeals = 0;
  private renderer: Renderer | null = null;
  private battles: ProvinceBattleSnap[] = [];
  private playerTag = 'GER';
  private colorblind = false;
  private selectedProvId: number | null = null;
  private selectedBrigadeIds: ReadonlySet<number> = new Set();
  private selectedUnitProvIds: ReadonlySet<number> = new Set();
  private hitBoxes: StampHitBox[] = [];
  private baseHitCoords: Array<[number, number]> = [];
  private clusterHitBoxes: ClusterHitBox[] = [];
  private baseClusterCoords: Array<[number, number]> = [];
  private hoveredClusterKey: string | null = null;
  private expandedHoverBounds: ClusterHoverBounds | null = null;
  private avoidCounters: readonly ScreenBox[] = [];
  private countersByProv: ReadonlyMap<number, CounterAnchor[]> = new Map();
  private avoidLabels: readonly ScreenBox[] = [];
  private cam = { x: 1880, y: 1580, zoom: 1.0, vw: 1440, vh: 900 };
  private builtCam = { x: 1880, y: 1580, zoom: 1.0, vw: 1440, vh: 900 };
  private hasBuilt = false;
  private dataDirty = true;

  constructor(meta: EuropeMapMeta, renderer?: Renderer | null) {
    this.renderer = renderer ?? null;
    for (const p of meta.provinces) this.provById.set(p.id, p);
    this.worldPincerRoot.addChild(this.pincerG);
    this.root.addChild(this.tetherG, this.sealGroup);
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible;
    this.worldPincerRoot.visible = visible;
  }

  setColorblind(enabled: boolean): void {
    if (this.colorblind === enabled) return;
    this.colorblind = enabled;
    this.dataDirty = true;
    this.rebuild();
  }

  setAvoidContext(
    counterBoxes: readonly ScreenBox[],
    countersByProv: ReadonlyMap<number, CounterAnchor[]>,
    labelBoxes: readonly ScreenBox[],
  ): void {
    this.avoidCounters = counterBoxes;
    this.countersByProv = countersByProv;
    this.avoidLabels = labelBoxes;
  }

  setData(
    battles: ProvinceBattleSnap[],
    playerTag: string,
    selectedProvId: number | null,
    selectedBrigadeIds?: ReadonlySet<number>,
    selectedUnitProvIds?: ReadonlySet<number>,
  ): void {
    this.battles = battles;
    this.playerTag = playerTag;
    this.selectedProvId = selectedProvId;
    this.selectedBrigadeIds = selectedBrigadeIds ?? new Set();
    this.selectedUnitProvIds = selectedUnitProvIds ?? new Set();
    this.dataDirty = true;
    this.rebuild();
  }

  updateCamera(camX: number, camY: number, zoom: number, vw: number, vh: number): void {
    const prev = this.cam;
    this.cam = { x: camX, y: camY, zoom, vw, vh };
    if (
      this.hasBuilt &&
      !this.dataDirty &&
      this.builtCam.zoom === zoom &&
      this.builtCam.vw === vw &&
      this.builtCam.vh === vh
    ) {
      if (prev.x === camX && prev.y === camY) return;
      const dxScreen = (this.builtCam.x - camX) * zoom;
      const dyScreen = (this.builtCam.y - camY) * zoom;
      if (Math.abs(dxScreen) <= 48 && Math.abs(dyScreen) <= 48) {
        this.tetherG.position.set(dxScreen, dyScreen);
        this.sealGroup.position.set(dxScreen, dyScreen);
        for (let i = 0; i < this.hitBoxes.length; i++) {
          const base = this.baseHitCoords[i]!;
          const hb = this.hitBoxes[i]!;
          hb.sx = Math.round(base[0] + dxScreen);
          hb.sy = Math.round(base[1] + dyScreen);
        }
        for (let i = 0; i < this.clusterHitBoxes.length; i++) {
          const base = this.baseClusterCoords[i]!;
          const cb = this.clusterHitBoxes[i]!;
          cb.sx = Math.round(base[0] + dxScreen);
          cb.sy = Math.round(base[1] + dyScreen);
        }
        return;
      }
    }
    this.rebuild();
  }

  hitTestPoint(sx: number, sy: number): ProvinceBattleSnap | null {
    if (!this.root.visible) return null;
    for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
      const h = this.hitBoxes[i]!;
      if (Math.abs(sx - h.sx) <= 24 && sy >= h.sy - 21 && sy <= h.sy + 37) return h.battle;
    }
    return null;
  }

  hitTestCluster(sx: number, sy: number): ClusterHitBox | null {
    if (!this.root.visible) return null;
    for (let i = this.clusterHitBoxes.length - 1; i >= 0; i--) {
      const c = this.clusterHitBoxes[i]!;
      if (Math.abs(sx - c.sx) <= 28 && sy >= c.sy - 22 && sy <= c.sy + 32) return c;
    }
    return null;
  }

  setHoverScreenPoint(sx: number | null, sy: number | null): boolean {
    if (!this.root.visible || sx === null || sy === null) {
      if (this.hoveredClusterKey !== null) {
        this.hoveredClusterKey = null;
        this.expandedHoverBounds = null;
        this.dataDirty = true;
        this.rebuild();
        return true;
      }
      return false;
    }
    const direct = this.hitTestCluster(sx, sy);
    let nextKey: string | null = direct ? direct.key : null;
    if (!nextKey && this.hoveredClusterKey && this.expandedHoverBounds) {
      const b = this.expandedHoverBounds;
      if (sx >= b.minX && sx <= b.maxX && sy >= b.minY && sy <= b.maxY) {
        nextKey = this.hoveredClusterKey;
      }
    }
    if (nextKey === this.hoveredClusterKey) return false;
    this.hoveredClusterKey = nextKey;
    this.dataDirty = true;
    this.rebuild();
    return true;
  }

  getPlacedScreenBoxes(): ScreenBox[] {
    const out: ScreenBox[] = this.hitBoxes.map((h) => [h.sx - 24, h.sy - 21, h.sx + 24, h.sy + 37]);
    for (const c of this.clusterHitBoxes) {
      out.push([c.sx - 26, c.sy - 22, c.sx + 26, c.sy + 30]);
    }
    return out;
  }

  private toScreen(wx: number, wy: number): [number, number] {
    const { x, y, zoom, vw, vh } = this.cam;
    return [vw * 0.5 + (wx - x) * zoom, vh * 0.5 + (wy - y) * zoom];
  }

  private pickSidePosition(
    provId: number,
    px: number,
    py: number,
    placedSeals: readonly ScreenBox[],
    hasPincerBadge: boolean,
  ): [number, number] {
    const { vw, vh } = this.cam;
    const cs = this.countersByProv.get(provId);
    let cMinX = px - 10, cMaxX = px + 10, cMinY = py - 10, cMaxY = py + 10;
    if (cs && cs.length > 0) {
      cMinX = Infinity; cMaxX = -Infinity; cMinY = Infinity; cMaxY = -Infinity;
      for (const c of cs) {
        cMinX = Math.min(cMinX, c.sx - c.w * 0.5);
        cMaxX = Math.max(cMaxX, c.sx + c.w * 0.5);
        cMinY = Math.min(cMinY, c.sy - c.h * 0.5);
        cMaxY = Math.max(cMaxY, c.sy + c.h * 0.5);
      }
    }
    const ax = (cMinX + cMaxX) * 0.5, ay = (cMinY + cMaxY) * 0.5;
    const halfW = hasPincerBadge ? 70 : 24;
    const topExt = hasPincerBadge ? 39 : 19;
    const cands: Array<[number, number, boolean]> = [
      [cMaxX + 28, ay - 3, true], [cMinX - 28, ay - 3, true],
      [cMaxX + 26, ay - 22, true], [cMinX - 26, ay - 22, true],
      [cMaxX + 26, ay + 18, true], [cMinX - 26, ay + 18, true],
      [cMaxX + 42, ay - 3, true], [cMinX - 42, ay - 3, true],
      [ax, cMinY - 38, false], [ax, cMaxY + 32, false],
    ];
    for (const rad of [66, 86]) {
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI) / 6;
        cands.push([ax + Math.cos(a) * rad, ay + Math.sin(a) * rad, false]);
      }
    }
    // Pre-filter nearby obstacle boxes once per battle instead of scanning all counters/labels × 34 candidates
    const nearCounters: ScreenBox[] = [];
    for (let i = 0; i < this.avoidCounters.length; i++) {
      const cb = this.avoidCounters[i]!;
      if (cb[2] >= ax - 175 && cb[0] <= ax + 175 && cb[3] >= ay - 155 && cb[1] <= ay + 155) nearCounters.push(cb);
    }
    const nearLabels: ScreenBox[] = [];
    for (let i = 0; i < this.avoidLabels.length; i++) {
      const lb = this.avoidLabels[i]!;
      if (lb[2] >= ax - 175 && lb[0] <= ax + 175 && lb[3] >= ay - 155 && lb[1] <= ay + 155) nearLabels.push(lb);
    }
    const nearSeals: ScreenBox[] = [];
    for (let i = 0; i < placedSeals.length; i++) {
      const sb = placedSeals[i]!;
      if (sb[2] >= ax - 175 && sb[0] <= ax + 175 && sb[3] >= ay - 155 && sb[1] <= ay + 155) nearSeals.push(sb);
    }

    let bestX = cMaxX + 28, bestY = ay - 3, bestCost = Infinity;
    for (const [x, y, isSide] of cands) {
      const box: ScreenBox = [x - halfW, y - topExt, x + halfW, y + 36];
      let cost = Math.hypot(x - px, y - py) * 1.15 + (isSide ? -14 : 0);
      if (box[0] < 20 || box[2] > vw - 20 || box[1] < 76 || box[3] > vh - 86) cost += 24000;
      if (box[0] < 550 && box[1] < 76) cost += 24000;
      if (box[2] > vw - 430 && box[1] < 146) cost += 24000;
      for (const cb of nearCounters) {
        const area = overlapArea(box, cb, 4);
        if (area > 0) cost += 100000 + area * 120;
      }
      for (const sb of nearSeals) {
        const area = overlapArea(box, sb, 5);
        if (area > 0) cost += 80000 + area * 120;
      }
      for (const lb of nearLabels) {
        const area = overlapArea(box, lb, 2);
        if (area > 0) cost += 4500 + area * 12;
      }
      if (cost < bestCost) { bestCost = cost; bestX = x; bestY = y; }
    }
    return [Math.round(bestX), Math.round(bestY)];
  }

  private drawPincerArrows(battle: ProvinceBattleSnap, target: ProvinceRecord): void {
    const origins = new Set<number>(battle.attackerOriginProvIds ?? []);
    if (origins.size === 0) {
      for (const u of [...battle.attackerFront, ...battle.attackerSupport, ...battle.attackerReserves]) {
        if (u.fromProvId !== battle.provinceId) origins.add(u.fromProvId);
      }
    }
    if (origins.size < 2) return;

    const origProvs = [...origins]
      .sort((a, b) => a - b)
      .map((id) => this.provById.get(id))
      .filter((p): p is ProvinceRecord => p !== undefined);
    if (origProvs.length < 2) return;

    // Mean approach direction toward target to bend jaws gracefully outward
    let meanX = 0, meanY = 0;
    for (const o of origProvs) {
      meanX += target.cx - o.cx;
      meanY += target.cy - o.cy;
    }
    const meanLen = Math.max(1, Math.hypot(meanX, meanY));
    const mux = meanX / meanLen, muy = meanY / meanLen;

    const z = Math.max(0.38, this.cam.zoom);
    // Keep pincer jaws bold at overview zoom (0.6-1.0x: >=6px main stroke) without bloating close-up
    const screenScale = Math.max(1.0, Math.min(1.38, 0.90 + z * 0.18));
    const pxToWorld = 1 / z;
    const outerW = 10.6 * screenScale * pxToWorld;
    const mainW = 6.2 * screenScale * pxToWorld;
    const coreW = 1.65 * screenScale * pxToWorld;
    const cinCol = this.colorblind ? 0xd55e00 : 0xc63626;

    for (let idx = 0; idx < origProvs.length; idx++) {
      const o = origProvs[idx]!;
      const dx = target.cx - o.cx;
      const dy = target.cy - o.cy;
      const len = Math.hypot(dx, dy);
      if (len < 10) continue;
      const ux = dx / len, uy = dy / len;
      const nx = -uy, ny = ux;
      // Cross product determines which jaw side to arch outward
      const cross = (o.cx - target.cx) * muy - (o.cy - target.cy) * mux;
      const side = Math.abs(cross) < 2 ? (idx % 2 === 0 ? 1 : -1) : Math.sign(cross);

      const sx = o.cx + ux * Math.min(15 * pxToWorld, len * 0.14);
      const sy = o.cy + uy * Math.min(15 * pxToWorld, len * 0.14);
      const ex = target.cx - ux * Math.min(20 * pxToWorld, len * 0.20);
      const ey = target.cy - uy * Math.min(20 * pxToWorld, len * 0.20);
      const mx = (sx + ex) * 0.5 + nx * side * Math.min(34 * pxToWorld, len * 0.34);
      const my = (sy + ey) * 0.5 + ny * side * Math.min(34 * pxToWorld, len * 0.34);

      // Sample quadratic Bezier curve into smooth polyline for tapered ink + cinnabar pincer arc
      const steps = 18;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const it = 1 - t;
        pts.push([it * it * sx + 2 * it * t * mx + t * t * ex, it * it * sy + 2 * it * t * my + t * t * ey]);
      }

      const traceCurve = () => {
        this.pincerG.moveTo(pts[0]![0], pts[0]![1]);
        for (let i = 1; i < pts.length; i++) this.pincerG.lineTo(pts[i]![0], pts[i]![1]);
      };

      // Original staff-map ink + cinnabar layered stroke (bold screen-pixel minimum across zoom)
      traceCurve();
      this.pincerG.stroke({ width: outerW, color: 0x16100c, alpha: 0.90, cap: 'round', join: 'round' });
      traceCurve();
      this.pincerG.stroke({ width: mainW, color: cinCol, alpha: 0.98, cap: 'round', join: 'round' });
      traceCurve();
      this.pincerG.stroke({ width: coreW, color: 0xfae9c8, alpha: 0.84, cap: 'round', join: 'round' });

      // Origin ink brass tail ring
      this.pincerG
        .circle(sx, sy, 5.2 * screenScale * pxToWorld)
        .fill(0x16100c)
        .stroke({ width: 1.8 * screenScale * pxToWorld, color: 0xf0d38a });

      // Larger calligraphic cinnabar-and-ink spearhead along final tangent
      const pPrev = pts[pts.length - 2]!;
      const pEnd = pts[pts.length - 1]!;
      const tx = pEnd[0] - pPrev[0], ty = pEnd[1] - pPrev[1];
      const tl = Math.max(1, Math.hypot(tx, ty));
      const tux = tx / tl, tuy = ty / tl;
      const tnx = -tuy, tny = tux;
      const hs = 19.5 * screenScale * pxToWorld;
      const tipX = pEnd[0] + tux * 5.2 * screenScale * pxToWorld;
      const tipY = pEnd[1] + tuy * 5.2 * screenScale * pxToWorld;
      const backX = pEnd[0] - tux * hs * 0.52;
      const backY = pEnd[1] - tuy * hs * 0.52;
      this.pincerG
        .poly([
          tipX, tipY,
          pEnd[0] - tux * hs + tnx * hs * 0.68, pEnd[1] - tuy * hs + tny * hs * 0.68,
          backX, backY,
          pEnd[0] - tux * hs - tnx * hs * 0.68, pEnd[1] - tuy * hs - tny * hs * 0.68,
        ])
        .fill({ color: cinCol, alpha: 0.99 })
        .stroke({ width: 2.2 * screenScale * pxToWorld, color: 0x16100c, join: 'round' });
    }
  }

  private getSealBaseTexture(pillEdge: number): Texture | null {
    if (!this.renderer) return null;
    const key = `${pillEdge}`;
    const hit = this.sealTexCache.get(key);
    if (hit) return hit;

    const wrap = new Container();
    const g = new Graphics();
    g.poly(octPoints(SEAL_R + 0.8, 1.6, 2.6)).fill({ color: 0x0e0a08, alpha: 0.54 });
    g.poly(octPoints(SEAL_R)).fill(0xa92f25).stroke({ width: 1.6, color: 0x19120e, join: 'round' });
    g.poly(octPoints(SEAL_R - 2.4)).stroke({ width: 0.95, color: 0xe8cd96, alpha: 0.78, join: 'round' });
    g.poly(octPoints(SEAL_R - 3.7)).fill(0x221914).stroke({ width: 0.9, color: 0x120d0a, join: 'round' });
    g.poly([0, -SEAL_R + 0.6, 3.2, -SEAL_R + 4.0, -3.2, -SEAL_R + 4.0]).fill(pillEdge);

    const rifles = new Graphics().svg(CROSSED_BAYONET_RIFLES_SVG);
    rifles.scale.set(RIFLE_SCALE);
    rifles.position.set(-BATTLE_SEAL_SVG_SIZE * RIFLE_SCALE * 0.5, -BATTLE_SEAL_SVG_SIZE * RIFLE_SCALE * 0.5);
    wrap.addChild(g, rifles);

    const tex = this.renderer.generateTexture({
      target: wrap,
      frame: SEAL_TEX_FRAME,
      resolution: 2,
      antialias: false,
    });
    wrap.destroy({ children: true });
    this.sealTexCache.set(key, tex);
    return tex;
  }

  private acquireSealNode(idx: number): PooledSealNode {
    let node = this.sealPool[idx];
    if (!node) {
      const root = new Container();
      const sealSprite = new Sprite();
      sealSprite.anchor.set(0.5, 0.5);
      sealSprite.visible = false;
      const fallbackWrap = new Container();
      fallbackWrap.visible = false;
      const overlayG = new Graphics();
      const scoreTxt = new Text({ text: '', style: SCORE_STYLE });
      scoreTxt.resolution = 2;
      scoreTxt.anchor.set(0.5, 0.5);
      scoreTxt.position.set(0, 19.4);
      const pincerTxt = new Text({ text: '', style: PINCER_BADGE_STYLE });
      pincerTxt.resolution = 2;
      pincerTxt.anchor.set(0.5, 0.5);
      pincerTxt.visible = false;
      root.addChild(sealSprite, fallbackWrap, overlayG, scoreTxt, pincerTxt);
      this.sealGroup.addChild(root);
      node = { root, sealSprite, fallbackWrap, overlayG, scoreTxt, pincerTxt, lastScoreText: '', lastPincerText: '' };
      this.sealPool[idx] = node;
    }
    node.root.visible = true;
    return node;
  }

  private rebuild(): void {
    this.tetherG.position.set(0, 0);
    this.sealGroup.position.set(0, 0);
    this.pincerG.clear();
    this.tetherG.clear();
    this.hitBoxes = [];
    this.baseHitCoords = [];
    this.clusterHitBoxes = [];
    this.baseClusterCoords = [];
    this.expandedHoverBounds = null;
    if (!this.root.visible || this.battles.length === 0) {
      for (let i = 0; i < this.activeSeals; i++) {
        const n = this.sealPool[i];
        if (n) n.root.visible = false;
      }
      this.activeSeals = 0;
      this.hasBuilt = true;
      this.dataDirty = false;
      this.builtCam = { ...this.cam };
      return;
    }

    const { vw, vh, zoom } = this.cam;
    const isLod0 = zoom < LOD_THRESHOLDS.L0_MAX;
    const placedBoxes: ScreenBox[] = [];
    // Deduplicate/merge strictly 1 battle seal per province (guaranteed at L0 and all tiers)
    const uniqueByProv = new Map<number, ProvinceBattleSnap>();
    for (const bt of this.battles) {
      if (!uniqueByProv.has(bt.provinceId)) uniqueByProv.set(bt.provinceId, bt);
    }
    const sorted = [...uniqueByProv.values()].sort((a, b) => a.provinceId - b.provinceId);
    const screenItems: BattleScreenItem[] = [];
    for (const battle of sorted) {
      const p = this.provById.get(battle.provinceId);
      if (!p) continue;
      const [px, py] = this.toScreen(p.cx, p.cy);
      if (px < -72 || px > vw + 72 || py < -72 || py > vh + 72) continue;
      const pinned = isBattleSealPinned(
        battle,
        this.playerTag,
        this.selectedProvId,
        this.selectedBrigadeIds,
        this.selectedUnitProvIds,
      );
      screenItems.push({ battle, px, py, pinned });
    }

    const decluttered = clusterBattleSeals(screenItems, {
      zoom,
      hoveredClusterKey: this.hoveredClusterKey,
    });
    this.expandedHoverBounds = decluttered.expandedHoverBounds;
    if (!decluttered.expandedHoverBounds && this.hoveredClusterKey !== null) {
      this.hoveredClusterKey = null;
    }

    let sealIdx = 0;

    for (const entry of decluttered.entries) {
      if (entry.kind === 'cluster') {
        const [cx, cy] = this.pickSidePosition(-1, entry.sx, entry.sy, placedBoxes, false);
        const rScale = isLod0 ? 0.82 : 1.02;
        this.clusterHitBoxes.push({
          key: entry.key,
          battles: entry.battles,
          sx: cx,
          sy: cy,
          r: SEAL_R * rScale,
        });
        this.baseClusterCoords.push([cx, cy]);
        placedBoxes.push([cx - 26, cy - 22, cx + 26, cy + 30]);

        const node = this.acquireSealNode(sealIdx++);
        const g = node.overlayG;
        g.clear();
        const sealTex = this.getSealBaseTexture(0xebd078);
        if (sealTex) {
          node.sealSprite.texture = sealTex;
          node.sealSprite.visible = true;
          node.fallbackWrap.visible = false;
        } else {
          node.sealSprite.visible = false;
          node.fallbackWrap.visible = true;
          node.fallbackWrap.removeChildren().forEach((c) => c.destroy({ children: true }));
          const fg = new Graphics();
          fg.poly(octPoints(SEAL_R)).fill(0xa92f25).stroke({ width: 1.6, color: 0x19120e, join: 'round' });
          fg.poly(octPoints(SEAL_R - 3.7)).fill(0x221914);
          node.fallbackWrap.addChild(fg);
        }
        // Double stacked brass rim signaling aggregated battle cluster
        g.poly(octPoints(SEAL_R + 2.8)).stroke({ width: 1.9, color: 0xf2cb6c, alpha: 0.94, join: 'round' });
        g.poly(octPoints(SEAL_R + 5.2)).stroke({ width: 0.9, color: 0x1b1410, alpha: 0.78, join: 'round' });

        // Bottom pill with crisp vector crossed-swords glyph + "×N" count (zero missing-glyph risk)
        g.roundRect(-24.5, 13.6, 49, 14.4, 4).fill({ color: 0x0e0a08, alpha: 0.55 });
        g.roundRect(-25, 12.4, 50, 14.5, 4).fill(0x521d16).stroke({ width: 1.35, color: 0xf2cb6c });
        const ix = -14.5;
        const iy = 19.6;
        g.moveTo(ix - 3.6, iy - 3.6).lineTo(ix + 3.6, iy + 3.6).stroke({ width: 1.45, color: 0xfbe5a4, cap: 'round' });
        g.moveTo(ix + 3.6, iy - 3.6).lineTo(ix - 3.6, iy + 3.6).stroke({ width: 1.45, color: 0xfbe5a4, cap: 'round' });
        g.moveTo(ix - 4.0, iy + 1.4).lineTo(ix - 1.2, iy + 4.0).stroke({ width: 1.15, color: 0xe6b85c });
        g.moveTo(ix + 4.0, iy + 1.4).lineTo(ix + 1.2, iy + 4.0).stroke({ width: 1.15, color: 0xe6b85c });

        const clusterLabel = `×${entry.battles.length}`;
        if (node.lastScoreText !== clusterLabel) {
          node.lastScoreText = clusterLabel;
          node.scoreTxt.text = clusterLabel;
        }
        node.scoreTxt.position.set(6.5, 19.5);
        node.pincerTxt.visible = false;
        node.root.scale.set(rScale);
        node.root.position.set(cx, cy);
        continue;
      }

      const { battle, px, py } = entry;
      const p = this.provById.get(battle.provinceId);
      if (!p) continue;
      if (battle.attackDirections >= 2) {
        this.drawPincerArrows(battle, p);
      }

      const pincer = computePincerWidthBonus(battle.terrain, battle.attackDirections);
      const hasPincer = !isLod0 && battle.attackDirections >= 2;
      const [cx, cy] = this.pickSidePosition(battle.provinceId, px, py, placedBoxes, hasPincer);
      this.hitBoxes.push({ battle, sx: cx, sy: cy, r: isLod0 ? SEAL_R * 0.72 : SEAL_R });
      this.baseHitCoords.push([cx, cy]);
      placedBoxes.push([
        cx - (hasPincer ? 70 : isLod0 ? 18 : 24),
        cy - (hasPincer ? 39 : isLod0 ? 15 : 19),
        cx + (hasPincer ? 70 : isLod0 ? 18 : 24),
        cy + (isLod0 ? 26 : 36),
      ]);

      if (Math.hypot(cx - px, cy - py) > 18) {
        const dx = px - cx, dy = py - cy;
        const len = Math.max(1, Math.hypot(dx, dy));
        const ux = dx / len, uy = dy / len;
        const insideCounter = (x: number, y: number) =>
          this.avoidCounters.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
        let tipD = len;
        while (tipD > SEAL_R + 3 && insideCounter(cx + ux * tipD, cy + uy * tipD)) tipD -= 3;
        if (tipD > SEAL_R + 4) {
          this.tetherG.moveTo(cx + ux * (SEAL_R - 1), cy + uy * (SEAL_R - 1))
            .lineTo(cx + ux * tipD, cy + uy * tipD)
            .stroke({ width: 1.35, color: 0x1d1510, alpha: 0.65 });
          this.tetherG.circle(cx + ux * tipD, cy + uy * tipD, 2.3).fill(0xa92f25).stroke({ width: 0.85, color: 0x1a130e });
        }
      }

      const rel = battle.defenderTag === this.playerTag ? -battle.advantageScore : battle.advantageScore;
      const pillFill = rel >= 12 ? 0x255b36 : rel <= -12 ? 0x7c2019 : 0x6f501b;
      const pillEdge = rel >= 12 ? 0x82d694 : rel <= -12 ? 0xf27d6e : 0xebd078;
      const selected = this.selectedProvId === battle.provinceId;

      const node = this.acquireSealNode(sealIdx++);
      const g = node.overlayG;
      g.clear();

      const sealTex = this.getSealBaseTexture(pillEdge);
      if (sealTex) {
        node.sealSprite.texture = sealTex;
        node.sealSprite.visible = true;
        node.fallbackWrap.visible = false;
        if (selected) g.poly(octPoints(SEAL_R + 4.0)).stroke({ width: 2.6, color: 0xf2cb6c, alpha: 0.98, join: 'round' });
      } else {
        node.sealSprite.visible = false;
        node.fallbackWrap.visible = true;
        node.fallbackWrap.removeChildren().forEach((c) => c.destroy({ children: true }));
        const fg = new Graphics();
        fg.poly(octPoints(SEAL_R + 0.8, 1.6, 2.6)).fill({ color: 0x0e0a08, alpha: 0.54 });
        if (selected) fg.poly(octPoints(SEAL_R + 4.0)).stroke({ width: 2.6, color: 0xf2cb6c, alpha: 0.98, join: 'round' });
        fg.poly(octPoints(SEAL_R)).fill(0xa92f25).stroke({ width: 1.6, color: 0x19120e, join: 'round' });
        fg.poly(octPoints(SEAL_R - 2.4)).stroke({ width: 0.95, color: 0xe8cd96, alpha: 0.78, join: 'round' });
        fg.poly(octPoints(SEAL_R - 3.7)).fill(0x221914).stroke({ width: 0.9, color: 0x120d0a, join: 'round' });
        fg.poly([0, -SEAL_R + 0.6, 3.2, -SEAL_R + 4.0, -3.2, -SEAL_R + 4.0]).fill(pillEdge);
        const rifles = new Graphics().svg(CROSSED_BAYONET_RIFLES_SVG);
        rifles.scale.set(RIFLE_SCALE);
        rifles.position.set(-BATTLE_SEAL_SVG_SIZE * RIFLE_SCALE * 0.5, -BATTLE_SEAL_SVG_SIZE * RIFLE_SCALE * 0.5);
        node.fallbackWrap.addChild(fg, rifles);
      }

      const scoreText = battle.advantageScore >= 0 ? `+${battle.advantageScore}` : `${battle.advantageScore}`;
      g.roundRect(-17.5, 13.8, 35, 13.2, 3.6).fill({ color: 0x0e0a08, alpha: 0.45 });
      g.roundRect(-18, 12.6, 36, 13.5, 3.6).fill(pillFill).stroke({ width: 1.25, color: pillEdge });
      if (node.lastScoreText !== scoreText) { node.lastScoreText = scoreText; node.scoreTxt.text = scoreText; }
      node.scoreTxt.position.set(0, 19.4);

      const atkUnits = [...battle.attackerFront, ...battle.attackerSupport, ...battle.attackerReserves];
      const defUnits = [...battle.defenderFront, ...battle.defenderSupport, ...battle.defenderReserves];
      const atkOrgAvg = atkUnits.length > 0 ? atkUnits.reduce((s, u) => s + u.orgPermille, 0) / atkUnits.length : 0;
      const defOrgAvg = defUnits.length > 0 ? defUnits.reduce((s, u) => s + u.orgPermille, 0) / defUnits.length : 0;
      const ownIsDef = battle.defenderTag === this.playerTag;
      const ownOrg = ownIsDef ? defOrgAvg : atkOrgAvg;
      const foeOrg = ownIsDef ? atkOrgAvg : defOrgAvg;
      const share = ownOrg + foeOrg > 0 ? Math.max(0.08, Math.min(0.92, ownOrg / (ownOrg + foeOrg))) : 0.5;
      const barW = 44, barH = 6.2, barX = -barW * 0.5, barY = 28.0;
      const ownW = Math.round(barW * share);
      const ownBarCol = this.colorblind ? 0x3b9ad9 : 0x47b56a;
      const foeBarCol = this.colorblind ? 0xd96614 : 0xcf4134;
      g.roundRect(barX - 1, barY - 1, barW + 2, barH + 2, 2.5).fill(0x16110d);
      g.rect(barX, barY, ownW, barH).fill(ownBarCol);
      g.rect(barX + ownW, barY, barW - ownW, barH).fill(foeBarCol);
      g.rect(barX + ownW - 0.6, barY - 0.4, 1.2, barH + 0.8).fill(0xfaf2de);
      g.roundRect(barX - 1, barY - 1, barW + 2, barH + 2, 2.5).stroke({ width: 0.9, color: 0x8a7148 });

      if (hasPincer && pincer.badgeTextZh) {
        const pw = Math.max(96, pincer.badgeTextZh.length * 8.4 + 14);
        const pyBadge = -SEAL_R - 17.5;
        g.roundRect(-pw * 0.5, pyBadge, pw, 15.5, 4)
          .fill({ color: 0x1b1410, alpha: 0.94 })
          .stroke({ width: 1.15, color: this.colorblind ? 0xe07818 : 0xcf4636 });
        if (node.lastPincerText !== pincer.badgeTextZh) {
          node.lastPincerText = pincer.badgeTextZh;
          node.pincerTxt.text = pincer.badgeTextZh;
        }
        node.pincerTxt.position.set(0, pyBadge + 7.8);
        node.pincerTxt.visible = true;
      } else {
        node.pincerTxt.visible = false;
      }

      node.root.scale.set(isLod0 ? 0.74 : 1);
      node.root.position.set(cx, cy);
    }

    for (let i = sealIdx; i < this.activeSeals; i++) {
      const n = this.sealPool[i];
      if (n) n.root.visible = false;
    }
    this.activeSeals = sealIdx;
    this.hasBuilt = true;
    this.dataDirty = false;
    this.builtCam = { ...this.cam };
  }
}
