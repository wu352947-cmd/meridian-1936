/**
 * Pure TypeScript helpers for Combat Batch A click-to-order targeting and neighbor highlighting.
 * Zero DOM/PIXI dependencies so both renderer/UI and vitest tests share identical rules.
 */
import { BRIGADE_TEMPLATES } from '../sim/data/brigadeTemplates';
import { getCommanderSpeedBonusPermille } from '../sim/data/commanders1936';
import { getSimProvince } from '../sim/data/provinces1936';
import type { ArmySnap, BrigadeSnap } from '../sim/systems/armyTypes';
import type { CombatSystemSnapshot } from '../sim/systems/combatTypes';
import type { DiplomacySnapshot } from '../sim/systems/diplomacyTypes';
import { findMultiLegLandPath, type LegPathSegment } from '../sim/systems/pathfinding';

export interface OrderAccessContext {
  hostileTags: Set<string>;
  accessTags: Set<string>;
  controllerByProv: Map<number, string>;
  getController: (provId: number) => string;
}

export function buildOrderAccessContext(
  playerTag: string,
  combat: CombatSystemSnapshot | null,
  diplo: DiplomacySnapshot | null,
): OrderAccessContext {
  const hostileTags = new Set<string>();
  const accessTags = new Set<string>();
  const controllerByProv = new Map<number, string>();

  if (combat) {
    for (const o of combat.occupiedProvinces) controllerByProv.set(o.provId, o.controller);
    for (const [a, b] of combat.wars) {
      if (a === playerTag) hostileTags.add(b);
      else if (b === playerTag) hostileTags.add(a);
    }
  }
  if (diplo) {
    for (const w of diplo.wars) {
      if (w.attackers.includes(playerTag)) {
        for (const d of w.defenders) hostileTags.add(d);
      } else if (w.defenders.includes(playerTag)) {
        for (const a of w.attackers) hostileTags.add(a);
      }
    }
    const fac = diplo.factions.find((f) => f.members.includes(playerTag));
    if (fac) {
      for (const m of fac.members) {
        if (m !== playerTag) accessTags.add(m);
      }
    }
    for (const [host, mover] of diplo.milAccessAll) {
      if (mover === playerTag && host !== playerTag) accessTags.add(host);
    }
  }

  const getController = (provId: number): string =>
    controllerByProv.get(provId) ?? getSimProvince(provId)?.owner ?? '';

  return { hostileTags, accessTags, controllerByProv, getController };
}

export interface NeighborOrderHighlights {
  sourceProvIds: Set<number>;
  moveProvIds: Set<number>;
  attackProvIds: Set<number>;
}

/**
 * Compute green (movable own/access) and red (attackable hostile) adjacent provinces
 * for the currently selected player brigades. Pure read-only overlay helper.
 */
export function computeNeighborOrderHighlights(
  selectedBrigades: readonly Pick<BrigadeSnap, 'owner' | 'provinceId'>[],
  playerTag: string,
  ctx: OrderAccessContext,
): NeighborOrderHighlights {
  const sourceProvIds = new Set<number>();
  const moveProvIds = new Set<number>();
  const attackProvIds = new Set<number>();

  for (const b of selectedBrigades) {
    if (b.owner === playerTag) sourceProvIds.add(b.provinceId);
  }
  if (sourceProvIds.size === 0) return { sourceProvIds, moveProvIds, attackProvIds };

  for (const srcId of sourceProvIds) {
    const srcProv = getSimProvince(srcId);
    if (!srcProv) continue;
    const srcCtrl = ctx.getController(srcId);
    const inNeutralTransit =
      srcCtrl !== playerTag && ctx.accessTags.has(srcCtrl) && !ctx.hostileTags.has(srcCtrl);

    for (const nbId of srcProv.neighbors) {
      const nbCtrl = ctx.getController(nbId);
      if (!nbCtrl) continue;
      if (nbCtrl === playerTag || ctx.accessTags.has(nbCtrl)) {
        moveProvIds.add(nbId);
      } else if (!inNeutralTransit && ctx.hostileTags.has(nbCtrl)) {
        attackProvIds.add(nbId);
      }
    }
  }
  return { sourceProvIds, moveProvIds, attackProvIds };
}

export type OrderTargetKind =
  | 'adjacent_move'
  | 'adjacent_attack'
  | 'remote_move'
  | 'remote_attack'
  | 'same_province'
  | 'invalid';

export function classifyOrderTarget(
  targetProvId: number | null,
  selectedBrigades: readonly Pick<BrigadeSnap, 'owner' | 'provinceId'>[],
  playerTag: string,
  ctx: OrderAccessContext,
): OrderTargetKind {
  if (targetProvId === null) return 'invalid';
  const target = getSimProvince(targetProvId);
  if (!target) return 'invalid';

  const own = selectedBrigades.filter((b) => b.owner === playerTag);
  if (own.length === 0) return 'invalid';

  const allSame = own.every((b) => b.provinceId === targetProvId);
  if (allSame) return 'same_province';

  const ctrl = ctx.getController(targetProvId);
  const isMove = ctrl === playerTag || ctx.accessTags.has(ctrl);
  const isAttack = !isMove && ctx.hostileTags.has(ctrl);
  if (!isMove && !isAttack) return 'invalid';

  const hl = computeNeighborOrderHighlights(own, playerTag, ctx);
  const isAdjacentAll = own.every((b) => {
    if (b.provinceId === targetProvId) return true;
    const p = getSimProvince(b.provinceId);
    return Boolean(p && p.neighbors.includes(targetProvId));
  });

  if (isAdjacentAll) {
    if (isAttack && hl.attackProvIds.has(targetProvId)) return 'adjacent_attack';
    if (isMove && hl.moveProvIds.has(targetProvId)) return 'adjacent_move';
    return 'invalid';
  }
  return isAttack ? 'remote_attack' : 'remote_move';
}

export interface RoutePreviewSpec {
  startProvId: number;
  /** Full path nodes INCLUDING startProvId at index 0. */
  fullPathProvIds: number[];
  /** Intermediate Shift-waypoint province IDs (excluding final target). */
  waypointProvIds: number[];
  targetProvId: number;
  legs: LegPathSegment[];
  totalTicks: number;
  totalDays: number;
  isAttack: boolean;
  awaitingConfirm: boolean;
}

/**
 * Compute exact multi-leg route preview for the slowest selected brigade (matching sim A* + commander speed).
 */
export function buildRoutePreview(
  selectedBrigades: readonly BrigadeSnap[],
  armies: readonly ArmySnap[],
  playerTag: string,
  baseSpeedModPermille: number,
  waypointTargets: readonly number[],
  ctx: OrderAccessContext,
  awaitingConfirm: boolean,
): RoutePreviewSpec | null {
  if (waypointTargets.length === 0) return null;
  const own = selectedBrigades.filter((b) => b.owner === playerTag && !b.retreating);
  if (own.length === 0) return null;

  const armyById = new Map<number, ArmySnap>(armies.map((a) => [a.id, a]));
  let worst: {
    startProvId: number;
    path: number[];
    legs: LegPathSegment[];
    totalTicks: number;
    totalDays: number;
  } | null = null;

  for (const b of own) {
    const tmpl = BRIGADE_TEMPLATES[b.template];
    const army = b.armyId !== null ? armyById.get(b.armyId) : undefined;
    const spdMod = baseSpeedModPermille + getCommanderSpeedBonusPermille(army?.commanderId);
    const res = findMultiLegLandPath({
      startProvId: b.provinceId,
      waypointProvIds: waypointTargets,
      ownerTag: playerTag,
      speedTenth: tmpl.speedTenth,
      speedModPermille: spdMod,
      hostileTags: ctx.hostileTags,
      accessTags: ctx.accessTags,
      getController: ctx.getController,
    });
    if (!res || res.path.length === 0) continue;
    if (!worst || res.totalTicks > worst.totalTicks) {
      worst = {
        startProvId: b.provinceId,
        path: res.path,
        legs: res.legs,
        totalTicks: res.totalTicks,
        totalDays: res.totalDays,
      };
    }
  }
  if (!worst) return null;

  const finalTarget = worst.path[worst.path.length - 1]!;
  const isAttack = ctx.hostileTags.has(ctx.getController(finalTarget));
  const intermediateWaypoints = worst.legs.slice(0, -1).map((l) => l.toProvId);
  return {
    startProvId: worst.startProvId,
    fullPathProvIds: [worst.startProvId, ...worst.path],
    waypointProvIds: intermediateWaypoints,
    targetProvId: finalTarget,
    legs: worst.legs,
    totalTicks: worst.totalTicks,
    totalDays: worst.totalDays,
    isAttack,
    awaitingConfirm,
  };
}
