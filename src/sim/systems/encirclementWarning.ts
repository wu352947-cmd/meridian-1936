/**
 * Deterministic Daily Encirclement Warning Scanner (Tarjan articulation-point cut analysis)
 * and lightweight AI gap-reinforcement / pull-back response (Combat Batch B §4).
 * Pure TypeScript — zero DOM/PIXI dependencies; O(V + E) per nation at war.
 */
import { getCapitalProvince, getSimProvince, SIM_PROVINCES } from '../data/provinces1936';
import { assignBrigadePath } from './armyMovement';
import type { ControllerResolver } from './armyOrderSystem';
import type { ArmySystem } from './armySystem';
import type { BrigadeState } from './armyTypes';
import type { EncirclementWarningSnap } from './combatTypes';
import { ENCIRCLE_WARNING_MAX_GAP } from './encirclementDefines';

/**
 * Scan all nations at war for critical single-province bottlenecks (articulation points)
 * where losing <= ENCIRCLE_WARNING_MAX_GAP enemy-adjacent province disconnects >=1 brigade
 * from the capital/port network. Strictly deterministic O(V + E).
 */
export function scanEncirclementWarnings(
  brigades: readonly BrigadeState[],
  getController: ControllerResolver,
  atWarTags: ReadonlySet<string>,
  areAtWar: (a: string, b: string) => boolean,
  maxGap: number = ENCIRCLE_WARNING_MAX_GAP,
): EncirclementWarningSnap[] {
  if (maxGap < 1 || atWarTags.size === 0) return [];
  const warnings: EncirclementWarningSnap[] = [];
  let nextId = 1;

  // Single O(V + B) bucketing pass across warring nations
  const provsByCtrl = new Map<string, (typeof SIM_PROVINCES)[number][]>();
  for (let i = 0; i < SIM_PROVINCES.length; i++) {
    const p = SIM_PROVINCES[i]!;
    const ctrl = getController(p.id);
    if (!atWarTags.has(ctrl)) continue;
    let list = provsByCtrl.get(ctrl);
    if (!list) { list = []; provsByCtrl.set(ctrl, list); }
    list.push(p);
  }
  const brigsByOwner = new Map<string, BrigadeState[]>();
  for (let i = 0; i < brigades.length; i++) {
    const b = brigades[i]!;
    if (!atWarTags.has(b.owner)) continue;
    let list = brigsByOwner.get(b.owner);
    if (!list) { list = []; brigsByOwner.set(b.owner, list); }
    list.push(b);
  }

  for (const tag of [...atWarTags].sort()) {
    const ownProvs = provsByCtrl.get(tag);
    if (!ownProvs || ownProvs.length < 3) continue;
    const tagBrigs = brigsByOwner.get(tag);
    if (!tagBrigs || tagBrigs.length === 0) continue;

    const cap = getCapitalProvince(tag);
    const anchor =
      cap && getController(cap.id) === tag
        ? cap
        : [...ownProvs].sort((a, b) => b.vp - a.vp || a.id - b.id)[0]!;

    // 1. BFS capital-connected main component & record enemy adjacency
    const adj = new Map<number, number[]>();
    const mainSet = new Set<number>([anchor.id]);
    const enemyAdjTag = new Map<number, string>();
    const q: number[] = [anchor.id];
    let qHead = 0;
    let totalMainPorts = anchor.isCoastal ? 1 : 0;

    while (qHead < q.length) {
      const pid = q[qHead++]!;
      const p = getSimProvince(pid)!;
      const ownNbs: number[] = [];
      const enemyCounts = new Map<string, number>();
      for (const nid of p.neighbors) {
        const ctrl = getController(nid);
        if (ctrl === tag) {
          ownNbs.push(nid);
          if (!mainSet.has(nid)) {
            mainSet.add(nid);
            if (getSimProvince(nid)?.isCoastal) totalMainPorts += 1;
            q.push(nid);
          }
        } else if (areAtWar(tag, ctrl)) {
          enemyCounts.set(ctrl, (enemyCounts.get(ctrl) ?? 0) + 1);
        }
      }
      ownNbs.sort((a, b) => a - b);
      adj.set(pid, ownNbs);
      if (enemyCounts.size > 0) {
        const topEnemy = [...enemyCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
        enemyAdjTag.set(pid, topEnemy);
      }
    }
    if (enemyAdjTag.size === 0) continue;

    const brigsByProv = new Map<number, number[]>();
    for (let i = 0; i < tagBrigs.length; i++) {
      const b = tagBrigs[i]!;
      if (!mainSet.has(b.provinceId)) continue;
      const list = brigsByProv.get(b.provinceId) ?? [];
      list.push(b.id);
      brigsByProv.set(b.provinceId, list);
    }
    if (brigsByProv.size === 0) continue;

    // 2. Iterative/recursive Tarjan DFS from anchor to find cut-off subtrees per articulation node
    const disc = new Map<number, number>();
    const low = new Map<number, number>();
    const subProvs = new Map<number, number[]>();
    const subPorts = new Map<number, number>();
    let timer = 0;

    interface CandidateWarn {
      gapProvId: number;
      attackerTag: string;
      threatenedProvIds: number[];
      threatenedBrigadeIds: number[];
    }
    const rawCands: CandidateWarn[] = [];

    const dfs = (u: number, parent: number): void => {
      timer += 1;
      disc.set(u, timer);
      low.set(u, timer);
      const uProvs = [u];
      let uPorts = getSimProvince(u)?.isCoastal ? 1 : 0;
      const cutOffChildren: number[] = [];

      for (const v of adj.get(u) ?? []) {
        if (v === parent) continue;
        if (!disc.has(v)) {
          dfs(v, u);
          const lv = low.get(v)!;
          if (lv < low.get(u)!) low.set(u, lv);
          const childProvs = subProvs.get(v)!;
          for (const cp of childProvs) uProvs.push(cp);
          uPorts += subPorts.get(v)!;
          if (u !== anchor.id && lv >= disc.get(u)!) {
            cutOffChildren.push(v);
          }
        } else {
          const dv = disc.get(v)!;
          if (dv < low.get(u)!) low.set(u, dv);
        }
      }
      subProvs.set(u, uProvs);
      subPorts.set(u, uPorts);

      const attackerTag = enemyAdjTag.get(u);
      if (!attackerTag || cutOffChildren.length === 0) return;

      const uPort = getSimProvince(u)?.isCoastal ? 1 : 0;
      const threatenedProvs: number[] = [];
      const threatenedBrigs: number[] = [];

      for (const cv of cutOffChildren) {
        const cProvs = subProvs.get(cv)!;
        const cPorts = subPorts.get(cv)!;
        const anchorSidePorts = totalMainPorts - uPort - cPorts;
        // If both isolated subtree and anchor side retain coastal ports, sea link prevents encirclement
        if (cPorts > 0 && anchorSidePorts > 0) continue;

        let childHasBrigs = false;
        for (const pid of cProvs) {
          const bs = brigsByProv.get(pid);
          if (bs && bs.length > 0) {
            childHasBrigs = true;
            threatenedBrigs.push(...bs);
          }
        }
        if (childHasBrigs) {
          for (const pid of cProvs) threatenedProvs.push(pid);
        }
      }

      if (threatenedBrigs.length > 0) {
        threatenedProvs.sort((a, b) => a - b);
        threatenedBrigs.sort((a, b) => a - b);
        rawCands.push({
          gapProvId: u,
          attackerTag,
          threatenedProvIds: threatenedProvs,
          threatenedBrigadeIds: threatenedBrigs,
        });
      }
    };

    dfs(anchor.id, -1);

    // Deduplicate identical or strict-subset threatened brigade sets (keep primary higher-value bottleneck)
    rawCands.sort(
      (a, b) =>
        b.threatenedBrigadeIds.length - a.threatenedBrigadeIds.length ||
        a.threatenedProvIds.length - b.threatenedProvIds.length ||
        a.gapProvId - b.gapProvId,
    );
    const keptBrigSets: Array<ReadonlySet<number>> = [];
    for (const c of rawCands) {
      const isSubset = keptBrigSets.some((sup) => c.threatenedBrigadeIds.every((id) => sup.has(id)));
      if (isSubset) continue;
      keptBrigSets.push(new Set(c.threatenedBrigadeIds));
      const gp = getSimProvince(c.gapProvId)!;
      warnings.push({
        id: nextId++,
        victimTag: tag,
        attackerTag: c.attackerTag,
        gapProvId: c.gapProvId,
        gapProvNameZh: gp.nameZh,
        threatenedProvIds: c.threatenedProvIds,
        threatenedBrigadeIds: c.threatenedBrigadeIds,
        brigadeCount: c.threatenedBrigadeIds.length,
        gapCount: 1,
        cx: gp.cx,
        cy: gp.cy,
      });
    }
  }

  return warnings;
}

/**
 * Lightweight deterministic AI reaction to encirclement warnings:
 * Non-player brigades inside a threatened salient pull back to reinforce the gap province
 * (or evacuate through it toward capital-side friendly neighbors).
 */
export function applyAiEncirclementWarningResponse(
  warnings: readonly EncirclementWarningSnap[],
  playerTag: string,
  army: ArmySystem,
  getController: ControllerResolver,
  getSpeedMod: (tag: string) => number,
): number {
  let moved = 0;
  for (const w of warnings) {
    if (w.victimTag === playerTag) continue;
    const gapProv = getSimProvince(w.gapProvId);
    if (!gapProv) continue;
    const threatenedSet = new Set(w.threatenedProvIds);
    // Find safe exit behind gap province (capital-side friendly neighbor outside threatened salient)
    const safeRear = gapProv.neighbors
      .filter((nid) => getController(nid) === w.victimTag && !threatenedSet.has(nid))
      .sort((a, b) => a - b)[0];

    const gapDefenders = army
      .getAllBrigades()
      .filter((b) => b.owner === w.victimTag && b.provinceId === w.gapProvId).length;
    const destProvId = gapDefenders >= 2 && safeRear !== undefined ? safeRear : w.gapProvId;

    const brigs = w.threatenedBrigadeIds
      .map((id) => army.getBrigade(id))
      .filter(
        (b): b is BrigadeState =>
          b !== undefined && !b.manualOverride && b.inCombatBattleId === null && !b.retreating,
      )
      .sort((a, b) => a.id - b.id);

    for (const b of brigs.slice(0, 2)) {
      if (b.provinceId === destProvId || b.moveTargetProvId === destProvId) continue;
      const spd = army.getArmySpeedMod(b.owner, b.armyId, getSpeedMod(b.owner));
      if (assignBrigadePath(b, destProvId, spd, false, undefined, getController)) {
        moved += 1;
      }
    }
  }
  return moved;
}
