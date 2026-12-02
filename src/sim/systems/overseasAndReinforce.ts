/**
 * Sandbox Batch S1: Overseas/Far East division recall countdowns and
 * daily brigade strength reinforcement bounded by peacetime fillCapPermille
 * (lifted to 1000‰ on war or general mobilization). Pure TS, zero DOM/PIXI.
 */
import { BRIGADE_TEMPLATES } from '../data/brigadeTemplates';
import {
  DAILY_REINFORCE_STEP_PERMILLE,
  getDefaultDivisionSlots,
  type DivisionKind,
  WARTIME_FILL_CAP_PERMILLE,
} from '../data/divisionKinds';
import { getCapitalProvince, getOwnerProvinces, getSimProvince } from '../data/provinces1936';
import type {
  BrigadeState,
  DivisionState,
  OverseasPoolState,
  OverseasRecallOrderState,
} from './armyTypes';
import { calcOverseasMaxRecallable, getEffectiveDivisionFillCap } from './divisionHelpers';

export interface RecalledDivisionEvent {
  owner: string;
  divisionId: number;
  nameZh: string;
  kind: DivisionKind;
  regionZh: string;
  provinceNameZh: string;
}

export function resolveRecallDeployProvince(owner: string, requestedProvId?: number): number | null {
  if (typeof requestedProvId === 'number') {
    const p = getSimProvince(requestedProvId);
    if (p && p.owner === owner) return p.id;
  }
  const cap = getCapitalProvince(owner);
  if (cap) return cap.id;
  const ports = getOwnerProvinces(owner)
    .filter((p) => p.isCoastal)
    .sort((a, b) => b.vp - a.vp || a.id - b.id);
  return ports[0]?.id ?? getOwnerProvinces(owner)[0]?.id ?? null;
}

export function createOverseasRecallOrder(opts: {
  id: number;
  owner: string;
  pools: OverseasPoolState[];
  regionZh?: string;
  kind?: DivisionKind;
  deployProvId?: number;
}): OverseasRecallOrderState | null {
  const pool = opts.pools.find(
    (p) => p.owner === opts.owner && (!opts.regionZh || p.regionZh === opts.regionZh),
  );
  if (!pool) return null;

  const maxRecallable = calcOverseasMaxRecallable(pool);
  if (pool.recalledCount >= maxRecallable) return null;

  const stock = opts.kind
    ? pool.divisions.find((s) => s.kind === opts.kind && s.count > 0)
    : pool.divisions.find((s) => s.count > 0);
  if (!stock) return null;

  const deployProvId = resolveRecallDeployProvince(opts.owner, opts.deployProvId);
  if (deployProvId === null) return null;

  const slots = getDefaultDivisionSlots(stock.kind, 'cadre');
  const cadreManpower = slots.reduce(
    (sum, t) => sum + Math.floor((BRIGADE_TEMPLATES[t].manpower * 600) / 1000),
    0,
  );
  stock.count -= 1;
  pool.recalledCount += 1;
  pool.manpower = Math.max(0, pool.manpower - cadreManpower);

  return {
    id: opts.id,
    owner: opts.owner,
    regionZh: pool.regionZh,
    kind: stock.kind,
    remainingDays: pool.recallDays,
    totalDays: pool.recallDays,
    deployProvId,
  };
}

export function advanceOverseasRecallsDaily(
  orders: OverseasRecallOrderState[],
): { remaining: OverseasRecallOrderState[]; arrived: OverseasRecallOrderState[] } {
  const remaining: OverseasRecallOrderState[] = [];
  const arrived: OverseasRecallOrderState[] = [];
  for (const ord of orders) {
    ord.remainingDays -= 1;
    if (ord.remainingDays <= 0) arrived.push(ord);
    else remaining.push(ord);
  }
  return { remaining, arrived };
}

/**
 * Daily brigade strength reinforcement (NOT combat math):
 * - Supplied, idle/marching, non-encircled brigades recover up to effective fillCapPermille.
 * - Peacetime cap: active 850‰, cadre/mixed 600‰, territorial 350‰.
 * - Wartime or General Mobilization lifts cap to 1000‰.
 * - Strictly bounded by available domestic manpower pool.
 */
export function stepBrigadeReinforcementDaily(
  brigades: readonly BrigadeState[],
  divisionById: ReadonlyMap<number, DivisionState>,
  isMobilized: (tag: string) => boolean,
  getAvailableManpower: (tag: string) => number,
): number {
  const spentMpByTag = new Map<string, number>();
  let reinforcedCount = 0;

  for (const b of brigades) {
    if (b.inCombatBattleId !== null || b.retreating || b.encircled) continue;
    if (b.supplyStatus !== 'ok') continue;

    const div = b.divisionId !== null ? divisionById.get(b.divisionId) : undefined;
    const cap = div ? getEffectiveDivisionFillCap(div, isMobilized(b.owner)) : WARTIME_FILL_CAP_PERMILLE;
    if (b.strengthPermille >= cap) continue;

    const tmplMp = BRIGADE_TEMPLATES[b.template].manpower;
    const alreadySpent = spentMpByTag.get(b.owner) ?? 0;
    const availMp = Math.max(0, getAvailableManpower(b.owner) - alreadySpent);
    if (availMp <= 0) continue;

    let delta = Math.min(DAILY_REINFORCE_STEP_PERMILLE, cap - b.strengthPermille);
    let needMp = Math.floor((tmplMp * delta) / 1000);
    if (needMp > availMp) {
      delta = Math.floor((availMp * 1000) / tmplMp);
      needMp = Math.floor((tmplMp * delta) / 1000);
    }
    if (delta <= 0) continue;

    b.strengthPermille = Math.min(cap, b.strengthPermille + delta);
    spentMpByTag.set(b.owner, alreadySpent + needMp);
    reinforcedCount += 1;
  }
  return reinforcedCount;
}
