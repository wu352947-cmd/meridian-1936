/**
 * Pure 3-Tier Semantic Zoom Layout Builder (Sandbox Batch S2).
 * Builds viewport-culled layout boxes for L0 (ArmyGroup/Army), L1 (Division & ×N师 stacks + fan-out),
 * and L2 (Brigades grouped by division). Pure TypeScript — zero PIXI/DOM dependencies.
 */
import { getCountryInfo } from '../data/countries1936';
import type { BrigadeType } from '../sim/data/brigadeTemplates';
import type { ArmyGroupSnap, ArmyPosture, ArmySnap, BrigadeSnap, DivisionSnap } from '../sim/systems/armyTypes';
import type { SupplyStatus } from '../sim/systems/supplyTypes';
import type { ProvinceRecord } from '../types/map';
import { COUNTER_H, COUNTER_W, type CounterRelation } from './counterArt';
import { L0_BADGE_H, L0_BADGE_W } from './counterArtLod';
import {
  computeWorldViewportBounds,
  formatDivisionCornerCode,
  getDivisionGroupColor,
  isPointInWorldBounds,
  type CameraViewport,
  type UnitLodTier,
} from './lodDefines';

const LEAD_PRIO: Readonly<Record<BrigadeType, number>> = {
  ARM: 6, MOT: 5, MTN: 4, INF: 3, ART: 2, GAR: 1,
};

export interface CounterHitItem {
  owner: string;
  armyId: number | null;
  armyGroupId?: number | null;
  divisionId: number | null;
  divisionIds?: number[];
  provinceId: number;
  brigadeIds: number[];
  leadType: BrigadeType;
  sx: number;
  sy: number;
  w: number;
  h: number;
  lodTier?: UnitLodTier;
  isDivisionStack?: boolean;
  stackKey?: string;
}

export type BadgeKind = 'army_group' | 'army' | 'division' | 'division_stack' | 'brigade';

export interface UnitLayoutBox {
  key: string;
  tier: UnitLodTier;
  badgeKind: BadgeKind;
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
  divGroupColor?: number;
  relation: CounterRelation;
  inCombat: boolean;
  supplyStatus: SupplyStatus;
  starveFlash: boolean;
  encircled: boolean;
  posture: ArmyPosture;
  marchProgressRatio: number;
  marchEtaDays: number;
  groupSlot: number | null;
  alpha: number;
  countLabel: string;
  cornerCode: string;
  stackCount: number;
  isExpandedFanItem?: boolean;
}

export interface LodBuildInput {
  tier: UnitLodTier;
  cam: CameraViewport;
  provById: ReadonlyMap<number, ProvinceRecord>;
  armies: readonly ArmySnap[];
  armyGroups: readonly ArmyGroupSnap[];
  divisions: readonly DivisionSnap[];
  brigades: readonly BrigadeSnap[];
  playerTag: string;
  enemyTags: ReadonlySet<string>;
  frontlineTargetTags: ReadonlySet<string>;
  selectedBrigadeIds: ReadonlySet<number>;
  selectedArmyId: number | null;
  selectedArmyGroupId: number | null;
  groupSlotByBrigade: ReadonlyMap<number, number>;
  flashKeys: ReadonlySet<string>;
  expandedStackKey: string | null;
}

function worstSup(a: SupplyStatus, b: SupplyStatus): SupplyStatus {
  if (a === 'starving' || b === 'starving') return 'starving';
  if (a === 'low' || b === 'low') return 'low';
  return 'ok';
}

export function resolveCounterRelation(
  owner: string,
  playerTag: string,
  enemyTags: ReadonlySet<string>,
  frontlineTargetTags: ReadonlySet<string>,
): CounterRelation {
  if (owner === playerTag) return 'own';
  if (enemyTags.has(owner)) return 'enemy';
  const pFac = getCountryInfo(playerTag).faction;
  const oFac = getCountryInfo(owner).faction;
  if (pFac !== 'neutral' && pFac === oFac) return 'ally';
  if (enemyTags.size === 0 && frontlineTargetTags.has(owner)) return 'enemy';
  return 'neutral';
}

function toScreen(wx: number, wy: number, cam: CameraViewport): [number, number] {
  return [cam.vw * 0.5 + (wx - cam.x) * cam.zoom, cam.vh * 0.5 + (wy - cam.y) * cam.zoom];
}

function pickMedoidProv(provIds: readonly number[], provById: ReadonlyMap<number, ProvinceRecord>): ProvinceRecord | null {
  let sx = 0, sy = 0, cnt = 0;
  const list: ProvinceRecord[] = [];
  for (const pid of provIds) {
    const p = provById.get(pid);
    if (!p) continue;
    sx += p.cx; sy += p.cy; cnt += 1; list.push(p);
  }
  if (cnt === 0) return null;
  const mx = sx / cnt, my = sy / cnt;
  let best = list[0]!;
  let bestD = Infinity;
  for (const p of list) {
    const d = Math.hypot(p.cx - mx, p.cy - my);
    if (d < bestD || (d === bestD && p.id < best.id)) { bestD = d; best = p; }
  }
  return best;
}

export function buildLodLayoutBoxes(inp: LodBuildInput): UnitLayoutBox[] {
  if (inp.tier === 0) return buildLod0Boxes(inp);
  if (inp.tier === 1) return buildLod1Boxes(inp);
  return buildLod2Boxes(inp);
}

function buildLod0Boxes(inp: LodBuildInput): UnitLayoutBox[] {
  const bounds = computeWorldViewportBounds(inp.cam);
  const brigById = new Map<number, BrigadeSnap>();
  for (const b of inp.brigades) brigById.set(b.id, b);
  const armyById = new Map<number, ArmySnap>();
  for (const a of inp.armies) armyById.set(a.id, a);

  const coveredArmyIds = new Set<number>();
  const coveredBrigIds = new Set<number>();
  const boxes: UnitLayoutBox[] = [];

  const pushBadge = (
    key: string, badgeKind: 'army_group' | 'army', owner: string,
    armyId: number | null, armyGroupId: number | null, color: string,
    medoidProvId: number | undefined, divCount: number, brigs: BrigadeSnap[], posture: ArmyPosture,
  ) => {
    if (brigs.length === 0) return;
    const medoid = (medoidProvId ? inp.provById.get(medoidProvId) : null) ?? pickMedoidProv(brigs.map((b) => b.provinceId), inp.provById);
    if (!medoid || !isPointInWorldBounds(medoid.cx, medoid.cy, bounds)) return;
    const [sx, sy] = toScreen(medoid.cx, medoid.cy, inp.cam);
    let orgSum = 0, strSum = 0;
    let sup: SupplyStatus = 'ok', inCombat = false, enc = false, manual = false, sel = false;
    const ids: number[] = [];
    for (const b of brigs) {
      ids.push(b.id);
      orgSum += b.orgPermille; strSum += b.strengthPermille;
      sup = worstSup(sup, b.supplyStatus);
      if (b.inCombatBattleId !== null) inCombat = true;
      if (b.encircled) enc = true;
      if (b.manualOverride) manual = true;
      if (inp.selectedBrigadeIds.has(b.id)) sel = true;
    }
    if (armyGroupId !== null && inp.selectedArmyGroupId === armyGroupId) sel = true;
    if (armyId !== null && inp.selectedArmyId === armyId) sel = true;
    if (badgeKind === 'army_group' && armyGroupId !== null && inp.selectedArmyId !== null) {
      const sa = armyById.get(inp.selectedArmyId);
      if (sa && sa.armyGroupId === armyGroupId) sel = true;
    }
    const rel = resolveCounterRelation(owner, inp.playerTag, inp.enemyTags, inp.frontlineTargetTags);
    const hasConflict = inp.enemyTags.size > 0 || inp.frontlineTargetTags.size > 0;
    const label = divCount > 0 ? `${divCount}师/${brigs.length}旅` : `${brigs.length}旅`;
    boxes.push({
      key, tier: 0, badgeKind, ax: sx, ay: sy, x: sx, y: sy, w: L0_BADGE_W, h: L0_BADGE_H,
      item: {
        owner, armyId, armyGroupId, divisionId: null, provinceId: medoid.id,
        brigadeIds: ids, leadType: brigs[0]!.template, sx, sy, w: L0_BADGE_W, h: L0_BADGE_H, lodTier: 0,
      },
      leadType: brigs[0]!.template, orgRatio: orgSum / (brigs.length * 1000), strRatio: strSum / (brigs.length * 1000),
      selected: sel, hasManualOverride: manual, armyColor: color, relation: rel,
      inCombat, supplyStatus: sup, starveFlash: false, encircled: enc, posture,
      marchProgressRatio: 0, marchEtaDays: 0, groupSlot: null,
      alpha: rel === 'neutral' && hasConflict ? 0.62 : 1,
      countLabel: label, cornerCode: '', stackCount: 1,
    });
  };

  for (const ag of inp.armyGroups) {
    const brigs: BrigadeSnap[] = [];
    let divCount = 0;
    let posture: ArmyPosture = 'hold';
    let color = ag.color ?? '#8A7148';
    let firstArmyId: number | null = null;
    for (const aid of ag.armyIds) {
      const a = armyById.get(aid);
      if (!a) continue;
      coveredArmyIds.add(aid);
      if (firstArmyId === null) { firstArmyId = a.id; color = ag.color ?? a.color; }
      divCount += a.divisionIds.length;
      if (a.posture === 'advance') posture = 'advance';
      for (const bid of a.brigadeIds) {
        const b = brigById.get(bid);
        if (b) { brigs.push(b); coveredBrigIds.add(bid); }
      }
    }
    pushBadge(`AG:${ag.id}`, 'army_group', ag.owner, firstArmyId, ag.id, color, ag.medoidProvId, divCount, brigs, posture);
  }

  for (const a of inp.armies) {
    if (coveredArmyIds.has(a.id)) continue;
    const brigs: BrigadeSnap[] = [];
    for (const bid of a.brigadeIds) {
      const b = brigById.get(bid);
      if (b) { brigs.push(b); coveredBrigIds.add(bid); }
    }
    pushBadge(`A:${a.id}`, 'army', a.owner, a.id, null, a.color, a.medoidProvId, a.divisionIds.length, brigs, a.posture);
  }

  const orphansByOwner = new Map<string, BrigadeSnap[]>();
  for (const b of inp.brigades) {
    if (coveredBrigIds.has(b.id)) continue;
    (orphansByOwner.get(b.owner) ?? orphansByOwner.set(b.owner, []).get(b.owner)!).push(b);
  }
  for (const [owner, list] of orphansByOwner.entries()) {
    pushBadge(`N:${owner}`, 'army', owner, null, null, '#8A7148', undefined, 0, list, 'hold');
  }
  return boxes.sort((a, b) => a.key.localeCompare(b.key));
}

function buildLod1Boxes(inp: LodBuildInput): UnitLayoutBox[] {
  const bounds = computeWorldViewportBounds(inp.cam);
  const hasConflict = inp.enemyTags.size > 0 || inp.frontlineTargetTags.size > 0;
  const armyColorById = new Map<number, string>(inp.armies.map((a) => [a.id, a.color]));
  const brigById = new Map<number, BrigadeSnap>();
  for (const b of inp.brigades) brigById.set(b.id, b);

  interface DivEntry {
    id: number | null; owner: string; armyId: number | null; provId: number;
    lead: BrigadeType; cornerCode: string; brigs: BrigadeSnap[];
  }
  const byProvOwner = new Map<string, DivEntry[]>();
  const coveredBrigs = new Set<number>();

  for (const d of inp.divisions) {
    if (d.provinceId === null) continue;
    const rel = resolveCounterRelation(d.owner, inp.playerTag, inp.enemyTags, inp.frontlineTargetTags);
    if (rel === 'neutral' && hasConflict) continue;
    const p = inp.provById.get(d.provinceId);
    if (!p || !isPointInWorldBounds(p.cx, p.cy, bounds)) continue;
    const brigs: BrigadeSnap[] = [];
    let lead: BrigadeType = d.leadTemplate ?? 'INF';
    let bestPr = d.leadTemplate ? LEAD_PRIO[d.leadTemplate] : -1;
    for (const bid of d.brigadeIds) {
      const b = brigById.get(bid);
      if (!b) continue;
      brigs.push(b); coveredBrigs.add(bid);
      if (!d.leadTemplate && LEAD_PRIO[b.template] > bestPr) { bestPr = LEAD_PRIO[b.template]; lead = b.template; }
    }
    if (brigs.length === 0) continue;
    const k = `${d.provinceId}:${d.owner}`;
    (byProvOwner.get(k) ?? byProvOwner.set(k, []).get(k)!).push({
      id: d.id, owner: d.owner, armyId: d.armyId, provId: d.provinceId,
      lead, cornerCode: formatDivisionCornerCode(d.nameZh, d.kind, lead), brigs,
    });
  }

  // Fallback for any standalone brigades without a division
  const standalone = new Map<string, BrigadeSnap[]>();
  for (const b of inp.brigades) {
    if (coveredBrigs.has(b.id) || b.divisionId !== null) continue;
    const rel = resolveCounterRelation(b.owner, inp.playerTag, inp.enemyTags, inp.frontlineTargetTags);
    if (rel === 'neutral' && hasConflict) continue;
    const p = inp.provById.get(b.provinceId);
    if (!p || !isPointInWorldBounds(p.cx, p.cy, bounds)) continue;
    const k = `${b.provinceId}:${b.owner}`;
    (standalone.get(k) ?? standalone.set(k, []).get(k)!).push(b);
  }
  for (const [k, list] of standalone.entries()) {
    const first = list[0]!;
    let lead = first.template;
    for (const b of list) if (LEAD_PRIO[b.template] > LEAD_PRIO[lead]) lead = b.template;
    (byProvOwner.get(k) ?? byProvOwner.set(k, []).get(k)!).push({
      id: null, owner: first.owner, armyId: first.armyId, provId: first.provinceId,
      lead, cornerCode: '', brigs: list,
    });
  }

  const boxes: UnitLayoutBox[] = [];
  const makeCard = (
    key: string, badgeKind: 'division' | 'division_stack', stackKey: string,
    owner: string, provId: number, armyId: number | null, divId: number | null, divIds: number[],
    lead: BrigadeType, cornerCode: string, countLabel: string, stackCount: number,
    brigs: BrigadeSnap[], ax: number, ay: number, x: number, y: number, isExpandedFanItem = false,
  ) => {
    let orgSum = 0, strSum = 0, maxEta = 0, progSum = 0, mCnt = 0;
    let sup: SupplyStatus = 'ok', inCombat = false, enc = false, manual = false, sel = false;
    let groupSlot: number | null = null;
    const ids: number[] = [];
    for (const b of brigs) {
      ids.push(b.id);
      orgSum += b.orgPermille; strSum += b.strengthPermille;
      sup = worstSup(sup, b.supplyStatus);
      if (b.inCombatBattleId !== null) inCombat = true;
      if (b.encircled) enc = true;
      if (b.manualOverride) manual = true;
      if (inp.selectedBrigadeIds.has(b.id)) sel = true;
      if (groupSlot === null) groupSlot = inp.groupSlotByBrigade.get(b.id) ?? null;
      if (b.movingToProvId !== null && b.etaTicks > 0) {
        if (b.etaTicks > maxEta) maxEta = b.etaTicks;
        progSum += b.moveProgressPermille / 1000; mCnt += 1;
      }
    }
    const rel = resolveCounterRelation(owner, inp.playerTag, inp.enemyTags, inp.frontlineTargetTags);
    boxes.push({
      key, tier: 1, badgeKind, ax, ay, x, y, w: COUNTER_W, h: COUNTER_H,
      item: {
        owner, armyId, divisionId: divId, divisionIds: divIds, provinceId: provId,
        brigadeIds: ids, leadType: lead, sx: x, sy: y, w: COUNTER_W, h: COUNTER_H,
        lodTier: 1, isDivisionStack: badgeKind === 'division_stack', stackKey,
      },
      leadType: lead, orgRatio: orgSum / (brigs.length * 1000), strRatio: strSum / (brigs.length * 1000),
      selected: sel, hasManualOverride: manual,
      armyColor: (armyId !== null ? armyColorById.get(armyId) : undefined) ?? '#8A7148',
      relation: rel, inCombat, supplyStatus: sup, starveFlash: inp.flashKeys.has(stackKey),
      encircled: enc, posture: 'hold',
      marchProgressRatio: mCnt > 0 ? progSum / mCnt : 0,
      marchEtaDays: maxEta > 0 ? Math.max(1, Math.ceil(maxEta / 4)) : 0,
      groupSlot, alpha: rel === 'neutral' ? 0.42 : 1,
      countLabel, cornerCode, stackCount, isExpandedFanItem,
    });
  };

  for (const [stackKey, entries] of byProvOwner.entries()) {
    entries.sort((a, b) => (a.id ?? 999999) - (b.id ?? 999999));
    const first = entries[0]!;
    const p = inp.provById.get(first.provId)!;
    const [sx, rawSy] = toScreen(p.cx, p.cy, inp.cam);
    const sy = rawSy - 10;

    if (entries.length === 1) {
      makeCard(`D:${stackKey}:${first.id ?? 's'}`, 'division', stackKey, first.owner, first.provId,
        first.armyId, first.id, first.id !== null ? [first.id] : [], first.lead, first.cornerCode,
        String(first.brigs.length), 1, first.brigs, sx, sy, sx, sy);
    } else if (inp.expandedStackKey === stackKey) {
      // Fan out individual division cards cleanly around the province anchor
      const shown = entries.slice(0, 12);
      const n = shown.length;
      const rx = n <= 3 ? 52 : Math.min(84, 48 + n * 4.2);
      const ry = n <= 3 ? 40 : Math.min(64, 34 + n * 3.2);
      for (let i = 0; i < n; i++) {
        const e = shown[i]!;
        let angle: number;
        if (n === 2) angle = i === 0 ? -Math.PI * 0.78 : -Math.PI * 0.22;
        else if (n === 3) angle = -Math.PI * 0.85 + i * (Math.PI * 0.35);
        else angle = -Math.PI * 0.5 + (i / n) * Math.PI * 2;
        const fx = sx + Math.cos(angle) * rx;
        const fy = sy + Math.sin(angle) * ry;
        makeCard(`DF:${stackKey}:${e.id ?? i}`, 'division', stackKey, e.owner, e.provId,
          e.armyId, e.id, e.id !== null ? [e.id] : [], e.lead, e.cornerCode,
          String(e.brigs.length), 1, e.brigs, sx, sy, fx, fy, true);
      }
    } else {
      const allBrigs: BrigadeSnap[] = [];
      const divIds: number[] = [];
      let lead = first.lead;
      for (const e of entries) {
        if (e.id !== null) divIds.push(e.id);
        if (LEAD_PRIO[e.lead] > LEAD_PRIO[lead]) lead = e.lead;
        allBrigs.push(...e.brigs);
      }
      makeCard(`DS:${stackKey}`, 'division_stack', stackKey, first.owner, first.provId,
        first.armyId, first.id, divIds, lead, `×${entries.length}师`,
        `×${entries.length}师`, entries.length, allBrigs, sx, sy, sx, sy);
    }
  }
  return boxes.sort((a, b) => a.key.localeCompare(b.key));
}

function buildLod2Boxes(inp: LodBuildInput): UnitLayoutBox[] {
  const bounds = computeWorldViewportBounds(inp.cam);
  const hasConflict = inp.enemyTags.size > 0 || inp.frontlineTargetTags.size > 0;
  const armyColorById = new Map<number, string>(inp.armies.map((a) => [a.id, a.color]));
  const divById = new Map<number, DivisionSnap>(inp.divisions.map((d) => [d.id, d]));

  // Group visible brigades by (province, owner, division) so same-division brigades cluster side-by-side
  const visible: BrigadeSnap[] = [];
  const divOrderInProv = new Map<string, number[]>();
  const brigIdxInDiv = new Map<number, number>();
  const divCountInProv = new Map<string, number>();

  for (const b of inp.brigades) {
    const rel = resolveCounterRelation(b.owner, inp.playerTag, inp.enemyTags, inp.frontlineTargetTags);
    if (rel === 'neutral' && hasConflict) continue;
    const p = inp.provById.get(b.provinceId);
    if (!p || !isPointInWorldBounds(p.cx, p.cy, bounds)) continue;
    visible.push(b);
    const pk = `${b.provinceId}:${b.owner}`;
    const did = b.divisionId ?? -b.id;
    let dList = divOrderInProv.get(pk);
    if (!dList) { dList = []; divOrderInProv.set(pk, dList); }
    if (!dList.includes(did)) dList.push(did);
    const dk = `${pk}:${did}`;
    const curIdx = divCountInProv.get(dk) ?? 0;
    brigIdxInDiv.set(b.id, curIdx);
    divCountInProv.set(dk, curIdx + 1);
  }
  for (const list of divOrderInProv.values()) list.sort((a, b) => a - b);

  const boxes: UnitLayoutBox[] = [];
  for (const b of visible) {
    const rel = resolveCounterRelation(b.owner, inp.playerTag, inp.enemyTags, inp.frontlineTargetTags);
    const p = inp.provById.get(b.provinceId)!;
    const [sx, rawSy] = toScreen(p.cx, p.cy, inp.cam);
    const sy = rawSy - 10;
    const pk = `${b.provinceId}:${b.owner}`;
    const did = b.divisionId ?? -b.id;
    const dList = divOrderInProv.get(pk)!;
    const dRow = dList.indexOf(did) - (dList.length - 1) * 0.5;
    const bCol = (brigIdxInDiv.get(b.id) ?? 0) - ((divCountInProv.get(`${pk}:${did}`) ?? 1) - 1) * 0.5;
    const px = sx + bCol * (COUNTER_W + 6);
    const py = sy + dRow * (COUNTER_H + 8);

    const div = b.divisionId !== null ? divById.get(b.divisionId) : undefined;
    const cornerCode = div ? formatDivisionCornerCode(div.nameZh, div.kind, b.template) : '';
    boxes.push({
      key: `B:${b.provinceId}:${b.owner}:D${b.divisionId ?? 0}:B${b.id}`,
      tier: 2, badgeKind: 'brigade', ax: sx, ay: sy, x: px, y: py, w: COUNTER_W, h: COUNTER_H,
      item: {
        owner: b.owner, armyId: b.armyId, divisionId: b.divisionId, provinceId: b.provinceId,
        brigadeIds: [b.id], leadType: b.template, sx: px, sy: py, w: COUNTER_W, h: COUNTER_H, lodTier: 2,
      },
      leadType: b.template, orgRatio: b.orgPermille / 1000, strRatio: b.strengthPermille / 1000,
      selected: inp.selectedBrigadeIds.has(b.id), hasManualOverride: b.manualOverride,
      armyColor: (b.armyId !== null ? armyColorById.get(b.armyId) : undefined) ?? '#8A7148',
      divGroupColor: b.divisionId !== null ? getDivisionGroupColor(b.divisionId) : undefined,
      relation: rel, inCombat: b.inCombatBattleId !== null, supplyStatus: b.supplyStatus,
      starveFlash: inp.flashKeys.has(pk), encircled: b.encircled, posture: 'hold',
      marchProgressRatio: b.movingToProvId !== null ? b.moveProgressPermille / 1000 : 0,
      marchEtaDays: b.movingToProvId !== null && b.etaTicks > 0 ? Math.max(1, Math.ceil(b.etaTicks / 4)) : 0,
      groupSlot: inp.groupSlotByBrigade.get(b.id) ?? null,
      alpha: rel === 'neutral' ? 0.42 : 1,
      countLabel: '1', cornerCode, stackCount: 1,
    });
  }
  return boxes.sort((a, b) => a.key.localeCompare(b.key));
}
