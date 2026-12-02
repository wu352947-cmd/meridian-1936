/**
 * Versioned Save-State Schema & Legacy Migration (Combat Batch B).
 * Migrates v1 saves containing multi-segment `frontlines[]` / multi-arrow `arrows[]`
 * per army into v2 single-frontline, single-arrow, advance/hold-posture format.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import type { ArmyState, BrigadeState, FrontlineOrder, OffensiveArrowOrder } from '../systems/armyTypes';
import { mergeLegacyFrontlines } from '../systems/armyOrderSystem';

export const SAVE_SCHEMA_VERSION = 2;

export type ArmyPostureCompat = 'advance' | 'hold';

export interface LegacyArmySaveRecord {
  id: number;
  owner: string;
  nameZh: string;
  color: string;
  commanderId: string | null;
  brigadeIds: number[];
  frontline?: FrontlineOrder | null;
  /** Legacy v1 multi-segment sub-frontlines belonging to a single army. */
  frontlines?: FrontlineOrder[];
  arrow?: OffensiveArrowOrder | null;
  /** Legacy v1 multi-arrow array. */
  arrows?: OffensiveArrowOrder[];
  motorizedSupply?: boolean;
  posture?: ArmyPostureCompat;
}

export interface LegacySavePayload {
  version: number;
  armies: LegacyArmySaveRecord[];
  brigades: BrigadeState[];
}

export interface MigratedArmyRecord extends ArmyState {
  posture: ArmyPostureCompat;
}

export interface MigratedSavePayload {
  version: number;
  armies: MigratedArmyRecord[];
  brigades: BrigadeState[];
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

/**
 * Migrate any legacy (v1) or current (v2) army save state to SAVE_SCHEMA_VERSION.
 * Merges legacy multi-segment frontlines of each army into a single continuous frontline.
 */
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
      for (const seg of rec.frontlines) {
        if (seg) segments.push(seg);
      }
    }

    const singleFrontline =
      segments.length > 0 ? mergeLegacyFrontlines(segments, prefProvs.size > 0 ? prefProvs : undefined) : null;
    const singleArrow = pickSingleArrow(rec);
    const posture: ArmyPostureCompat =
      rec.posture === 'advance' || rec.posture === 'hold'
        ? rec.posture
        : singleArrow?.active
          ? 'advance'
          : 'hold';

    return {
      id: rec.id,
      owner: rec.owner,
      nameZh: rec.nameZh,
      color: rec.color,
      commanderId: rec.commanderId ?? null,
      armyGroupId: null,
      divisionIds: [],
      brigadeIds: [...rec.brigadeIds],
      frontline: singleFrontline,
      arrow: singleArrow,
      motorizedSupply: Boolean(rec.motorizedSupply),
      posture,
    };
  });

  return {
    version: SAVE_SCHEMA_VERSION,
    armies,
    brigades,
    migratedFromVersion: fromVer,
  };
}
