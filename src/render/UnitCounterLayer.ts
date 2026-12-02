/**
 * Screen-space PixiJS UnitCounterLayer with 3-Tier Semantic Zoom LOD (Sandbox Batch S2):
 * - L0 (<0.9): ArmyGroup / Army crest badges (div/brig counts, avg bars, supply dot, posture)
 * - L1 (0.9–1.8): Division cards (corner code e.g. "2步") & collapsed "×N师" stacks with click fan-out
 * - L2 (>1.8): Brigade cards grouped by division via thin connectors & matching color rims
 * Includes ±0.05 hysteresis anti-jitter and 180 ms cross-fade on tier transitions.
 */
import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { ArmyGroupSnap, ArmySnap, BrigadeSnap, DivisionSnap } from '../sim/systems/armyTypes';
import type { EuropeMapMeta, ProvinceRecord } from '../types/map';
import { COUNTER_H, COUNTER_W, drawCardstockCounter } from './counterArt';
import {
  drawCornerTagPill,
  drawDivisionGroupRim,
  drawLod0GroupBadge,
  drawStackDeckBacking,
  L0_BADGE_W,
} from './counterArtLod';
import { LOD_THRESHOLDS, resolveUnitLod, type UnitLodTier } from './lodDefines';
import { buildLodLayoutBoxes, type CounterHitItem, type UnitLayoutBox } from './unitLodLayout';

export type { CounterHitItem };

const COUNT_STYLE = new TextStyle({ fontFamily: 'MeridianMono, "JetBrains Mono", monospace', fontSize: 11, fontWeight: '700', fill: '#1A1613' });
const L0_COUNT_STYLE = new TextStyle({ fontFamily: 'MeridianMono, "JetBrains Mono", monospace', fontSize: 10.5, fontWeight: '700', fill: '#F5EDE0' });
const L0_POSTURE_STYLE = new TextStyle({ fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif', fontSize: 8.5, fontWeight: '700', fill: '#FAF2DF' });
const CORNER_CODE_STYLE = new TextStyle({ fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif', fontSize: 8.5, fontWeight: '700', fill: '#FAF3E4' });
const STACK_BADGE_STYLE = new TextStyle({ fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif', fontSize: 9.5, fontWeight: '700', fill: '#FFF7E4' });
const ETA_TAG_STYLE = new TextStyle({ fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif', fontSize: 9.5, fontWeight: '700', fill: '#FCE8B2' });
const ENCIRCLED_STYLE = new TextStyle({ fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif', fontSize: 9, fontWeight: '700', fill: '#FFF7E6' });

export class UnitCounterLayer {
  readonly root = new Container();
  private readonly tetherG = new Graphics();
  private readonly divGroupG = new Graphics();
  private readonly cardGroup = new Container();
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
  private lastCam = { x: 1880, y: 1580, zoom: 1.0, vw: 1440, vh: 900 };
  private currentLod: UnitLodTier | null = null;
  private expandedStackKey: string | null = null;
  private fadeProgress = 1;
  private autotest = false;

  constructor(meta: EuropeMapMeta) {
    for (const p of meta.provinces) this.provById.set(p.id, p);
    this.root.addChild(this.tetherG, this.divGroupG, this.cardGroup);
  }

  setVisible(visible: boolean): void { this.root.visible = visible; }
  setAutotest(flag: boolean): void { this.autotest = flag; if (flag) { this.fadeProgress = 1; this.cardGroup.alpha = 1; } }
  getCurrentLodTier(): UnitLodTier { return this.currentLod ?? resolveUnitLod(this.lastCam.zoom, null); }
  getExpandedStackKey(): string | null { return this.expandedStackKey; }

  setExpandedStack(key: string | null): void {
    if (this.expandedStackKey === key) return;
    this.expandedStackKey = key;
    this.rebuild();
  }

  advanceFade(dtSeconds: number): void {
    if (this.fadeProgress >= 1) return;
    this.fadeProgress = Math.min(1, this.fadeProgress + (dtSeconds * 1000) / LOD_THRESHOLDS.FADE_MS);
    this.cardGroup.alpha = 0.25 + 0.75 * this.fadeProgress;
    this.divGroupG.alpha = this.fadeProgress;
  }

  setDiplomacyContext(playerTag: string, wars: ReadonlyArray<[string, string]>): void {
    this.playerTag = playerTag;
    this.enemyTags.clear();
    for (const [a, b] of wars) {
      if (a === playerTag) this.enemyTags.add(b);
      else if (b === playerTag) this.enemyTags.add(a);
    }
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
    this.rebuild();
  }

  updateCamera(camX: number, camY: number, zoom: number, vw: number, vh: number): void {
    const nextLod = resolveUnitLod(zoom, this.currentLod);
    const tierChanged = this.currentLod !== null && nextLod !== this.currentLod;
    this.lastCam = { x: camX, y: camY, zoom, vw, vh };
    this.currentLod = nextLod;
    if (nextLod !== 1) this.expandedStackKey = null;
    if (tierChanged && !this.autotest) {
      this.fadeProgress = 0;
      this.cardGroup.alpha = 0.25;
      this.divGroupG.alpha = 0;
    } else if (this.autotest) {
      this.fadeProgress = 1;
      this.cardGroup.alpha = 1;
      this.divGroupG.alpha = 1;
    }
    this.rebuild();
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

  private rebuild(): void {
    this.tetherG.clear();
    this.divGroupG.clear();
    this.cardGroup.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.hitBoxes = [];
    if (!this.root.visible || this.brigades.length === 0) return;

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

    this.applyScreenRepulsion(boxes);

    // Draw L2 same-division grouping connectors before cards
    if (tier === 2) this.drawDivisionConnectors(boxes);

    for (const box of boxes) {
      const cx = Math.round(box.x);
      const cy = Math.round(box.y);
      box.item.sx = cx;
      box.item.sy = cy;
      this.hitBoxes.push(box.item);

      if (box.isExpandedFanItem || Math.hypot(cx - box.ax, cy - box.ay) > 12) {
        this.tetherG.moveTo(box.ax, box.ay).lineTo(cx, cy);
        this.tetherG.stroke({ width: box.isExpandedFanItem ? 1.4 : 1.1, color: box.isExpandedFanItem ? 0xe0ba62 : 0x1e1914, alpha: box.isExpandedFanItem ? 0.85 : 0.52 });
        this.tetherG.circle(box.ax, box.ay, 2.4).fill({ color: box.isExpandedFanItem ? 0xe0ba62 : 0x1e1914, alpha: 0.82 });
      }

      const cont = this.buildBoxDisplay(box);
      cont.alpha = box.alpha;
      cont.position.set(cx, cy);
      this.cardGroup.addChild(cont);
    }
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

  private buildBoxDisplay(box: UnitLayoutBox): Container {
    const cont = new Container();
    const g = new Graphics();
    if (box.tier === 0) {
      drawLod0GroupBadge(g, {
        owner: box.item.owner, armyColor: box.armyColor, isArmyGroup: box.badgeKind === 'army_group',
        relation: box.relation, orgRatio: box.orgRatio, strRatio: box.strRatio,
        supplyStatus: box.supplyStatus, posture: box.posture, selected: box.selected, inCombat: box.inCombat,
      });
      const txt = new Text({ text: box.countLabel, style: L0_COUNT_STYLE });
      txt.resolution = 2; txt.anchor.set(0.5, 0.5); txt.position.set(2, -3.5);
      const pTxt = new Text({ text: box.posture === 'advance' ? '推' : '守', style: L0_POSTURE_STYLE });
      pTxt.resolution = 2; pTxt.anchor.set(0.5, 0.5); pTxt.position.set(L0_BADGE_W * 0.5 - 10.8, 1.2);
      cont.addChild(g, txt, pTxt);
      return cont;
    }

    if (box.badgeKind === 'division_stack') {
      drawStackDeckBacking(g, COUNTER_W, COUNTER_H, box.stackCount);
    }
    drawCardstockCounter(g, {
      owner: box.item.owner, leadType: box.leadType, orgRatio: box.orgRatio, strRatio: box.strRatio,
      selected: box.selected, hasManualOverride: box.hasManualOverride, armyColor: box.armyColor,
      relation: box.relation, inCombat: box.inCombat, supplyStatus: box.supplyStatus,
      starveFlash: box.starveFlash, encircled: box.encircled,
      marchProgressRatio: box.marchProgressRatio, marchEtaDays: box.marchEtaDays,
    });
    if (box.tier === 2 && box.divGroupColor !== undefined && !box.selected) {
      drawDivisionGroupRim(g, COUNTER_W, COUNTER_H, box.divGroupColor);
    }
    cont.addChild(g);

    if (box.badgeKind === 'division_stack') {
      const sw = Math.max(26, box.countLabel.length * 7.2 + 7);
      drawCornerTagPill(g, 8, -COUNTER_H * 0.5 - 3, sw, 13, 0x261d14, 0xe8c468);
      const st = new Text({ text: box.countLabel, style: STACK_BADGE_STYLE });
      st.resolution = 2; st.anchor.set(0.5, 0.5); st.position.set(8, -COUNTER_H * 0.5 - 3);
      cont.addChild(st);
    } else {
      const cntTxt = new Text({ text: box.countLabel, style: COUNT_STYLE });
      cntTxt.resolution = 2; cntTxt.anchor.set(0.5, 0.5); cntTxt.position.set(16.5, -4.0);
      cont.addChild(cntTxt);
      if (box.cornerCode) {
        const cw = Math.max(18, box.cornerCode.length * 6.8 + 5);
        const pillFill = box.tier === 2 && box.divGroupColor !== undefined ? 0x201a14 : 0x272019;
        const pillEdge = box.tier === 2 && box.divGroupColor !== undefined ? box.divGroupColor : 0xc9a864;
        drawCornerTagPill(g, 12, -COUNTER_H * 0.5 - 3.5, cw, 11.5, pillFill, pillEdge);
        const ct = new Text({ text: box.cornerCode, style: CORNER_CODE_STYLE });
        ct.resolution = 2; ct.anchor.set(0.5, 0.5); ct.position.set(12, -COUNTER_H * 0.5 - 3.5);
        cont.addChild(ct);
      }
    }

    if (box.encircled) {
      const encTxt = new Text({ text: '围', style: ENCIRCLED_STYLE });
      encTxt.resolution = 2; encTxt.anchor.set(0.5, 0.5);
      encTxt.position.set(-COUNTER_W * 0.5 + 2.0, -COUNTER_H * 0.5 + 1.0);
      cont.addChild(encTxt);
    }
    if (box.item.owner === this.playerTag && box.groupSlot !== null) {
      const gx = -COUNTER_W * 0.5 - 2, gy = -COUNTER_H * 0.5 - 7;
      g.roundRect(gx, gy, 14, 12, 3).fill(0x231b12).stroke({ width: 1.0, color: 0xf2c86b });
      const gTxt = new Text({ text: String(box.groupSlot), style: ETA_TAG_STYLE });
      gTxt.resolution = 2; gTxt.anchor.set(0.5, 0.5); gTxt.position.set(gx + 7, gy + 6);
      cont.addChild(gTxt);
    }
    if (box.item.owner === this.playerTag && (box.marchEtaDays > 0 || (box.hasManualOverride && box.selected))) {
      const pillLabel = box.marchEtaDays > 0 ? (box.hasManualOverride ? `亲率 ${box.marchEtaDays}天` : `${box.marchEtaDays}天`) : '亲率中';
      const pillW = Math.max(28, pillLabel.length * 7.4 + 8);
      const py = COUNTER_H * 0.5 + 1.5;
      g.roundRect(-pillW * 0.5, py, pillW, 13, 3)
        .fill({ color: 0x1d1711, alpha: 0.92 })
        .stroke({ width: 0.9, color: box.hasManualOverride ? 0xeab84b : 0x76b874 });
      const etaTxt = new Text({ text: pillLabel, style: ETA_TAG_STYLE });
      etaTxt.resolution = 2; etaTxt.anchor.set(0.5, 0.5); etaTxt.position.set(0, py + 6.5);
      cont.addChild(etaTxt);
    }
    return cont;
  }

  private applyScreenRepulsion(boxes: UnitLayoutBox[]): void {
    const padX = 5, padY = 6;
    for (let iter = 0; iter < 12; iter++) {
      let movedAny = false;
      for (let i = 0; i < boxes.length; i++) {
        const a = boxes[i]!;
        for (let j = i + 1; j < boxes.length; j++) {
          const b = boxes[j]!;
          const minDx = (a.w + b.w) * 0.5 + padX;
          const minDy = (a.h + b.h) * 0.5 + padY;
          const dx = b.x - a.x, dy = b.y - a.y;
          const ox = minDx - Math.abs(dx), oy = minDy - Math.abs(dy);
          if (ox > 0 && oy > 0) {
            movedAny = true;
            if (ox < oy) {
              const dir = dx === 0 ? ((i + j) % 2 === 0 ? 1 : -1) : Math.sign(dx);
              a.x -= dir * ox * 0.52; b.x += dir * ox * 0.52;
            } else {
              const dir = dy === 0 ? ((i + j) % 2 === 0 ? 1 : -1) : Math.sign(dy);
              a.y -= dir * oy * 0.52; b.y += dir * oy * 0.52;
            }
          }
        }
      }
      if (!movedAny) break;
    }
  }
}
