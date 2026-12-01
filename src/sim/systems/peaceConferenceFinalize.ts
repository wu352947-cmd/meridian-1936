/**
 * Peace Conference AI Bidding (strict contiguity, zero enclaves), Finalization & Mock Allies-Win Preset.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { TICKS_PER_DAY } from '../core/ClockCalendar';
import type { SimNationSnapshot } from '../core/SnapshotCodec';
import { getCapitalProvince } from '../data/provinces1936';
import { getRegionDef } from '../data/regions1936';
import { removeWarById } from './diplomacyRuntime';
import type { DiplomacySystem } from './diplomacySystem';
import type { PeaceConferenceSystem } from './peaceConferenceSystem';
import { calcRegionAnnexCost, canVictorAnnexContiguously, getRegionNeighbors } from './peaceRegionGraph';
import type { WorldPoliticsState } from './worldPoliticsState';

export interface PeaceApplyHost {
  tick: number;
  nations: readonly SimNationSnapshot[];
  politics: WorldPoliticsState;
  diplomacy: DiplomacySystem;
  transferRegionTo: (regionId: number, toTag: string, addCore: boolean) => void;
  restoreLiberatedNation: (tag: string, regionIds: number[], liberatorTag: string) => void;
  setNationRegime: (tag: string, regime: SimNationSnapshot['regime']) => void;
  endWarPair: (a: string, b: string) => void;
  onTerritoryChanged: () => void;
  onDispatch: (kind: 'info' | 'alert', textZh: string, focusTag?: string) => void;
}

/** Deterministic AI round bidding — strictly obeys canVictorAnnexContiguously (zero landlocked enclaves). */
export function runPeaceAiRound(
  peace: PeaceConferenceSystem,
  politics: WorldPoliticsState,
  nations: readonly SimNationSnapshot[],
  skipPlayer = true,
): void {
  const conf = peace.active;
  if (!conf || conf.finalized) return;

  for (const part of conf.winners) {
    if (skipPlayer && part.tag === conf.playerTag) continue;
    const budgetCap = conf.round === 1 ? Math.floor(part.initialScore * 0.62) : part.initialScore;
    const vNat = nations.find((n) => n.tag === part.tag);

    // 1. Constitutional republics prioritize liberating annexed historic nations (POL, CZE, AUS, etc.)
    if (vNat?.regime === 'republic') {
      for (const lib of conf.liberatable) {
        if (lib.claimedBy || part.spentScore + lib.cost > budgetCap || part.remainingScore < lib.cost) continue;
        const r = peace.submitDemand(part.tag, 'liberate_nation', { targetTag: lib.tag }, politics, nations);
        if (r.ok) conf.aiLog.push(`第 ${conf.round} 轮：${part.tag} 提议解放复国 ${lib.tag}（-${lib.cost} 点）`);
      }
    }

    // 2. Annex contiguous border/nearby coastal regions (prefer land-adjacent, forbid distant overseas grabs)
    const cap = getCapitalProvince(part.tag);
    const maxClaims = conf.round === 1 ? 4 : 6;
    let madeProgress = true;
    let guard = 0;
    while (madeProgress && guard < maxClaims) {
      madeProgress = false;
      guard++;
      const candidates = conf.loserRegionIds
        .filter((rid) => !conf.claimedRegions.has(rid) && canVictorAnnexContiguously(part.tag, rid, conf.plannedOwnerByRegion))
        .map((rid) => {
          const def = getRegionDef(rid)!;
          const isCore = def.provinceIds.some((pid) => politics.hasCore(pid, part.tag));
          const cost = calcRegionAnnexCost(rid, isCore);
          let landAdj = false;
          for (const nb of getRegionNeighbors(rid)) {
            if (conf.plannedOwnerByRegion.get(nb) === part.tag) {
              landAdj = true;
              break;
            }
          }
          const dist = cap ? Math.round(Math.hypot(def.cx - cap.cx, def.cy - cap.cy)) : 600;
          return { rid, nameZh: def.nameZh, isCore, landAdj, dist, cost, facs: def.civ + def.mil + def.doc };
        })
        .filter((c) => (c.landAdj || c.dist <= 650) && part.spentScore + c.cost <= budgetCap && part.remainingScore >= c.cost)
        .sort(
          (a, b) =>
            Number(b.isCore) - Number(a.isCore) ||
            Number(b.landAdj) - Number(a.landAdj) ||
            a.dist - b.dist ||
            b.facs - a.facs ||
            a.rid - b.rid,
        );

      const pick = candidates[0];
      if (pick) {
        const r = peace.submitDemand(part.tag, 'annex_region', { regionId: pick.rid }, politics, nations);
        if (r.ok) {
          conf.aiLog.push(`第 ${conf.round} 轮：${part.tag} 认领吞并 ${pick.nameZh}（-${pick.cost} 点）`);
          madeProgress = true;
        }
      }
    }

    // 3. Round 2 (or spare budget): puppet remaining loser or take 5-year 20% industrial reparations
    for (const pup of conf.puppetable) {
      if (pup.claimedBy || part.spentScore + pup.cost > budgetCap || part.remainingScore < pup.cost) continue;
      const r = peace.submitDemand(part.tag, 'puppet_nation', { targetTag: pup.tag }, politics, nations);
      if (r.ok) {
        conf.aiLog.push(`第 ${conf.round} 轮：${part.tag} 将 ${pup.tag} 改组为阵营附庸（-${pup.cost} 点）`);
        break;
      }
    }
    for (const rep of conf.reparations) {
      if (rep.claimedBy || part.spentScore + rep.cost > budgetCap || part.remainingScore < rep.cost) continue;
      const r = peace.submitDemand(part.tag, 'war_reparations', { targetTag: rep.tag }, politics, nations);
      if (r.ok) {
        conf.aiLog.push(`第 ${conf.round} 轮：${part.tag} 征收 ${rep.tag} 五年 20% 工业赔款（-${rep.cost} 点）`);
        break;
      }
    }
  }
}

export function advancePeaceConferenceRound(
  peace: PeaceConferenceSystem,
  politics: WorldPoliticsState,
  nations: readonly SimNationSnapshot[],
): boolean {
  const conf = peace.active;
  if (!conf || conf.finalized || conf.round !== 1) return false;
  runPeaceAiRound(peace, politics, nations, true);
  conf.round = 2;
  return true;
}

export function finalizePeaceConference(
  peace: PeaceConferenceSystem,
  host: PeaceApplyHost,
): boolean {
  const conf = peace.active;
  if (!conf || conf.finalized) return false;

  // Complete any remaining AI Round 2 bids
  if (conf.round === 1) {
    runPeaceAiRound(peace, host.politics, host.nations, true);
    conf.round = 2;
  }
  runPeaceAiRound(peace, host.politics, host.nations, true);

  // 1. Liberations first so annexed historic nations are cleanly restored
  for (const dem of conf.demands) {
    if (dem.action === 'liberate_nation' && dem.targetTag) {
      const opt = conf.liberatable.find((l) => l.tag === dem.targetTag);
      if (opt) {
        const rids = opt.regionIds.filter((rid) => conf.plannedOwnerByRegion.get(rid) === opt.tag);
        if (rids.length > 0) {
          host.restoreLiberatedNation(opt.tag, rids, dem.victorTag);
          host.diplomacy.capitulated.delete(opt.tag);
        }
      }
    }
  }

  // 2. Contiguous region annexations
  for (const dem of conf.demands) {
    if (dem.action === 'annex_region' && dem.regionId !== undefined) {
      host.transferRegionTo(dem.regionId, dem.victorTag, false);
    }
  }

  // 3. Puppets (regime change + faction alignment + WorldPoliticsState puppet)
  for (const dem of conf.demands) {
    if (dem.action === 'puppet_nation' && dem.targetTag) {
      const vNat = host.nations.find((n) => n.tag === dem.victorTag);
      if (vNat) host.setNationRegime(dem.targetTag, vNat.regime);
      host.politics.setPuppet(dem.targetTag, dem.victorTag);
      const vFac = host.diplomacy.getFaction(dem.victorTag);
      if (vFac) host.diplomacy.joinFaction(dem.targetTag, vFac.id);
      host.diplomacy.capitulated.delete(dem.targetTag);
    }
  }

  // 4. Five-year 20% CIV reparations
  for (const dem of conf.demands) {
    if (dem.action === 'war_reparations' && dem.targetTag) {
      host.diplomacy.reparations.push({
        payerTag: dem.targetTag,
        receiverTag: dem.victorTag,
        sharePermille: 200,
        untilTick: host.tick + 1825 * TICKS_PER_DAY,
      });
    }
  }

  // 5. End hostilities & clear loser capitulation flags
  for (const w of conf.winners) {
    if (w.tag === conf.playerTag) peace.totalLiberationBonus += w.liberationVictoryBonus;
    for (const l of conf.losers) host.endWarPair(w.tag, l);
  }
  for (const l of conf.losers) host.diplomacy.capitulated.delete(l);
  removeWarById(host.diplomacy, conf.warId);

  conf.finalized = true;
  peace.active = null;
  host.diplomacy.revision += 1;
  host.onTerritoryChanged();
  host.onDispatch('alert', `《${conf.titleZh}》正式签字生效，欧洲战后新国界已完成重绘`, conf.playerTag);
  return true;
}
