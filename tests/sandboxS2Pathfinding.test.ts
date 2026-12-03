import { describe, expect, it } from 'vitest';
import { YEAR_TICKS_365 } from '../src/sim/core/ClockCalendar';
import { LEGACY_S3_RULES_CONFIG } from '../src/sim/core/RulesConfig';
import { SimEngine } from '../src/sim/core/SimEngine';
import { getCapitalProvince, getOwnerProvinces, getSimProvince } from '../src/sim/data/provinces1936';
import { findLandPath } from '../src/sim/systems/pathfinding';

const S1_REF_HASH_1YR_GER = 'b10d03159ba3678d';

describe('Sandbox Batch S2 — Division-Shared Pathfinding & Deterministic Path Cache', () => {
  it('1. shares a single A* search across brigades of the same division and matches per-brigade paths identically', () => {
    const engShared = new SimEngine(19360101, 'GER');
    const engPerBrig = new SimEngine(19360101, 'GER');
    engPerBrig.setLegacyPathMode(true);

    const armyS = engShared.getArmySystemForTest();
    const armyL = engPerBrig.getArmySystemForTest();
    const gerProvs = getOwnerProvinces('GER');
    const startPid = getCapitalProvince('GER')!.id;
    const goalPid = gerProvs.find((p) => p.id !== startPid && Math.hypot(p.cx - getSimProvince(startPid)!.cx, p.cy - getSimProvince(startPid)!.cy) > 120)!.id;

    // Spawn a 4-brigade INF_DIV [INF, INF, INF, ART] in both engines at startPid
    const divS = armyS.spawnExpansionDivision({
      owner: 'GER', nameZh: '测试第1步兵师', kind: 'INF_DIV', cadre: 'active',
      provinceId: startPid, slots: ['INF', 'INF', 'INF', 'ART'], sourceId: 'test', verified: true,
    });
    const divL = armyL.spawnExpansionDivision({
      owner: 'GER', nameZh: '测试第1步兵师', kind: 'INF_DIV', cadre: 'active',
      provinceId: startPid, slots: ['INF', 'INF', 'INF', 'ART'], sourceId: 'test', verified: true,
    });

    armyS.pathCache.reset();
    const movedS = armyS.marchBrigades('GER', divS.brigadeIds, goalPid, 0);
    const movedL = armyL.marchBrigades('GER', divL.brigadeIds, goalPid, 0);
    expect(movedS).toBe(4);
    expect(movedL).toBe(4);

    // Every brigade in the division gets the exact same path as uncached per-brigade A*
    for (let i = 0; i < 4; i++) {
      const bS = armyS.getBrigade(divS.brigadeIds[i]!)!;
      const bL = armyL.getBrigade(divL.brigadeIds[i]!)!;
      expect(bS.path.length).toBeGreaterThan(1);
      expect(bS.path).toEqual(bL.path);
      expect(bS.moveEdgeCostFixed).toBe(bL.moveEdgeCostFixed);
    }

    // Only ONE A* miss occurred for all 4 brigades in the division!
    const stats = armyS.getPathCacheStats();
    expect(stats.misses).toBe(1);

    // Marching a second division between the same start & goal hits the persistent cache (0 extra misses)
    const divS2 = armyS.spawnExpansionDivision({
      owner: 'GER', nameZh: '测试第2步兵师', kind: 'INF_DIV', cadre: 'active',
      provinceId: startPid, slots: ['INF', 'INF', 'ART'], sourceId: 'test', verified: true,
    });
    expect(armyS.marchBrigades('GER', divS2.brigadeIds, goalPid, 0)).toBe(3);
    expect(armyS.getPathCacheStats().misses).toBe(1);
    expect(armyS.getPathCacheStats().hits).toBeGreaterThanOrEqual(1);
  });

  it('2. invalidates deterministic path cache immediately when province controller changes', () => {
    const eng = new SimEngine(19360101, 'GER');
    const army = eng.getArmySystemForTest();
    const combat = eng.getCombatSystemForTest();

    // Pick a 3+ province GER path so we can block an intermediate province via controller flip
    const gerProvs = getOwnerProvinces('GER');
    let startPid = 0;
    let goalPid = 0;
    let initialPath: number[] = [];
    outer: for (let i = 0; i < gerProvs.length; i++) {
      for (let j = i + 1; j < gerProvs.length; j++) {
        const res = findLandPath({ startProvId: gerProvs[i]!.id, goalProvId: gerProvs[j]!.id, ownerTag: 'GER', speedTenth: 40 });
        if (res && res.path.length >= 4) {
          startPid = gerProvs[i]!.id;
          goalPid = gerProvs[j]!.id;
          initialPath = res.path;
          break outer;
        }
      }
    }
    expect(initialPath.length).toBeGreaterThanOrEqual(4);

    const div = army.spawnExpansionDivision({
      owner: 'GER', nameZh: '缓存失效测试师', kind: 'INF_DIV', cadre: 'active',
      provinceId: startPid, slots: ['INF', 'ART'], sourceId: 'test', verified: true,
    });
    const vBefore = army.getPathCacheStats().rulesVersion;
    expect(army.marchBrigades('GER', div.brigadeIds, goalPid, 0, undefined, combat.getController)).toBe(2);
    expect(army.getBrigade(div.brigadeIds[0]!)!.path).toEqual(initialPath);

    // Flip an intermediate province on the cached path to POL (blocking peaceful GER transit)
    const blockedMid = initialPath[1]!;
    combat.setController(blockedMid, 'POL');
    const statsAfter = army.getPathCacheStats();
    expect(statsAfter.rulesVersion).toBeGreaterThan(vBefore);
    expect(statsAfter.entries).toBe(0);

    // Re-pathing MUST NOT traverse the now-hostile/foreign intermediate province
    for (const bid of div.brigadeIds) {
      const b = army.getBrigade(bid)!;
      b.provinceId = startPid;
      b.path = [];
    }
    const movedAfter = army.marchBrigades('GER', div.brigadeIds, goalPid, 0, undefined, combat.getController);
    if (movedAfter > 0) {
      expect(army.getBrigade(div.brigadeIds[0]!)!.path).not.toContain(blockedMid);
    }
  });

  it('3. produces bit-exact 1-year state hash matching legacyPath=true and S1 baseline reference', () => {
    const optEng = new SimEngine(19360101, 'GER', LEGACY_S3_RULES_CONFIG);
    optEng.stepMany(YEAR_TICKS_365);

    const legEng = new SimEngine(19360101, 'GER', LEGACY_S3_RULES_CONFIG);
    legEng.setLegacyPathMode(true);
    legEng.stepMany(YEAR_TICKS_365);

    expect(optEng.computeStateHashHex()).toBe(legEng.computeStateHashHex());
    expect(optEng.computeStateHashHex()).toBe(S1_REF_HASH_1YR_GER);
  }, 30_000);
});
