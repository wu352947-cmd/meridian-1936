/**
 * Shared pure-TS types for Batch 05 Land Brigades, Training Queue, Armies,
 * Frontlines, Offensive Arrows, and Manual Override orders. Zero DOM/PIXI.
 */
import type { BrigadeType } from '../data/brigadeTemplates';
import type { DivisionCadre, DivisionKind } from '../data/divisionKinds';
import type { EquipmentType } from './industryTypes';
import type { SupplyStatus } from './supplyTypes';

export interface DivisionTemplate {
  id: number;
  owner: string;
  nameZh: string;
  kind: DivisionKind;
  slots: BrigadeType[];
  builtin: boolean;
  createdTick: number;
}

export interface DivisionState {
  id: number;
  owner: string;
  nameZh: string;
  kind: DivisionKind;
  templateId: number | null;
  brigadeIds: number[];
  armyId: number | null;
  fillCapPermille: number;
  cadre: DivisionCadre;
  sourceId: string;
  verified: boolean;
}

export interface ArmyGroupState {
  id: number;
  owner: string;
  nameZh: string;
  armyIds: number[];
}

export interface OverseasDivisionStock {
  kind: DivisionKind;
  count: number;
}

export interface OverseasPoolState {
  owner: string;
  regionZh: string;
  divisions: OverseasDivisionStock[];
  initialTotalDivisions: number;
  recalledCount: number;
  manpower: number;
  recallDays: number;
  recallMaxPermille: number;
  sourceId: string;
  verified: boolean;
}

export interface OverseasRecallOrderState {
  id: number;
  owner: string;
  regionZh: string;
  kind: DivisionKind;
  remainingDays: number;
  totalDays: number;
  deployProvId: number;
}

export interface BrigadeState {
  id: number;
  owner: string;
  template: BrigadeType;
  nameZh: string;
  provinceId: number;
  divisionId: number | null;
  armyId: number | null;
  /** 0..1000 permille of template maxOrg */
  orgPermille: number;
  /** 0..1000 permille of full strength (manpower & equipment) */
  strengthPermille: number;
  /** Remaining province IDs along active land A* march path (next step is path[0]). */
  path: number[];
  /** Progress along current edge in tick-permille (0..edgeCostFixed). */
  moveProgressFixed: number;
  /** Total tick-permille required for current step provinceId -> path[0]. */
  moveEdgeCostFixed: number;
  /** Final intended destination province (null if stationary). */
  moveTargetProvId: number | null;
  /** True when player explicitly commanded this brigade; army AI must not override until arrival. */
  manualOverride: boolean;
  /** Stationary entrenchment bonus in permille (0..330). */
  entrenchPermille: number;
  /** Stationary frontline offensive planning bonus in permille (0..240). */
  planPermille: number;
  /** Active battle ID if currently engaged in province combat. */
  inCombatBattleId: number | null;
  /** True while executing forced retreat after defeat. */
  retreating: boolean;
  /** Consecutive 6-hour ticks spent in a province with S_p = 0 (starvation starts at >=8). */
  zeroSupplyTicks: number;
  /** Live supply state refreshed each tick ('ok' | 'low' | 'starving'). */
  supplyStatus: SupplyStatus;
  /** Last evaluated province supply level S_p (0..100). */
  supplyValue: number;
  /** True when inside a disconnected encircled pocket (halting natural org recovery). */
  encircled: boolean;
  /** Consecutive integer days spent encircled (0 when connected; surrenders at ENCIRCLED_SURRENDER_DAYS). */
  encircledDays: number;
  /** Sandbox S4: weighted average equipment generation in milli (genIndex * 1000) per required EquipmentType. */
  eqGenMilli?: Partial<Record<EquipmentType, number>>;
}

export interface TrainingOrderState {
  id: number;
  owner: string;
  template: BrigadeType;
  deployProvId: number;
  armyId: number | null;
  divisionId?: number | null;
  /** True when this brigade order is filling a missing slot of an existing reorganizing division. */
  isReorg?: boolean;
  /** Preserves division manualOverride state if all existing brigades were swapped out during reorg. */
  preserveManualOverride?: boolean;
  /** Sandbox S3: when set, this order trains an entire division from the given template. */
  divisionTemplateId?: number | null;
  divisionTemplateNameZh?: string;
  divisionKind?: DivisionKind;
  divisionSlots?: BrigadeType[];
  slotEquipRatioPermille?: number[];
  /** Progress accumulated in day-permille (1 day = 1000). */
  progressDaysFixed: number;
  /** Required total days in day-permille (baseTrainDays * (1000 + training_time_mod)). */
  targetDaysFixed: number;
  manpowerAllocated: number;
  equipmentTaken: Partial<Record<EquipmentType, number>>;
  /** Sandbox S4: exact units drawn per generation index for accurate refund on cancel. */
  equipmentTakenByGen?: Partial<Record<EquipmentType, number[]>>;
  /** Sandbox S4: weighted equipment generation mean (milli) for single-brigade training orders. */
  equipmentGenMilli?: Partial<Record<EquipmentType, number>>;
  /** Sandbox S4: per-slot equipment generation means (milli) for whole-division training orders. */
  slotEquipGenMilli?: Array<Partial<Record<EquipmentType, number>>>;
  /** Minimum coverage ratio across required equipment types (0..1000 permille). */
  equipmentRatioPermille: number;
  shortageType: EquipmentType | null;
}

export interface FrontlineBorderPair {
  friendlyProvId: number;
  enemyProvId: number;
}

export interface FrontlineOrder {
  targetTag: string;
  /** Ordered contiguous groups of friendly border province IDs along the frontier. */
  friendlyProvIds: number[];
  /** Adjacent friendly-enemy province pairs defining the topological border arcs. */
  borderPairs: FrontlineBorderPair[];
}

export interface OffensiveArrowOrder {
  id: number;
  armyId: number;
  targetTag: string;
  startProvId: number;
  targetProvId: number;
  /** Ordered province sequence from start to target (for map rendering & planning). */
  waypointProvIds: number[];
  /** Optional custom world-space midpoint for curved Bezier pincer shaping. */
  bendOffsetX?: number;
  bendOffsetY?: number;
  active: boolean;
}

export type ArmyPosture = 'advance' | 'hold';

export interface ArmyState {
  id: number;
  owner: string;
  nameZh: string;
  color: string;
  commanderId: string | null;
  armyGroupId: number | null;
  divisionIds: number[];
  /** Derived brigade cache (from divisionIds + any standalone brigades) for Combat A/B compatibility. */
  brigadeIds: number[];
  frontline: FrontlineOrder | null;
  arrow: OffensiveArrowOrder | null;
  /** Army combat posture (Combat Batch B): 'advance' executes arrow attacks; 'hold' defends & digs in. */
  posture: ArmyPosture;
  /** Whether motorized supply trucks (-3 supply impedance) are enabled for this army. */
  motorizedSupply: boolean;
  /** Worker-side pre-aggregated display fields (Sandbox S2). */
  medoidProvId?: number;
  avgOrgPermille?: number;
  avgStrengthPermille?: number;
  supplyStatus?: SupplyStatus;
}

export interface TrainingOrderSnap {
  id: number;
  template: BrigadeType;
  deployProvId: number;
  deployProvNameZh: string;
  armyId: number | null;
  divisionId?: number | null;
  divisionNameZh?: string | null;
  isReorg?: boolean;
  divisionTemplateId?: number | null;
  divisionTemplateNameZh?: string | null;
  divisionKind?: DivisionKind | null;
  divisionSlots?: BrigadeType[];
  progressPermille: number;
  remainingDays: number;
  totalDays: number;
  manpowerAllocated: number;
  equipmentRatioPermille: number;
  shortageType: EquipmentType | null;
}

export interface BrigadeSnap {
  id: number;
  owner: string;
  template: BrigadeType;
  nameZh: string;
  provinceId: number;
  divisionId: number | null;
  armyId: number | null;
  orgPermille: number;
  strengthPermille: number;
  movingToProvId: number | null;
  moveTargetProvId: number | null;
  moveProgressPermille: number;
  etaTicks: number;
  manualOverride: boolean;
  entrenchPermille: number;
  planPermille: number;
  inCombatBattleId: number | null;
  retreating: boolean;
  zeroSupplyTicks: number;
  supplyStatus: SupplyStatus;
  supplyValue: number;
  encircled: boolean;
  encircledDays: number;
  /** Optional display label (e.g. '骑兵' for CAV_DIV/CAV_BDE INF brigades in S1). */
  displayLabelZh?: string;
  /** Sandbox S4: weighted average equipment generation in milli (genIndex * 1000) per required EquipmentType. */
  eqGenMilli?: Partial<Record<EquipmentType, number>>;
}

export interface DivisionSnap {
  id: number;
  owner: string;
  nameZh: string;
  kind: DivisionKind;
  templateId: number | null;
  templateNameZh: string | null;
  maxSlots: number;
  /** Number of missing brigades currently in training queue for reorganization (0 when not reorganizing). */
  reorgPendingBrigades?: number;
  /** Current org cap in permille (750 during reorganization, 1000 normally). */
  orgCapPermille?: number;
  brigadeIds: number[];
  armyId: number | null;
  fillCapPermille: number;
  effectiveFillCapPermille: number;
  cadre: DivisionCadre;
  sourceId: string;
  verified: boolean;
  provinceId: number | null;
  avgStrengthPermille: number;
  avgOrgPermille: number;
  manualOverride: boolean;
  /** Worker-side pre-aggregated display fields (Sandbox S2). */
  leadTemplate?: BrigadeType;
  supplyStatus?: SupplyStatus;
  inCombat?: boolean;
  encircled?: boolean;
  marchEtaDays?: number;
  marchProgressPermille?: number;
}

export interface ArmyGroupSnap {
  id: number;
  owner: string;
  nameZh: string;
  armyIds: number[];
  /** Worker-side pre-aggregated display fields (Sandbox S2). */
  medoidProvId?: number;
  divisionCount?: number;
  brigadeCount?: number;
  avgOrgPermille?: number;
  avgStrengthPermille?: number;
  supplyStatus?: SupplyStatus;
  posture?: ArmyPosture;
  color?: string;
}

export interface OverseasPoolSnap {
  owner: string;
  regionZh: string;
  divisions: OverseasDivisionStock[];
  initialTotalDivisions: number;
  recalledCount: number;
  maxRecallable: number;
  remainingRecallable: number;
  manpower: number;
  recallDays: number;
  recallMaxPermille: number;
  sourceId: string;
  verified: boolean;
}

export interface OverseasRecallOrderSnap {
  id: number;
  owner: string;
  regionZh: string;
  kind: DivisionKind;
  remainingDays: number;
  totalDays: number;
  deployProvId: number;
  deployProvNameZh: string;
}

export interface ArmySnap {
  id: number;
  owner: string;
  nameZh: string;
  color: string;
  commanderId: string | null;
  armyGroupId: number | null;
  divisionIds: number[];
  brigadeIds: number[];
  frontline: FrontlineOrder | null;
  arrow: OffensiveArrowOrder | null;
  posture: ArmyPosture;
  /** Whether motorized supply trucks (-3 supply impedance) are enabled for this army. */
  motorizedSupply: boolean;
  /** Worker-side pre-aggregated display fields (Sandbox S2). */
  medoidProvId?: number;
  avgOrgPermille?: number;
  avgStrengthPermille?: number;
  supplyStatus?: SupplyStatus;
}

export interface ArmySystemSnapshot {
  playerTag: string;
  trainingTimeModPermille: number;
  /** Read-only player army speed modifier (permille) for main-thread path ETA preview consistency. */
  playerArmySpeedModPermille: number;
  /** All deployed brigades across Europe (rendered on map). */
  brigades: BrigadeSnap[];
  /** All deployed division-level units across Europe (Sandbox Batch S1). */
  divisions: DivisionSnap[];
  /** Player's builtin + custom division templates (Sandbox Batch S3). */
  divisionTemplates: DivisionTemplate[];
  /** All armies (rendered for LOD 0 badges & frontlines/arrows). */
  armies: ArmySnap[];
  /** All army groups (Sandbox Batch S1). */
  armyGroups: ArmyGroupSnap[];
  /** Player's active training queue. */
  trainingQueue: TrainingOrderSnap[];
  /** Player's overseas / Far East accounts & active recall countdowns. */
  overseasPools: OverseasPoolSnap[];
  overseasRecalls: OverseasRecallOrderSnap[];
  /** True when player is at war or has activated general mobilization (fill cap = 1000). */
  generalMobilizationActive: boolean;
  /** True when GER Rhineland DMZ still restricts peacetime entry. */
  rhinelandDemilitarized: boolean;
  /** Player's land-border neighbor tags for quick frontline binding. */
  neighborTags: string[];
  /** Player's deployed manpower & in-training manpower. */
  deployedManpower: number;
  inTrainingManpower: number;
}
