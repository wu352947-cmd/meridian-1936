/**
 * Two-Round Administrative-Region Peace Conference Types (Carbon §4.14).
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */

export type PeaceActionType = 'annex_region' | 'puppet_nation' | 'liberate_nation' | 'war_reparations';

export interface PeaceScoreParticipant {
  tag: string;
  initialScore: number;
  spentScore: number;
  remainingScore: number;
  brigadesDestroyed: number;
  vpCaptured: number;
  bombingEscort: number;
  sharePermille: number;
  liberationVictoryBonus: number;
}

export interface PeaceRegionItem {
  regionId: number;
  nameZh: string;
  currentOwner: string;
  historicalOwner: string;
  isCoastal: boolean;
  factories: number;
  vp: number;
  baseCost: number;
  playerCost: number;
  isCoreForPlayer: boolean;
  claimedBy: string | null;
  claimAction: PeaceActionType | null;
  contiguousForPlayer: boolean;
  blockedReasonZh: string | null;
}

export interface PeaceDemand {
  id: number;
  round: 1 | 2;
  victorTag: string;
  action: PeaceActionType;
  regionId?: number;
  targetTag?: string;
  cost: number;
  summaryZh: string;
}

export interface PeaceLiberateOption {
  tag: string;
  regionIds: number[];
  cost: number;
  claimedBy: string | null;
  victoryBonusIfRepublic: number;
}

export interface PeacePuppetOption {
  tag: string;
  remainingRegions: number;
  cost: number;
  claimedBy: string | null;
}

export interface PeaceReparationOption {
  tag: string;
  civTransfer: number;
  cost: number;
  claimedBy: string | null;
}

export interface PeaceConferenceSnapshot {
  id: number;
  titleZh: string;
  warId: number;
  round: 1 | 2;
  finalized: boolean;
  playerTag: string;
  winners: PeaceScoreParticipant[];
  losers: string[];
  regions: PeaceRegionItem[];
  liberatable: PeaceLiberateOption[];
  puppetable: PeacePuppetOption[];
  reparations: PeaceReparationOption[];
  demands: PeaceDemand[];
  aiLog: string[];
}
