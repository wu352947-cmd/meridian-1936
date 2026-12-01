/**
 * War Records, Contribution Ledger, Daily Diplomacy Tick & Deterministic Hashing.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { TICKS_PER_DAY } from '../core/ClockCalendar';
import { clampInt } from '../core/FixedMath';
import { type DiploDailyAdapter, type DiplomacySystem, diploPairKey } from './diplomacySystem';
import type { WarContribution, WarRecord } from './diplomacyTypes';

function ensureContrib(war: WarRecord, tag: string): WarContribution {
  let c = war.contributions[tag];
  if (!c) {
    c = { brigadesDestroyed: 0, vpCaptured: 0, bombingEscort: 0 };
    war.contributions[tag] = c;
  }
  return c;
}

export function recordWarPairInLedger(
  sys: DiplomacySystem,
  attackerTag: string,
  defenderTag: string,
  tick: number,
  nameZh?: string,
): WarRecord {
  // Reuse an existing war if either side is already fighting the opposing camp
  let war = sys.wars.find(
    (w) =>
      (w.attackers.includes(attackerTag) && w.defenders.includes(defenderTag)) ||
      (w.defenders.includes(attackerTag) && w.attackers.includes(defenderTag)),
  );
  if (war) return war;

  war = sys.wars.find((w) => w.attackers.includes(attackerTag) || w.defenders.includes(defenderTag));
  if (war) {
    if (!war.attackers.includes(attackerTag) && !war.defenders.includes(attackerTag)) {
      war.attackers.push(attackerTag);
      ensureContrib(war, attackerTag);
    }
    if (!war.defenders.includes(defenderTag) && !war.attackers.includes(defenderTag)) {
      war.defenders.push(defenderTag);
      ensureContrib(war, defenderTag);
    }
    sys.revision += 1;
    return war;
  }

  war = {
    id: sys.nextWarId++,
    nameZh: nameZh ?? `${attackerTag}—${defenderTag} 战争`,
    startTick: tick,
    attackers: [attackerTag],
    defenders: [defenderTag],
    contributions: {
      [attackerTag]: { brigadesDestroyed: 0, vpCaptured: 0, bombingEscort: 0 },
      [defenderTag]: { brigadesDestroyed: 0, vpCaptured: 0, bombingEscort: 0 },
    },
  };
  sys.wars.push(war);
  sys.revision += 1;
  return war;
}

export function clearWarPairInLedger(sys: DiplomacySystem, tagA: string, tagB: string): void {
  let changed = false;
  for (let i = sys.wars.length - 1; i >= 0; i--) {
    const w = sys.wars[i]!;
    const aAtt = w.attackers.includes(tagA) && w.defenders.includes(tagB);
    const bAtt = w.attackers.includes(tagB) && w.defenders.includes(tagA);
    if (!aAtt && !bAtt) continue;
    if (w.attackers.length <= 1 && w.defenders.length <= 1) {
      sys.wars.splice(i, 1);
      changed = true;
    }
  }
  if (changed) sys.revision += 1;
}

export function removeWarById(sys: DiplomacySystem, warId: number): void {
  const idx = sys.wars.findIndex((w) => w.id === warId);
  if (idx >= 0) {
    sys.wars.splice(idx, 1);
    sys.revision += 1;
  }
}

export function recordWarContribution(
  sys: DiplomacySystem,
  actorTag: string,
  kind: 'brigadesDestroyed' | 'vpCaptured' | 'bombingEscort',
  amount: number,
): void {
  if (amount <= 0) return;
  for (const w of sys.wars) {
    if (w.attackers.includes(actorTag) || w.defenders.includes(actorTag)) {
      const c = ensureContrib(w, actorTag);
      c[kind] += Math.trunc(amount);
      sys.revision += 1;
    }
  }
}

export function stepDiplomacyDaily(sys: DiplomacySystem, adapter: DiploDailyAdapter): void {
  const { tick, politics, areAtWar } = adapter;

  // 1. Improve relations (-0.2 AP/day, +12 opinion per 30 days, capped at +60)
  for (const rec of sys.relations.values()) {
    const stepSide = (isA: boolean) => {
      const active = isA ? rec.improvingByA : rec.improvingByB;
      if (!active) return;
      const actor = isA ? rec.tagA : rec.tagB;
      const target = isA ? rec.tagB : rec.tagA;
      const bonus = isA ? rec.improveBonusA : rec.improveBonusB;
      if (areAtWar(actor, target) || bonus >= 60 || !adapter.consumeApPermille(actor, 200)) {
        if (isA) rec.improvingByA = false;
        else rec.improvingByB = false;
        sys.revision += 1;
        return;
      }
      const days = (isA ? rec.improveDaysA : rec.improveDaysB) + 1;
      if (days >= 30) {
        const gain = Math.min(12, 60 - bonus);
        rec.opinion = clampInt(rec.opinion + gain, -100, 100);
        if (isA) {
          rec.improveBonusA += gain;
          rec.improveDaysA = 0;
          if (rec.improveBonusA >= 60) rec.improvingByA = false;
        } else {
          rec.improveBonusB += gain;
          rec.improveDaysB = 0;
          if (rec.improveBonusB >= 60) rec.improvingByB = false;
        }
        sys.revision += 1;
      } else if (isA) {
        rec.improveDaysA = days;
      } else {
        rec.improveDaysB = days;
      }
    };
    stepSide(true);
    stepSide(false);

    // 2. NAP denouncement 60-day countdown completion
    if (rec.napDenounceReadyTick !== null && tick >= rec.napDenounceReadyTick) {
      politics.removeNonAggression(rec.tagA, rec.tagB);
      rec.napDenouncedBy = null;
      rec.napDenounceReadyTick = null;
      sys.revision += 1;
    }
  }

  // 3. Monthly Lend-Lease deliveries (every 30 days = 120 ticks)
  for (let i = sys.lendLeases.length - 1; i >= 0; i--) {
    const ll = sys.lendLeases[i]!;
    if (areAtWar(ll.senderTag, ll.recipientTag)) {
      sys.lendLeases.splice(i, 1);
      sys.revision += 1;
      continue;
    }
    if (tick - ll.lastDeliveryTick >= 30 * TICKS_PER_DAY) {
      ll.lastDeliveryTick = tick;
      const sent = adapter.transferEquipment(ll.senderTag, ll.recipientTag, ll.eqType, ll.monthlyAmount);
      if (sent > 0 && (ll.senderTag === adapter.playerTag || ll.recipientTag === adapter.playerTag)) {
        adapter.onDispatch('info', `租借军需交付：${ll.senderTag} 向 ${ll.recipientTag} 运抵 ${sent} 件军需装备`, ll.recipientTag);
      }
    }
  }

  // 4. Ultimatum completion notices
  for (const u of sys.ultimatums) {
    if (tick === u.readyTick) {
      if (u.attackerTag === adapter.playerTag || u.targetTag === adapter.playerTag) {
        adapter.onDispatch('alert', `最后通牒筹备期满：${u.attackerTag} 对 ${u.targetTag} 随时可正式宣战`, u.targetTag);
      }
      sys.revision += 1;
    }
  }

  // 5. Reparations expiry
  const beforeRep = sys.reparations.length;
  sys.reparations = sys.reparations.filter((r) => tick < r.untilTick);
  if (sys.reparations.length !== beforeRep) sys.revision += 1;
}

export function computeReparationCivDelta(sys: DiplomacySystem, civByTag: ReadonlyMap<string, number>): Map<string, number> {
  const delta = new Map<string, number>();
  for (const rep of sys.reparations) {
    const payerCiv = civByTag.get(rep.payerTag) ?? 0;
    const amt = Math.max(0, Math.floor((payerCiv * rep.sharePermille) / 1000));
    if (amt <= 0) continue;
    delta.set(rep.payerTag, (delta.get(rep.payerTag) ?? 0) - amt);
    delta.set(rep.receiverTag, (delta.get(rep.receiverTag) ?? 0) + amt);
  }
  return delta;
}

export function mixDiplomacyHash(sys: DiplomacySystem, mix: (v: number) => void): void {
  mix(sys.relations.size + (sys.factions.size << 8) + (sys.wars.length << 16));
  for (const k of [...sys.relations.keys()].sort()) {
    const r = sys.relations.get(k)!;
    const flags =
      (r.improvingByA ? 1 : 0) | (r.improvingByB ? 2 : 0) |
      (r.milAccessAtoB ? 4 : 0) | (r.milAccessBtoA ? 8 : 0) |
      (r.embargoAtoB ? 16 : 0) | (r.embargoBtoA ? 32 : 0);
    mix((r.opinion + 128) | (flags << 9) | (r.improveBonusA << 16));
  }
  mix(sys.ultimatums.length + (sys.lendLeases.length << 8) + (sys.reparations.length << 16) + (sys.capitulated.size << 24));
  for (const u of sys.ultimatums) mix(u.id ^ (u.readyTick << 6));
  for (const w of sys.wars) mix(w.id ^ (w.attackers.length << 8) ^ (w.defenders.length << 16));
  for (const key of [...sys.capitulated.keys()].sort()) {
    const c = sys.capitulated.get(key)!;
    mix(key.charCodeAt(0) ^ (c.exiled ? 1 << 12 : 0) ^ (c.tick << 4));
  }
}

export { diploPairKey };
