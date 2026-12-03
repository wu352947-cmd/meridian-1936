/**
 * Worker-side deterministic aggregation for Divisions, Armies, and ArmyGroups (Sandbox Batch S2).
 * Precomputes medoid provinces, lead brigade templates, avg org/strength, supply & posture in O(B).
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import type {
  ArmyAggregateRecord,
  ArmyGroupAggregateRecord,
  CompactBrigadeRecord,
  DivisionAggregateRecord,
} from '../core/SnapshotCodecTypes';
import type { BrigadeType } from '../data/brigadeTemplates';
import { getSimProvince, type SimProvince } from '../data/provinces1936';
import type { ArmyGroupState, ArmyState, BrigadeState, DivisionState } from './armyTypes';
import { getBrigadeEffectiveSpeedTenth } from './equipmentRetrofit';
import { estimateRemainingTicks } from './pathfinding';
import type { SupplyStatus } from './supplyTypes';

const LEAD_PRIO: Readonly<Record<BrigadeType, number>> = {
  ARM: 6, MOT: 5, MTN: 4, INF: 3, ART: 2, GAR: 1,
};

function mergeSupply(a: SupplyStatus, b: SupplyStatus): SupplyStatus {
  if (a === 'starving' || b === 'starving') return 'starving';
  if (a === 'low' || b === 'low') return 'low';
  return 'ok';
}

function parseHexColor24(hex: string): number {
  const v = Number.parseInt(hex.replace('#', ''), 16);
  return Number.isFinite(v) ? (v & 0xffffff) : 0x8a7148;
}

/** Pick deterministic medoid occupied province closest to arithmetic centroid (tie-break smallest ID). */
export function pickMedoidProvinceId(provIds: readonly number[]): number {
  if (provIds.length === 0) return 0;
  let sx = 0, sy = 0, cnt = 0;
  const provs: SimProvince[] = [];
  for (const pid of provIds) {
    const p = getSimProvince(pid);
    if (!p) continue;
    sx += p.cx; sy += p.cy; cnt += 1;
    provs.push(p);
  }
  if (cnt === 0) return provIds[0]!;
  const mx = sx / cnt, my = sy / cnt;
  let best = provs[0]!;
  let bestD = Infinity;
  for (const p of provs) {
    const d = Math.hypot(p.cx - mx, p.cy - my);
    if (d < bestD || (d === bestD && p.id < best.id)) {
      bestD = d;
      best = p;
    }
  }
  return best.id;
}

export interface WorkerAggregateBundle {
  brigadeRecords: CompactBrigadeRecord[];
  divisionAggs: DivisionAggregateRecord[];
  armyAggs: ArmyAggregateRecord[];
  armyGroupAggs: ArmyGroupAggregateRecord[];
}

export function buildWorkerUnitAggregates(
  brigades: readonly BrigadeState[],
  brigadeById: ReadonlyMap<number, BrigadeState>,
  divisions: readonly DivisionState[],
  armies: readonly ArmyState[],
  armyById: ReadonlyMap<number, ArmyState>,
  armyGroups: readonly ArmyGroupState[],
  getSpeedMod: (tag: string, armyId: number | null) => number,
  equipmentGenerationsEnabled = true,
): WorkerAggregateBundle {
  const brigadeRecords: CompactBrigadeRecord[] = new Array(brigades.length);
  for (let i = 0; i < brigades.length; i++) {
    const b = brigades[i]!;
    const movingTo = b.path.length > 0 ? b.path[0]! : null;
    const moveProg = movingTo !== null && b.moveEdgeCostFixed > 0
      ? Math.min(1000, Math.floor((b.moveProgressFixed * 1000) / b.moveEdgeCostFixed))
      : 0;
    const etaTicks = movingTo !== null
      ? estimateRemainingTicks(
          b.provinceId, b.path, b.moveProgressFixed, b.moveEdgeCostFixed,
          getBrigadeEffectiveSpeedTenth(b, equipmentGenerationsEnabled), getSpeedMod(b.owner, b.armyId),
        )
      : 0;
    brigadeRecords[i] = {
      id: b.id, owner: b.owner, provinceId: b.provinceId, divisionId: b.divisionId, armyId: b.armyId,
      template: b.template, orgPermille: b.orgPermille, strengthPermille: b.strengthPermille,
      supplyStatus: b.supplyStatus, manualOverride: b.manualOverride, retreating: b.retreating,
      encircled: b.encircled, inCombat: b.inCombatBattleId !== null,
      moveProgressPermille: moveProg, etaTicks, movingToProvId: movingTo, moveTargetProvId: b.moveTargetProvId,
    };
  }

  const divisionAggs: DivisionAggregateRecord[] = [];
  for (const d of divisions) {
    let lead: BrigadeType = 'INF';
    let leadPrio = -1;
    let orgSum = 0, strSum = 0, cnt = 0, provId = 0;
    let sup: SupplyStatus = 'ok', manual = false, inCombat = false, enc = false;
    let maxEta = 0, marchProgSum = 0, marchCnt = 0;
    for (const bid of d.brigadeIds) {
      const b = brigadeById.get(bid);
      if (!b) continue;
      if (cnt === 0) provId = b.provinceId;
      const pr = LEAD_PRIO[b.template];
      if (pr > leadPrio) { leadPrio = pr; lead = b.template; }
      orgSum += b.orgPermille; strSum += b.strengthPermille; cnt += 1;
      sup = mergeSupply(sup, b.supplyStatus);
      if (b.manualOverride) manual = true;
      if (b.inCombatBattleId !== null) inCombat = true;
      if (b.encircled) enc = true;
      if (b.path.length > 0 && b.moveEdgeCostFixed > 0) {
        const eta = estimateRemainingTicks(
          b.provinceId, b.path, b.moveProgressFixed, b.moveEdgeCostFixed,
          getBrigadeEffectiveSpeedTenth(b, equipmentGenerationsEnabled), getSpeedMod(b.owner, b.armyId),
        );
        if (eta > maxEta) maxEta = eta;
        marchProgSum += Math.min(1000, Math.floor((b.moveProgressFixed * 1000) / b.moveEdgeCostFixed));
        marchCnt += 1;
      }
    }
    if (cnt === 0) continue;
    divisionAggs.push({
      id: d.id, owner: d.owner, armyId: d.armyId, provinceId: provId, leadTemplate: lead,
      brigadeCount: cnt, avgOrgPermille: Math.floor(orgSum / cnt), avgStrengthPermille: Math.floor(strSum / cnt),
      supplyStatus: sup, manualOverride: manual, inCombat, encircled: enc,
      marchEtaDays: maxEta > 0 ? Math.max(1, Math.ceil(maxEta / 4)) : 0,
      marchProgressPermille: marchCnt > 0 ? Math.floor(marchProgSum / marchCnt) : 0,
    });
  }

  const armyAggs: ArmyAggregateRecord[] = [];
  for (const a of armies) {
    const provs: number[] = [];
    let orgSum = 0, strSum = 0, cnt = 0;
    let sup: SupplyStatus = 'ok', inCombat = false, enc = false, manual = false;
    for (const bid of a.brigadeIds) {
      const b = brigadeById.get(bid);
      if (!b) continue;
      provs.push(b.provinceId);
      orgSum += b.orgPermille; strSum += b.strengthPermille; cnt += 1;
      sup = mergeSupply(sup, b.supplyStatus);
      if (b.inCombatBattleId !== null) inCombat = true;
      if (b.encircled) enc = true;
      if (b.manualOverride) manual = true;
    }
    if (cnt === 0) continue;
    armyAggs.push({
      id: a.id, owner: a.owner, armyGroupId: a.armyGroupId, medoidProvId: pickMedoidProvinceId(provs),
      divisionCount: a.divisionIds.length, brigadeCount: cnt,
      avgOrgPermille: Math.floor(orgSum / cnt), avgStrengthPermille: Math.floor(strSum / cnt),
      supplyStatus: sup, posture: a.posture, inCombat, encircled: enc,
      hasManualOverride: manual, colorRgb24: parseHexColor24(a.color),
    });
  }

  const armyGroupAggs: ArmyGroupAggregateRecord[] = [];
  for (const ag of armyGroups) {
    const provs: number[] = [];
    let divCnt = 0, brigCnt = 0, orgSum = 0, strSum = 0, armyCnt = 0;
    let sup: SupplyStatus = 'ok', inCombat = false, enc = false, manual = false;
    let posture: 'advance' | 'hold' = 'hold';
    let colorRgb24 = 0x8a7148;
    for (const aid of ag.armyIds) {
      const a = armyById.get(aid);
      if (!a) continue;
      if (armyCnt === 0) colorRgb24 = parseHexColor24(a.color);
      armyCnt += 1; divCnt += a.divisionIds.length;
      if (a.posture === 'advance') posture = 'advance';
      for (const bid of a.brigadeIds) {
        const b = brigadeById.get(bid);
        if (!b) continue;
        provs.push(b.provinceId);
        orgSum += b.orgPermille; strSum += b.strengthPermille; brigCnt += 1;
        sup = mergeSupply(sup, b.supplyStatus);
        if (b.inCombatBattleId !== null) inCombat = true;
        if (b.encircled) enc = true;
        if (b.manualOverride) manual = true;
      }
    }
    if (brigCnt === 0) continue;
    armyGroupAggs.push({
      id: ag.id, owner: ag.owner, medoidProvId: pickMedoidProvinceId(provs),
      armyCount: armyCnt, divisionCount: divCnt, brigadeCount: brigCnt,
      avgOrgPermille: Math.floor(orgSum / brigCnt), avgStrengthPermille: Math.floor(strSum / brigCnt),
      supplyStatus: sup, posture, inCombat, encircled: enc, hasManualOverride: manual, colorRgb24,
    });
  }
  return { brigadeRecords, divisionAggs, armyAggs, armyGroupAggs };
}
