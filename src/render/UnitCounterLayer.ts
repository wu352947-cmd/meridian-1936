/**
 * Screen-space PixiJS UnitCounterLayer with Semantic Zoom LOD (LOD 0 Army Badges <-> LOD 1-3 NATO Counters)
 * and deterministic screen-space grid repulsion so counters NEVER overlap or hide stack numbers.
 */
import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { getCountryInfo } from '../data/countries1936';
import type { BrigadeType } from '../sim/data/brigadeTemplates';
import type { ArmySnap, BrigadeSnap } from '../sim/systems/armyTypes';
import type { SupplyStatus } from '../sim/systems/supplyTypes';
import type { EuropeMapMeta, ProvinceRecord } from '../types/map';
import {
  ARMY_BADGE_H,
  ARMY_BADGE_W,
  COUNTER_H,
  COUNTER_W,
  drawArmyCrestBadge,
  drawCardstockCounter,
  type CounterRelation,
} from './counterArt';

const LEAD_PRIORITY: Record<BrigadeType, number> = {
  ARM: 6, MOT: 5, MTN: 4, INF: 3, ART: 2, GAR: 1,
};

const COUNT_STYLE = new TextStyle({
  fontFamily: 'MeridianMono, "JetBrains Mono", monospace',
  fontSize: 11,
  fontWeight: '700',
  fill: '#1A1613',
});

const ARMY_COUNT_STYLE = new TextStyle({
  fontFamily: 'MeridianMono, "JetBrains Mono", monospace',
  fontSize: 11,
  fontWeight: '700',
  fill: '#F5EDE0',
});

const ETA_TAG_STYLE = new TextStyle({
  fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif',
  fontSize: 9.5,
  fontWeight: '700',
  fill: '#FCE8B2',
});

const ENCIRCLED_CORNER_STYLE = new TextStyle({
  fontFamily: 'MeridianSans, "Noto Sans SC", sans-serif',
  fontSize: 9,
  fontWeight: '700',
  fill: '#FFF7E6',
});

export interface CounterHitItem {
  owner: string;
  armyId: number | null;
  divisionId: number | null;
  provinceId: number;
  brigadeIds: number[];
  leadType: BrigadeType;
  sx: number;
  sy: number;
  w: number;
  h: number;
}

interface LayoutBox {
  key: string;
  ax: number;
  ay: number;
  x: number;
  y: number;
  w: number;
  h: number;
  item: CounterHitItem;
  leadType: BrigadeType;
  orgRatio: number;
  strRatio: number;
  selected: boolean;
  hasManualOverride: boolean;
  armyColor: string;
  isLod0: boolean;
  relation: CounterRelation;
  inCombat: boolean;
  supplyStatus: SupplyStatus;
  starveFlash: boolean;
  encircled: boolean;
  marchProgressRatio: number;
  marchEtaDays: number;
  groupSlot: number | null;
  alpha: number;
}

function worstSupplyStatus(list: readonly BrigadeSnap[]): SupplyStatus {
  let status: SupplyStatus = 'ok';
  for (const b of list) {
    if (b.supplyStatus === 'starving') return 'starving';
    if (b.supplyStatus === 'low') status = 'low';
  }
  return status;
}

export class UnitCounterLayer {
  readonly root = new Container();
  private readonly tetherG = new Graphics();
  private readonly cardGroup = new Container();
  private readonly provById = new Map<number, ProvinceRecord>();

  private playerTag = 'GER';
  private enemyTags = new Set<string>();
  private frontlineTargetTags = new Set<string>();
  private brigades: BrigadeSnap[] = [];
  private armies: ArmySnap[] = [];
  private selectedBrigadeIds = new Set<number>();
  private selectedArmyId: number | null = null;
  private groupSlotByBrigade = new Map<number, number>();
  private prevStarvingKeys = new Set<string>();
  private flashKeys = new Set<string>();
  private hitBoxes: CounterHitItem[] = [];
  private lastCam = { x: 1880, y: 1580, zoom: 1.0, vw: 1440, vh: 900 };

  constructor(meta: EuropeMapMeta) {
    for (const p of meta.provinces) this.provById.set(p.id, p);
    this.root.addChild(this.tetherG, this.cardGroup);
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible;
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
  ): void {
    this.armies = armies;
    this.brigades = brigades;
    this.selectedBrigadeIds = new Set(selectedBrigadeIds);
    this.selectedArmyId = selectedArmyId;
    this.groupSlotByBrigade.clear();
    if (controlGroups) {
      for (let slot = 1; slot <= 9; slot++) {
        const ids = controlGroups[slot];
        if (!ids) continue;
        for (const id of ids) {
          if (!this.groupSlotByBrigade.has(id)) this.groupSlotByBrigade.set(id, slot);
        }
      }
    }
    this.frontlineTargetTags.clear();
    for (const a of armies) {
      if (a.owner === this.playerTag && a.frontline) {
        this.frontlineTargetTags.add(a.frontline.targetTag);
      }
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

  private resolveRelation(owner: string): CounterRelation {
    if (owner === this.playerTag) return 'own';
    if (this.enemyTags.has(owner)) return 'enemy';
    const pFac = getCountryInfo(this.playerTag).faction;
    const oFac = getCountryInfo(owner).faction;
    if (pFac !== 'neutral' && pFac === oFac) return 'ally';
    if (this.enemyTags.size === 0 && this.frontlineTargetTags.has(owner)) return 'enemy';
    return 'neutral';
  }

  updateCamera(camX: number, camY: number, zoom: number, vw: number, vh: number): void {
    this.lastCam = { x: camX, y: camY, zoom, vw, vh };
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
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    const out: number[] = [];
    for (const b of this.hitBoxes) {
      if (b.owner !== ownerTag) continue;
      if (b.sx >= minX && b.sx <= maxX && b.sy >= minY && b.sy <= maxY) {
        out.push(...b.brigadeIds);
      }
    }
    return out;
  }

  private toScreen(wx: number, wy: number): [number, number] {
    const { x, y, zoom, vw, vh } = this.lastCam;
    return [vw * 0.5 + (wx - x) * zoom, vh * 0.5 + (wy - y) * zoom];
  }

  private rebuild(): void {
    this.tetherG.clear();
    this.cardGroup.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.hitBoxes = [];
    if (!this.root.visible || this.brigades.length === 0) return;

    const { zoom, vw, vh } = this.lastCam;
    const isLod0 = zoom < 1.05;
    const armyColorById = new Map<number, string>(this.armies.map((a) => [a.id, a.color]));
    const boxes: LayoutBox[] = isLod0
      ? this.buildLod0Boxes(armyColorById, vw, vh)
      : this.buildProvinceStackBoxes(armyColorById, vw, vh);

    // Deterministic screen-space grid repulsion so zero counters ever overlap
    this.applyScreenRepulsion(boxes);

    for (const box of boxes) {
      const cx = Math.round(box.x);
      const cy = Math.round(box.y);
      box.item.sx = cx;
      box.item.sy = cy;
      this.hitBoxes.push(box.item);

      // Subtle anchor tether if repelled away from province center
      if (Math.hypot(cx - box.ax, cy - box.ay) > 12) {
        this.tetherG.moveTo(box.ax, box.ay).lineTo(cx, cy);
        this.tetherG.stroke({ width: 1.1, color: 0x1e1914, alpha: 0.52 });
        this.tetherG.circle(box.ax, box.ay, 2.2).fill({ color: 0x1e1914, alpha: 0.72 });
      }

      const cont = new Container();
      const g = new Graphics();
      if (box.isLod0) {
        drawArmyCrestBadge(g, box.item.owner, box.armyColor, box.orgRatio, box.strRatio, box.selected);
        const txt = new Text({ text: `${box.item.brigadeIds.length}旅`, style: ARMY_COUNT_STYLE });
        txt.resolution = 2;
        txt.anchor.set(0.5, 0.5);
        txt.position.set(11, -2);
        cont.addChild(g, txt);
      } else {
        drawCardstockCounter(g, {
          owner: box.item.owner,
          leadType: box.leadType,
          orgRatio: box.orgRatio,
          strRatio: box.strRatio,
          selected: box.selected,
          hasManualOverride: box.hasManualOverride,
          armyColor: box.armyColor,
          relation: box.relation,
          inCombat: box.inCombat,
          supplyStatus: box.supplyStatus,
          starveFlash: box.starveFlash,
          encircled: box.encircled,
          marchProgressRatio: box.marchProgressRatio,
          marchEtaDays: box.marchEtaDays,
        });
        const txt = new Text({ text: String(box.item.brigadeIds.length), style: COUNT_STYLE });
        txt.resolution = 2;
        txt.anchor.set(0.5, 0.5);
        txt.position.set(16.5, -4.0);
        cont.addChild(g, txt);

        if (box.encircled) {
          const encTxt = new Text({ text: '围', style: ENCIRCLED_CORNER_STYLE });
          encTxt.resolution = 2;
          encTxt.anchor.set(0.5, 0.5);
          encTxt.position.set(-COUNTER_W * 0.5 + 2.0, -COUNTER_H * 0.5 + 1.0);
          cont.addChild(encTxt);
        }

        if (box.item.owner === this.playerTag && box.groupSlot !== null) {
          const gx = -COUNTER_W * 0.5 - 2;
          const gy = -COUNTER_H * 0.5 - 7;
          g.roundRect(gx, gy, 14, 12, 3)
            .fill(0x231b12)
            .stroke({ width: 1.0, color: 0xf2c86b });
          const gTxt = new Text({ text: String(box.groupSlot), style: ETA_TAG_STYLE });
          gTxt.resolution = 2;
          gTxt.anchor.set(0.5, 0.5);
          gTxt.position.set(gx + 7, gy + 6);
          cont.addChild(gTxt);
        }

        if (box.item.owner === this.playerTag && (box.marchEtaDays > 0 || (box.hasManualOverride && box.selected))) {
          const pillLabel =
            box.marchEtaDays > 0
              ? (box.hasManualOverride ? `亲率 ${box.marchEtaDays}天` : `${box.marchEtaDays}天`)
              : '亲率中';
          const pillW = Math.max(28, pillLabel.length * 7.4 + 8);
          const py = COUNTER_H * 0.5 + 1.5;
          g.roundRect(-pillW * 0.5, py, pillW, 13, 3)
            .fill({ color: 0x1d1711, alpha: 0.92 })
            .stroke({ width: 0.9, color: box.hasManualOverride ? 0xeab84b : 0x76b874 });
          const etaTxt = new Text({ text: pillLabel, style: ETA_TAG_STYLE });
          etaTxt.resolution = 2;
          etaTxt.anchor.set(0.5, 0.5);
          etaTxt.position.set(0, py + 6.5);
          cont.addChild(etaTxt);
        }
      }
      cont.alpha = box.alpha;
      cont.position.set(cx, cy);
      this.cardGroup.addChild(cont);
    }
  }

  private buildLod0Boxes(armyColorById: Map<number, string>, vw: number, vh: number): LayoutBox[] {
    const groups = new Map<string, BrigadeSnap[]>();
    for (const b of this.brigades) {
      const k = b.armyId !== null ? `A:${b.armyId}` : `N:${b.owner}`;
      const list = groups.get(k) ?? [];
      list.push(b);
      groups.set(k, list);
    }
    const boxes: LayoutBox[] = [];
    for (const [key, list] of groups.entries()) {
      let wxSum = 0, wySum = 0, cnt = 0, orgSum = 0, strSum = 0;
      const provs: ProvinceRecord[] = [];
      for (const b of list) {
        const p = this.provById.get(b.provinceId);
        if (!p) continue;
        wxSum += p.cx;
        wySum += p.cy;
        cnt += 1;
        orgSum += b.orgPermille;
        strSum += b.strengthPermille;
        provs.push(p);
      }
      if (cnt === 0) continue;
      // Snap LOD 0 badge to medoid occupied province so badges NEVER float inside another country or sea
      const mx = wxSum / cnt;
      const my = wySum / cnt;
      let medoid = provs[0]!;
      let bestD = Infinity;
      for (const p of provs) {
        const d = Math.hypot(p.cx - mx, p.cy - my);
        if (d < bestD || (d === bestD && p.id < medoid.id)) {
          bestD = d;
          medoid = p;
        }
      }
      const [sx, sy] = this.toScreen(medoid.cx, medoid.cy);
      if (sx < -60 || sx > vw + 60 || sy < -40 || sy > vh + 40) continue;
      const first = list[0]!;
      const armyId = first.armyId;
      const ids = list.map((b) => b.id);
      boxes.push({
        key, ax: sx, ay: sy, x: sx, y: sy, w: ARMY_BADGE_W, h: ARMY_BADGE_H,
        item: { owner: first.owner, armyId, divisionId: null, provinceId: medoid.id, brigadeIds: ids, leadType: first.template, sx, sy, w: ARMY_BADGE_W, h: ARMY_BADGE_H },
        leadType: first.template,
        orgRatio: orgSum / (cnt * 1000),
        strRatio: strSum / (cnt * 1000),
        selected: (armyId !== null && armyId === this.selectedArmyId) || ids.some((id) => this.selectedBrigadeIds.has(id)),
        hasManualOverride: list.some((b) => b.manualOverride),
        armyColor: (armyId !== null ? armyColorById.get(armyId) : undefined) ?? '#8A7148',
        isLod0: true,
        relation: this.resolveRelation(first.owner),
        inCombat: list.some((b) => b.inCombatBattleId !== null),
        supplyStatus: worstSupplyStatus(list),
        starveFlash: false,
        encircled: list.some((b) => b.encircled),
        marchProgressRatio: 0,
        marchEtaDays: 0,
        groupSlot: null,
        alpha: 1,
      });
    }
    return boxes.sort((a, b) => a.key.localeCompare(b.key));
  }

  private buildProvinceStackBoxes(armyColorById: Map<number, string>, vw: number, vh: number): LayoutBox[] {
    const stacks = new Map<string, BrigadeSnap[]>();
    const hasActiveConflict = this.enemyTags.size > 0 || this.frontlineTargetTags.size > 0;
    // Track divisions containing selected own brigades so their member brigade cards fan out & highlight together
    const selectedDivIds = new Set<number>();
    for (const b of this.brigades) {
      if (b.owner === this.playerTag && b.divisionId !== null && this.selectedBrigadeIds.has(b.id)) {
        selectedDivIds.add(b.divisionId);
      }
    }
    const expandSelectedDiv = selectedDivIds.size === 1;
    for (const b of this.brigades) {
      const rel = this.resolveRelation(b.owner);
      // Mid-zoom declutter: hide unrelated neutral countries when player is at war or watching a frontline
      if (rel === 'neutral' && hasActiveConflict) continue;
      let k: string;
      if (b.owner === this.playerTag && expandSelectedDiv && b.divisionId !== null && selectedDivIds.has(b.divisionId)) {
        k = `${b.provinceId}:${b.owner}:D${b.divisionId}:B${b.id}`;
      } else if (b.owner === this.playerTag) {
        k = `${b.provinceId}:${b.owner}:${b.armyId ?? 'indep'}`;
      } else {
        k = `${b.provinceId}:${b.owner}`;
      }
      const list = stacks.get(k) ?? [];
      list.push(b);
      stacks.set(k, list);
    }
    const boxes: LayoutBox[] = [];
    for (const [key, list] of stacks.entries()) {
      const first = list[0]!;
      const p = this.provById.get(first.provinceId);
      if (!p) continue;
      const [sx, rawSy] = this.toScreen(p.cx, p.cy);
      // Lift counter slightly above city dot/label so city names stay crisp and unobstructed
      const sy = rawSy - 10;
      if (sx < -60 || sx > vw + 60 || sy < -40 || sy > vh + 40) continue;

      let lead = first.template;
      let orgSum = 0, strSum = 0;
      let maxEtaTicks = 0;
      let marchProgSum = 0;
      let marchCount = 0;
      for (const b of list) {
        if (LEAD_PRIORITY[b.template] > LEAD_PRIORITY[lead]) lead = b.template;
        orgSum += b.orgPermille;
        strSum += b.strengthPermille;
        if (b.movingToProvId !== null && b.etaTicks > 0) {
          if (b.etaTicks > maxEtaTicks) maxEtaTicks = b.etaTicks;
          marchProgSum += b.moveProgressPermille / 1000;
          marchCount += 1;
        }
      }
      const ids = list.map((b) => b.id);
      const armyId = first.armyId;
      const rel = this.resolveRelation(first.owner);
      let groupSlot: number | null = null;
      for (const id of ids) {
        const s = this.groupSlotByBrigade.get(id);
        if (s !== undefined) {
          groupSlot = s;
          break;
        }
      }
      boxes.push({
        key, ax: sx, ay: sy, x: sx, y: sy, w: COUNTER_W, h: COUNTER_H,
        item: {
          owner: first.owner,
          armyId,
          divisionId: first.divisionId,
          provinceId: first.provinceId,
          brigadeIds: ids,
          leadType: lead,
          sx,
          sy,
          w: COUNTER_W,
          h: COUNTER_H,
        },
        leadType: lead,
        orgRatio: orgSum / (list.length * 1000),
        strRatio: strSum / (list.length * 1000),
        selected: ids.some((id) => this.selectedBrigadeIds.has(id)),
        hasManualOverride: list.some((b) => b.manualOverride),
        armyColor: (armyId !== null ? armyColorById.get(armyId) : undefined) ?? '#8A7148',
        isLod0: false,
        relation: rel,
        inCombat: list.some((b) => b.inCombatBattleId !== null),
        supplyStatus: worstSupplyStatus(list),
        starveFlash: this.flashKeys.has(key),
        encircled: list.some((b) => b.encircled),
        marchProgressRatio: marchCount > 0 ? marchProgSum / marchCount : 0,
        marchEtaDays: maxEtaTicks > 0 ? Math.max(1, Math.ceil(maxEtaTicks / 4)) : 0,
        groupSlot,
        alpha: rel === 'neutral' ? 0.42 : 1,
      });
    }
    return boxes.sort((a, b) => a.key.localeCompare(b.key));
  }

  /** Iterative grid-spaced AABB repulsion: zero overlapping counters, minimal drift from anchor. */
  private applyScreenRepulsion(boxes: LayoutBox[]): void {
    const padX = 5;
    const padY = 4;
    for (let iter = 0; iter < 12; iter++) {
      let movedAny = false;
      for (let i = 0; i < boxes.length; i++) {
        const a = boxes[i]!;
        for (let j = i + 1; j < boxes.length; j++) {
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
              const shift = ox * 0.52;
              a.x -= dir * shift;
              b.x += dir * shift;
            } else {
              const dir = dy === 0 ? ((i + j) % 2 === 0 ? 1 : -1) : Math.sign(dy);
              const shift = oy * 0.52;
              a.y -= dir * shift;
              b.y += dir * shift;
            }
          }
        }
      }
      if (!movedAny) break;
    }
  }
}
