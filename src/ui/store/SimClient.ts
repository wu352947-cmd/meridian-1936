/**
 * Main-thread SimulationWorker bridge using double-buffered Transferable ArrayBuffers.
 * Decodes incoming 32 KB snapshots into Preact Signals and immediately returns the buffer.
 */
import type { SimSpeed } from '../../sim/core/ClockCalendar';
import type { GameCommand, InitScenarioPayload } from '../../sim/core/GameCommand';
import { decodeSnapshot, type WorldSnapshot } from '../../sim/core/SnapshotCodec';
import type { TickerDispatch } from '../../sim/core/SimEngine';
import type { BrigadeType } from '../../sim/data/brigadeTemplates';
import type { DivisionKind } from '../../sim/data/divisionKinds';
import { PLAYABLE_TAG_LIST } from '../../sim/data/nations1936';
import type { ArmySystemSnapshot } from '../../sim/systems/armyTypes';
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
import type { MainToWorkerMessage, WorkerPerfTelemetry, WorkerToMainMessage } from '../../sim/workerProtocol';

export interface DiplomacySnapshotBundle {
  diplomacy?: DiplomacySnapshot;
  warPreview?: DeclareWarPreview | null;
  peaceConference?: PeaceConferenceSnapshot | null;
  victoryLedger?: VictoryLedgerSnapshot | null;
}

export interface SimClientHandlers {
  onSnapshot: (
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
    perf?: WorkerPerfTelemetry,
  ) => void;
}

export class SimClient {
  private readonly worker: Worker;
  private tagOrder: string[] = [...PLAYABLE_TAG_LIST];
  private currentTick = 0;
  private currentTag = 'GER';
  private lastSnapshotBytes = 0;
  private readyResolve: (() => void) | null = null;
  private snapshotWaiters: Array<() => void> = [];
  readonly ready: Promise<void>;

  constructor(handlers: SimClientHandlers) {
    this.ready = new Promise<void>((resolve) => {
      this.readyResolve = resolve;
    });

    this.worker = new Worker(new URL('../../sim/worker.ts', import.meta.url), {
      type: 'module',
    });

    this.worker.onmessage = (ev: MessageEvent<WorkerToMainMessage>) => {
      const msg = ev.data;
      if (msg.type === 'READY') {
        this.tagOrder = msg.tagOrder;
        this.readyResolve?.();
        this.readyResolve = null;
        return;
      }
      if (msg.type === 'SNAPSHOT') {
        if (msg.tagOrder) this.tagOrder = msg.tagOrder;
        this.lastSnapshotBytes = msg.snapshotBytes ?? msg.buffer.byteLength;
        const snap = decodeSnapshot(msg.buffer, this.tagOrder);
        this.currentTick = snap.tick;
        this.currentTag = snap.playerTag;
        // Return ArrayBuffer ownership back to Worker immediately (ping-pong zero-GC)
        const ret: MainToWorkerMessage = { type: 'RETURN_BUFFER', buffer: msg.buffer };
        this.worker.postMessage(ret, [msg.buffer]);

        handlers.onSnapshot(
          snap,
          msg.dispatches,
          msg.industry,
          msg.governance,
          msg.tech,
          msg.army,
          msg.combat,
          msg.logistics,
          msg.directives,
          msg.events,
          msg.territory,
          msg.diplomacy !== undefined ||
            msg.warPreview !== undefined ||
            msg.peaceConference !== undefined ||
            msg.victoryLedger !== undefined
            ? {
                diplomacy: msg.diplomacy,
                warPreview: msg.warPreview,
                peaceConference: msg.peaceConference,
                victoryLedger: msg.victoryLedger,
              }
            : undefined,
          msg.perf,
        );

        if (msg.initDone && this.snapshotWaiters.length > 0) {
          const waiters = this.snapshotWaiters.splice(0);
          for (const w of waiters) w();
        }
      }
    };

    this.worker.onerror = (err) => {
      console.error('[SimClient] worker error:', err);
    };
  }

  async initScenario(payload: InitScenarioPayload): Promise<void> {
    await this.ready;
    const waitNext = new Promise<void>((resolve) => {
      this.snapshotWaiters.push(resolve);
    });
    const msg: MainToWorkerMessage = { type: 'INIT', payload };
    this.worker.postMessage(msg);
    await waitNext;
  }

  sendCommand(type: GameCommand['type'], payload: GameCommand['payload']): void {
    const command: GameCommand = {
      tick: this.currentTick,
      actorTag: this.currentTag,
      type,
      payload,
    };
    const msg: MainToWorkerMessage = { type: 'COMMAND', command };
    this.worker.postMessage(msg);
  }

  selectCountry(countryTag: string): void {
    this.sendCommand('SELECT_COUNTRY', { countryTag });
  }

  setSpeed(speed: SimSpeed): void {
    this.sendCommand('SET_SPEED', { speed });
  }

  togglePause(paused?: boolean): void {
    this.sendCommand('TOGGLE_PAUSE', { paused });
  }

  setDate(isoDate: string): void {
    this.sendCommand('SET_DATE', { isoDate });
  }

  queueConstruction(regionId: number, building: BuildingType): void {
    this.sendCommand('QUEUE_CONSTRUCTION', { regionId, building });
  }

  cancelConstruction(projectId: number): void {
    this.sendCommand('CANCEL_CONSTRUCTION', { projectId });
  }

  reorderConstruction(projectId: number, direction: 'up' | 'down' | 'top'): void {
    this.sendCommand('REORDER_CONSTRUCTION', { projectId, direction });
  }

  setLineFactories(eqType: EquipmentType, factories: number): void {
    this.sendCommand('SET_LINE_FACTORIES', { eqType, factories });
  }

  setLineLockGen(eqType: EquipmentType, lockGen: number | null): void {
    this.sendCommand('SET_LINE_LOCK_GEN', { eqType, lockGen });
  }

  switchProductionLine(fromType: EquipmentType, toType: EquipmentType, count?: number): void {
    this.sendCommand('SWITCH_PRODUCTION_LINE', { fromType, toType, count });
  }

  toggleAutoTrade(enabled?: boolean): void {
    this.sendCommand('TOGGLE_AUTO_TRADE', { enabled });
  }

  setGovernanceLaw(slot: GovernanceSlot, lawId: GovernanceLawId): void {
    this.sendCommand('SET_GOVERNANCE_LAW', { slot, lawId });
  }

  startResearch(techId: string, slotIndex?: number): void {
    this.sendCommand('START_RESEARCH', { techId, slotIndex });
  }

  cancelResearch(slotIndex: number): void {
    this.sendCommand('CANCEL_RESEARCH', { slotIndex });
  }

  queueTraining(template: BrigadeType, deployProvId?: number, armyId?: number | null, divisionId?: number | null): void {
    this.sendCommand('QUEUE_TRAINING', { template, deployProvId, armyId, divisionId });
  }

  queueDivisionTraining(templateId: number, deployProvId?: number, armyId?: number | null): void {
    this.sendCommand('QUEUE_DIVISION_TRAINING', { templateId, deployProvId, armyId });
  }

  saveDivisionTemplate(payload: { id?: number | null; nameZh: string; kind?: DivisionKind; slots: BrigadeType[] }): void {
    this.sendCommand('SAVE_DIVISION_TEMPLATE', payload);
  }

  deleteDivisionTemplate(templateId: number): void {
    this.sendCommand('DELETE_DIVISION_TEMPLATE', { templateId });
  }

  reorganizeDivision(divisionId: number, templateId: number): void {
    this.sendCommand('REORGANIZE_DIVISION', { divisionId, templateId });
  }

  cancelTraining(orderId: number): void {
    this.sendCommand('CANCEL_TRAINING', { orderId });
  }

  createArmy(nameZh?: string, armyGroupId?: number | null): void {
    this.sendCommand('CREATE_ARMY', { nameZh, armyGroupId });
  }

  disbandArmy(armyId: number): void {
    this.sendCommand('DISBAND_ARMY', { armyId });
  }

  assignBrigadeArmy(brigadeId: number, armyId: number | null): void {
    this.sendCommand('ASSIGN_BRIGADE_ARMY', { brigadeId, armyId });
  }

  reassignDivision(divisionId: number, armyId: number | null): void {
    this.sendCommand('REASSIGN_DIVISION', { divisionId, armyId });
  }

  recallOverseasDivision(opts: { regionZh?: string; kind?: DivisionKind; deployProvId?: number }): void {
    this.sendCommand('RECALL_OVERSEAS_DIVISION', opts);
  }

  triggerGeneralMobilization(enabled = true): void {
    this.sendCommand('TRIGGER_GENERAL_MOBILIZATION', { enabled });
  }

  marchBrigades(brigadeIds: number[], targetProvId: number): void {
    this.sendCommand('MARCH_BRIGADES', { brigadeIds, targetProvId });
  }

  marchBrigadesVia(brigadeIds: number[], waypointProvIds: number[]): void {
    this.sendCommand('MARCH_BRIGADES_VIA', { brigadeIds, waypointProvIds });
  }

  orderBreakout(brigadeIds: number[], targetProvId: number): void {
    this.sendCommand('ORDER_BREAKOUT', { brigadeIds, targetProvId });
  }

  unlockManualOverride(brigadeId: number): void {
    this.sendCommand('UNLOCK_MANUAL_OVERRIDE', { brigadeId });
  }

  unlockDivisionManualOverride(divisionId: number): void {
    this.sendCommand('UNLOCK_MANUAL_OVERRIDE', { divisionId });
  }

  bindFrontline(armyId: number, targetTag: string): void {
    this.sendCommand('BIND_FRONTLINE', { armyId, targetTag });
  }

  clearFrontline(armyId: number): void {
    this.sendCommand('CLEAR_FRONTLINE', { armyId });
  }

  setOffensiveArrow(
    armyId: number,
    startProvId: number | null,
    targetProvId: number,
    bendOffsetX?: number,
    bendOffsetY?: number,
  ): void {
    this.sendCommand('SET_OFFENSIVE_ARROW', { armyId, startProvId, targetProvId, bendOffsetX, bendOffsetY });
  }

  clearOffensiveArrow(armyId: number): void {
    this.sendCommand('CLEAR_OFFENSIVE_ARROW', { armyId });
  }

  toggleArrowActive(armyId: number, active?: boolean): void {
    this.sendCommand('TOGGLE_ARROW_ACTIVE', { armyId, active });
  }

  setArmyPosture(armyId: number, posture: 'advance' | 'hold'): void {
    this.sendCommand('SET_ARMY_POSTURE', { armyId, posture });
  }

  assignCommander(armyId: number, commanderId: string | null): void {
    this.sendCommand('ASSIGN_COMMANDER', { armyId, commanderId });
  }

  toggleArmyMotorizedSupply(armyId: number, enabled?: boolean): void {
    this.sendCommand('TOGGLE_ARMY_MOTORIZED_SUPPLY', { armyId, enabled });
  }

  startDirective(directiveId: string): void {
    this.sendCommand('START_DIRECTIVE', { directiveId });
  }

  cancelDirective(): void {
    this.sendCommand('CANCEL_DIRECTIVE', {});
  }

  setStandingDirective(standingId: string | null): void {
    this.sendCommand('SET_STANDING_DIRECTIVE', { standingId });
  }

  setHistoricalAi(enabled: boolean): void {
    this.sendCommand('SET_HISTORICAL_AI', { enabled });
  }

  resolveEventOption(eventId: string, optionId: string): void {
    this.sendCommand('RESOLVE_EVENT_OPTION', { eventId, optionId });
  }

  triggerEventDebug(eventId: string, targetTag?: string): void {
    this.sendCommand('TRIGGER_EVENT_DEBUG', { eventId, targetTag });
  }

  diploAction(targetTag: string, kind: DiplomacyActionKind, lendLeaseEq?: LendLeaseEqType): void {
    this.sendCommand('DIPLO_ACTION', { targetTag, kind, lendLeaseEq });
  }

  setWarPreviewTarget(targetTag: string | null): void {
    this.sendCommand('SET_WAR_PREVIEW_TARGET', { targetTag });
  }

  declareWarConfirm(targetTag: string): void {
    this.sendCommand('DECLARE_WAR_CONFIRM', { targetTag });
  }

  respondGuaranteeCall(callId: number, honor: boolean): void {
    this.sendCommand('RESPOND_GUARANTEE_CALL', { callId, honor });
  }

  peaceSubmitDemand(action: PeaceActionType, opts: { regionId?: number; targetTag?: string }): void {
    this.sendCommand('PEACE_SUBMIT_DEMAND', { action, ...opts });
  }

  peaceUndoDemand(demandId: number): void {
    this.sendCommand('PEACE_UNDO_DEMAND', { demandId });
  }

  peaceNextRound(): void {
    this.sendCommand('PEACE_NEXT_ROUND', {});
  }

  peaceFinalize(): void {
    this.sendCommand('PEACE_FINALIZE', {});
  }

  dismissVictoryLedger(): void {
    this.sendCommand('DISMISS_VICTORY_LEDGER', {});
  }

  stepOnce(): void {
    const msg: MainToWorkerMessage = { type: 'STEP_ONCE' };
    this.worker.postMessage(msg);
  }

  getLastSnapshotBytes(): number {
    return this.lastSnapshotBytes;
  }

  dispose(): void {
    this.worker.terminate();
  }
}
