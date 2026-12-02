/**
 * Synthetic late-war pressure preset (`?stress=late_war`) for Sandbox Batch S2.
 * 合成压力场景，非历史 OOB — solely for determinism, performance, and LOD stress testing.
 * Expands forces to ~600 divisions / ~2,000 brigades and ~80 simultaneous multi-front battles.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import type { BrigadeType } from '../data/brigadeTemplates';
import type { DivisionKind } from '../data/divisionKinds';
import { getSimProvince, SIM_PROVINCES } from '../data/provinces1936';
import type { ArmySystem } from './armySystem';
import { buildFrontlineOrder } from './armyOrderSystem';
import type { LandCombatSystem } from './landCombatSystem';

export const STRESS_LATE_WAR_DATE = '1939-09-01';
export const STRESS_LATE_WAR_LABEL_ZH = '合成压力场景（非历史 OOB）';

const AXIS_BLOC = new Set(['GER', 'ITA', 'HUN', 'ROM', 'BUL', 'FIN', 'SPA', 'SPR']);
const ALLIED_BLOC = new Set(['SOV', 'FRA', 'GBR', 'YUG', 'GRE', 'NOR', 'TUR', 'POR', 'IRN', 'SWE']);
const GER_CTRL = new Set(['AUS', 'CZE', 'HOL', 'BEL', 'LUX', 'DEN']);
const SOV_CTRL = new Set(['LIT', 'LAT', 'EST']);
const GBR_CTRL = new Set([133, 124]);

const QUOTAS: ReadonlyArray<[string, number, DivisionKind, readonly BrigadeType[]]> = [
  ['GER', 54, 'INF_DIV', ['INF', 'INF', 'INF', 'ART']],
  ['GER', 22, 'PZ_DIV', ['ARM', 'MOT', 'MOT', 'ART']],
  ['SOV', 66, 'INF_DIV', ['INF', 'INF', 'INF', 'ART']],
  ['SOV', 22, 'PZ_DIV', ['ARM', 'MOT', 'MOT', 'ART']],
  ['FRA', 22, 'INF_DIV', ['INF', 'INF', 'ART']],
  ['FRA', 6, 'PZ_DIV', ['ARM', 'MOT', 'ART']],
  ['GBR', 16, 'INF_DIV', ['INF', 'INF', 'ART']],
  ['GBR', 6, 'PZ_DIV', ['ARM', 'MOT', 'ART']],
  ['ITA', 18, 'INF_DIV', ['INF', 'INF', 'ART']],
  ['ITA', 6, 'MTN_DIV', ['MTN', 'MTN', 'ART']],
  ['ROM', 10, 'INF_DIV', ['INF', 'INF', 'ART']],
  ['HUN', 8, 'INF_DIV', ['INF', 'INF', 'ART']],
  ['FIN', 8, 'INF_DIV', ['INF', 'INF', 'ART']],
  ['YUG', 10, 'INF_DIV', ['INF', 'INF', 'ART']],
];

export function isValidStressPreset(raw: string | null | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() === 'late_war';
}

export interface StressPresetSummary {
  labelZh: string;
  divisions: number;
  brigades: number;
  battlesStarted: number;
}

export function applyLateWarStressPreset(
  army: ArmySystem,
  combat: LandCombatSystem,
  tick: number,
  onWarFlags?: (tag: string) => void,
): StressPresetSummary {
  // 1. Synthetic multi-front European control lines (non-historical stress test)
  for (const p of SIM_PROVINCES) {
    if (GER_CTRL.has(p.owner)) combat.setController(p.id, 'GER');
    else if (p.owner === 'POL' || p.owner === 'DNZ') combat.setController(p.id, p.cx < 2135 ? 'GER' : 'SOV');
    else if (SOV_CTRL.has(p.owner)) combat.setController(p.id, 'SOV');
    else if (GBR_CTRL.has(p.id)) combat.setController(p.id, 'GBR');
  }
  for (const a of AXIS_BLOC) {
    army.setGeneralMobilization(a, true);
    onWarFlags?.(a);
    for (const b of ALLIED_BLOC) combat.declareWar(a, b);
  }
  for (const b of ALLIED_BLOC) {
    army.setGeneralMobilization(b, true);
    onWarFlags?.(b);
  }

  // 2. Collect border contacts & provinces per active controller
  const borderByCtrl = new Map<string, number[]>();
  const allByCtrl = new Map<string, number[]>();
  const contacts: Array<{ target: number; def: string; fromPid: number; atk: string }> = [];

  for (const p of SIM_PROVINCES) {
    const ctrl = combat.getController(p.id);
    (allByCtrl.get(ctrl) ?? allByCtrl.set(ctrl, []).get(ctrl)!).push(p.id);
    if (!AXIS_BLOC.has(ctrl) && !ALLIED_BLOC.has(ctrl)) continue;
    const hostileNb = p.neighbors.find((nid) => combat.areAtWar(ctrl, combat.getController(nid)));
    if (hostileNb !== undefined) {
      (borderByCtrl.get(ctrl) ?? borderByCtrl.set(ctrl, []).get(ctrl)!).push(p.id);
      contacts.push({ target: p.id, def: ctrl, fromPid: hostileNb, atk: combat.getController(hostileNb) });
    }
  }

  // 3. Top up existing divisions & synthetically expand to ~600 divisions / ~2,000 brigades
  for (const d of army.getAllDivisions()) {
    if (!AXIS_BLOC.has(d.owner) && !ALLIED_BLOC.has(d.owner)) continue;
    const want = d.owner === 'GER' || d.owner === 'SOV' ? 4 : 3;
    while (d.brigadeIds.length < want) {
      army.appendBrigadeToDivision(d.id, d.kind === 'PZ_DIV' ? 'MOT' : 'INF');
    }
  }
  for (const [tag, count, kind, slots] of QUOTAS) {
    const pool = borderByCtrl.get(tag) ?? allByCtrl.get(tag) ?? [];
    if (pool.length === 0) continue;
    const suf = kind === 'PZ_DIV' ? '装甲师' : kind === 'MTN_DIV' ? '山地师' : '步兵师';
    for (let i = 0; i < count; i++) {
      army.spawnExpansionDivision({
        owner: tag, nameZh: `压力合成第${i + 1}${suf}`, kind, cadre: 'active',
        fillCapPermille: 1000, startStrengthPermille: 1000, provinceId: pool[i % pool.length]!,
        slots, sourceId: 'synthetic_stress_late_war', verified: false,
      });
    }
  }

  // 4. Distribute divisions onto active fronts & reset readiness
  const cursor = new Map<string, number>();
  for (const d of army.getAllDivisions()) {
    const pool = borderByCtrl.get(d.owner) ?? allByCtrl.get(d.owner);
    if (!pool || pool.length === 0) continue;
    const idx = cursor.get(d.owner) ?? 0;
    cursor.set(d.owner, idx + 1);
    const pid = pool[idx % pool.length]!;
    for (const bid of d.brigadeIds) {
      const b = army.getBrigade(bid);
      if (!b) continue;
      b.provinceId = pid; b.path = []; b.moveTargetProvId = null; b.moveProgressFixed = 0;
      b.moveEdgeCostFixed = 0; b.inCombatBattleId = null; b.retreating = false;
      b.manualOverride = false; b.orgPermille = 1000; b.strengthPermille = 1000;
      b.entrenchPermille = 180; b.planPermille = 150;
    }
  }

  // 5. Launch ~80 simultaneous battles (dedicating fresh brigades per battle so all 80 sustain combat)
  const poolByOwner = new Map<string, number[]>();
  for (const b of army.getAllBrigades()) {
    (poolByOwner.get(b.owner) ?? poolByOwner.set(b.owner, []).get(b.owner)!).push(b.id);
  }
  const usedCursor = new Map<string, number>();
  const takeBrigades = (owner: string, n: number, pid: number) => {
    const list = poolByOwner.get(owner) ?? [];
    let cur = usedCursor.get(owner) ?? 0;
    const out: number[] = [];
    while (out.length < n && cur < list.length) {
      const bid = list[cur++]!;
      const b = army.getBrigade(bid);
      if (b) { b.provinceId = pid; b.manualOverride = true; out.push(bid); }
    }
    usedCursor.set(owner, cur);
    while (out.length < n) {
      const nb = army.spawnBrigadeForTest(owner, 'INF', pid, null, 1000, 1000);
      nb.entrenchPermille = 160; nb.manualOverride = true;
      out.push(nb.id);
    }
    return out;
  };

  let battlesStarted = 0;
  for (const c of contacts.slice(0, 80)) {
    takeBrigades(c.def, 4, c.target);
    const atkIds = takeBrigades(c.atk, 4, c.fromPid);
    let ok = false;
    for (const aid of atkIds) {
      const ab = army.getBrigade(aid);
      if (ab && combat.startOrJoinAttack(ab, c.target, tick, army) === 'started') ok = true;
    }
    if (ok) battlesStarted += 1;
  }

  // Bind major frontlines & arrows so frontline/arrow systems stay active under stress
  for (const [owner, target] of [['GER', 'SOV'], ['GER', 'FRA'], ['SOV', 'GER']] as const) {
    const fl = buildFrontlineOrder(owner, target, combat.getController);
    const a = army.getArmiesFor(owner).find((x) => !x.frontline);
    if (fl && a) {
      a.frontline = fl;
      const tgt = getSimProvince(fl.borderPairs[0]!.enemyProvId);
      if (tgt) army.setOffensiveArrow(owner, a.id, fl.borderPairs[0]!.friendlyProvId, tgt.id, 0, 0, combat.getController);
    }
  }
  combat.scanPockets(army);
  return { labelZh: STRESS_LATE_WAR_LABEL_ZH, divisions: army.getAllDivisions().length, brigades: army.getAllBrigades().length, battlesStarted };
}
