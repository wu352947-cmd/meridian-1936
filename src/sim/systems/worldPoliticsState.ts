/**
 * Minimal Batch 08 political, diplomatic-flag, timed-modifier & dynamic territory ownership state.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { getSimProvince, SIM_PROVINCES } from '../data/provinces1936';
import { createEmptyModifiers, type ModifierKey, type NationModifiers } from './modifierTypes';

export interface ActiveModifierRecord {
  key: ModifierKey;
  value: number;
  labelZh: string;
  remainingDays: number | null; // null = permanent
}

export interface NonAggressionPact {
  tagA: string;
  tagB: string;
  untilTick: number | null;
}

export interface TerritoryOwnershipSnapshot {
  revision: number;
  overrides: Array<[number, string]>; // [provId, ownerTag] for provinces whose owner != initial 1936 owner
  puppets: Array<[string, string]>; // [puppetTag, overlordTag]
  guarantees: Array<[string, string]>; // [guarantorTag, targetTag]
  nonAggression: Array<[string, string]>;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export class WorldPoliticsState {
  private ownerOverrides = new Map<number, string>();
  private ownedCountByTag = new Map<string, number>();
  private extraCores = new Map<number, Set<string>>();
  private removedCores = new Map<number, Set<string>>();
  private modifiersByTag = new Map<string, ActiveModifierRecord[]>();
  private cachedModsByTag = new Map<string, NationModifiers>();
  private nonAggression = new Map<string, NonAggressionPact>();
  private guarantees = new Set<string>(); // `${guarantor}:${target}`
  private puppets = new Map<string, string>(); // puppetTag -> overlordTag
  private warStartTicks = new Map<string, number>();
  private annexedTags = new Set<string>();
  revision = 1;

  reset(): void {
    this.ownerOverrides.clear();
    this.ownedCountByTag.clear();
    for (const p of SIM_PROVINCES) {
      this.ownedCountByTag.set(p.owner, (this.ownedCountByTag.get(p.owner) ?? 0) + 1);
    }
    this.extraCores.clear();
    this.removedCores.clear();
    this.modifiersByTag.clear();
    this.cachedModsByTag.clear();
    this.nonAggression.clear();
    this.guarantees.clear();
    this.puppets.clear();
    this.warStartTicks.clear();
    this.annexedTags.clear();
    this.revision = 1;
  }

  getOwner(provId: number): string {
    return this.ownerOverrides.get(provId) ?? getSimProvince(provId)?.owner ?? '';
  }

  setOwner(provId: number, toTag: string, addCore = false, removeCoreFrom?: string): boolean {
    const base = getSimProvince(provId);
    if (!base) return false;
    const prev = this.getOwner(provId);
    if (prev !== toTag) {
      if (prev) this.ownedCountByTag.set(prev, Math.max(0, (this.ownedCountByTag.get(prev) ?? 0) - 1));
      this.ownedCountByTag.set(toTag, (this.ownedCountByTag.get(toTag) ?? 0) + 1);
    }
    if (toTag === base.owner) this.ownerOverrides.delete(provId);
    else this.ownerOverrides.set(provId, toTag);
    if (addCore) {
      let set = this.extraCores.get(provId);
      if (!set) {
        set = new Set<string>();
        this.extraCores.set(provId, set);
      }
      set.add(toTag);
    }
    if (removeCoreFrom) {
      let set = this.removedCores.get(provId);
      if (!set) {
        set = new Set<string>();
        this.removedCores.set(provId, set);
      }
      set.add(removeCoreFrom);
    }
    if (prev !== toTag) this.revision += 1;
    return prev !== toTag;
  }

  hasCore(provId: number, tag: string): boolean {
    if (this.removedCores.get(provId)?.has(tag)) return false;
    if (this.extraCores.get(provId)?.has(tag)) return true;
    return getSimProvince(provId)?.owner === tag;
  }

  getOwnedProvinceIds(tag: string): number[] {
    const out: number[] = [];
    for (const p of SIM_PROVINCES) {
      if (this.getOwner(p.id) === tag) out.push(p.id);
    }
    return out;
  }

  markAnnexed(tag: string): void {
    this.annexedTags.add(tag);
    this.puppets.delete(tag);
    this.revision += 1;
  }

  unmarkAnnexed(tag: string): void {
    this.annexedTags.delete(tag);
  }

  countryExists(tag: string): boolean {
    if (this.annexedTags.has(tag)) return false;
    return (this.ownedCountByTag.get(tag) ?? 0) > 0;
  }

  addModifier(tag: string, key: ModifierKey, value: number, labelZh: string, durationDays?: number): void {
    const list = this.modifiersByTag.get(tag) ?? [];
    list.push({
      key,
      value: Math.trunc(value),
      labelZh,
      remainingDays: typeof durationDays === 'number' && durationDays > 0 ? Math.trunc(durationDays) : null,
    });
    this.modifiersByTag.set(tag, list);
    this.cachedModsByTag.delete(tag);
  }

  stepDaily(tick: number): void {
    for (const [tag, list] of this.modifiersByTag.entries()) {
      let write = 0;
      let expired = false;
      for (let i = 0; i < list.length; i++) {
        const rec = list[i]!;
        if (rec.remainingDays === null) {
          list[write++] = rec;
        } else if (rec.remainingDays > 1) {
          rec.remainingDays -= 1;
          list[write++] = rec;
        } else {
          expired = true;
        }
      }
      list.length = write;
      if (expired) this.cachedModsByTag.delete(tag);
      if (write === 0) this.modifiersByTag.delete(tag);
    }
    for (const [k, pact] of this.nonAggression.entries()) {
      if (pact.untilTick !== null && tick >= pact.untilTick) {
        this.nonAggression.delete(k);
      }
    }
  }

  private static readonly ZERO_MODS: Readonly<NationModifiers> = createEmptyModifiers();

  getModifiers(tag: string): Readonly<NationModifiers> {
    const list = this.modifiersByTag.get(tag);
    if (!list || list.length === 0) return WorldPoliticsState.ZERO_MODS;
    let cached = this.cachedModsByTag.get(tag);
    if (!cached) {
      cached = createEmptyModifiers();
      for (const rec of list) cached[rec.key] = (cached[rec.key] + rec.value) | 0;
      this.cachedModsByTag.set(tag, cached);
    }
    return cached;
  }

  getActiveModifierList(tag: string): readonly ActiveModifierRecord[] {
    return this.modifiersByTag.get(tag) ?? [];
  }

  recordWarStart(tagA: string, tagB: string, tick: number): void {
    const k = pairKey(tagA, tagB);
    if (!this.warStartTicks.has(k)) this.warStartTicks.set(k, tick);
  }

  clearWar(tagA: string, tagB: string): void {
    this.warStartTicks.delete(pairKey(tagA, tagB));
  }

  getWarDays(tagA: string, tagB: string, currentTick: number): number {
    const start = this.warStartTicks.get(pairKey(tagA, tagB));
    if (start === undefined) return 0;
    return Math.max(0, Math.floor((currentTick - start) / 4));
  }

  signNonAggression(tagA: string, tagB: string, untilTick: number | null): void {
    if (!tagA || !tagB || tagA === tagB) return;
    const [a, b] = tagA < tagB ? [tagA, tagB] : [tagB, tagA];
    this.nonAggression.set(`${a}:${b}`, { tagA: a, tagB: b, untilTick });
    this.revision += 1;
  }

  hasNonAggression(tagA: string, tagB: string): boolean {
    return this.nonAggression.has(pairKey(tagA, tagB));
  }

  getNonAggressionUntil(tagA: string, tagB: string): number | null {
    return this.nonAggression.get(pairKey(tagA, tagB))?.untilTick ?? null;
  }

  removeNonAggression(tagA: string, tagB: string): boolean {
    const ok = this.nonAggression.delete(pairKey(tagA, tagB));
    if (ok) this.revision += 1;
    return ok;
  }

  setGuarantee(guarantorTag: string, targetTag: string): void {
    if (!guarantorTag || !targetTag || guarantorTag === targetTag) return;
    this.guarantees.add(`${guarantorTag}:${targetTag}`);
    this.revision += 1;
  }

  removeGuarantee(guarantorTag: string, targetTag: string): boolean {
    const ok = this.guarantees.delete(`${guarantorTag}:${targetTag}`);
    if (ok) this.revision += 1;
    return ok;
  }

  hasGuarantee(guarantorTag: string, targetTag: string): boolean {
    return this.guarantees.has(`${guarantorTag}:${targetTag}`);
  }

  getGuarantorsOf(targetTag: string): string[] {
    const out: string[] = [];
    const suffix = `:${targetTag}`;
    for (const g of this.guarantees) {
      if (g.endsWith(suffix)) out.push(g.slice(0, g.length - suffix.length));
    }
    return out.sort();
  }

  getAllGuarantees(): Array<[string, string]> {
    return [...this.guarantees].sort().map((s) => s.split(':') as [string, string]);
  }

  setPuppet(puppetTag: string, overlordTag: string): void {
    if (!puppetTag || !overlordTag || puppetTag === overlordTag) return;
    this.puppets.set(puppetTag, overlordTag);
    this.revision += 1;
  }

  removePuppet(puppetTag: string): boolean {
    const ok = this.puppets.delete(puppetTag);
    if (ok) this.revision += 1;
    return ok;
  }

  getOverlord(puppetTag: string): string | null {
    return this.puppets.get(puppetTag) ?? null;
  }

  getAnnexedTags(): string[] {
    return [...this.annexedTags].sort();
  }

  getSnapshot(): TerritoryOwnershipSnapshot {
    return {
      revision: this.revision,
      overrides: [...this.ownerOverrides.entries()].sort((a, b) => a[0] - b[0]),
      puppets: [...this.puppets.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      guarantees: [...this.guarantees]
        .sort()
        .map((s) => s.split(':') as [string, string]),
      nonAggression: [...this.nonAggression.values()]
        .sort((a, b) => `${a.tagA}:${a.tagB}`.localeCompare(`${b.tagA}:${b.tagB}`))
        .map((p) => [p.tagA, p.tagB]),
    };
  }

  mixHash(mix: (v: number) => void): void {
    mix(this.ownerOverrides.size);
    for (const [pid, tag] of [...this.ownerOverrides.entries()].sort((a, b) => a[0] - b[0])) {
      mix(pid ^ (tag.charCodeAt(0) << 12) ^ (tag.charCodeAt(1) << 20));
    }
    mix(this.guarantees.size + (this.puppets.size << 8) + (this.nonAggression.size << 16));
    for (const tag of [...this.modifiersByTag.keys()].sort()) {
      const list = this.modifiersByTag.get(tag)!;
      mix(list.length);
      for (const rec of list) mix(rec.value ^ (rec.remainingDays ?? -1));
    }
  }
}
