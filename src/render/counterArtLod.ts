/**
 * Pure vector Pixi Graphics art for Sandbox Batch S2 3-tier counters:
 * - L0 ArmyGroup / Army crest badge (flag, division/brigade total, org/str bars, supply dot, posture pill)
 * - L1 Division stacked cardstock backing & compact corner designation pills
 * - L2 Same-division brigade group rim accents
 * Original staff-desk cardstock aesthetic, zero external textures, zero prohibited symbols.
 */
import { Graphics } from 'pixi.js';
import type { ArmyPosture } from '../sim/systems/armyTypes';
import type { SupplyStatus } from '../sim/systems/supplyTypes';
import { drawMiniFlag, hexToInt, type CounterRelation } from './counterArt';

export const L0_BADGE_W = 108;
export const L0_BADGE_H = 30;

export interface L0BadgeDrawSpec {
  owner: string;
  armyColor: string;
  isArmyGroup: boolean;
  relation: CounterRelation;
  orgRatio: number;
  strRatio: number;
  supplyStatus: SupplyStatus;
  posture: ArmyPosture;
  selected: boolean;
  inCombat: boolean;
}

export interface L0BadgeBaseSpec {
  owner: string;
  armyColor: string;
  isArmyGroup: boolean;
  relation: CounterRelation;
}

/** Draw static cacheable L0 ArmyGroup / Army plaque base centered at (0, 0). */
export function drawLod0BadgeBase(g: Graphics, spec: L0BadgeBaseSpec): void {
  const w = L0_BADGE_W;
  const h = L0_BADGE_H;
  const x = -w * 0.5;
  const y = -h * 0.5;
  const rel = spec.relation;

  g.roundRect(x + 1.6, y + 2.2, w, h, 5).fill({ color: 0x0e0a08, alpha: 0.48 });

  const bg =
    rel === 'own' ? 0x251f19
    : rel === 'ally' ? 0x1e2c3a
    : rel === 'enemy' ? 0x331c1a
    : 0x2a2723;
  const rim =
    rel === 'enemy' ? 0xc84b3b
    : rel === 'ally' ? 0x5c94bd
    : spec.isArmyGroup ? 0xc8a45c
    : 0x8f7a55;

  g.roundRect(x, y, w, h, 4.5).fill(bg);
  g.roundRect(x + 1.2, y + 1.2, 4.6, h - 2.4, 2.2).fill(hexToInt(spec.armyColor));
  drawMiniFlag(g, spec.owner, x + 7.5, y + 4.2, 13.5, 9.2);

  if (spec.isArmyGroup) {
    const px = x + 14.2;
    const py = y + 17.5;
    g.poly([px, py - 2.5, px + 2.5, py, px, py + 2.5, px - 2.5, py]).fill(0xecd082);
  }
  g.roundRect(x, y, w, h, 4.5).stroke({ width: spec.isArmyGroup ? 1.45 : 1.15, color: rim });
}

/** Draw lightweight dynamic L0 overlay (selection/combat ring, supply dot, posture pill, twin avg bars). */
export function drawLod0BadgeDynamicOverlay(g: Graphics, spec: L0BadgeDrawSpec): void {
  const w = L0_BADGE_W;
  const h = L0_BADGE_H;
  const x = -w * 0.5;
  const y = -h * 0.5;

  if (spec.selected) {
    g.roundRect(x - 2.4, y - 2.4, w + 4.8, h + 4.8, 6.5).stroke({ width: 2.3, color: 0xf4cc68, alpha: 0.98 });
    g.roundRect(x, y, w, h, 4.5).stroke({ width: spec.isArmyGroup ? 1.45 : 1.15, color: 0xf2c86b });
  } else if (spec.inCombat) {
    g.roundRect(x - 1.6, y - 1.6, w + 3.2, h + 3.2, 5.8).stroke({ width: 1.5, color: 0xd94e3b, alpha: 0.88 });
  }

  const supCol =
    spec.supplyStatus === 'starving' ? 0xe03a2f
    : spec.supplyStatus === 'low' ? 0xe8a838
    : 0x45b868;
  g.circle(x + w - 6.8, y + 6.5, 3.0).fill(supCol).stroke({ width: 0.8, color: 0x120e0b });

  const isAdv = spec.posture === 'advance';
  g.roundRect(x + w - 18.5, y + 11.4, 15.5, 9.5, 2.2)
    .fill(isAdv ? 0x8a2c22 : 0x2d3b47)
    .stroke({ width: 0.75, color: isAdv ? 0xf0ba66 : 0x8aa3b8 });

  const bx = x + 7.5;
  const bw = w - 10.5;
  const by = y + h - 6.2;
  const orgClamped = Math.max(0, Math.min(1, spec.orgRatio));
  const strClamped = Math.max(0, Math.min(1, spec.strRatio));
  g.rect(bx, by, bw, 4.6).fill(0x130f0c);
  g.rect(bx, by, Math.max(1, Math.round(bw * orgClamped)), 2.1).fill(orgClamped < 0.3 ? 0xd44032 : 0x42b468);
  g.rect(bx, by + 2.5, Math.max(1, Math.round(bw * strClamped)), 2.1).fill(strClamped < 0.3 ? 0xd44032 : 0xe5a23a);
}

/** Draw L0 ArmyGroup / Army staff crest badge centered at (0, 0). */
export function drawLod0GroupBadge(g: Graphics, spec: L0BadgeDrawSpec): void {
  drawLod0BadgeBase(g, spec);
  drawLod0BadgeDynamicOverlay(g, spec);
}

/** Draw subtle offset paper card edges behind a collapsed L1 multi-division stack (×N师). */
export function drawStackDeckBacking(g: Graphics, w: number, h: number, count: number): void {
  const layers = Math.min(2, Math.max(1, count - 1));
  const x = -w * 0.5;
  const y = -h * 0.5;
  for (let i = layers; i >= 1; i--) {
    const ox = i * 2.4;
    const oy = i * 2.0;
    g.roundRect(x + ox, y + oy, w, h, 3.5)
      .fill(i === 2 ? 0xc4b8a4 : 0xd8cebc)
      .stroke({ width: 1.0, color: 0x28211a, alpha: 0.85 });
  }
}

/** Draw crisp L2 same-division colored trim outline on a brigade card. */
export function drawDivisionGroupRim(g: Graphics, w: number, h: number, divColor: number): void {
  const x = -w * 0.5;
  const y = -h * 0.5;
  g.roundRect(x - 1.3, y - 1.3, w + 2.6, h + 2.6, 4.2).stroke({ width: 1.65, color: divColor, alpha: 0.92 });
  // Small top-left division color pip
  g.rect(x + 1.5, y - 1.3, 10, 2.2).fill(divColor);
}

/** Draw compact corner designation pill (e.g. "2步" on L1 division card or "×4师" on stack). */
export function drawCornerTagPill(
  g: Graphics,
  cx: number,
  cy: number,
  w: number,
  h: number,
  fill: number,
  edge: number,
): void {
  g.roundRect(cx - w * 0.5, cy - h * 0.5, w, h, 2.5)
    .fill(fill)
    .stroke({ width: 0.85, color: edge });
}
