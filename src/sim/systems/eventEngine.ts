/**
 * Declarative 28-Chain Urgent Dispatch Event Engine (Carbon §4.5).
 *  - Evaluates triggers deterministically each day (minDate, completedDirective, provinceControlledBy, ConditionExpr)
 *  - Player decision events push to pending queue & auto-pause simulation
 *  - AI nations resolve in the SAME tick using aiChance + relative power ratio (zero blocking)
 * Pure TypeScript — zero DOM/PIXI references.
 */
import { dateStringToTick, formatDateIso } from '../core/ClockCalendar';
import type { SeededRng } from '../core/SeededRng';
import { DISPATCH_EVENTS_1936, getDispatchEventDef } from '../data/events1936';
import { OOB_EXPANSION_EVENTS_1936 } from '../data/oob1936/expansionEvents1936';
import type { DispatchEventDef, DispatchOptionDef } from '../schema/directiveEventSchema';

const ALL_ENGINE_EVENTS: readonly DispatchEventDef[] = [
  ...DISPATCH_EVENTS_1936,
  ...OOB_EXPANSION_EVENTS_1936,
];

const EXPANSION_EVENT_BY_ID = new Map<string, DispatchEventDef>(
  OOB_EXPANSION_EVENTS_1936.map((e) => [e.id, e]),
);

function findEventDef(id: string): DispatchEventDef | null {
  return getDispatchEventDef(id) ?? EXPANSION_EVENT_BY_ID.get(id) ?? null;
}
import { evaluateCondition, executeEffects, type EffectWorldContext } from './effectRunner';
import type { ActiveDispatchModalSnap, EventEngineSnapshot, ResolvedEventRecord } from './eventTypes';

export interface EventStepAdapter {
  tick: number;
  playerTag: string;
  historicalAi: boolean;
  rng: SeededRng;
  effectCtx: EffectWorldContext;
  getPowerScore: (tag: string) => number;
  onPauseForPlayer: () => void;
  onNewsDispatch: (kind: 'info' | 'alert', textZh: string, focusTag?: string) => void;
  /** True only while fast-forwarding `?date=` / `SET_DATE`: resolves & archives at original date without modals/ticker flood. */
  autoResolvePlayerEventsSilently?: boolean;
}

const SCW_VOLUNTEER_POWERS = new Set(['GER', 'ITA', 'SOV', 'FRA']);

export class EventEngine {
  private fired = new Set<string>();
  private pendingQueue: ActiveDispatchModalSnap[] = [];
  private resolved: ResolvedEventRecord[] = [];
  private queuedTriggers: Array<{ eventId: string; targetTag?: string }> = [];

  reset(): void {
    this.fired.clear();
    this.pendingQueue = [];
    this.resolved = [];
    this.queuedTriggers = [];
  }

  hasFired(eventId: string): boolean {
    return this.fired.has(eventId);
  }

  hasPendingPlayerEvent(): boolean {
    return this.pendingQueue.length > 0;
  }

  queueTriggeredEvent(eventId: string, targetTag?: string): void {
    this.queuedTriggers.push({ eventId, targetTag });
  }

  /** Trigger any event immediately for player modal inspection (used by ?triggerEvent=). */
  triggerImmediateForModal(eventId: string, tick: number, overrideTargetTag?: string): boolean {
    const def = findEventDef(eventId);
    if (!def) return false;
    const targetTag = overrideTargetTag ?? def.targetTag;
    this.fired.add(def.id);
    this.pendingQueue = this.pendingQueue.filter((p) => p.eventId !== def.id);
    this.pendingQueue.unshift(this.buildModalSnap(def, targetTag, tick));
    return true;
  }

  stepDaily(adapter: EventStepAdapter): void {
    // 1. Drain events triggered directly by directives / prior event chains
    this.drainTriggeredQueue(adapter);

    // 2. Evaluate declarative triggers across all crisis + OOB expansion events in deterministic order
    for (const def of ALL_ENGINE_EVENTS) {
      if (def.trigger.fireOnce && this.fired.has(def.id)) continue;
      if (def.trigger.manualOnly) continue;
      if (!this.matchesTrigger(def, adapter)) continue;
      this.fireEvent(def, this.resolveEffectiveTarget(def, adapter.playerTag), adapter);
      this.drainTriggeredQueue(adapter);
    }
  }

  resolvePlayerOption(eventId: string, optionId: string, adapter: EventStepAdapter): boolean {
    const idx = this.pendingQueue.findIndex((p) => p.eventId === eventId);
    if (idx < 0) return false;
    const snap = this.pendingQueue[idx]!;
    const opt = snap.options.find((o) => o.id === optionId) ?? snap.options[0];
    if (!opt) return false;

    this.pendingQueue.splice(idx, 1);
    this.applyOption(snap.eventId, snap.title, snap.targetTag, opt, adapter);
    this.drainTriggeredQueue(adapter);
    return true;
  }

  private drainTriggeredQueue(adapter: EventStepAdapter): void {
    let guard = 0;
    while (this.queuedTriggers.length > 0 && guard++ < 16) {
      const next = this.queuedTriggers.shift()!;
      const def = findEventDef(next.eventId);
      if (!def) continue;
      if (def.trigger.fireOnce && this.fired.has(def.id)) continue;
      const effTarget = next.targetTag ?? this.resolveEffectiveTarget(def, adapter.playerTag);
      this.fireEvent(def, effTarget, adapter);
    }
  }

  private resolveEffectiveTarget(def: DispatchEventDef, playerTag: string): string {
    if (def.id === 'scw_volunteers' && SCW_VOLUNTEER_POWERS.has(playerTag)) {
      return playerTag;
    }
    return def.targetTag;
  }

  private matchesTrigger(def: DispatchEventDef, adapter: EventStepAdapter): boolean {
    const tr = def.trigger;
    if (tr.minDate) {
      const minT = dateStringToTick(tr.minDate);
      if (minT === null || adapter.tick < minT) return false;
    }
    if (tr.maxDate) {
      const maxT = dateStringToTick(tr.maxDate);
      if (maxT !== null && adapter.tick > maxT) return false;
    }
    if (tr.completedDirective) {
      const tag = typeof tr.completedDirective === 'string' ? def.targetTag : tr.completedDirective.tag;
      const id = typeof tr.completedDirective === 'string' ? tr.completedDirective : tr.completedDirective.id;
      if (!adapter.effectCtx.hasCompletedDirective(tag, id)) return false;
    }
    if (tr.provinceControlledBy) {
      const ctrl = adapter.effectCtx.getProvinceController(tr.provinceControlledBy.provId);
      if (ctrl !== tr.provinceControlledBy.tag) return false;
    }
    if (tr.condition && !evaluateCondition(tr.condition, def.targetTag, adapter.effectCtx)) {
      return false;
    }
    return true;
  }

  private fireEvent(def: DispatchEventDef, actorTag: string, adapter: EventStepAdapter): void {
    this.fired.add(def.id);
    const snap = this.buildModalSnap(def, actorTag, adapter.tick);

    if (def.autoExecuteOnFire && def.options[0]) {
      this.applyOption(def.id, def.title, actorTag, def.options[0], adapter);
      return;
    }

    if (actorTag === adapter.playerTag) {
      if (adapter.autoResolvePlayerEventsSilently) {
        // Archive pre-skip player events at their original historical tick without popping DISPATCH or mutating player setup
        this.resolved.unshift({ eventId: def.id, tick: adapter.tick, actorTag, optionId: 'archived' });
        if (this.resolved.length > 32) this.resolved.length = 32;
        return;
      }
      this.pendingQueue.push(snap);
      if (def.isMajorDecision) {
        adapter.onPauseForPlayer();
      }
      return;
    }

    // AI resolves immediately in the same tick using aiChance + relative power ratio
    const chosen = this.pickAiOption(def, actorTag, adapter);
    if (chosen) {
      this.applyOption(def.id, def.title, actorTag, chosen, adapter);
    }
  }

  private buildModalSnap(def: DispatchEventDef, actorTag: string, tick: number): ActiveDispatchModalSnap {
    let options = def.options;
    if (def.id === 'scw_volunteers' && (actorTag === 'SOV' || actorTag === 'FRA')) {
      options = def.options.map((opt) => ({
        ...opt,
        effects: opt.effects.map((eff) =>
          eff.type === 'SPAWN_VOLUNTEER_BRIGADE'
            ? { ...eff, recipientTag: 'SPR', provinceId: 594 }
            : eff,
        ),
      }));
    }
    return {
      eventId: def.id,
      code: def.code,
      title: def.title,
      dateIso: formatDateIso(tick),
      dateHint: def.dateHint,
      locationZh: def.locationZh,
      targetTag: actorTag,
      stampZh: def.stampZh,
      bodyZh: def.bodyZh,
      options,
    };
  }

  private pickAiOption(def: DispatchEventDef, actorTag: string, adapter: EventStepAdapter): DispatchOptionDef | null {
    if (def.options.length === 0) return null;
    if (def.options.length === 1) return def.options[0]!;
    if (adapter.historicalAi) {
      const hist = def.options.find((o) => o.historical);
      if (hist) return hist;
    }
    const actorPower = Math.max(10, adapter.getPowerScore(actorTag));
    const weights = def.options.map((o) => {
      let base = adapter.historicalAi ? o.aiChance : (o.aiAltChance ?? o.aiChance);
      const declaresWar = o.effects.some((e) => e.type === 'DECLARE_WAR');
      if (declaresWar) {
        const warTarget = o.effects.find((e) => e.type === 'DECLARE_WAR');
        const tgtPower = warTarget && warTarget.type === 'DECLARE_WAR' ? Math.max(10, adapter.getPowerScore(warTarget.targetTag)) : 50;
        base = Math.max(1, Math.round((base * actorPower) / Math.max(10, tgtPower)));
      }
      return Math.max(1, base);
    });
    const total = weights.reduce((s, w) => s + w, 0);
    let roll = adapter.rng.nextInt(0, Math.max(0, total - 1));
    for (let i = 0; i < def.options.length; i++) {
      roll -= weights[i]!;
      if (roll < 0) return def.options[i]!;
    }
    return def.options[0]!;
  }

  private applyOption(
    eventId: string,
    title: string,
    actorTag: string,
    opt: DispatchOptionDef,
    adapter: EventStepAdapter,
  ): void {
    executeEffects(opt.effects, actorTag, adapter.effectCtx);
    this.resolved.unshift({ eventId, tick: adapter.tick, actorTag, optionId: opt.id });
    if (this.resolved.length > 32) this.resolved.length = 32;
    if (!adapter.autoResolvePlayerEventsSilently) {
      adapter.onNewsDispatch('alert', `加急电报《${title}》：${opt.label}`, actorTag);
    }
  }

  /**
   * Mark any remaining fireOnce historical events whose minDate strictly precedes `targetTick`
   * as archived at their original minDate tick so they never stack or pop DISPATCH after a `?date=` jump.
   */
  archivePreDateEvents(targetTick: number): void {
    this.pendingQueue = [];
    for (const def of ALL_ENGINE_EVENTS) {
      if (!def.trigger.fireOnce || def.trigger.manualOnly) continue;
      if (this.fired.has(def.id)) continue;
      if (!def.trigger.minDate) continue;
      const minTick = dateStringToTick(def.trigger.minDate);
      if (minTick !== null && minTick < targetTick) {
        this.fired.add(def.id);
        this.resolved.push({
          eventId: def.id,
          tick: minTick,
          actorTag: def.targetTag,
          optionId: 'archived',
        });
      }
    }
    this.resolved.sort((a, b) => b.tick - a.tick || a.eventId.localeCompare(b.eventId));
    if (this.resolved.length > 32) this.resolved.length = 32;
  }

  clearPendingModals(): void {
    this.pendingQueue = [];
  }

  getSnapshot(): EventEngineSnapshot {
    return {
      pending: this.pendingQueue[0] ?? null,
      pendingCount: this.pendingQueue.length,
      firedIds: [...this.fired].sort(),
      recentResolved: this.resolved.slice(0, 8),
    };
  }

  mixHash(mix: (v: number) => void): void {
    mix(this.fired.size + (this.pendingQueue.length << 8) + (this.resolved.length << 16));
    for (const id of [...this.fired].sort()) {
      mix(id.length * 17 + id.charCodeAt(0));
    }
  }
}
