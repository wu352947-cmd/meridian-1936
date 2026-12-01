/**
 * Core Batch 09 Diplomacy Matrix, Factions, War Records, Embargo, Access & Reparations.
 * Composes with WorldPoliticsState & LandCombatSystem (single source of truth for wars/guarantees/NAP).
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { clampInt } from '../core/FixedMath';
import { OPENING_OPINIONS_1936 } from './diplomacyScoring';
import type {
  FactionId,
  FactionRecord,
  LendLeaseEqType,
  LendLeaseOrder,
  PendingGuaranteeCall,
  RelationRecord,
  ReparationPact,
  UltimatumRecord,
  WarRecord,
} from './diplomacyTypes';
import type { WorldPoliticsState } from './worldPoliticsState';

export function diploPairKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export interface DiploDailyAdapter {
  tick: number;
  playerTag: string;
  politics: WorldPoliticsState;
  areAtWar: (a: string, b: string) => boolean;
  consumeApPermille: (tag: string, amountPermille: number) => boolean;
  transferEquipment: (fromTag: string, toTag: string, eqType: LendLeaseEqType, amount: number) => number;
  onDispatch: (kind: 'info' | 'alert', textZh: string, focusTag?: string) => void;
}

export class DiplomacySystem {
  readonly relations = new Map<string, RelationRecord>();
  readonly factions = new Map<FactionId, FactionRecord>();
  readonly factionByTag = new Map<string, FactionId>();
  ultimatums: UltimatumRecord[] = [];
  lendLeases: LendLeaseOrder[] = [];
  wars: WarRecord[] = [];
  reparations: ReparationPact[] = [];
  pendingGuaranteeCalls: PendingGuaranteeCall[] = [];
  readonly capitulated = new Map<string, { occupierTag: string; exiled: boolean; tick: number }>();
  nextUltimatumId = 1;
  nextWarId = 1;
  nextCallId = 1;
  revision = 1;

  reset(): void {
    this.relations.clear();
    this.factions.clear();
    this.factionByTag.clear();
    this.ultimatums = [];
    this.lendLeases = [];
    this.wars = [];
    this.reparations = [];
    this.pendingGuaranteeCalls = [];
    this.capitulated.clear();
    this.nextUltimatumId = 1;
    this.nextWarId = 1;
    this.nextCallId = 1;

    this.initFaction('allies', '协约同盟', 'GBR', ['GBR', 'FRA']);
    this.initFaction('axis', '中欧钢铁同盟', 'GER', ['GER', 'ITA']);
    this.initFaction('comintern', '东方共同体', 'SOV', ['SOV']);

    for (const [a, b, op] of OPENING_OPINIONS_1936) {
      const rec = this.getOrCreateRelation(a, b);
      rec.opinion = clampInt(op, -100, 100);
    }
    // Historical 1936 Franco-Belgian staff transit agreement (showcases military access in M4 & F2)
    this.setMilAccess('BEL', 'FRA', true);
    this.revision = 1;
  }

  private initFaction(id: FactionId, nameZh: string, leaderTag: string, members: string[], custom = false): void {
    this.factions.set(id, { id, nameZh, leaderTag, members: members.slice(), custom });
    for (const m of members) this.factionByTag.set(m, id);
  }

  createCustomFaction(id: FactionId, nameZh: string, leaderTag: string): void {
    if (this.factions.has(id)) return;
    this.leaveFaction(leaderTag);
    this.initFaction(id, nameZh, leaderTag, [leaderTag], true);
    this.revision += 1;
  }

  joinFaction(tag: string, factionId: FactionId): boolean {
    const f = this.factions.get(factionId);
    if (!f) return false;
    if (this.factionByTag.get(tag) === factionId) return true;
    this.leaveFaction(tag);
    f.members.push(tag);
    this.factionByTag.set(tag, factionId);
    this.revision += 1;
    return true;
  }

  leaveFaction(tag: string): void {
    const prevId = this.factionByTag.get(tag);
    if (!prevId) return;
    const f = this.factions.get(prevId);
    if (f) {
      f.members = f.members.filter((m) => m !== tag);
      if (f.members.length === 0) this.factions.delete(prevId);
      else if (f.leaderTag === tag) f.leaderTag = f.members[0]!;
    }
    this.factionByTag.delete(tag);
    this.revision += 1;
  }

  getFaction(tag: string): FactionRecord | null {
    const id = this.factionByTag.get(tag);
    return id ? (this.factions.get(id) ?? null) : null;
  }

  areSameFaction(a: string, b: string): boolean {
    const fa = this.factionByTag.get(a);
    return fa !== undefined && fa === this.factionByTag.get(b);
  }

  getOrCreateRelation(tagA: string, tagB: string): RelationRecord {
    const [a, b] = tagA < tagB ? [tagA, tagB] : [tagB, tagA];
    const k = `${a}:${b}`;
    let rec = this.relations.get(k);
    if (!rec) {
      rec = {
        tagA: a,
        tagB: b,
        opinion: 0,
        improveBonusA: 0,
        improveBonusB: 0,
        improvingByA: false,
        improvingByB: false,
        improveDaysA: 0,
        improveDaysB: 0,
        milAccessAtoB: false,
        milAccessBtoA: false,
        embargoAtoB: false,
        embargoBtoA: false,
        napDenouncedBy: null,
        napDenounceReadyTick: null,
      };
      this.relations.set(k, rec);
    }
    return rec;
  }

  getOpinion(a: string, b: string): number {
    if (a === b) return 100;
    return this.relations.get(diploPairKey(a, b))?.opinion ?? 0;
  }

  addOpinion(a: string, b: string, delta: number): void {
    if (!a || !b || a === b) return;
    const rec = this.getOrCreateRelation(a, b);
    rec.opinion = clampInt(rec.opinion + Math.trunc(delta), -100, 100);
    this.revision += 1;
  }

  hasMilAccess(moverTag: string, hostTag: string): boolean {
    if (moverTag === hostTag) return true;
    if (this.areSameFaction(moverTag, hostTag)) return true;
    const rec = this.relations.get(diploPairKey(moverTag, hostTag));
    if (!rec) return false;
    return rec.tagA === hostTag ? rec.milAccessAtoB : rec.milAccessBtoA;
  }

  setMilAccess(hostTag: string, moverTag: string, enabled: boolean): void {
    if (!hostTag || !moverTag || hostTag === moverTag) return;
    const rec = this.getOrCreateRelation(hostTag, moverTag);
    if (rec.tagA === hostTag) rec.milAccessAtoB = enabled;
    else rec.milAccessBtoA = enabled;
    this.revision += 1;
  }

  getMilAccessHostsFor(moverTag: string): Set<string> {
    const out = new Set<string>();
    const fac = this.getFaction(moverTag);
    if (fac) for (const m of fac.members) if (m !== moverTag) out.add(m);
    for (const rec of this.relations.values()) {
      if (rec.tagB === moverTag && rec.milAccessAtoB) out.add(rec.tagA);
      else if (rec.tagA === moverTag && rec.milAccessBtoA) out.add(rec.tagB);
    }
    return out;
  }

  isEmbargoed(sellerTag: string, buyerTag: string): boolean {
    const rec = this.relations.get(diploPairKey(sellerTag, buyerTag));
    if (!rec) return false;
    return rec.tagA === sellerTag ? rec.embargoAtoB : rec.embargoBtoA;
  }

  setEmbargo(actorTag: string, targetTag: string, enabled: boolean): void {
    if (!actorTag || !targetTag || actorTag === targetTag) return;
    const rec = this.getOrCreateRelation(actorTag, targetTag);
    if (rec.tagA === actorTag) rec.embargoAtoB = enabled;
    else rec.embargoBtoA = enabled;
    this.revision += 1;
  }

  /** Returns directed blocked seller:buyer pairs (for resolveDailyTrade). */
  getBlockedTradePairs(wars: ReadonlyArray<[string, string]>): Set<string> {
    const out = new Set<string>();
    for (const [a, b] of wars) {
      out.add(`${a}:${b}`);
      out.add(`${b}:${a}`);
    }
    for (const rec of this.relations.values()) {
      // tradeSystem checks pairKey(buyer, seller) -> `${buyer}:${seller}`
      if (rec.embargoAtoB) out.add(`${rec.tagB}:${rec.tagA}`);
      if (rec.embargoBtoA) out.add(`${rec.tagA}:${rec.tagB}`);
    }
    return out;
  }
}
