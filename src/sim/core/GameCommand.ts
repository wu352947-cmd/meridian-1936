/**
 * Deterministic unidirectional command queue (UI -> SimulationWorker).
 * Pure JSON-serializable payloads for replayability and desync-free simulation.
 */
import type { SimSpeed } from './ClockCalendar';
import type { RulesConfig } from './RulesConfig';
import type { BrigadeType } from '../data/brigadeTemplates';
import type { DivisionKind } from '../data/divisionKinds';
import type { ArmyPosture } from '../systems/armyTypes';
import type { DiplomacyActionKind, LendLeaseEqType } from '../systems/diplomacyTypes';
import type { GovernanceLawId, GovernanceSlot } from '../systems/governanceTypes';
import type { BuildingType, EquipmentType } from '../systems/industryTypes';
import type { PeaceActionType } from '../systems/peaceConferenceTypes';

export type CommandType =
  | 'INIT_SCENARIO'
  | 'SELECT_COUNTRY'
  | 'SET_SPEED'
  | 'TOGGLE_PAUSE'
  | 'SET_DATE'
  | 'QUEUE_CONSTRUCTION'
  | 'CANCEL_CONSTRUCTION'
  | 'REORDER_CONSTRUCTION'
  | 'SET_LINE_FACTORIES'
  | 'SET_LINE_LOCK_GEN'
  | 'SWITCH_PRODUCTION_LINE'
  | 'TOGGLE_AUTO_TRADE'
  | 'SET_GOVERNANCE_LAW'
  | 'START_RESEARCH'
  | 'CANCEL_RESEARCH'
  | 'QUEUE_TRAINING'
  | 'QUEUE_DIVISION_TRAINING'
  | 'CANCEL_TRAINING'
  | 'SAVE_DIVISION_TEMPLATE'
  | 'DELETE_DIVISION_TEMPLATE'
  | 'REORGANIZE_DIVISION'
  | 'CREATE_ARMY'
  | 'DISBAND_ARMY'
  | 'ASSIGN_BRIGADE_ARMY'
  | 'REASSIGN_DIVISION'
  | 'RECALL_OVERSEAS_DIVISION'
  | 'TRIGGER_GENERAL_MOBILIZATION'
  | 'MARCH_BRIGADES'
  | 'MARCH_BRIGADES_VIA'
  | 'ORDER_BREAKOUT'
  | 'UNLOCK_MANUAL_OVERRIDE'
  | 'BIND_FRONTLINE'
  | 'CLEAR_FRONTLINE'
  | 'SET_OFFENSIVE_ARROW'
  | 'CLEAR_OFFENSIVE_ARROW'
  | 'TOGGLE_ARROW_ACTIVE'
  | 'SET_ARMY_POSTURE'
  | 'ASSIGN_COMMANDER'
  | 'TOGGLE_ARMY_MOTORIZED_SUPPLY'
  | 'START_DIRECTIVE'
  | 'CANCEL_DIRECTIVE'
  | 'SET_STANDING_DIRECTIVE'
  | 'SET_HISTORICAL_AI'
  | 'RESOLVE_EVENT_OPTION'
  | 'TRIGGER_EVENT_DEBUG'
  | 'DIPLO_ACTION'
  | 'SET_WAR_PREVIEW_TARGET'
  | 'DECLARE_WAR_CONFIRM'
  | 'RESPOND_GUARANTEE_CALL'
  | 'PEACE_SUBMIT_DEMAND'
  | 'PEACE_UNDO_DEMAND'
  | 'PEACE_NEXT_ROUND'
  | 'PEACE_FINALIZE'
  | 'DISMISS_VICTORY_LEDGER';

export interface InitScenarioPayload {
  scenarioId: '1936';
  countryTag: string;
  seed: number;
  startDate?: string;
  fastForwardTicks?: number;
  paused?: boolean;
  speed?: SimSpeed;
  autoTrade?: boolean;
  initialQueue?: Array<{ regionId: number; building: BuildingType }>;
  crisisPermille?: number;
  playerAp?: number;
  playerMobilizationPermille?: number;
  playerAtWar?: boolean;
  playerAtWarWithMajor?: boolean;
  playerHomelandInvaded?: boolean;
  playerArmyInferior?: boolean;
  initialLaws?: Array<{ slot: GovernanceSlot; lawId: GovernanceLawId }>;
  initialResearch?: string[];
  demoFrontline?: string;
  mockWar?: string;
  initialTraining?: Array<{ template: BrigadeType; deployProvId?: number }>;
  historicalAi?: boolean;
  triggerEvent?: string;
  demoEvent?: string;
  previewDeclareWar?: string;
  mockPeaceConference?: string;
  mockVictoryLedger?: boolean;
  suppressFastForwardModals?: boolean;
  demoBattleReport?: boolean;
  demoPincer?: boolean;
  demoSplitGroups?: boolean;
  encircleDays?: number;
  demoEncircleWarning?: boolean;
  demoBreakout?: boolean;
  demoEncircleWipeout?: boolean;
  armyPosture?: string;
  demoRecall?: number;
  stressPreset?: string;
  demoToe?: 'custom' | 'train' | 'reorg';
  /** Sandbox S4: showcase preset for visual verification screenshots. */
  demoS4?: 'upgrade_1941' | 'editor_gen' | 'supply_weights';
  /** Sandbox S4: optional RulesConfig overrides (defaults to both flags enabled). */
  rules?: Partial<RulesConfig>;
}

export interface SelectCountryPayload {
  countryTag: string;
}

export interface SetSpeedPayload {
  speed: SimSpeed;
}

export interface TogglePausePayload {
  paused?: boolean;
}

export interface SetDatePayload {
  isoDate: string;
}

export interface QueueConstructionPayload {
  regionId: number;
  building: BuildingType;
}

export interface CancelConstructionPayload {
  projectId: number;
}

export interface ReorderConstructionPayload {
  projectId: number;
  direction: 'up' | 'down' | 'top';
}

export interface SetLineFactoriesPayload {
  eqType: EquipmentType;
  factories: number;
}

export interface SetLineLockGenPayload {
  eqType: EquipmentType;
  lockGen: number | null;
}

export interface SwitchProductionLinePayload {
  fromType: EquipmentType;
  toType: EquipmentType;
  count?: number;
}

export interface ToggleAutoTradePayload {
  enabled?: boolean;
}

export interface SetGovernanceLawPayload {
  slot: GovernanceSlot;
  lawId: GovernanceLawId;
}

export interface StartResearchPayload {
  techId: string;
  slotIndex?: number;
}

export interface CancelResearchPayload {
  slotIndex: number;
}

export interface QueueTrainingPayload {
  template: BrigadeType;
  deployProvId?: number;
  armyId?: number | null;
  divisionId?: number | null;
}

export interface QueueDivisionTrainingPayload {
  templateId: number;
  deployProvId?: number;
  armyId?: number | null;
}

export interface CancelTrainingPayload {
  orderId: number;
}

export interface SaveDivisionTemplatePayload {
  id?: number | null;
  nameZh: string;
  kind?: DivisionKind;
  slots: BrigadeType[];
}

export interface DeleteDivisionTemplatePayload {
  templateId: number;
}

export interface ReorganizeDivisionPayload {
  divisionId: number;
  templateId: number;
}

export interface CreateArmyPayload {
  nameZh?: string;
  armyGroupId?: number | null;
}

export interface DisbandArmyPayload {
  armyId: number;
}

export interface AssignBrigadeArmyPayload {
  brigadeId: number;
  armyId: number | null;
}

export interface ReassignDivisionPayload {
  divisionId: number;
  armyId: number | null;
}

export interface RecallOverseasDivisionPayload {
  regionZh?: string;
  kind?: DivisionKind;
  deployProvId?: number;
  armyId?: number | null;
}

export interface TriggerGeneralMobilizationPayload {
  enabled?: boolean;
}

export interface MarchBrigadesPayload {
  brigadeIds: number[];
  targetProvId: number;
}

export interface MarchBrigadesViaPayload {
  brigadeIds: number[];
  waypointProvIds: number[];
}

export interface OrderBreakoutPayload {
  brigadeIds: number[];
  targetProvId: number;
}

export interface UnlockManualOverridePayload {
  brigadeId?: number;
  divisionId?: number;
}

export interface BindFrontlinePayload {
  armyId: number;
  targetTag: string;
}

export interface ClearFrontlinePayload {
  armyId: number;
}

export interface SetOffensiveArrowPayload {
  armyId: number;
  startProvId?: number | null;
  targetProvId: number;
  bendOffsetX?: number;
  bendOffsetY?: number;
}

export interface ClearOffensiveArrowPayload {
  armyId: number;
}

export interface ToggleArrowActivePayload {
  armyId: number;
  active?: boolean;
}

export interface SetArmyPosturePayload {
  armyId: number;
  posture: ArmyPosture;
}

export interface AssignCommanderPayload {
  armyId: number;
  commanderId: string | null;
}

export interface ToggleArmyMotorizedSupplyPayload {
  armyId: number;
  enabled?: boolean;
}

export interface StartDirectivePayload {
  directiveId: string;
}

export interface CancelDirectivePayload {
  reason?: string;
}

export interface SetStandingDirectivePayload {
  standingId: string | null;
}

export interface SetHistoricalAiPayload {
  enabled: boolean;
}

export interface ResolveEventOptionPayload {
  eventId: string;
  optionId: string;
}

export interface TriggerEventDebugPayload {
  eventId: string;
  targetTag?: string;
}

export interface DiploActionPayload {
  targetTag: string;
  kind: DiplomacyActionKind;
  lendLeaseEq?: LendLeaseEqType;
}

export interface DeclareWarConfirmPayload {
  targetTag: string;
}

export interface SetWarPreviewTargetPayload {
  targetTag: string | null;
}

export interface RespondGuaranteeCallPayload {
  callId: number;
  honor: boolean;
}

export interface PeaceSubmitDemandPayload {
  action: PeaceActionType;
  regionId?: number;
  targetTag?: string;
}

export interface PeaceUndoDemandPayload {
  demandId: number;
}

export type GameCommandPayload =
  | InitScenarioPayload
  | SelectCountryPayload
  | SetSpeedPayload
  | TogglePausePayload
  | SetDatePayload
  | QueueConstructionPayload
  | CancelConstructionPayload
  | ReorderConstructionPayload
  | SetLineFactoriesPayload
  | SetLineLockGenPayload
  | SwitchProductionLinePayload
  | ToggleAutoTradePayload
  | SetGovernanceLawPayload
  | StartResearchPayload
  | CancelResearchPayload
  | QueueTrainingPayload
  | QueueDivisionTrainingPayload
  | CancelTrainingPayload
  | SaveDivisionTemplatePayload
  | DeleteDivisionTemplatePayload
  | ReorganizeDivisionPayload
  | CreateArmyPayload
  | DisbandArmyPayload
  | AssignBrigadeArmyPayload
  | ReassignDivisionPayload
  | RecallOverseasDivisionPayload
  | TriggerGeneralMobilizationPayload
  | MarchBrigadesPayload
  | MarchBrigadesViaPayload
  | OrderBreakoutPayload
  | UnlockManualOverridePayload
  | BindFrontlinePayload
  | ClearFrontlinePayload
  | SetOffensiveArrowPayload
  | ClearOffensiveArrowPayload
  | ToggleArrowActivePayload
  | SetArmyPosturePayload
  | AssignCommanderPayload
  | ToggleArmyMotorizedSupplyPayload
  | StartDirectivePayload
  | CancelDirectivePayload
  | SetStandingDirectivePayload
  | SetHistoricalAiPayload
  | ResolveEventOptionPayload
  | TriggerEventDebugPayload
  | DiploActionPayload
  | SetWarPreviewTargetPayload
  | DeclareWarConfirmPayload
  | RespondGuaranteeCallPayload
  | PeaceSubmitDemandPayload
  | PeaceUndoDemandPayload
  | Record<string, never>;

export interface GameCommand<T extends CommandType = CommandType> {
  tick: number;
  actorTag: string;
  type: T;
  payload: GameCommandPayload;
}

export class CommandQueue {
  private readonly pending: GameCommand[] = [];
  private readonly history: GameCommand[] = [];

  enqueue(cmd: GameCommand): void {
    this.pending.push(cmd);
  }

  /** Drain commands scheduled at or before currentTick in FIFO order. */
  drainDue(currentTick: number): GameCommand[] {
    if (this.pending.length === 0) return [];
    const due: GameCommand[] = [];
    let writeIdx = 0;
    for (let i = 0; i < this.pending.length; i++) {
      const cmd = this.pending[i]!;
      if (cmd.tick <= currentTick) {
        due.push(cmd);
        this.history.push(cmd);
      } else {
        this.pending[writeIdx++] = cmd;
      }
    }
    this.pending.length = writeIdx;
    return due;
  }

  getHistory(): readonly GameCommand[] {
    return this.history;
  }

  clear(): void {
    this.pending.length = 0;
    this.history.length = 0;
  }
}
