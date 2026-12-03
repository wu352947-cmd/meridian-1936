/**
 * Typed Worker <-> Main thread message contract.
 * Uses Ping-Pong Transferable ArrayBuffers (zero SharedArrayBuffer dependency).
 */
import type { GameCommand, InitScenarioPayload } from './core/GameCommand';
import type { TickerDispatch } from './core/SimEngine';
import type { ArmySystemSnapshot } from './systems/armyTypes';
import type { CombatSystemSnapshot } from './systems/combatTypes';
import type { DeclareWarPreview, DiplomacySnapshot } from './systems/diplomacyTypes';
import type { DirectiveSystemSnapshot } from './systems/directiveTypes';
import type { EventEngineSnapshot } from './systems/eventTypes';
import type { GovernanceSnapshot } from './systems/governanceTypes';
import type { IndustrySnapshot } from './systems/industryTypes';
import type { PeaceConferenceSnapshot } from './systems/peaceConferenceTypes';
import type { LogisticsSnapshot } from './systems/supplyTypes';
import type { TechSnapshot } from './systems/techTypes';
import type { VictoryLedgerSnapshot } from './systems/victoryLedger';
import type { TerritoryOwnershipSnapshot } from './systems/worldPoliticsState';

export type MainToWorkerMessage =
  | { type: 'INIT'; payload: InitScenarioPayload }
  | { type: 'COMMAND'; command: GameCommand }
  | { type: 'STEP_ONCE' }
  | { type: 'RETURN_BUFFER'; buffer: ArrayBuffer };

export interface WorkerPerfTelemetry {
  simMsPerTick: number;
  lastTickMs: number;
  worstDailyMs: number;
  snapshotBytes: number;
}

export type WorkerToMainMessage =
  | { type: 'READY'; tagOrder: string[] }
  | {
      type: 'SNAPSHOT';
      buffer: ArrayBuffer;
      snapshotBytes?: number;
      perf?: WorkerPerfTelemetry;
      initDone?: boolean;
      tagOrder?: string[];
      dispatches?: TickerDispatch[];
      industry?: IndustrySnapshot;
      governance?: GovernanceSnapshot;
      tech?: TechSnapshot;
      army?: ArmySystemSnapshot;
      combat?: CombatSystemSnapshot;
      logistics?: LogisticsSnapshot;
      directives?: DirectiveSystemSnapshot;
      events?: EventEngineSnapshot;
      territory?: TerritoryOwnershipSnapshot;
      diplomacy?: DiplomacySnapshot;
      warPreview?: DeclareWarPreview | null;
      peaceConference?: PeaceConferenceSnapshot | null;
      victoryLedger?: VictoryLedgerSnapshot | null;
    };
