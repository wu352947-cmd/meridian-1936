/**
 * Deterministic State Directives Engine (Carbon §4.4):
 *  - 1 active directive at a time, 28 or 42 days, 0.5 AP/day
 *  - Aborting refunds 50% of elapsed days (banked toward next directive), never refunds AP
 *  - 4 Standing Directives unlocked once >= 10 directives completed
 * Pure TypeScript — zero DOM/PIXI references.
 */
import type { SeededRng } from '../core/SeededRng';
import {
  getDirectiveNode,
  getDirectiveTreeForTag,
  getStandingDirective,
  STANDING_DIRECTIVES,
} from '../data/directives1936';
import { ALL_PLAYABLE_NATIONS_1936 } from '../data/nations1936';
import type { DirectiveNodeDef } from '../schema/directiveEventSchema';
import { pickNextAiDirective } from './directiveAi';
import {
  DIRECTIVE_DAILY_AP_PERMILLE,
  STANDING_UNLOCK_THRESHOLD,
  type CompletedDirectiveEvent,
  type DirectiveNodeStatusSnap,
  type DirectiveSystemSnapshot,
} from './directiveTypes';
import { formatConditionHintZh } from './effectFormatter';
import { evaluateCondition, executeEffects, type EffectWorldContext } from './effectRunner';
import { createEmptyModifiers, type NationModifiers } from './modifierTypes';

interface ActiveDirectiveState {
  id: string;
  elapsedDays: number;
  totalDays: 28 | 42;
  pausedForAp: boolean;
}

interface NationDirectiveState {
  tag: string;
  treeId: string;
  active: ActiveDirectiveState | null;
  bankedDays: number;
  completed: Set<string>;
  activeStandingId: string | null;
}

export interface DirectiveStepAdapter {
  playerTag: string;
  rng: SeededRng;
  effectCtx: EffectWorldContext;
  consumeDailyAp: (tag: string, costPermille: number) => boolean;
}

export class DirectiveSystem {
  private nations = new Map<string, NationDirectiveState>();
  private nationOrder: string[] = [];
  historicalAi = true;

  reset(historicalAi = true): void {
    this.nations.clear();
    this.nationOrder = [];
    this.historicalAi = historicalAi;
    for (const p of ALL_PLAYABLE_NATIONS_1936) {
      this.ensureNation(p.tag);
    }
  }

  ensureNation(tag: string): void {
    if (this.nations.has(tag)) return;
    const tree = getDirectiveTreeForTag(tag);
    this.nationOrder.push(tag);
    this.nations.set(tag, {
      tag,
      treeId: tree.treeId,
      active: null,
      bankedDays: 0,
      completed: new Set<string>(),
      activeStandingId: null,
    });
  }

  hasCompleted(tag: string, directiveId: string): boolean {
    return this.nations.get(tag)?.completed.has(directiveId) ?? false;
  }

  getCompletedCount(tag: string): number {
    return this.nations.get(tag)?.completed.size ?? 0;
  }

  isStandingUnlocked(tag: string): boolean {
    return this.getCompletedCount(tag) >= STANDING_UNLOCK_THRESHOLD;
  }

  private static readonly ZERO_MODS: Readonly<NationModifiers> = createEmptyModifiers();

  getStandingModifiers(tag: string): Readonly<NationModifiers> {
    const stId = this.nations.get(tag)?.activeStandingId;
    if (!stId) return DirectiveSystem.ZERO_MODS;
    const def = getStandingDirective(stId);
    if (!def) return DirectiveSystem.ZERO_MODS;
    const out = createEmptyModifiers();
    for (const eff of def.effects) {
      if (eff.type === 'ADD_MODIFIER') {
        out[eff.key] = (out[eff.key] + eff.value) | 0;
      }
    }
    return out;
  }

  evaluateNode(tag: string, node: DirectiveNodeDef, ctx: EffectWorldContext): DirectiveNodeStatusSnap {
    const n = this.nations.get(tag);
    if (!n) return { id: node.id, status: 'locked', blockReasonZh: '未初始化国家状态' };
    if (n.completed.has(node.id)) return { id: node.id, status: 'completed', blockReasonZh: null };
    if (n.active?.id === node.id) return { id: node.id, status: 'active', blockReasonZh: null };

    for (const ex of node.mutuallyExclusive) {
      if (n.completed.has(ex) || n.active?.id === ex) {
        const peer = getDirectiveNode(ex);
        return { id: node.id, status: 'excluded', blockReasonZh: `与「${peer?.title ?? ex}」互斥` };
      }
    }
    for (const pre of node.prerequisites) {
      if (!n.completed.has(pre)) {
        const preDef = getDirectiveNode(pre);
        return { id: node.id, status: 'locked', blockReasonZh: `需先完成「${preDef?.title ?? pre}」` };
      }
    }
    if (node.anyOfPrerequisites && node.anyOfPrerequisites.length > 0) {
      const okAny = node.anyOfPrerequisites.some((p) => n.completed.has(p));
      if (!okAny) {
        const names = node.anyOfPrerequisites.map((p) => getDirectiveNode(p)?.title ?? p).join(' 或 ');
        return { id: node.id, status: 'locked', blockReasonZh: `需完成任一前置：${names}` };
      }
    }
    if (node.availableIf && !evaluateCondition(node.availableIf, tag, ctx)) {
      return { id: node.id, status: 'locked', blockReasonZh: `条件未达：${formatConditionHintZh(node.availableIf)}` };
    }
    return { id: node.id, status: 'available', blockReasonZh: null };
  }

  startDirective(tag: string, directiveId: string, ctx: EffectWorldContext): boolean {
    const n = this.nations.get(tag);
    if (!n || n.active !== null) return false;
    const tree = getDirectiveTreeForTag(tag);
    const node = tree.nodes.find((x) => x.id === directiveId);
    if (!node) return false;
    if (this.evaluateNode(tag, node, ctx).status !== 'available') return false;

    const usedBank = Math.min(n.bankedDays, node.days - 1);
    n.bankedDays -= usedBank;
    n.active = { id: node.id, elapsedDays: usedBank, totalDays: node.days, pausedForAp: false };
    return true;
  }

  cancelDirective(tag: string): number {
    const n = this.nations.get(tag);
    if (!n || !n.active) return 0;
    const refunded = Math.floor(n.active.elapsedDays / 2);
    n.bankedDays = Math.min(21, n.bankedDays + refunded);
    n.active = null;
    return refunded;
  }

  /** Test/scenario helper: mark a directive completed immediately without running AI wait. */
  forceCompleteForTest(tag: string, directiveId: string, ctx?: EffectWorldContext): boolean {
    const n = this.nations.get(tag);
    const node = getDirectiveNode(directiveId);
    if (!n || !node) return false;
    n.completed.add(directiveId);
    if (n.active?.id === directiveId) n.active = null;
    if (ctx) executeEffects(node.effects, tag, ctx);
    return true;
  }

  setStandingDirective(tag: string, standingId: string | null): boolean {
    const n = this.nations.get(tag);
    if (!n) return false;
    if (standingId === null) {
      n.activeStandingId = null;
      return true;
    }
    if (!this.isStandingUnlocked(tag)) return false;
    if (!STANDING_DIRECTIVES.some((s) => s.id === standingId)) return false;
    n.activeStandingId = standingId;
    return true;
  }

  stepDaily(adapter: DirectiveStepAdapter): CompletedDirectiveEvent[] {
    const done: CompletedDirectiveEvent[] = [];
    for (const tag of this.nationOrder) {
      const n = this.nations.get(tag)!;
      if (!adapter.effectCtx.countryExists(tag)) continue;

      if (tag !== adapter.playerTag && n.active === null) {
        const tree = getDirectiveTreeForTag(tag);
        const avail = tree.nodes.filter((nd) => this.evaluateNode(tag, nd, adapter.effectCtx).status === 'available');
        const pick = pickNextAiDirective(tag, avail, this.historicalAi, adapter.rng);
        if (pick) this.startDirective(tag, pick.id, adapter.effectCtx);
      }
      if (tag !== adapter.playerTag && n.activeStandingId === null && this.isStandingUnlocked(tag)) {
        n.activeStandingId = 'standing_mil_overdrive';
      }

      if (!n.active) continue;
      const paid = adapter.consumeDailyAp(tag, DIRECTIVE_DAILY_AP_PERMILLE);
      if (!paid) {
        n.active.pausedForAp = true;
        continue;
      }
      n.active.pausedForAp = false;
      n.active.elapsedDays += 1;
      if (n.active.elapsedDays >= n.active.totalDays) {
        const completedId = n.active.id;
        n.completed.add(completedId);
        n.active = null;
        const node = getDirectiveNode(completedId);
        if (node) {
          executeEffects(node.effects, tag, adapter.effectCtx);
          done.push({ tag, directiveId: node.id, titleZh: node.title });
        }
      }
    }
    return done;
  }

  getSnapshotFor(tag: string, ctx: EffectWorldContext): DirectiveSystemSnapshot {
    const n = this.nations.get(tag) ?? this.nations.get('GER')!;
    const tree = getDirectiveTreeForTag(n.tag);
    const nodeStatuses: Record<string, DirectiveNodeStatusSnap> = {};
    for (const node of tree.nodes) {
      nodeStatuses[node.id] = this.evaluateNode(n.tag, node, ctx);
    }
    return {
      tag: n.tag,
      treeId: tree.treeId,
      active: n.active
        ? {
            id: n.active.id,
            elapsedDays: n.active.elapsedDays,
            totalDays: n.active.totalDays,
            progressPermille: Math.min(1000, Math.floor((n.active.elapsedDays * 1000) / n.active.totalDays)),
            pausedForAp: n.active.pausedForAp,
          }
        : null,
      bankedDays: n.bankedDays,
      completedIds: tree.nodes.filter((x) => n.completed.has(x.id)).map((x) => x.id),
      standingUnlocked: n.completed.size >= STANDING_UNLOCK_THRESHOLD,
      activeStandingId: n.activeStandingId,
      historicalAi: this.historicalAi,
      nodeStatuses,
    };
  }

  mixHash(mix: (v: number) => void): void {
    mix(this.historicalAi ? 1 : 0);
    for (const tag of this.nationOrder) {
      const n = this.nations.get(tag)!;
      mix(n.completed.size + (n.bankedDays << 8) + (n.active ? n.active.elapsedDays << 16 : 0));
      if (n.activeStandingId) mix(n.activeStandingId.length * 31);
    }
  }
}
