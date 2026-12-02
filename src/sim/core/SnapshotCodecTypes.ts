/**
 * Shared types, layout constants, and dynamic byte-size calculation for SnapshotCodec (Sandbox S2).
 * Pure TypeScript — zero DOM/PIXI/SharedArrayBuffer dependencies.
 */
import type { SimSpeed } from './ClockCalendar';
import type { BrigadeType } from '../data/brigadeTemplates';
import type { RegimeType } from '../data/nations1936Core';
import type { ArmyPosture } from '../systems/armyTypes';
import type { SupplyStatus } from '../systems/supplyTypes';

/** Minimum ping-pong frame size (32 KB, preserves backwards compatibility with Batch 02 tests). */
export const SNAPSHOT_BYTES = 32768;
export const SNAPSHOT_MIN_BYTES = SNAPSHOT_BYTES;
export const SNAPSHOT_PAGE_BYTES = 4096;
export const SNAPSHOT_MAGIC = 0x4d333604; // "M36\x04"
export const SNAPSHOT_VERSION = 4;

export const HEADER_WORDS = 24; // 96 bytes
export const NATION_STRIDE = 16; // 64 bytes per nation
export const BRIGADE_STRIDE = 7; // 28 bytes per brigade
export const DIV_AGG_STRIDE = 6; // 24 bytes per division aggregate
export const ARMY_AGG_STRIDE = 6; // 24 bytes per army aggregate
export const AG_AGG_STRIDE = 6; // 24 bytes per army-group aggregate

export const MAX_SNAPSHOT_NATIONS = 128;
export const MAX_SUPPLY_BYTES = 2048;

export const TEMPLATE_TO_CODE: Readonly<Record<BrigadeType, number>> = {
  INF: 0, MTN: 1, MOT: 2, ARM: 3, ART: 4, GAR: 5,
};
export const CODE_TO_TEMPLATE: readonly BrigadeType[] = ['INF', 'MTN', 'MOT', 'ARM', 'ART', 'GAR'];

export const SUPPLY_TO_CODE: Readonly<Record<SupplyStatus, number>> = {
  ok: 0, low: 1, starving: 2,
};
export const CODE_TO_SUPPLY: readonly SupplyStatus[] = ['ok', 'low', 'starving'];

export interface SimNationSnapshot {
  tag: string;
  apPermille: number;
  apDailyPermille: number;
  cohesionPermille: number;
  readinessPermille: number;
  manpowerK: number;
  civ: number;
  mil: number;
  doc: number;
  steelNet: number;
  oilNet: number;
  rareNet: number;
  brigades: number;
  ships: number;
  airWings: number;
  researchSlots: number;
  regime: RegimeType;
  isMajor: boolean;
}

export interface CompactBrigadeRecord {
  id: number;
  owner: string;
  provinceId: number;
  divisionId: number | null;
  armyId: number | null;
  template: BrigadeType;
  orgPermille: number;
  strengthPermille: number;
  supplyStatus: SupplyStatus;
  manualOverride: boolean;
  retreating: boolean;
  encircled: boolean;
  inCombat: boolean;
  moveProgressPermille: number;
  etaTicks: number;
  movingToProvId: number | null;
  moveTargetProvId: number | null;
}

export interface DivisionAggregateRecord {
  id: number;
  owner: string;
  armyId: number | null;
  provinceId: number;
  leadTemplate: BrigadeType;
  brigadeCount: number;
  avgOrgPermille: number;
  avgStrengthPermille: number;
  supplyStatus: SupplyStatus;
  manualOverride: boolean;
  inCombat: boolean;
  encircled: boolean;
  marchEtaDays: number;
  marchProgressPermille: number;
}

export interface ArmyAggregateRecord {
  id: number;
  owner: string;
  armyGroupId: number | null;
  medoidProvId: number;
  divisionCount: number;
  brigadeCount: number;
  avgOrgPermille: number;
  avgStrengthPermille: number;
  supplyStatus: SupplyStatus;
  posture: ArmyPosture;
  inCombat: boolean;
  encircled: boolean;
  hasManualOverride: boolean;
  colorRgb24: number;
}

export interface ArmyGroupAggregateRecord {
  id: number;
  owner: string;
  medoidProvId: number;
  armyCount: number;
  divisionCount: number;
  brigadeCount: number;
  avgOrgPermille: number;
  avgStrengthPermille: number;
  supplyStatus: SupplyStatus;
  posture: ArmyPosture;
  inCombat: boolean;
  encircled: boolean;
  hasManualOverride: boolean;
  colorRgb24: number;
}

export interface WorldSnapshot {
  tick: number;
  speed: SimSpeed;
  paused: boolean;
  crisisPermille: number;
  playerTag: string;
  rngState: [number, number, number, number];
  stateHash: number;
  seqNo: number;
  nations: SimNationSnapshot[];
  /** Per-province integer supply S_p in [0..100] indexed by provId (Batch 07). */
  supplyByProv?: Uint8Array;
  /** Compact binary brigade records for dynamic scaling (Sandbox S2). */
  brigadeRecords?: CompactBrigadeRecord[];
  /** Worker-side pre-aggregated division summaries (Sandbox S2). */
  divisionAggs?: DivisionAggregateRecord[];
  /** Worker-side pre-aggregated army summaries (Sandbox S2). */
  armyAggs?: ArmyAggregateRecord[];
  /** Worker-side pre-aggregated army-group summaries (Sandbox S2). */
  armyGroupAggs?: ArmyGroupAggregateRecord[];
}

export function align4(bytes: number): number {
  return (bytes + 3) & ~3;
}

/** Calculate exact required ArrayBuffer byte length (min 32 KB, 4 KB aligned) for any snapshot record count. */
export function calcSnapshotBytes(snap: WorldSnapshot): number {
  const nCount = Math.min(snap.nations.length, MAX_SNAPSHOT_NATIONS);
  const supplyLen = snap.supplyByProv ? Math.min(snap.supplyByProv.length, MAX_SUPPLY_BYTES) : 0;
  const bCount = snap.brigadeRecords?.length ?? 0;
  const dCount = snap.divisionAggs?.length ?? 0;
  const aCount = snap.armyAggs?.length ?? 0;
  const agCount = snap.armyGroupAggs?.length ?? 0;

  let bytes = HEADER_WORDS * 4 + nCount * NATION_STRIDE * 4;
  bytes += align4(supplyLen);
  bytes += bCount * BRIGADE_STRIDE * 4;
  bytes += dCount * DIV_AGG_STRIDE * 4;
  bytes += aCount * ARMY_AGG_STRIDE * 4;
  bytes += agCount * AG_AGG_STRIDE * 4;
  if (bytes <= SNAPSHOT_MIN_BYTES) return SNAPSHOT_MIN_BYTES;
  return Math.ceil(bytes / SNAPSHOT_PAGE_BYTES) * SNAPSHOT_PAGE_BYTES;
}
