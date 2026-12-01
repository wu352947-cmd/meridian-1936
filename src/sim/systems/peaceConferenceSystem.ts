/**
 * Two-Round Administrative-Region Peace Conference Engine (Carbon §4.14).
 * Enforces exact Peace Score conservation & strict contiguous-annexation (zero landlocked enclaves).
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import type { SimNationSnapshot } from '../core/SnapshotCodec';
import { getRegionDef, REGIONS_1936 } from '../data/regions1936';
import type { DiplomacySystem } from './diplomacySystem';
import type { WarContribution } from './diplomacyTypes';
import type {
  PeaceActionType,
  PeaceConferenceSnapshot,
  PeaceDemand,
  PeaceLiberateOption,
  PeacePuppetOption,
  PeaceRegionItem,
  PeaceReparationOption,
  PeaceScoreParticipant,
} from './peaceConferenceTypes';
import {
  calcRegionAnnexCost,
  canVictorAnnexContiguously,
  getRegionVp,
  isRegionCoastal,
} from './peaceRegionGraph';
import type { WorldPoliticsState } from './worldPoliticsState';

export interface PeaceOpenOptions {
  warId: number;
  titleZh: string;
  winners: string[];
  losers: string[];
  playerTag: string;
  nations: readonly SimNationSnapshot[];
  politics: WorldPoliticsState;
  getRegionOwner: (regionId: number) => string;
  contributions: Record<string, WarContribution>;
}

export interface PeaceConferenceState {
  id: number;
  titleZh: string;
  warId: number;
  round: 1 | 2;
  finalized: boolean;
  playerTag: string;
  winners: PeaceScoreParticipant[];
  losers: string[];
  loserRegionIds: number[];
  initialOwnerByRegion: Map<number, string>;
  plannedOwnerByRegion: Map<number, string>;
  claimedRegions: Map<number, { by: string; action: PeaceActionType }>;
  liberatable: PeaceLiberateOption[];
  puppetable: PeacePuppetOption[];
  reparations: PeaceReparationOption[];
  demands: PeaceDemand[];
  aiLog: string[];
  nextDemandId: number;
}

export class PeaceConferenceSystem {
  active: PeaceConferenceState | null = null;
  private nextConfId = 1;
  totalLiberationBonus = 0;

  reset(): void {
    this.active = null;
    this.nextConfId = 1;
    this.totalLiberationBonus = 0;
  }

  openConference(opts: PeaceOpenOptions): PeaceConferenceState {
    const losersSet = new Set(opts.losers);
    const initialOwnerByRegion = new Map<number, string>();
    const loserRegionIds: number[] = [];
    let totalRegionCost = 0;

    for (const r of REGIONS_1936) {
      const owner = opts.getRegionOwner(r.id);
      initialOwnerByRegion.set(r.id, owner);
      if (losersSet.has(owner)) {
        loserRegionIds.push(r.id);
        totalRegionCost += calcRegionAnnexCost(r.id, false);
      }
    }

    // Compute Peace Score strictly by 40% brigadesDestroyed + 40% vpCaptured + 20% bombingEscort
    const winTags = [...new Set(opts.winners)];
    let sumBrig = 0;
    let sumVp = 0;
    let sumAir = 0;
    for (const t of winTags) {
      const c = opts.contributions[t];
      if (c) {
        sumBrig += c.brigadesDestroyed;
        sumVp += c.vpCaptured;
        sumAir += c.bombingEscort;
      }
    }

    const activeWeightTotal = (sumBrig > 0 ? 400 : 0) + (sumVp > 0 ? 400 : 0) + (sumAir > 0 ? 200 : 0);
    const rawShares = winTags.map((t) => {
      const c = opts.contributions[t] ?? { brigadesDestroyed: 0, vpCaptured: 0, bombingEscort: 0 };
      if (activeWeightTotal <= 0) return Math.floor(1000 / Math.max(1, winTags.length));
      const wBrig = sumBrig > 0 ? (c.brigadesDestroyed * 400) / sumBrig : 0;
      const wVp = sumVp > 0 ? (c.vpCaptured * 400) / sumVp : 0;
      const wAir = sumAir > 0 ? (c.bombingEscort * 200) / sumAir : 0;
      return Math.max(50, Math.round(((wBrig + wVp + wAir) * 1000) / activeWeightTotal));
    });
    const shareSum = rawShares.reduce((a, b) => a + b, 0) || 1000;
    const normShares = rawShares.map((s) => Math.max(50, Math.floor((s * 1000) / shareSum)));
    const rem = 1000 - normShares.reduce((a, b) => a + b, 0);
    if (normShares.length > 0) normShares[0]! += rem;

    const pool = Math.max(420, Math.round(totalRegionCost * 1.35));
    const winners: PeaceScoreParticipant[] = winTags.map((tag, idx) => {
      const c = opts.contributions[tag] ?? { brigadesDestroyed: 0, vpCaptured: 0, bombingEscort: 0 };
      const initialScore = Math.max(100, Math.floor((pool * normShares[idx]!) / 1000));
      return {
        tag,
        initialScore,
        spentScore: 0,
        remainingScore: initialScore,
        brigadesDestroyed: c.brigadesDestroyed,
        vpCaptured: c.vpCaptured,
        bombingEscort: c.bombingEscort,
        sharePermille: normShares[idx]!,
        liberationVictoryBonus: 0,
      };
    });

    // Discover liberatable historic countries (regions originally owned in 1936 by a non-loser, now held by a loser)
    const libMap = new Map<string, number[]>();
    for (const rid of loserRegionIds) {
      const r = getRegionDef(rid)!;
      if (!losersSet.has(r.owner) && !winTags.includes(r.owner)) {
        const list = libMap.get(r.owner) ?? [];
        list.push(rid);
        libMap.set(r.owner, list);
      }
    }
    const liberatable: PeaceLiberateOption[] = [...libMap.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([tag, regionIds]) => ({
        tag,
        regionIds,
        cost: Math.max(40, regionIds.length * 16),
        claimedBy: null,
        victoryBonusIfRepublic: 150,
      }));

    const puppetable: PeacePuppetOption[] = opts.losers.map((tag) => {
      const cnt = loserRegionIds.filter((rid) => initialOwnerByRegion.get(rid) === tag).length;
      return { tag, remainingRegions: cnt, cost: Math.max(70, Math.min(180, cnt * 14)), claimedBy: null };
    });

    const reparations: PeaceReparationOption[] = opts.losers.map((tag) => {
      const n = opts.nations.find((x) => x.tag === tag);
      const civTransfer = Math.max(2, Math.floor(((n?.civ ?? 12) * 200) / 1000));
      return { tag, civTransfer, cost: 45, claimedBy: null };
    });

    this.active = {
      id: this.nextConfId++,
      titleZh: opts.titleZh,
      warId: opts.warId,
      round: 1,
      finalized: false,
      playerTag: opts.playerTag,
      winners,
      losers: opts.losers.slice(),
      loserRegionIds,
      initialOwnerByRegion,
      plannedOwnerByRegion: new Map(initialOwnerByRegion),
      claimedRegions: new Map(),
      liberatable,
      puppetable,
      reparations,
      demands: [],
      aiLog: [],
      nextDemandId: 1,
    };
    return this.active;
  }

  submitDemand(
    victorTag: string,
    action: PeaceActionType,
    target: { regionId?: number; targetTag?: string },
    politics: WorldPoliticsState,
    nations: readonly SimNationSnapshot[],
  ): { ok: boolean; reasonZh?: string } {
    const conf = this.active;
    if (!conf || conf.finalized) return { ok: false, reasonZh: '无进行中的和约会议' };
    const part = conf.winners.find((w) => w.tag === victorTag);
    if (!part) return { ok: false, reasonZh: '非本次战胜国' };

    if (action === 'annex_region') {
      const rid = target.regionId;
      if (rid === undefined || !conf.loserRegionIds.includes(rid)) return { ok: false, reasonZh: '非可割让战败行政区' };
      if (conf.claimedRegions.has(rid)) return { ok: false, reasonZh: '该行政区已被其他战胜国认领' };
      if (!canVictorAnnexContiguously(victorTag, rid, conf.plannedOwnerByRegion)) {
        return { ok: false, reasonZh: '违反连通性邻接约束：禁止吞并无港口内陆飞地' };
      }
      const rDef = getRegionDef(rid)!;
      const isCore = rDef.provinceIds.some((pid) => politics.hasCore(pid, victorTag));
      const cost = calcRegionAnnexCost(rid, isCore);
      if (part.remainingScore < cost) return { ok: false, reasonZh: `发言权点数不足（需 ${cost}）` };
      part.spentScore += cost;
      part.remainingScore -= cost;
      conf.plannedOwnerByRegion.set(rid, victorTag);
      conf.claimedRegions.set(rid, { by: victorTag, action });
      conf.demands.push({
        id: conf.nextDemandId++,
        round: conf.round,
        victorTag,
        action,
        regionId: rid,
        cost,
        summaryZh: `吞并 ${rDef.nameZh}${isCore ? '（核心半价）' : ''}`,
      });
      return { ok: true };
    }

    if (action === 'liberate_nation') {
      const opt = conf.liberatable.find((l) => l.tag === target.targetTag);
      if (!opt || opt.claimedBy) return { ok: false, reasonZh: '该国已被解放或不可解放' };
      const freeRids = opt.regionIds.filter((rid) => !conf.claimedRegions.has(rid));
      if (freeRids.length === 0) return { ok: false, reasonZh: '核心区已全被吞并' };
      if (part.remainingScore < opt.cost) return { ok: false, reasonZh: `发言权点数不足（需 ${opt.cost}）` };
      part.spentScore += opt.cost;
      part.remainingScore -= opt.cost;
      opt.claimedBy = victorTag;
      for (const rid of freeRids) {
        conf.plannedOwnerByRegion.set(rid, opt.tag);
        conf.claimedRegions.set(rid, { by: victorTag, action });
      }
      const vNat = nations.find((x) => x.tag === victorTag);
      if (vNat?.regime === 'republic') part.liberationVictoryBonus += opt.victoryBonusIfRepublic;
      conf.demands.push({
        id: conf.nextDemandId++,
        round: conf.round,
        victorTag,
        action,
        targetTag: opt.tag,
        cost: opt.cost,
        summaryZh: `解放复国 ${opt.tag}（${freeRids.length} 行政区）`,
      });
      return { ok: true };
    }

    if (action === 'puppet_nation') {
      const opt = conf.puppetable.find((p) => p.tag === target.targetTag);
      if (!opt || opt.claimedBy) return { ok: false, reasonZh: '该战败国已确立附庸归属' };
      if (part.remainingScore < opt.cost) return { ok: false, reasonZh: `发言权点数不足（需 ${opt.cost}）` };
      part.spentScore += opt.cost;
      part.remainingScore -= opt.cost;
      opt.claimedBy = victorTag;
      conf.demands.push({
        id: conf.nextDemandId++,
        round: conf.round,
        victorTag,
        action,
        targetTag: opt.tag,
        cost: opt.cost,
        summaryZh: `变更 ${opt.tag} 政体并纳为阵营附庸`,
      });
      return { ok: true };
    }

    if (action === 'war_reparations') {
      const opt = conf.reparations.find((r) => r.tag === target.targetTag);
      if (!opt || opt.claimedBy) return { ok: false, reasonZh: '该国赔款协议已签定' };
      if (part.remainingScore < opt.cost) return { ok: false, reasonZh: `发言权点数不足（需 ${opt.cost}）` };
      part.spentScore += opt.cost;
      part.remainingScore -= opt.cost;
      opt.claimedBy = victorTag;
      conf.demands.push({
        id: conf.nextDemandId++,
        round: conf.round,
        victorTag,
        action,
        targetTag: opt.tag,
        cost: opt.cost,
        summaryZh: `向 ${opt.tag} 征收五年 20% 工业赔款（+${opt.civTransfer} 民工）`,
      });
      return { ok: true };
    }
    return { ok: false, reasonZh: '未知议案类型' };
  }

  undoDemand(demandId: number, victorTag: string, nations: readonly SimNationSnapshot[]): boolean {
    const conf = this.active;
    if (!conf || conf.finalized) return false;
    const idx = conf.demands.findIndex((d) => d.id === demandId && d.victorTag === victorTag && d.round === conf.round);
    if (idx < 0) return false;
    const dem = conf.demands[idx]!;
    const part = conf.winners.find((w) => w.tag === victorTag);
    if (!part) return false;

    conf.demands.splice(idx, 1);
    part.spentScore -= dem.cost;
    part.remainingScore += dem.cost;

    if (dem.action === 'annex_region' && dem.regionId !== undefined) {
      conf.claimedRegions.delete(dem.regionId);
      conf.plannedOwnerByRegion.set(dem.regionId, conf.initialOwnerByRegion.get(dem.regionId) ?? '');
    } else if (dem.action === 'liberate_nation' && dem.targetTag) {
      const opt = conf.liberatable.find((l) => l.tag === dem.targetTag);
      if (opt) {
        opt.claimedBy = null;
        for (const rid of opt.regionIds) {
          if (conf.claimedRegions.get(rid)?.action === 'liberate_nation') {
            conf.claimedRegions.delete(rid);
            conf.plannedOwnerByRegion.set(rid, conf.initialOwnerByRegion.get(rid) ?? '');
          }
        }
        const vNat = nations.find((x) => x.tag === victorTag);
        if (vNat?.regime === 'republic') {
          part.liberationVictoryBonus = Math.max(0, part.liberationVictoryBonus - opt.victoryBonusIfRepublic);
        }
      }
    } else if (dem.action === 'puppet_nation' && dem.targetTag) {
      const opt = conf.puppetable.find((p) => p.tag === dem.targetTag);
      if (opt) opt.claimedBy = null;
    } else if (dem.action === 'war_reparations' && dem.targetTag) {
      const opt = conf.reparations.find((r) => r.tag === dem.targetTag);
      if (opt) opt.claimedBy = null;
    }
    return true;
  }

  getSnapshot(politics: WorldPoliticsState): PeaceConferenceSnapshot | null {
    const conf = this.active;
    if (!conf) return null;
    const regions: PeaceRegionItem[] = conf.loserRegionIds
      .map((rid) => {
        const rDef = getRegionDef(rid)!;
        const isCore = rDef.provinceIds.some((pid) => politics.hasCore(pid, conf.playerTag));
        const baseCost = calcRegionAnnexCost(rid, false);
        const playerCost = calcRegionAnnexCost(rid, isCore);
        const claim = conf.claimedRegions.get(rid) ?? null;
        const contiguous = canVictorAnnexContiguously(conf.playerTag, rid, conf.plannedOwnerByRegion);
        return {
          regionId: rid,
          nameZh: rDef.nameZh,
          currentOwner: conf.initialOwnerByRegion.get(rid) ?? rDef.owner,
          historicalOwner: rDef.owner,
          isCoastal: isRegionCoastal(rid),
          factories: rDef.civ + rDef.mil + rDef.doc,
          vp: getRegionVp(rid),
          baseCost,
          playerCost,
          isCoreForPlayer: isCore,
          claimedBy: claim?.by ?? null,
          claimAction: claim?.action ?? null,
          contiguousForPlayer: contiguous,
          blockedReasonZh: claim
            ? `已由 ${claim.by} 认领`
            : !contiguous
              ? '非邻接且无海港连通（禁造内陆飞地）'
              : null,
        };
      })
      .sort((a, b) => Number(b.contiguousForPlayer) - Number(a.contiguousForPlayer) || b.factories - a.factories || a.regionId - b.regionId);

    return {
      id: conf.id,
      titleZh: conf.titleZh,
      warId: conf.warId,
      round: conf.round,
      finalized: conf.finalized,
      playerTag: conf.playerTag,
      winners: conf.winners.map((w) => ({ ...w })),
      losers: conf.losers.slice(),
      regions,
      liberatable: conf.liberatable.map((l) => ({ ...l, regionIds: l.regionIds.slice() })),
      puppetable: conf.puppetable.map((p) => ({ ...p })),
      reparations: conf.reparations.map((r) => ({ ...r })),
      demands: conf.demands.map((d) => ({ ...d })),
      aiLog: conf.aiLog.slice(),
    };
  }
}

export type { DiplomacySystem };
