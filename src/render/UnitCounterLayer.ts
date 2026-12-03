/**
 * Screen-space PixiJS UnitCounterLayer with 3-Tier Semantic Zoom LOD & Render Perf (Sandbox S2):
 * - Object pool (CounterNodePool) eliminating per-frame/snapshot destroy & recreate churn
 * - RenderTexture cache (CounterTextureCache) for static cardstock & L0 command plaques
 * - Viewport culling before repulsion + deterministic O(n) spatial-grid repulsion
 * - Dirty-flag skip & camera pan container-shift fast path + real rebuild ms timing
 */
import { Container, Graphics, type Renderer } from 'pixi.js';
import type { ArmyGroupSnap, ArmySnap, BrigadeSnap, DivisionSnap } from '../sim/systems/armyTypes';
import type { EuropeMapMeta, ProvinceRecord } from '../types/map';
import {
  COUNTER_H,
  COUNTER_W,
  drawCardstockBase,
  drawCardstockDynamicOverlay,
} from './counterArt';
import {
  drawCornerTagPill,
  drawDivisionGroupRim,
  drawLod0BadgeBase,
  drawLod0BadgeDynamicOverlay,
  drawStackDeckBacking,
  L0_BADGE_W,
} from './counterArtLod';
import {
  CORNER_CODE_STYLE,
  CounterNodePool,
  ENCIRCLED_STYLE,
  ensureOptionalText,
  ETA_TAG_STYLE,
  L0_POSTURE_STYLE,
  setPooledMainText,
  type PooledCounterNode,
} from './counterPool';
import { CounterTextureCache } from './counterTextureCache';
import { LOD_THRESHOLDS, resolveUnitLod, type UnitLodTier } from './lodDefines';
import { applySpatialGridRepulsion, evaluateCameraRebuildPolicy } from './screenRepulsion';
import { buildLodLayoutBoxes, type CounterHitItem, type UnitLayoutBox } from './unitLodLayout';

export type { CounterHitItem };

export interface CounterPerfMetrics {
  rebuildMs: number;
  lastFullRebuildMs: number;
  visibleCounters: number;
  lodTier: UnitLodTier;
  poolAllocated: number;
  textureCacheSize: number;
  textureCacheHits: number;
  textureCacheMisses: number;
  panFastPathHits: number;
  dirtySkips: number;
}

export class UnitCounterLayer {
  readonly root = new Container();
  private readonly tetherG = new Graphics();
  private readonly divGroupG = new Graphics();
  private readonly cardGroup = new Container();
  private readonly pool: CounterNodePool;
  private readonly texCache: CounterTextureCache;
  private readonly provById = new Map<number, ProvinceRecord>();

  private playerTag = 'GER';
  private enemyTags = new Set<string>();
  private frontlineTargetTags = new Set<string>();
  private brigades: BrigadeSnap[] = [];
  private divisions: DivisionSnap[] = [];
  private armies: ArmySnap[] = [];
  private armyGroups: ArmyGroupSnap[] = [];
  private selectedBrigadeIds = new Set<number>();
  private selectedArmyId: number | null = null;
  private selectedArmyGroupId: number | null = null;
  private groupSlotByBrigade = new Map<number, number>();
  private prevStarvingKeys = new Set<string>();
  private flashKeys = new Set<string>();

  private hitBoxes: CounterHitItem[] = [];
  private baseHitCoords: Array<[number, number]> = [];
  private lastCam = { x: 1880, y: 1580, zoom: 1.0, vw: 1440, vh: 900 };
  private builtCam = { x: 1880, y: 1580, zoom: 1.0, vw: 1440, vh: 900 };
  private currentLod: UnitLodTier | null = null;
  private builtLod: UnitLodTier | null = null;
  private expandedStackKey: string | null = null;
  private fadeProgress = 1;
  private autotest = false;

  private hasBuilt = false;
  private dataDirty = true;
  private lastDataDigest = '';
  private lastRebuildMs = 0;
  private lastFullRebuildMs = 0;
  private panFastPathHits = 0;
  private dirtySkips = 0;

  constructor(meta: EuropeMapMeta, renderer?: Renderer | null) {
    for (const p of meta.provinces) this.provById.set(p.id, p);
    this.pool = new CounterNodePool(this.cardGroup);
    this.texCache = new CounterTextureCache(renderer ?? null);
    this.root.addChild(this.tetherG, this.divGroupG, this.cardGroup);
  }

  setVisible(visible: boolean): void {
    const changed = this.root.visible !== visible;
    this.root.visible = visible;
    if (changed && visible && this.dataDirty) this.rebuildFull();
  }

  setAutotest(flag: boolean): void {
    this.autotest = flag;
    if (flag) {
      this.fadeProgress = 1;
      this.cardGroup.alpha = 1;
      this.divGroupG.alpha = 1;
    }
  }

  getCurrentLodTier(): UnitLodTier {
    return this.currentLod ?? resolveUnitLod(this.lastCam.zoom, null);
  }

  getExpandedStackKey(): string | null {
    return this.expandedStackKey;
  }

  setExpandedStack(key: string | null): void {
    if (this.expandedStackKey === key) return;
    this.expandedStackKey = key;
    this.dataDirty = true;
    this.rebuildFull();
  }

  advanceFade(dtSeconds: number): void {
    if (this.fadeProgress >= 1) return;
    this.fadeProgress = Math.min(1, this.fadeProgress + (dtSeconds * 1000) / LOD_THRESHOLDS.FADE_MS);
    this.cardGroup.alpha = 0.25 + 0.75 * this.fadeProgress;
    this.divGroupG.alpha = this.fadeProgress;
  }

  setDiplomacyContext(playerTag: string, wars: ReadonlyArray<[string, string]>): void {
    let changed = this.playerTag !== playerTag;
    this.playerTag = playerTag;
    const nextEnemies = new Set<string>();
    for (const [a, b] of wars) {
      if (a === playerTag) nextEnemies.add(b);
      else if (b === playerTag) nextEnemies.add(a);
    }
    if (!changed && nextEnemies.size !== this.enemyTags.size) changed = true;
    if (!changed) {
      for (const t of nextEnemies) if (!this.enemyTags.has(t)) { changed = true; break; }
    }
    this.enemyTags = nextEnemies;
    if (changed) this.dataDirty = true;
  }

  setData(
    armies: ArmySnap[],
    brigades: BrigadeSnap[],
    selectedBrigadeIds: readonly number[],
    selectedArmyId: number | null,
    controlGroups?: Record<number, number[]>,
    divisions?: DivisionSnap[],
    armyGroups?: ArmyGroupSnap[],
    selectedArmyGroupId: number | null = null,
  ): void {
    this.armies = armies;
    this.brigades = brigades;
    if (divisions) this.divisions = divisions;
    if (armyGroups) this.armyGroups = armyGroups;
    this.selectedBrigadeIds = new Set(selectedBrigadeIds);
    this.selectedArmyId = selectedArmyId;
    this.selectedArmyGroupId = selectedArmyGroupId;
    this.groupSlotByBrigade.clear();
    if (controlGroups) {
      for (let slot = 1; slot <= 9; slot++) {
        const ids = controlGroups[slot];
        if (!ids) continue;
        for (const id of ids) if (!this.groupSlotByBrigade.has(id)) this.groupSlotByBrigade.set(id, slot);
      }
    }
    this.frontlineTargetTags.clear();
    for (const a of armies) {
      if (a.owner === this.playerTag && a.frontline) this.frontlineTargetTags.add(a.frontline.targetTag);
    }
    const nextStarving = new Set<string>();
    const newlyStarving = new Set<string>();
    for (const b of brigades) {
      if (b.supplyStatus === 'starving') {
        const k = `${b.provinceId}:${b.owner}`;
        nextStarving.add(k);
        if (!this.prevStarvingKeys.has(k)) newlyStarving.add(k);
      }
    }
    this.prevStarvingKeys = nextStarving;
    this.flashKeys = newlyStarving;

    const digest = this.computeDataDigest(selectedBrigadeIds);
    if (!this.dataDirty && this.hasBuilt && digest === this.lastDataDigest) {
      this.dirtySkips += 1;
      return;
    }
    this.lastDataDigest = digest;
    this.dataDirty = true;
    this.rebuildFull();
  }

  updateCamera(camX: number, camY: number, zoom: number, vw: number, vh: number): void {
    const nextLod = resolveUnitLod(zoom, this.currentLod);
    const tierChanged = this.currentLod !== null && nextLod !== this.currentLod;
    const prevCam = this.lastCam;
    const nextCam = { x: camX, y: camY, zoom, vw, vh };
    this.lastCam = nextCam;
    this.currentLod = nextLod;
    if (nextLod !== 1 && this.expandedStackKey !== null) {
      this.expandedStackKey = null;
      this.dataDirty = true;
    }
    if (tierChanged && !this.autotest) {
      this.fadeProgress = 0;
      this.cardGroup.alpha = 0.25;
      this.divGroupG.alpha = 0;
    } else if (this.autotest) {
      this.fadeProgress = 1;
      this.cardGroup.alpha = 1;
      this.divGroupG.alpha = 1;
    }

    const decision = evaluateCameraRebuildPolicy(
      this.hasBuilt,
      this.dataDirty,
      this.builtCam,
      prevCam,
      nextCam,
      this.builtLod,
      nextLod,
    );
    if (decision.kind === 'skip') {
      this.dirtySkips += 1;
      this.lastRebuildMs = 0;
      return;
    }
    if (decision.kind === 'pan_shift') {
      const t0 = performance.now();
      this.tetherG.position.set(decision.dxScreen, decision.dyScreen);
      this.divGroupG.position.set(decision.dxScreen, decision.dyScreen);
      this.cardGroup.position.set(decision.dxScreen, decision.dyScreen);
      for (let i = 0; i < this.hitBoxes.length; i++) {
        const base = this.baseHitCoords[i]!;
        const hb = this.hitBoxes[i]!;
        hb.sx = Math.round(base[0] + decision.dxScreen);
        hb.sy = Math.round(base[1] + decision.dyScreen);
      }
      this.panFastPathHits += 1;
      this.lastRebuildMs = performance.now() - t0;
      return;
    }
    this.rebuildFull();
  }

  getPerfMetrics(): CounterPerfMetrics {
    const stats = this.texCache.getStats();
    return {
      rebuildMs: this.lastRebuildMs,
      lastFullRebuildMs: this.lastFullRebuildMs,
      visibleCounters: this.hitBoxes.length,
      lodTier: this.getCurrentLodTier(),
      poolAllocated: this.pool.getAllocatedCount(),
      textureCacheSize: stats.size,
      textureCacheHits: stats.hits,
      textureCacheMisses: stats.misses,
      panFastPathHits: this.panFastPathHits,
      dirtySkips: this.dirtySkips,
    };
  }

  hitTestPoint(sx: number, sy: number): CounterHitItem | null {
    if (!this.root.visible) return null;
    for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
      const b = this.hitBoxes[i]!;
      if (Math.abs(sx - b.sx) <= b.w * 0.5 && Math.abs(sy - b.sy) <= b.h * 0.5) return b;
    }
    return null;
  }

  hasMultipleOwnStacksInProvince(provId: number): boolean {
    let count = 0;
    for (const b of this.hitBoxes) {
      if (b.owner === this.playerTag && b.provinceId === provId) {
        count += 1;
        if (count >= 2) return true;
      }
    }
    return false;
  }

  getPlacedScreenBoxes(): Array<[number, number, number, number]> {
    return this.hitBoxes.map((b) => [b.sx - b.w * 0.5 - 3, b.sy - b.h * 0.5 - 3, b.sx + b.w * 0.5 + 3, b.sy + b.h * 0.5 + 3]);
  }

  getPlacedCentersByProvince(): Map<number, Array<{ sx: number; sy: number; w: number; h: number }>> {
    const out = new Map<number, Array<{ sx: number; sy: number; w: number; h: number }>>();
    for (const b of this.hitBoxes) {
      const list = out.get(b.provinceId) ?? [];
      list.push({ sx: b.sx, sy: b.sy, w: b.w, h: b.h });
      out.set(b.provinceId, list);
    }
    return out;
  }

  hitTestMarquee(x0: number, y0: number, x1: number, y1: number, ownerTag: string): number[] {
    if (!this.root.visible) return [];
    const minX = Math.min(x0, x1), maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
    const out: number[] = [];
    for (const b of this.hitBoxes) {
      if (b.owner !== ownerTag) continue;
      if (b.sx >= minX && b.sx <= maxX && b.sy >= minY && b.sy <= maxY) out.push(...b.brigadeIds);
    }
    return out;
  }

  private computeDataDigest(selectedBrigadeIds: readonly number[]): string {
    let hash = 2166136261 >>> 0;
    const mix = (v: number) => { hash ^= v; hash = Math.imul(hash, 16777619) >>> 0; };
    mix(this.brigades.length);
    mix(this.divisions.length);
    mix(this.armies.length);
    mix(this.armyGroups.length);
    mix(selectedBrigadeIds.length);
    mix(this.selectedArmyId ?? -1);
    mix(this.selectedArmyGroupId ?? -1);
    mix(this.groupSlotByBrigade.size);
    for (let i = 0; i < selectedBrigadeIds.length; i++) mix(selectedBrigadeIds[i]!);
    for (let i = 0; i < this.armies.length; i++) {
      const a = this.armies[i]!;
      mix(a.id);
      mix(a.posture === 'advance' ? 1 : 2);
      mix(a.divisionIds.length);
    }
    for (let i = 0; i < this.brigades.length; i++) {
      const b = this.brigades[i]!;
      mix(b.id);
      mix(b.provinceId);
      mix(b.orgPermille >> 3);
      mix(b.strengthPermille >> 3);
      mix(b.inCombatBattleId ?? -1);
      mix(b.movingToProvId ?? -1);
      mix(b.etaTicks);
      mix((b.manualOverride ? 1 : 0) | (b.encircled ? 2 : 0) | (b.supplyStatus === 'starving' ? 4 : b.supplyStatus === 'low' ? 8 : 0));
    }
    return `${hash}:${this.playerTag}:${this.expandedStackKey ?? ''}:${this.enemyTags.size}`;
  }

  private rebuildFull(): void {
    const t0 = performance.now();
    this.tetherG.position.set(0, 0);
    this.divGroupG.position.set(0, 0);
    this.cardGroup.position.set(0, 0);
    this.tetherG.clear();
    this.divGroupG.clear();
    this.hitBoxes = [];
    this.baseHitCoords = [];

    if (!this.root.visible || this.brigades.length === 0) {
      this.pool.releaseAll();
      this.hasBuilt = true;
      this.dataDirty = false;
      this.builtCam = { ...this.lastCam };
      this.builtLod = this.currentLod ?? resolveUnitLod(this.lastCam.zoom, null);
      this.lastRebuildMs = performance.now() - t0;
      this.lastFullRebuildMs = this.lastRebuildMs;
      return;
    }

    const tier = this.currentLod ?? resolveUnitLod(this.lastCam.zoom, null);
    this.currentLod = tier;
    const boxes = buildLodLayoutBoxes({
      tier, cam: this.lastCam, provById: this.provById,
      armies: this.armies, armyGroups: this.armyGroups, divisions: this.divisions, brigades: this.brigades,
      playerTag: this.playerTag, enemyTags: this.enemyTags, frontlineTargetTags: this.frontlineTargetTags,
      selectedBrigadeIds: this.selectedBrigadeIds, selectedArmyId: this.selectedArmyId,
      selectedArmyGroupId: this.selectedArmyGroupId, groupSlotByBrigade: this.groupSlotByBrigade,
      flashKeys: this.flashKeys, expandedStackKey: this.expandedStackKey,
    });

    applySpatialGridRepulsion(boxes);
    if (tier === 2) this.drawDivisionConnectors(boxes);

    this.pool.beginFrame();
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i]!;
      const cx = Math.round(box.x);
      const cy = Math.round(box.y);
      box.item.sx = cx;
      box.item.sy = cy;
      this.hitBoxes.push(box.item);
      this.baseHitCoords.push([cx, cy]);

      if (box.isExpandedFanItem || Math.hypot(cx - box.ax, cy - box.ay) > 12) {
        this.tetherG.moveTo(box.ax, box.ay).lineTo(cx, cy);
        this.tetherG.stroke({
          width: box.isExpandedFanItem ? 1.4 : 1.1,
          color: box.isExpandedFanItem ? 0xe0ba62 : 0x1e1914,
          alpha: box.isExpandedFanItem ? 0.85 : 0.52,
        });
        this.tetherG.circle(box.ax, box.ay, 2.4).fill({
          color: box.isExpandedFanItem ? 0xe0ba62 : 0x1e1914,
          alpha: 0.82,
        });
      }

      const node = this.pool.acquireByKey(box.key);
      this.populatePooledNode(node, box);
      node.root.alpha = box.alpha;
      node.root.position.set(cx, cy);
    }

    this.pool.endFrame();
    this.hasBuilt = true;
    this.dataDirty = false;
    this.builtCam = { ...this.lastCam };
    this.builtLod = tier;
    this.lastRebuildMs = performance.now() - t0;
    this.lastFullRebuildMs = this.lastRebuildMs;
  }

  private drawDivisionConnectors(boxes: readonly UnitLayoutBox[]): void {
    const byDiv = new Map<number, UnitLayoutBox[]>();
    for (const b of boxes) {
      const did = b.item.divisionId;
      if (did === null || b.divGroupColor === undefined) continue;
      (byDiv.get(did) ?? byDiv.set(did, []).get(did)!).push(b);
    }
    for (const group of byDiv.values()) {
      if (group.length < 2) continue;
      group.sort((a, b) => a.x - b.x || a.y - b.y);
      const col = group[0]!.divGroupColor!;
      const anySel = group.some((b) => b.selected);
      for (let i = 0; i < group.length - 1; i++) {
        const a = group[i]!;
        const b = group[i + 1]!;
        if (Math.hypot(b.x - a.x, b.y - a.y) > 180) continue;
        this.divGroupG.moveTo(a.x, a.y).lineTo(b.x, b.y);
        this.divGroupG.stroke({ width: anySel ? 3.2 : 2.2, color: 0x15110d, alpha: 0.72 });
        this.divGroupG.moveTo(a.x, a.y).lineTo(b.x, b.y);
        this.divGroupG.stroke({ width: anySel ? 2.0 : 1.35, color: anySel ? 0xf4cc68 : col, alpha: 0.94 });
      }
    }
  }

  private populatePooledNode(node: PooledCounterNode, box: UnitLayoutBox): void {
    const orgQ = Math.round(box.orgRatio * 50);
    const strQ = Math.round(box.strRatio * 50);
    const sig = `${box.tier}|${box.badgeKind}|${box.item.owner}|${box.leadType}|${box.relation}|${box.selected ? 1 : 0}|${box.inCombat ? 1 : 0}|${box.supplyStatus}|${box.starveFlash ? 1 : 0}|${box.encircled ? 1 : 0}|${box.hasManualOverride ? 1 : 0}|${box.posture}|${orgQ}|${strQ}|${box.marchEtaDays}|${Math.round(box.marchProgressRatio * 20)}|${box.groupSlot ?? ''}|${box.countLabel}|${box.cornerCode}|${box.stackCount}|${box.armyColor}|${box.divGroupColor ?? ''}`;
    if (node.lastVisualSig === sig) return;
    node.lastVisualSig = sig;

    const ov = node.overlayG;
    ov.clear();
    if (node.cornerTxt) node.cornerTxt.visible = false;
    if (node.postureTxt) node.postureTxt.visible = false;
    if (node.encTxt) node.encTxt.visible = false;
    if (node.groupTxt) node.groupTxt.visible = false;
    if (node.etaTxt) node.etaTxt.visible = false;

    if (box.tier === 0) {
      const tex = this.texCache.getLod0BaseTexture({
        owner: box.item.owner, armyColor: box.armyColor,
        isArmyGroup: box.badgeKind === 'army_group',
        relation: box.relation,
      });
      if (tex) {
        node.baseSprite.texture = tex;
        node.baseSprite.visible = true;
        node.fallbackG.visible = false;
      } else {
        node.baseSprite.visible = false;
        node.fallbackG.visible = true;
        node.fallbackG.clear();
        drawLod0BadgeBase(node.fallbackG, {
          owner: box.item.owner, armyColor: box.armyColor,
          isArmyGroup: box.badgeKind === 'army_group',
          relation: box.relation,
        });
      }
      drawLod0BadgeDynamicOverlay(ov, {
        owner: box.item.owner, armyColor: box.armyColor,
        isArmyGroup: box.badgeKind === 'army_group',
        relation: box.relation, orgRatio: box.orgRatio, strRatio: box.strRatio,
        supplyStatus: box.supplyStatus, posture: box.posture,
        selected: box.selected, inCombat: box.inCombat,
      });
      setPooledMainText(node, box.countLabel, 'l0', 2, -3.5);
      const pStr = box.posture === 'advance' ? '推' : '守';
      const pTxt = ensureOptionalText(node, 'postureTxt', L0_POSTURE_STYLE, pStr);
      if (node.lastPostureText !== pStr) { node.lastPostureText = pStr; pTxt.text = pStr; }
      pTxt.position.set(L0_BADGE_W * 0.5 - 10.8, 1.2);
      pTxt.visible = true;
      return;
    }

    const stackLayers = box.badgeKind === 'division_stack' ? Math.min(2, Math.max(1, box.stackCount - 1)) : 0;
    const divRim = box.tier === 2 ? box.divGroupColor : undefined;
    const tex = this.texCache.getCardBaseTexture({
      owner: box.item.owner, leadType: box.leadType, relation: box.relation,
      armyColor: box.armyColor, stackLayers,
    });
    if (tex) {
      node.baseSprite.texture = tex;
      node.baseSprite.visible = true;
      node.fallbackG.visible = false;
    } else {
      node.baseSprite.visible = false;
      node.fallbackG.visible = true;
      node.fallbackG.clear();
      if (stackLayers > 0) drawStackDeckBacking(node.fallbackG, COUNTER_W, COUNTER_H, stackLayers + 1);
      drawCardstockBase(node.fallbackG, {
        owner: box.item.owner, leadType: box.leadType, relation: box.relation,
        armyColor: box.armyColor,
      });
    }

    drawCardstockDynamicOverlay(ov, {
      owner: box.item.owner, leadType: box.leadType, orgRatio: box.orgRatio, strRatio: box.strRatio,
      selected: box.selected, hasManualOverride: box.hasManualOverride, armyColor: box.armyColor,
      relation: box.relation, inCombat: box.inCombat, supplyStatus: box.supplyStatus,
      starveFlash: box.starveFlash, encircled: box.encircled,
      marchProgressRatio: box.marchProgressRatio, marchEtaDays: box.marchEtaDays,
    });
    if (divRim !== undefined && !box.selected) {
      drawDivisionGroupRim(ov, COUNTER_W, COUNTER_H, divRim);
    }

    if (box.badgeKind === 'division_stack') {
      const sw = Math.max(26, box.countLabel.length * 7.2 + 7);
      drawCornerTagPill(ov, 8, -COUNTER_H * 0.5 - 3, sw, 13, 0x261d14, 0xe8c468);
      setPooledMainText(node, box.countLabel, 'stack', 8, -COUNTER_H * 0.5 - 3);
    } else {
      setPooledMainText(node, box.countLabel, 'count', 16.5, -4.0);
      if (box.cornerCode) {
        const cw = Math.max(18, box.cornerCode.length * 6.8 + 5);
        const pillFill = box.tier === 2 && box.divGroupColor !== undefined ? 0x201a14 : 0x272019;
        const pillEdge = box.tier === 2 && box.divGroupColor !== undefined ? box.divGroupColor : 0xc9a864;
        drawCornerTagPill(ov, 12, -COUNTER_H * 0.5 - 3.5, cw, 11.5, pillFill, pillEdge);
        const cTxt = ensureOptionalText(node, 'cornerTxt', CORNER_CODE_STYLE, box.cornerCode);
        if (node.lastCornerText !== box.cornerCode) {
          node.lastCornerText = box.cornerCode;
          cTxt.text = box.cornerCode;
        }
        cTxt.position.set(12, -COUNTER_H * 0.5 - 3.5);
        cTxt.visible = true;
      }
    }

    if (box.encircled) {
      const eTxt = ensureOptionalText(node, 'encTxt', ENCIRCLED_STYLE, '围');
      eTxt.position.set(-COUNTER_W * 0.5 + 2.0, -COUNTER_H * 0.5 + 1.0);
      eTxt.visible = true;
    }
    if (box.item.owner === this.playerTag && box.groupSlot !== null) {
      const gx = -COUNTER_W * 0.5 - 2, gy = -COUNTER_H * 0.5 - 7;
      ov.roundRect(gx, gy, 14, 12, 3).fill(0x231b12).stroke({ width: 1.0, color: 0xf2c86b });
      const gs = String(box.groupSlot);
      const gTxt = ensureOptionalText(node, 'groupTxt', ETA_TAG_STYLE, gs);
      if (node.lastGroupText !== gs) { node.lastGroupText = gs; gTxt.text = gs; }
      gTxt.position.set(gx + 7, gy + 6);
      gTxt.visible = true;
    }
    if (box.item.owner === this.playerTag && (box.marchEtaDays > 0 || (box.hasManualOverride && box.selected))) {
      const pillLabel = box.marchEtaDays > 0
        ? (box.hasManualOverride ? `亲率 ${box.marchEtaDays}天` : `${box.marchEtaDays}天`)
        : '亲率中';
      const pillW = Math.max(28, pillLabel.length * 7.4 + 8);
      const py = COUNTER_H * 0.5 + 1.5;
      ov.roundRect(-pillW * 0.5, py, pillW, 13, 3)
        .fill({ color: 0x1d1711, alpha: 0.92 })
        .stroke({ width: 0.9, color: box.hasManualOverride ? 0xeab84b : 0x76b874 });
      const etaTxt = ensureOptionalText(node, 'etaTxt', ETA_TAG_STYLE, pillLabel);
      if (node.lastEtaText !== pillLabel) { node.lastEtaText = pillLabel; etaTxt.text = pillLabel; }
      etaTxt.position.set(0, py + 6.5);
      etaTxt.visible = true;
    }
  }
}
