/**
 * Batch 09 Capitulation Formula, Exile Resistance & Faction Collapse Detection (Carbon §4.14).
 * Formula: T_cap = clamp(0.20 - 0.15 * (Cohesion - 0.50), 0.08, 0.35)
 * Triggers at 00:00 daily boundary when controlled homeland core VP ratio < T_cap.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { clampInt } from '../core/FixedMath';
import type { SimNationSnapshot } from '../core/SnapshotCodec';
import { SIM_PROVINCES } from '../data/provinces1936';
import type { DiplomacySystem } from './diplomacySystem';
import type { WorldPoliticsState } from './worldPoliticsState';

export const BASE_MAJOR_TAGS: ReadonlySet<string> = new Set(['GER', 'GBR', 'FRA', 'SOV', 'ITA']);
export const NEW_MAJOR_FACTORY_THRESHOLD = 80;

export function isMajorPower(n: Pick<SimNationSnapshot, 'tag' | 'isMajor' | 'civ' | 'mil' | 'doc'>): boolean {
  return BASE_MAJOR_TAGS.has(n.tag) || n.isMajor || (n.civ + n.mil + n.doc) >= NEW_MAJOR_FACTORY_THRESHOLD;
}

/** Float version of §4.14 capitulation threshold for exact formula verification. */
export function calcCapitulationThreshold(cohesion01: number): number {
  return Math.max(0.08, Math.min(0.35, 0.20 - 0.15 * (cohesion01 - 0.50)));
}

/** Deterministic integer permille version of T_cap in [80, 350]. */
export function calcCapitulationThresholdPermille(cohesionPermille: number): number {
  const raw = 200 - Math.round((150 * (cohesionPermille - 500)) / 1000);
  return clampInt(raw, 80, 350);
}

export interface HomelandVpStatus {
  totalVp: number;
  controlledVp: number;
  heldPermille: number;
  primaryOccupier: string | null;
  homelandProvIds: number[];
}

export function computeHomelandCoreVp(
  tag: string,
  politics: WorldPoliticsState,
  getController: (provId: number) => string,
  isEnemyOf: (otherTag: string) => boolean,
): HomelandVpStatus {
  const ownedCore = SIM_PROVINCES.filter((p) => politics.getOwner(p.id) === tag && politics.hasCore(p.id, tag));
  const basePool = ownedCore.length > 0 ? ownedCore : SIM_PROVINCES.filter((p) => politics.getOwner(p.id) === tag);
  if (basePool.length === 0) {
    return { totalVp: 0, controlledVp: 0, heldPermille: 0, primaryOccupier: null, homelandProvIds: [] };
  }
  const metro = basePool.filter((p) => p.cy < 2520 && p.cx < 3100);
  const pool = metro.length >= 4 ? metro : basePool;

  let totalVp = 0;
  let controlledVp = 0;
  const occVpByTag = new Map<string, number>();

  for (const p of pool) {
    const w = Math.max(1, p.vp);
    totalVp += w;
    const ctrl = getController(p.id);
    if (!isEnemyOf(ctrl)) {
      controlledVp += w;
    } else {
      occVpByTag.set(ctrl, (occVpByTag.get(ctrl) ?? 0) + w);
    }
  }

  let primaryOccupier: string | null = null;
  let bestVp = -1;
  for (const [occ, vp] of [...occVpByTag.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (vp > bestVp) {
      bestVp = vp;
      primaryOccupier = occ;
    }
  }

  const heldPermille = totalVp <= 0 ? 0 : Math.floor((controlledVp * 1000) / totalVp);
  return {
    totalVp,
    controlledVp,
    heldPermille,
    primaryOccupier,
    homelandProvIds: pool.map((p) => p.id),
  };
}

export interface PeaceTriggerEvent {
  warId: number;
  winners: string[];
  losers: string[];
  triggerTag: string;
}

export interface CapitulationHost {
  tick: number;
  nations: readonly SimNationSnapshot[];
  politics: WorldPoliticsState;
  getController: (provId: number) => string;
  setController: (provId: number, ctrlTag: string) => void;
  areAtWar: (a: string, b: string) => boolean;
  getHostileTagsFor: (tag: string) => Set<string>;
  internNationArmy: (tag: string) => void;
  onDispatch: (kind: 'info' | 'alert', textZh: string, focusTag?: string) => void;
}

/** Check capitulations at 00:00 daily boundary; returns any wars whose losing side has zero remaining major powers. */
export function stepCapitulationDaily(
  sys: DiplomacySystem,
  host: CapitulationHost,
): { capitulatedNow: string[]; peaceTriggers: PeaceTriggerEvent[] } {
  const capitulatedNow: string[] = [];
  const peaceTriggers: PeaceTriggerEvent[] = [];

  for (const nation of host.nations) {
    const tag = nation.tag;
    if (!host.politics.countryExists(tag)) continue;
    if (sys.capitulated.has(tag)) continue;
    const foes = host.getHostileTagsFor(tag);
    if (foes.size === 0) continue;

    const status = computeHomelandCoreVp(tag, host.politics, host.getController, (c) => foes.has(c));
    if (status.totalVp <= 0 || !status.primaryOccupier) continue;

    const threshold = calcCapitulationThresholdPermille(nation.cohesionPermille);
    if (status.heldPermille >= threshold) continue;

    // Capitulate at 00:00!
    const occupier = status.primaryOccupier;
    for (const pid of status.homelandProvIds) {
      if (!foes.has(host.getController(pid))) {
        host.setController(pid, occupier);
      }
    }
    host.internNationArmy(tag);

    // Determine whether this country's faction/war side still has >= 1 uncapitulated Major Power
    const myFaction = sys.getFaction(tag);
    const activeWar = sys.wars.find((w) => w.attackers.includes(tag) || w.defenders.includes(tag)) ?? null;
    const sameSideTags = activeWar
      ? (activeWar.attackers.includes(tag) ? activeWar.attackers : activeWar.defenders)
      : myFaction
        ? myFaction.members
        : [tag];

    const remainingMajors = sameSideTags.filter((other) => {
      if (other === tag) return false;
      if (sys.capitulated.has(other)) return false;
      if (!host.politics.countryExists(other)) return false;
      const on = host.nations.find((x) => x.tag === other);
      return on ? isMajorPower(on) : false;
    });

    const exiled = remainingMajors.length > 0;
    sys.capitulated.set(tag, { occupierTag: occupier, exiled, tick: host.tick });
    capitulatedNow.push(tag);
    sys.revision += 1;

    if (exiled) {
      host.onDispatch(
        'alert',
        `${tag} 本土投降并转入流亡抵抗（残余核心 VP 低于 ${(threshold / 10).toFixed(1)}%），领土暂由 ${occupier} 军管`,
        tag,
      );
    } else {
      host.onDispatch(
        'alert',
        `${tag} 宣告投降！敌方阵营最后主要大国瓦解，立即召开《欧洲善后和约大会》`,
        tag,
      );
      if (activeWar) {
        const isAtt = activeWar.attackers.includes(tag);
        const winners = (isAtt ? activeWar.defenders : activeWar.attackers).filter(
          (t) => host.politics.countryExists(t) && !sys.capitulated.has(t),
        );
        const losers = isAtt ? activeWar.attackers.slice() : activeWar.defenders.slice();
        if (winners.length > 0 && !peaceTriggers.some((p) => p.warId === activeWar.id)) {
          peaceTriggers.push({ warId: activeWar.id, winners, losers, triggerTag: tag });
        }
      } else {
        peaceTriggers.push({ warId: 0, winners: [occupier], losers: [tag], triggerTag: tag });
      }
    }
  }

  return { capitulatedNow, peaceTriggers };
}
