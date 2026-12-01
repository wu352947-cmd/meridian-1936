/**
 * Batch 09 Diplomacy, Faction, War Contribution, Ultimatum & Peace Conference Types.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import type { RegimeType } from '../data/nations1936Core';
import type { EquipmentType } from './industryTypes';

export type FactionId = 'allies' | 'axis' | 'comintern' | 'little_entente' | 'intermarium' | string;

export interface FactionRecord {
  id: FactionId;
  nameZh: string;
  leaderTag: string;
  members: string[];
  custom?: boolean;
}

export type LendLeaseEqType = Extract<EquipmentType, 'INF_EQ' | 'MOT_EQ' | 'ARM_EQ'>;

export interface LendLeaseOrder {
  senderTag: string;
  recipientTag: string;
  eqType: LendLeaseEqType;
  monthlyAmount: number;
  lastDeliveryTick: number;
}

export interface RelationRecord {
  tagA: string;
  tagB: string;
  opinion: number; // integer [-100, +100]
  improveBonusA: number; // 0..60 accumulated by tagA mission
  improveBonusB: number; // 0..60 accumulated by tagB mission
  improvingByA: boolean;
  improvingByB: boolean;
  improveDaysA: number;
  improveDaysB: number;
  milAccessAtoB: boolean; // A grants B transit
  milAccessBtoA: boolean; // B grants A transit
  embargoAtoB: boolean; // A embargoes B (B cannot buy from A)
  embargoBtoA: boolean; // B embargoes A (A cannot buy from B)
  napDenouncedBy: string | null;
  napDenounceReadyTick: number | null;
}

export interface UltimatumRecord {
  id: number;
  attackerTag: string;
  targetTag: string;
  startTick: number;
  readyTick: number;
  daysTotal: number;
}

export interface WarContribution {
  brigadesDestroyed: number;
  vpCaptured: number;
  bombingEscort: number;
}

export interface WarRecord {
  id: number;
  nameZh: string;
  startTick: number;
  attackers: string[];
  defenders: string[];
  contributions: Record<string, WarContribution>;
}

export interface ReparationPact {
  payerTag: string;
  receiverTag: string;
  sharePermille: number; // 200 = 20% CIV capacity
  untilTick: number;
}

export interface PendingGuaranteeCall {
  id: number;
  guarantorTag: string;
  victimTag: string;
  aggressorTag: string;
  tick: number;
}

export interface AcceptScoreTerm {
  labelZh: string;
  value: number;
}

export interface AcceptScoreBreakdown {
  base: number;
  opinionTerm: number;
  regimeAffinity: number;
  threatFactor: number;
  distancePenalty: number;
  neutralityBias: number;
  total: number;
  accepted: boolean;
  terms: AcceptScoreTerm[];
}

export type DiplomacyActionKind =
  | 'improve_relations'
  | 'stop_improve_relations'
  | 'non_aggression'
  | 'denounce_nap'
  | 'military_access'
  | 'guarantee'
  | 'embargo'
  | 'lift_embargo'
  | 'lend_lease'
  | 'stop_lend_lease'
  | 'invite_faction'
  | 'join_faction'
  | 'start_ultimatum';

export interface PowerSummary {
  tags: string[];
  brigades: number;
  mil: number;
  civ: number;
  manpowerK: number;
  score: number;
}

export interface DeclareWarPreview {
  attackerTag: string;
  targetTag: string;
  directEnemies: string[];
  factionAllies: string[];
  guarantors: string[];
  attackerAllies: string[];
  crisisDeltaPermille: number;
  attackerPower: PowerSummary;
  defenderPower: PowerSummary;
  blockedReasonZh: string | null;
  canDeclareNow: boolean;
  needsUltimatum: boolean;
  ultimatumDaysLeft: number;
  hasHistoricalClaim: boolean;
}

export interface ActionStatusSnap {
  kind: DiplomacyActionKind;
  labelZh: string;
  apCost: number;
  enabled: boolean;
  active?: boolean;
  reasonZh: string | null;
  scoreBreakdown: AcceptScoreBreakdown | null;
}

export interface BilateralSnap {
  tag: string;
  regime: RegimeType;
  isMajor: boolean;
  exists: boolean;
  capitulated: boolean;
  exiled: boolean;
  occupiedBy: string | null;
  overlordTag: string | null;
  factionId: FactionId | null;
  factionNameZh: string | null;
  opinion: number;
  atWar: boolean;
  improving: boolean;
  hasNap: boolean;
  napDenounceDaysLeft: number | null;
  hasMilAccessFromTarget: boolean;
  grantedMilAccessToTarget: boolean;
  guaranteedByPlayer: boolean;
  guaranteesPlayer: boolean;
  embargoByPlayer: boolean;
  embargoByTarget: boolean;
  lendLeaseActive: boolean;
  ultimatumDaysLeft: number | null;
  ultimatumReady: boolean;
  neutralBuffer: boolean;
  actions: ActionStatusSnap[];
}

export interface DiplomacySnapshot {
  revision: number;
  playerTag: string;
  crisisPermille: number;
  factions: FactionRecord[];
  wars: WarRecord[];
  ultimatums: UltimatumRecord[];
  pendingGuaranteeCalls: PendingGuaranteeCall[];
  reparations: ReparationPact[];
  exiledTags: string[];
  capitulatedTags: string[];
  relations: BilateralSnap[];
  guaranteesAll: Array<[string, string]>;
  milAccessAll: Array<[string, string]>;
}
