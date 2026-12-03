/**
 * Sandbox Batch S1: Pure helpers for Division / ArmyGroup / Overseas snapshots,
 * derived army brigade caches, and deterministic FNV-1a hashing. Zero DOM/PIXI.
 */
import { DIVISION_KIND_SPECS, WARTIME_FILL_CAP_PERMILLE } from '../data/divisionKinds';
import { DIVISION_TEMPLATE_RULES, getDivisionMaxSlots } from '../data/divisionTemplateRules';
import { getSimProvince } from '../data/provinces1936';
import type {
  ArmyGroupSnap,
  ArmyGroupState,
  ArmyState,
  BrigadeState,
  DivisionSnap,
  DivisionState,
  DivisionTemplate,
  OverseasPoolSnap,
  OverseasPoolState,
  OverseasRecallOrderSnap,
  OverseasRecallOrderState,
} from './armyTypes';

export function getEffectiveDivisionFillCap(div: DivisionState, mobilized: boolean): number {
  return mobilized ? WARTIME_FILL_CAP_PERMILLE : div.fillCapPermille;
}

export function getBrigadeDisplayLabelZh(_b: BrigadeState, div: DivisionState | undefined): string | undefined {
  if (!div) return undefined;
  return DIVISION_KIND_SPECS[div.kind].isCavalryDisplay ? '骑兵' : undefined;
}

/**
 * Rebuild `army.brigadeIds` deterministically from `army.divisionIds` plus any
 * standalone brigades (`divisionId === null`) assigned directly to this army.
 */
export function syncArmyBrigadeIds(
  army: ArmyState,
  divisionById: ReadonlyMap<number, DivisionState>,
  brigades: readonly BrigadeState[],
): void {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const did of army.divisionIds) {
    const div = divisionById.get(did);
    if (!div) continue;
    for (const bid of div.brigadeIds) {
      if (!seen.has(bid)) {
        seen.add(bid);
        out.push(bid);
      }
    }
  }
  for (const b of brigades) {
    if (b.armyId === army.id && !seen.has(b.id)) {
      seen.add(b.id);
      out.push(b.id);
    }
  }
  army.brigadeIds = out;
}

export function toDivisionSnap(
  d: DivisionState,
  brigadeById: ReadonlyMap<number, BrigadeState>,
  mobilized: boolean,
  getTemplate?: (id: number) => DivisionTemplate | undefined,
  reorgPendingBrigades = 0,
): DivisionSnap {
  let strSum = 0;
  let orgSum = 0;
  let cnt = 0;
  let provId: number | null = null;
  let anyManual = false;
  for (const bid of d.brigadeIds) {
    const b = brigadeById.get(bid);
    if (!b) continue;
    if (provId === null) provId = b.provinceId;
    strSum += b.strengthPermille;
    orgSum += b.orgPermille;
    if (b.manualOverride) anyManual = true;
    cnt += 1;
  }
  const tmpl = d.templateId !== null && getTemplate ? getTemplate(d.templateId) : undefined;
  return {
    id: d.id,
    owner: d.owner,
    nameZh: d.nameZh,
    kind: d.kind,
    templateId: d.templateId ?? null,
    templateNameZh: tmpl?.nameZh ?? null,
    maxSlots: getDivisionMaxSlots(d.kind, d.templateId, tmpl?.slots.length),
    reorgPendingBrigades,
    orgCapPermille: reorgPendingBrigades > 0 ? DIVISION_TEMPLATE_RULES.REORG_ORG_CAP_PERMILLE : 1000,
    brigadeIds: d.brigadeIds.slice(),
    armyId: d.armyId,
    fillCapPermille: d.fillCapPermille,
    effectiveFillCapPermille: getEffectiveDivisionFillCap(d, mobilized),
    cadre: d.cadre,
    sourceId: d.sourceId,
    verified: d.verified,
    provinceId: provId,
    avgStrengthPermille: cnt > 0 ? Math.floor(strSum / cnt) : 0,
    avgOrgPermille: cnt > 0 ? Math.floor(orgSum / cnt) : 0,
    manualOverride: anyManual,
  };
}

export function toArmyGroupSnap(ag: ArmyGroupState): ArmyGroupSnap {
  return {
    id: ag.id,
    owner: ag.owner,
    nameZh: ag.nameZh,
    armyIds: ag.armyIds.slice(),
  };
}

export function calcOverseasMaxRecallable(pool: OverseasPoolState): number {
  return Math.floor((pool.initialTotalDivisions * pool.recallMaxPermille) / 1000);
}

export function toOverseasPoolSnap(pool: OverseasPoolState): OverseasPoolSnap {
  const maxRecallable = calcOverseasMaxRecallable(pool);
  return {
    owner: pool.owner,
    regionZh: pool.regionZh,
    divisions: pool.divisions.map((s) => ({ kind: s.kind, count: s.count })),
    initialTotalDivisions: pool.initialTotalDivisions,
    recalledCount: pool.recalledCount,
    maxRecallable,
    remainingRecallable: Math.max(0, maxRecallable - pool.recalledCount),
    manpower: pool.manpower,
    recallDays: pool.recallDays,
    recallMaxPermille: pool.recallMaxPermille,
    sourceId: pool.sourceId,
    verified: pool.verified,
  };
}

export function toOverseasRecallSnap(ord: OverseasRecallOrderState): OverseasRecallOrderSnap {
  return {
    id: ord.id,
    owner: ord.owner,
    regionZh: ord.regionZh,
    kind: ord.kind,
    remainingDays: ord.remainingDays,
    totalDays: ord.totalDays,
    deployProvId: ord.deployProvId,
    deployProvNameZh: getSimProvince(ord.deployProvId)?.nameZh ?? `#${ord.deployProvId}`,
  };
}

export function mixDivisionHierarchyHash(
  mix: (v: number) => void,
  divisions: readonly DivisionState[],
  armyGroups: readonly ArmyGroupState[],
  overseasPools: readonly OverseasPoolState[],
  overseasRecalls: readonly OverseasRecallOrderState[],
  generalMobilizedTags: ReadonlySet<string>,
): void {
  mix(divisions.length);
  for (const d of divisions) {
    mix(d.id + ((d.armyId ?? 0) << 12) + (d.brigadeIds.length << 22));
    mix(d.fillCapPermille + (d.verified ? 1 << 12 : 0) + (d.kind.charCodeAt(0) << 14));
  }
  mix(armyGroups.length);
  for (const ag of armyGroups) {
    mix(ag.id + (ag.armyIds.length << 12));
  }
  mix(overseasPools.length);
  for (const p of overseasPools) {
    mix((p.manpower | 0) ^ (p.recalledCount << 20) ^ (p.recallDays << 12));
    for (const s of p.divisions) mix((s.count << 8) ^ s.kind.charCodeAt(0));
  }
  mix(overseasRecalls.length);
  for (const r of overseasRecalls) {
    mix(r.id + (r.remainingDays << 10) + (r.deployProvId << 18));
  }
  mix(generalMobilizedTags.size);
  for (const tag of [...generalMobilizedTags].sort()) {
    mix(tag.charCodeAt(0) + (tag.charCodeAt(1) << 8) + (tag.charCodeAt(2) << 16));
  }
}
