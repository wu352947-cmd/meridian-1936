/**
 * Builds serializable DiplomacySnapshot for F2 DiplomacyDrawer and M4 Diplomacy Map Lens.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { TICKS_PER_DAY } from '../core/ClockCalendar';
import { buildActionsStatus, type DiploActionHost } from './diplomacyActions';
import { NEUTRAL_BUFFER_TAGS } from './diplomacyScoring';
import type { DiplomacySystem } from './diplomacySystem';
import type { BilateralSnap, DiplomacySnapshot } from './diplomacyTypes';

export function buildDiplomacySnapshot(
  sys: DiplomacySystem,
  playerTag: string,
  host: DiploActionHost,
): DiplomacySnapshot {
  const relations: BilateralSnap[] = [];
  for (const n of host.nations) {
    if (n.tag === playerTag) continue;
    const tag = n.tag;
    const rec = sys.relations.get(playerTag < tag ? `${playerTag}:${tag}` : `${tag}:${playerTag}`);
    const isPlayerA = playerTag < tag;
    const fac = sys.getFaction(tag);
    const cap = sys.capitulated.get(tag) ?? null;
    const ult = sys.ultimatums.find((u) => u.attackerTag === playerTag && u.targetTag === tag) ?? null;
    const ultDaysLeft =
      ult && host.tick < ult.readyTick
        ? Math.max(1, Math.ceil((ult.readyTick - host.tick) / TICKS_PER_DAY))
        : ult
          ? 0
          : null;
    const napDenounceDaysLeft =
      rec?.napDenounceReadyTick !== null && rec?.napDenounceReadyTick !== undefined
        ? Math.max(0, Math.ceil((rec.napDenounceReadyTick - host.tick) / TICKS_PER_DAY))
        : null;

    relations.push({
      tag,
      regime: n.regime,
      isMajor: n.isMajor,
      exists: host.politics.countryExists(tag),
      capitulated: cap !== null,
      exiled: cap?.exiled ?? false,
      occupiedBy: cap?.occupierTag ?? null,
      overlordTag: host.politics.getOverlord(tag),
      factionId: fac?.id ?? null,
      factionNameZh: fac?.nameZh ?? null,
      opinion: sys.getOpinion(playerTag, tag),
      atWar: host.areAtWar(playerTag, tag),
      improving: rec ? (isPlayerA ? rec.improvingByA : rec.improvingByB) : false,
      hasNap: host.politics.hasNonAggression(playerTag, tag),
      napDenounceDaysLeft,
      hasMilAccessFromTarget: sys.hasMilAccess(playerTag, tag),
      grantedMilAccessToTarget: sys.hasMilAccess(tag, playerTag),
      guaranteedByPlayer: host.politics.hasGuarantee(playerTag, tag),
      guaranteesPlayer: host.politics.hasGuarantee(tag, playerTag),
      embargoByPlayer: sys.isEmbargoed(playerTag, tag),
      embargoByTarget: sys.isEmbargoed(tag, playerTag),
      lendLeaseActive: sys.lendLeases.some((l) => l.senderTag === playerTag && l.recipientTag === tag),
      ultimatumDaysLeft: ultDaysLeft,
      ultimatumReady: Boolean(ult && host.tick >= ult.readyTick),
      neutralBuffer: NEUTRAL_BUFFER_TAGS.has(tag),
      actions: buildActionsStatus(sys, playerTag, tag, host),
    });
  }

  const milAccessAll: Array<[string, string]> = [];
  for (const rec of sys.relations.values()) {
    if (rec.milAccessAtoB) milAccessAll.push([rec.tagA, rec.tagB]);
    if (rec.milAccessBtoA) milAccessAll.push([rec.tagB, rec.tagA]);
  }
  milAccessAll.sort((a, b) => `${a[0]}:${a[1]}`.localeCompare(`${b[0]}:${b[1]}`));

  return {
    revision: sys.revision,
    playerTag,
    crisisPermille: host.crisisPermille,
    factions: [...sys.factions.values()].map((f) => ({ ...f, members: f.members.slice() })),
    wars: sys.wars.map((w) => ({
      ...w,
      attackers: w.attackers.slice(),
      defenders: w.defenders.slice(),
      contributions: { ...w.contributions },
    })),
    ultimatums: sys.ultimatums.map((u) => ({ ...u })),
    pendingGuaranteeCalls: sys.pendingGuaranteeCalls.map((c) => ({ ...c })),
    reparations: sys.reparations.map((r) => ({ ...r })),
    exiledTags: [...sys.capitulated.entries()].filter(([, v]) => v.exiled).map(([k]) => k).sort(),
    capitulatedTags: [...sys.capitulated.keys()].sort(),
    relations,
    guaranteesAll: host.politics.getAllGuarantees(),
    milAccessAll,
  };
}
