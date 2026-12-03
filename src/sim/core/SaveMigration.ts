/**
 * Versioned Save-State Schema & Legacy Migration (Combat Batch B -> Sandbox Batch S1 v3).
 * - v1 -> v2: merges multi-segment frontlines[] / multi-arrow arrows[] into single frontline/arrow/posture.
 * - v1/v2 -> v3: pairs legacy brigades per army (same template preferred) into divisions with
 *   fillCapPermille = 1000 (never downgrading old saves) and creates 1 ArmyGroup per nation.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { DIVISION_KIND_SPECS, inferDivisionKindFromTemplates } from '../data/divisionKinds';
import { BUILTIN_DIVISION_TEMPLATE_SPECS } from '../data/divisionTemplateRules';
import { getEquipmentGenList } from '../data/equipmentGenerations';
import type {
  ArmyGroupState,
  ArmyState,
  BrigadeState,
  DivisionState,
  DivisionTemplate,
  FrontlineOrder,
  OffensiveArrowOrder,
  OverseasPoolState,
  OverseasRecallOrderState,
  TrainingOrderState,
} from '../systems/armyTypes';
import { mergeLegacyFrontlines } from '../systems/armyOrderSystem';
import { initBrigadeEqGenMilli } from '../systems/equipmentRetrofit';
import { createStockByGen, sumStockByGen } from '../systems/industryGenHelper';
import { MASTERY_MAX_INIT_MICRO, type EquipmentType } from '../systems/industryTypes';

export const SAVE_SCHEMA_VERSION = 5;

export interface LegacyProductionLineSaveRecord {
  type: EquipmentType;
  factories: number;
  masteryMicro: number;
  masteryMaxMicro?: number;
  stockpileFixed: number;
  stockByGen?: number[];
  activeGen?: number;
  lockGen?: number | null;
}

export interface MigratedProductionLineRecord {
  type: EquipmentType;
  factories: number;
  masteryMicro: number;
  masteryMaxMicro: number;
  stockpileFixed: number;
  stockByGen: number[];
  activeGen: number;
  lockGen: number | null;
}

export type ArmyPostureCompat = 'advance' | 'hold';

export interface LegacyArmySaveRecord {
  id: number;
  owner: string;
  nameZh: string;
  color: string;
  commanderId: string | null;
  armyGroupId?: number | null;
  divisionIds?: number[];
  brigadeIds: number[];
  frontline?: FrontlineOrder | null;
  frontlines?: FrontlineOrder[];
  arrow?: OffensiveArrowOrder | null;
  arrows?: OffensiveArrowOrder[];
  motorizedSupply?: boolean;
  posture?: ArmyPostureCompat;
}

export interface LegacySavePayload {
  version: number;
  armies: LegacyArmySaveRecord[];
  brigades: Array<Omit<BrigadeState, 'divisionId'> & { divisionId?: number | null }>;
  divisions?: Array<Omit<DivisionState, 'templateId'> & { templateId?: number | null }>;
  armyGroups?: ArmyGroupState[];
  divisionTemplates?: DivisionTemplate[];
  training?: TrainingOrderState[];
  overseasPools?: OverseasPoolState[];
  overseasRecalls?: OverseasRecallOrderState[];
  generalMobilizedTags?: string[];
  /** Sandbox S4 (v5): optional per-nation production lines (v4 carries stockpileFixed only; v5 carries stockByGen & lockGen). */
  industryLines?: Record<string, LegacyProductionLineSaveRecord[]>;
}

export interface MigratedArmyRecord extends ArmyState {
  posture: ArmyPostureCompat;
}

export interface MigratedSavePayload {
  version: number;
  armies: MigratedArmyRecord[];
  brigades: BrigadeState[];
  divisions: DivisionState[];
  armyGroups: ArmyGroupState[];
  divisionTemplates: DivisionTemplate[];
  training: TrainingOrderState[];
  overseasPools: OverseasPoolState[];
  overseasRecalls: OverseasRecallOrderState[];
  generalMobilizedTags: string[];
  industryLines?: Record<string, MigratedProductionLineRecord[]>;
  migratedFromVersion: number;
}

function pickSingleArrow(rec: LegacyArmySaveRecord): OffensiveArrowOrder | null {
  if (rec.arrow) return { ...rec.arrow, waypointProvIds: [...rec.arrow.waypointProvIds] };
  if (Array.isArray(rec.arrows) && rec.arrows.length > 0) {
    const active = rec.arrows.find((a) => a.active);
    const chosen = active ?? rec.arrows[rec.arrows.length - 1]!;
    return { ...chosen, waypointProvIds: [...chosen.waypointProvIds] };
  }
  return null;
}

function pairBrigadesIntoDivisions(
  list: BrigadeState[],
  owner: string,
  armyId: number | null,
  nextDivId: () => number,
  ordByOwnerKind: Map<string, number>,
): DivisionState[] {
  const remaining = [...list].sort((a, b) => a.id - b.id);
  const out: DivisionState[] = [];
  while (remaining.length > 0) {
    const first = remaining.shift()!;
    let partnerIdx = remaining.findIndex((b) => b.template === first.template);
    if (partnerIdx < 0 && remaining.length > 0) partnerIdx = 0;
    const pair = partnerIdx >= 0 ? [first, remaining.splice(partnerIdx, 1)[0]!] : [first];
    const kind = inferDivisionKindFromTemplates(pair.map((b) => b.template));
    const ok = `${owner}:${kind}`;
    const ord = (ordByOwnerKind.get(ok) ?? 0) + 1;
    ordByOwnerKind.set(ok, ord);
    const divId = nextDivId();
    for (const b of pair) b.divisionId = divId;
    out.push({
      id: divId,
      owner,
      nameZh: `第${ord}${DIVISION_KIND_SPECS[kind].unitSuffixZh}`,
      kind,
      templateId: null,
      brigadeIds: pair.map((b) => b.id),
      armyId,
      fillCapPermille: 1000, // legacy save preserves 100% fill cap
      cadre: 'active',
      sourceId: 'migrated_legacy',
      verified: false,
    });
  }
  return out;
}

export function migrateArmySaveState(raw: LegacySavePayload): MigratedSavePayload {
  const fromVer = Number.isFinite(raw.version) ? raw.version : 1;
  const brigById = new Map<number, BrigadeState>();
  const brigades: BrigadeState[] = raw.brigades.map((b) => {
    const copy: BrigadeState = {
      ...b,
      divisionId: typeof b.divisionId === 'number' ? b.divisionId : null,
      path: [...b.path],
      encircled: Boolean(b.encircled),
      encircledDays: typeof b.encircledDays === 'number' ? Math.max(0, Math.trunc(b.encircledDays)) : 0,
      // v4 -> v5: legacy saves default every brigade eqGenMilli to 0 (gen0); v5 preserves saved eqGenMilli
      eqGenMilli: initBrigadeEqGenMilli(b.template, fromVer >= 5 ? b.eqGenMilli : undefined),
    };
    brigById.set(copy.id, copy);
    return copy;
  });

  const armies: MigratedArmyRecord[] = raw.armies.map((rec) => {
    const prefProvs = new Set<number>();
    for (const bid of rec.brigadeIds) {
      const b = brigById.get(bid);
      if (b) prefProvs.add(b.provinceId);
    }
    const segments: FrontlineOrder[] = [];
    if (rec.frontline) segments.push(rec.frontline);
    if (Array.isArray(rec.frontlines)) {
      for (const seg of rec.frontlines) if (seg) segments.push(seg);
    }
    const singleFrontline =
      segments.length > 0 ? mergeLegacyFrontlines(segments, prefProvs.size > 0 ? prefProvs : undefined) : null;
    const singleArrow = pickSingleArrow(rec);
    const posture: ArmyPostureCompat =
      rec.posture === 'advance' || rec.posture === 'hold'
        ? rec.posture
        : singleArrow?.active ? 'advance' : 'hold';

    return {
      id: rec.id,
      owner: rec.owner,
      nameZh: rec.nameZh,
      color: rec.color,
      commanderId: rec.commanderId ?? null,
      armyGroupId: typeof rec.armyGroupId === 'number' ? rec.armyGroupId : null,
      divisionIds: Array.isArray(rec.divisionIds) ? [...rec.divisionIds] : [],
      brigadeIds: [...rec.brigadeIds],
      frontline: singleFrontline,
      arrow: singleArrow,
      motorizedSupply: Boolean(rec.motorizedSupply),
      posture,
    };
  });

  const hasV3Hierarchy = fromVer >= 3 && Array.isArray(raw.divisions) && Array.isArray(raw.armyGroups);
  let divisions: DivisionState[] = [];
  let armyGroups: ArmyGroupState[] = [];

  if (hasV3Hierarchy) {
    divisions = raw.divisions!.map((d) => ({
      ...d,
      templateId: fromVer >= 4 && typeof d.templateId === 'number' ? d.templateId : null,
      brigadeIds: [...d.brigadeIds],
    }));
    armyGroups = raw.armyGroups!.map((g) => ({ ...g, armyIds: [...g.armyIds] }));
    for (const d of divisions) {
      for (const bid of d.brigadeIds) {
        const b = brigById.get(bid);
        if (b) b.divisionId = d.id;
      }
    }
  } else {
    let divIdSeq = 1;
    const nextDivId = () => divIdSeq++;
    const ordByOwnerKind = new Map<string, number>();
    const assignedBrigIds = new Set<number>();
    const armiesByOwner = new Map<string, MigratedArmyRecord[]>();

    for (const army of armies) {
      const list = armiesByOwner.get(army.owner) ?? [];
      list.push(army);
      armiesByOwner.set(army.owner, list);
      const members: BrigadeState[] = [];
      for (const bid of army.brigadeIds) {
        const b = brigById.get(bid);
        if (b && !assignedBrigIds.has(b.id)) {
          assignedBrigIds.add(b.id);
          members.push(b);
        }
      }
      const created = pairBrigadesIntoDivisions(members, army.owner, army.id, nextDivId, ordByOwnerKind);
      army.divisionIds = created.map((d) => d.id);
      divisions.push(...created);
    }

    // Also pair any standalone unassigned brigades by owner so ALL brigades get a divisionId
    const unassignedByOwner = new Map<string, BrigadeState[]>();
    for (const b of brigades) {
      if (assignedBrigIds.has(b.id)) continue;
      const arr = unassignedByOwner.get(b.owner) ?? [];
      arr.push(b);
      unassignedByOwner.set(b.owner, arr);
    }
    for (const [owner, list] of unassignedByOwner.entries()) {
      divisions.push(...pairBrigadesIntoDivisions(list, owner, null, nextDivId, ordByOwnerKind));
    }

    let agIdSeq = 1;
    for (const [owner, ownArmies] of armiesByOwner.entries()) {
      const agId = agIdSeq++;
      armyGroups.push({ id: agId, owner, nameZh: '第1集团军群司令部', armyIds: ownArmies.map((a) => a.id) });
      for (const a of ownArmies) a.armyGroupId = agId;
    }
  }

  // v3 -> v4 -> v5: preserve in-progress training orders intact and inject builtin templates per owner
  const training: TrainingOrderState[] = Array.isArray(raw.training)
    ? raw.training.map((o) => ({
        ...o,
        divisionId: typeof o.divisionId === 'number' ? o.divisionId : null,
        divisionTemplateId: typeof o.divisionTemplateId === 'number' ? o.divisionTemplateId : null,
        divisionSlots: Array.isArray(o.divisionSlots) ? [...o.divisionSlots] : undefined,
        slotEquipRatioPermille: Array.isArray(o.slotEquipRatioPermille) ? [...o.slotEquipRatioPermille] : undefined,
        equipmentTaken: { ...o.equipmentTaken },
        ...(fromVer >= 5 && o.equipmentTakenByGen
          ? {
              equipmentTakenByGen: Object.fromEntries(
                Object.entries(o.equipmentTakenByGen).map(([k, arr]) => [k, Array.isArray(arr) ? [...arr] : []]),
              ),
            }
          : {}),
        ...(fromVer >= 5 && o.equipmentGenMilli ? { equipmentGenMilli: { ...o.equipmentGenMilli } } : {}),
        ...(fromVer >= 5 && Array.isArray(o.slotEquipGenMilli)
          ? { slotEquipGenMilli: o.slotEquipGenMilli.map((m) => ({ ...m })) }
          : {}),
      }))
    : [];

  const divisionTemplates: DivisionTemplate[] =
    fromVer >= 4 && Array.isArray(raw.divisionTemplates)
      ? raw.divisionTemplates.map((t) => ({
          ...t,
          slots: [...t.slots],
          builtin: Boolean(t.builtin),
          createdTick: typeof t.createdTick === 'number' ? t.createdTick : 0,
        }))
      : [];

  let nextTemplateId = divisionTemplates.reduce((m, t) => Math.max(m, t.id), 0) + 1;
  const ownersSet = new Set<string>();
  for (const a of armies) ownersSet.add(a.owner);
  for (const d of divisions) ownersSet.add(d.owner);
  for (const b of brigades) ownersSet.add(b.owner);
  for (const o of training) ownersSet.add(o.owner);
  for (const t of divisionTemplates) ownersSet.add(t.owner);

  for (const owner of [...ownersSet].sort()) {
    const existingBuiltinKeys = new Set<string>();
    for (const t of divisionTemplates) {
      if (t.owner === owner && t.builtin) existingBuiltinKeys.add(`${t.kind}:${t.nameZh}`);
    }
    for (const spec of BUILTIN_DIVISION_TEMPLATE_SPECS) {
      const k = `${spec.kind}:${spec.nameZh}`;
      if (existingBuiltinKeys.has(k)) continue;
      divisionTemplates.push({
        id: nextTemplateId++,
        owner,
        nameZh: spec.nameZh,
        kind: spec.kind,
        slots: [...spec.slots],
        builtin: true,
        createdTick: 0,
      });
    }
  }

  // v4 -> v5: migrate per-nation production lines (v4 stockpileFixed -> gen0 bucket, lockGen=null, auto-follow)
  let industryLines: Record<string, MigratedProductionLineRecord[]> | undefined;
  if (raw.industryLines && typeof raw.industryLines === 'object') {
    industryLines = {};
    for (const [tag, list] of Object.entries(raw.industryLines)) {
      if (!Array.isArray(list)) continue;
      industryLines[tag] = list.map((rec) => {
        const genCount = getEquipmentGenList(rec.type).length;
        let stockByGen: number[];
        let activeGen = 0;
        let lockGen: number | null = null;
        if (fromVer >= 5 && Array.isArray(rec.stockByGen) && rec.stockByGen.length > 0) {
          stockByGen = new Array<number>(genCount).fill(0);
          for (let g = 0; g < Math.min(genCount, rec.stockByGen.length); g++) {
            stockByGen[g] = Math.max(0, Math.trunc(rec.stockByGen[g] ?? 0));
          }
          activeGen = Math.max(0, Math.min(genCount - 1, Math.trunc(rec.activeGen ?? 0)));
          lockGen = typeof rec.lockGen === 'number'
            ? Math.max(0, Math.min(genCount - 1, Math.trunc(rec.lockGen)))
            : null;
        } else {
          stockByGen = createStockByGen(rec.type, rec.stockpileFixed);
        }
        return {
          type: rec.type,
          factories: Math.max(0, Math.trunc(rec.factories)),
          masteryMicro: Math.max(0, Math.trunc(rec.masteryMicro)),
          masteryMaxMicro: Math.max(300_000, Math.trunc(rec.masteryMaxMicro ?? MASTERY_MAX_INIT_MICRO)),
          stockpileFixed: sumStockByGen(stockByGen),
          stockByGen,
          activeGen,
          lockGen,
        };
      });
    }
  }

  return {
    version: SAVE_SCHEMA_VERSION,
    armies,
    brigades,
    divisions,
    armyGroups,
    divisionTemplates,
    training,
    overseasPools: Array.isArray(raw.overseasPools)
      ? raw.overseasPools.map((p) => ({ ...p, divisions: p.divisions.map((s) => ({ ...s })) }))
      : [],
    overseasRecalls: Array.isArray(raw.overseasRecalls) ? raw.overseasRecalls.map((r) => ({ ...r })) : [],
    generalMobilizedTags: Array.isArray(raw.generalMobilizedTags) ? [...raw.generalMobilizedTags] : [],
    ...(industryLines ? { industryLines } : {}),
    migratedFromVersion: fromVer,
  };
}
