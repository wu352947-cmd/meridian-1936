/**
 * Fine-grained Preact Signals store for simulation snapshots, screen flow, and HUD actions.
 */
import { batch, signal } from '@preact/signals';
import type { DrawerTab, IndustrySubTab, ScreenMode } from '../../debug/urlHarness';
import type { SimSpeed } from '../../sim/core/ClockCalendar';
import type { TickerDispatch } from '../../sim/core/SimEngine';
import type { SimNationSnapshot, WorldSnapshot } from '../../sim/core/SnapshotCodec';
import type { BrigadeType } from '../../sim/data/brigadeTemplates';
import type { DivisionKind } from '../../sim/data/divisionKinds';
import type { ArmyPosture, ArmySystemSnapshot } from '../../sim/systems/armyTypes';
import type { CombatSystemSnapshot } from '../../sim/systems/combatTypes';
import type {
  DeclareWarPreview,
  DiplomacyActionKind,
  DiplomacySnapshot,
  LendLeaseEqType,
} from '../../sim/systems/diplomacyTypes';
import type { DirectiveSystemSnapshot } from '../../sim/systems/directiveTypes';
import type { EventEngineSnapshot } from '../../sim/systems/eventTypes';
import type { GovernanceLawId, GovernanceSlot, GovernanceSnapshot } from '../../sim/systems/governanceTypes';
import type { BuildingType, EquipmentType, IndustrySnapshot } from '../../sim/systems/industryTypes';
import type { PeaceActionType, PeaceConferenceSnapshot } from '../../sim/systems/peaceConferenceTypes';
import type { LogisticsSnapshot } from '../../sim/systems/supplyTypes';
import type { TechSnapshot } from '../../sim/systems/techTypes';
import type { VictoryLedgerSnapshot } from '../../sim/systems/victoryLedger';
import type { TerritoryOwnershipSnapshot } from '../../sim/systems/worldPoliticsState';
import type { MapMode } from '../../types/map';
import type { CounterPerfMetrics } from '../../render/UnitCounterLayer';
import type { WorkerPerfTelemetry } from '../../sim/workerProtocol';
import type { DiplomacySnapshotBundle } from './SimClient';

export type OrderToolMode = 'select' | 'march' | 'frontline' | 'arrow';
export type ArmySubTab = 'oob' | 'forces' | 'training' | 'editor';

export const screenModeSig = signal<ScreenMode>('country_select');
export const selectedCountrySig = signal<string>('GER');
export const historicalAiSig = signal<boolean>(true);
export const activeDrawerSig = signal<DrawerTab | null>(null);
export const industrySubTabSig = signal<IndustrySubTab>('production');
export const chronicleEqSig = signal<EquipmentType>('ARM_EQ');
export const armySubTabSig = signal<ArmySubTab>('oob');
export const editorTargetDivisionIdSig = signal<number | null>(null);
export const editorSelectedTemplateIdSig = signal<number | null>(null);
export const autotestModeSig = signal<boolean>(false);
export const tickerExpandedSig = signal<boolean>(true);
export const orderToolModeSig = signal<OrderToolMode>('select');
export const selectedBrigadeIdsSig = signal<number[]>([]);
export const selectedArmyIdSig = signal<number | null>(null);
export const selectedArmyGroupIdSig = signal<number | null>(null);
export const selectedBattleProvIdSig = signal<number | null>(null);
export const routeWaypointsSig = signal<number[]>([]);
export const routePendingTargetSig = signal<number | null>(null);
export const hoverAttackProvIdSig = signal<number | null>(null);
/** Combat Batch B: true while selecting an adjacent enemy target province for Breakout order. */
export const breakoutTargetingSig = signal<boolean>(false);
export const controlGroupsSig = signal<Record<number, number[]>>({});

export const simReadySig = signal<boolean>(false);
export const simTickSig = signal<number>(0);
export const simSpeedSig = signal<SimSpeed>(2);
export const simPausedSig = signal<boolean>(true);
export const simCrisisSig = signal<number>(50);
export const simSeedSig = signal<number>(19360101);
export const simPlayerTagSig = signal<string>('GER');
export const simNationsSig = signal<Record<string, SimNationSnapshot>>({});
export const simDispatchesSig = signal<TickerDispatch[]>([]);
export const simIndustrySig = signal<IndustrySnapshot | null>(null);
export const simGovernanceSig = signal<GovernanceSnapshot | null>(null);
export const simTechSig = signal<TechSnapshot | null>(null);
export const simArmySig = signal<ArmySystemSnapshot | null>(null);
export const simCombatSig = signal<CombatSystemSnapshot | null>(null);
export const simLogisticsSig = signal<LogisticsSnapshot | null>(null);
export const simDirectivesSig = signal<DirectiveSystemSnapshot | null>(null);
export const simEventsSig = signal<EventEngineSnapshot | null>(null);
export const simTerritorySig = signal<TerritoryOwnershipSnapshot | null>(null);
export const simDiplomacySig = signal<DiplomacySnapshot | null>(null);
export const simWarPreviewSig = signal<DeclareWarPreview | null>(null);
export const simPeaceConferenceSig = signal<PeaceConferenceSnapshot | null>(null);
export const simVictoryLedgerSig = signal<VictoryLedgerSnapshot | null>(null);
export const selectedDiploTargetSig = signal<string | null>(null);
export const hoverDiploActionSig = signal<DiplomacyActionKind | null>(null);
export const directiveModalOpenSig = signal<boolean>(false);
export const hoverOptionIdxSig = signal<number | null>(null);
export const simSupplyByProvSig = signal<Uint8Array | null>(null);
export const colorblindModeSig = signal<boolean>(false);
export const perfBadgeEnabledSig = signal<boolean>(false);
export const stressPresetActiveSig = signal<string | null>(null);
export const simPerfSig = signal<WorkerPerfTelemetry>({
  simMsPerTick: 0,
  lastTickMs: 0,
  worstDailyMs: 0,
  snapshotBytes: 0,
});
export const renderPerfSig = signal<CounterPerfMetrics>({
  rebuildMs: 0,
  lastFullRebuildMs: 0,
  visibleCounters: 0,
  lodTier: 1,
  poolAllocated: 0,
  textureCacheSize: 0,
  textureCacheHits: 0,
  textureCacheMisses: 0,
  panFastPathHits: 0,
  dirtySkips: 0,
});

export function applyWorldSnapshot(
  snap: WorldSnapshot,
  dispatches?: TickerDispatch[],
  industry?: IndustrySnapshot,
  governance?: GovernanceSnapshot,
  tech?: TechSnapshot,
  army?: ArmySystemSnapshot,
  combat?: CombatSystemSnapshot,
  logistics?: LogisticsSnapshot,
  directives?: DirectiveSystemSnapshot,
  events?: EventEngineSnapshot,
  territory?: TerritoryOwnershipSnapshot,
  diploBundle?: DiplomacySnapshotBundle,
): void {
  const byTag: Record<string, SimNationSnapshot> = {};
  for (const n of snap.nations) byTag[n.tag] = n;
  batch(() => {
    simTickSig.value = snap.tick;
    simSpeedSig.value = snap.speed;
    simPausedSig.value = snap.paused;
    simCrisisSig.value = snap.crisisPermille;
    simPlayerTagSig.value = snap.playerTag;
    simNationsSig.value = byTag;
    if (snap.supplyByProv) simSupplyByProvSig.value = snap.supplyByProv;
    if (dispatches) simDispatchesSig.value = dispatches;
    if (industry) simIndustrySig.value = industry;
    if (governance) simGovernanceSig.value = governance;
    if (tech) simTechSig.value = tech;
    if (army) simArmySig.value = army;
    if (combat) simCombatSig.value = combat;
    if (logistics) simLogisticsSig.value = logistics;
    if (directives) {
      simDirectivesSig.value = directives;
      historicalAiSig.value = directives.historicalAi;
    }
    if (events) simEventsSig.value = events;
    if (territory) simTerritorySig.value = territory;
    if (diploBundle) {
      if (diploBundle.diplomacy !== undefined) simDiplomacySig.value = diploBundle.diplomacy;
      if (diploBundle.warPreview !== undefined) simWarPreviewSig.value = diploBundle.warPreview;
      if (diploBundle.peaceConference !== undefined) simPeaceConferenceSig.value = diploBundle.peaceConference;
      if (diploBundle.victoryLedger !== undefined) simVictoryLedgerSig.value = diploBundle.victoryLedger;
    }
    simReadySig.value = true;
  });
}

export interface AppActions {
  setMode: (mode: MapMode) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  clearSelection: () => void;
  focusCountry: (tag: string, pan?: boolean) => void;
  focusRegion: (regionId: number) => void;
  previewCountry: (tag: string, pan?: boolean) => void;
  startCampaign: (tag: string) => void;
  openCountrySelect: () => void;
  setSpeed: (speed: SimSpeed) => void;
  togglePause: (paused?: boolean) => void;
  toggleDrawer: (tab: DrawerTab | null) => void;
  queueConstruction: (regionId: number, building: BuildingType) => void;
  cancelConstruction: (projectId: number) => void;
  reorderConstruction: (projectId: number, direction: 'up' | 'down' | 'top') => void;
  setLineFactories: (eqType: EquipmentType, factories: number) => void;
  setLineLockGen: (eqType: EquipmentType, lockGen: number | null) => void;
  switchProductionLine: (fromType: EquipmentType, toType: EquipmentType, count?: number) => void;
  toggleAutoTrade: (enabled?: boolean) => void;
  setGovernanceLaw: (slot: GovernanceSlot, lawId: GovernanceLawId) => void;
  startResearch: (techId: string, slotIndex?: number) => void;
  cancelResearch: (slotIndex: number) => void;
  setOrderToolMode: (mode: OrderToolMode) => void;
  selectBrigades: (ids: number[], armyId?: number | null) => void;
  selectDivision: (divisionId: number, focusCamera?: boolean) => void;
  queueTraining: (template: BrigadeType, deployProvId?: number, armyId?: number | null, divisionId?: number | null) => void;
  queueDivisionTraining: (templateId: number, deployProvId?: number, armyId?: number | null) => void;
  saveDivisionTemplate: (payload: { id?: number | null; nameZh: string; kind?: DivisionKind; slots: BrigadeType[] }) => void;
  deleteDivisionTemplate: (templateId: number) => void;
  reorganizeDivision: (divisionId: number, templateId: number) => void;
  openTemplateEditorForDivision: (divisionId: number) => void;
  focusProvince: (provId: number, pan?: boolean) => void;
  cancelTraining: (orderId: number) => void;
  createArmy: (nameZh?: string, armyGroupId?: number | null) => void;
  disbandArmy: (armyId: number) => void;
  assignBrigadeArmy: (brigadeId: number, armyId: number | null) => void;
  reassignDivision: (divisionId: number, armyId: number | null) => void;
  recallOverseasDivision: (opts: { regionZh?: string; kind?: DivisionKind; deployProvId?: number }) => void;
  triggerGeneralMobilization: (enabled?: boolean) => void;
  marchBrigades: (brigadeIds: number[], targetProvId: number) => void;
  marchBrigadesVia: (brigadeIds: number[], waypointProvIds: number[]) => void;
  orderBreakout: (brigadeIds: number[], targetProvId: number) => void;
  toggleBreakoutTargeting: (enabled?: boolean) => void;
  splitSelectedBrigades: () => void;
  mergeSelectedBrigades: (brigadeIds?: number[], preferredArmyId?: number | null) => void;
  saveControlGroup: (slot: number) => void;
  recallControlGroup: (slot: number, focusCamera?: boolean) => boolean;
  unlockManualOverride: (brigadeId: number) => void;
  unlockDivisionManualOverride: (divisionId: number) => void;
  returnBrigadesToFrontline: (brigadeIds: number[]) => void;
  bindFrontline: (armyId: number, targetTag: string) => void;
  clearFrontline: (armyId: number) => void;
  setOffensiveArrow: (armyId: number, startProvId: number | null, targetProvId: number, bendX?: number, bendY?: number) => void;
  clearOffensiveArrow: (armyId: number) => void;
  toggleArrowActive: (armyId: number, active?: boolean) => void;
  setArmyPosture: (armyId: number, posture: ArmyPosture) => void;
  assignCommander: (armyId: number, commanderId: string | null) => void;
  toggleArmyMotorizedSupply: (armyId: number, enabled?: boolean) => void;
  toggleColorblindMode: (enabled?: boolean) => void;
  openBattleReport: (provId: number) => void;
  openDirectiveModal: (open?: boolean) => void;
  startDirective: (directiveId: string) => void;
  cancelDirective: () => void;
  setStandingDirective: (standingId: string | null) => void;
  setHistoricalAi: (enabled: boolean) => void;
  resolveEventOption: (eventId: string, optionId: string) => void;
  selectDiploTarget: (tag: string | null) => void;
  diploAction: (targetTag: string, kind: DiplomacyActionKind, lendLeaseEq?: LendLeaseEqType) => void;
  openDeclareWarPreview: (targetTag: string | null) => void;
  confirmDeclareWar: (targetTag: string) => void;
  respondGuaranteeCall: (callId: number, honor: boolean) => void;
  peaceSubmitDemand: (action: PeaceActionType, opts: { regionId?: number; targetTag?: string }) => void;
  peaceUndoDemand: (demandId: number) => void;
  peaceNextRound: () => void;
  peaceFinalize: () => void;
  dismissVictoryLedger: () => void;
}
