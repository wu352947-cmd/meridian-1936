/**
 * Shared pure-TS types for Batch 06 6-hour Land Combat, Battles, Breakdowns,
 * Occupation, Encircled Pockets, and Wipeout Reports. Zero DOM/PIXI.
 */
import type { BrigadeSlotRole, BrigadeType, LandTerrainType } from '../data/brigadeTemplates';
import type { RiverCrossingKind } from '../data/combatDefines';
import type { EquipmentType } from './industryTypes';

export interface CombatMultiplierFactor {
  key: string;
  labelZh: string;
  /** Permille multiplier (1000 = x1.00, 1100 = x1.10, 700 = x0.70). */
  multPermille: number;
  enabled: boolean;
  noteZh?: string;
}

export interface CombatUnitBreakdown {
  brigadeId: number;
  nameZh: string;
  template: BrigadeType;
  role: BrigadeSlotRole;
  isAttacking: boolean;
  baseAtkFixed: number;
  effAtkFixed: number;
  baseGuardFixed: number;
  effGuardFixed: number;
  armor: number;
  enemyMaxPiercing: number;
  armorAdvantage: boolean;
  exposedArtPenalty: boolean;
  factors: CombatMultiplierFactor[];
}

export interface BattleSlotUnitSnap {
  brigadeId: number;
  owner: string;
  nameZh: string;
  template: BrigadeType;
  role: BrigadeSlotRole;
  orgPermille: number;
  strengthPermille: number;
  entrenchPermille: number;
  planPermille: number;
  fromProvId: number;
  breakdown: CombatUnitBreakdown;
}

export interface ProvinceBattleSnap {
  id: number;
  provinceId: number;
  provinceNameZh: string;
  terrain: LandTerrainType;
  river: RiverCrossingKind;
  fortLevel: number;
  attackerTag: string;
  defenderTag: string;
  startTick: number;
  durationTicks: number;
  attackDirections: number;
  /** Read-only sorted list of distinct adjacent origin province IDs attacking this battle. */
  attackerOriginProvIds?: number[];
  maxFrontline: number;
  maxSupport: number;
  /** -100 (defender dominant) .. +100 (attacker dominant). */
  advantageScore: number;
  attackerFront: BattleSlotUnitSnap[];
  attackerSupport: BattleSlotUnitSnap[];
  attackerReserves: BattleSlotUnitSnap[];
  defenderFront: BattleSlotUnitSnap[];
  defenderSupport: BattleSlotUnitSnap[];
  defenderReserves: BattleSlotUnitSnap[];
  defenderEntrenchAvgPermille: number;
  attackerPlanAvgPermille: number;
  isNight?: boolean;
  seasonNoteZh?: string;
}

export interface EncircledPocketSnap {
  id: number;
  owner: string;
  /** Primary besieging enemy tag (most adjacent enemy provinces bordering this pocket). */
  surroundingTag: string;
  provinceIds: number[];
  brigadeIds: number[];
  /** Number of trapped brigades inside this pocket. */
  brigadeCount: number;
  /** Maximum consecutive encircled days among trapped brigades. */
  maxEncircledDays: number;
  /** Remaining days until forced surrender/wipeout (ENCIRCLED_SURRENDER_DAYS - maxEncircledDays). */
  remainingDays: number;
  cx: number;
  cy: number;
}

export interface WipeoutEvent {
  id: number;
  tick: number;
  provinceId: number;
  provinceNameZh: string;
  victimTag: string;
  victorTag: string;
  brigadeCount: number;
  manpowerLost: number;
  equipmentCaptured: Partial<Record<EquipmentType, number>>;
}

export interface OccupiedProvinceSnap {
  provId: number;
  coreOwner: string;
  controller: string;
}

export interface BattleSummaryFactor {
  key: string;
  labelZh: string;
  /** Signed permille deviation from 1000 (+250 = +25%, -200 = -20%). */
  deltaPermille: number;
  favorable: boolean;
}

export interface BattleResultSummary {
  id: number;
  tick: number;
  provinceId: number;
  provinceNameZh: string;
  attackerTag: string;
  defenderTag: string;
  victorTag: string;
  attackerWon: boolean;
  isWipeout: boolean;
  wipeoutBrigades: number;
  attackDirections: number;
  attackerManpowerLost: number;
  defenderManpowerLost: number;
  attackerOrgEndAvgPct: number;
  defenderOrgEndAvgPct: number;
  topFactors: BattleSummaryFactor[];
  wipeoutReasonsZh: string[];
  /** Captured equipment (15% of template) when this summary represents an encirclement wipeout. */
  equipmentCaptured?: Partial<Record<EquipmentType, number>>;
  /** Days encircled prior to surrender/wipeout (0 if instant combat wipeout). */
  encircledDays?: number;
  finalBattleSnap: ProvinceBattleSnap | null;
}

export interface EncirclementWarningSnap {
  id: number;
  victimTag: string;
  attackerTag: string;
  gapProvId: number;
  gapProvNameZh: string;
  threatenedProvIds: number[];
  threatenedBrigadeIds: number[];
  brigadeCount: number;
  gapCount: number;
  cx: number;
  cy: number;
}

export interface CombatSystemSnapshot {
  wars: Array<[string, string]>;
  occupiedProvinces: OccupiedProvinceSnap[];
  battles: ProvinceBattleSnap[];
  pockets: EncircledPocketSnap[];
  warnings?: EncirclementWarningSnap[];
  recentWipeouts: WipeoutEvent[];
  recentResults?: BattleResultSummary[];
}
