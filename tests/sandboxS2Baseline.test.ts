import { describe, expect, it } from 'vitest';
import { parseUrlHarness } from '../src/debug/urlHarness';
import { formatDateIso, YEAR_TICKS_365 } from '../src/sim/core/ClockCalendar';
import { LEGACY_S3_RULES_CONFIG } from '../src/sim/core/RulesConfig';
import { SimEngine } from '../src/sim/core/SimEngine';
import { STRESS_LATE_WAR_LABEL_ZH } from '../src/sim/systems/stressPresets';

/** Pre-optimization S1 reference hashes (HEAD 66bdedb) — MUST stay bit-identical after all S2 optimizations. */
export const S1_REF_HASH_1YR_GER = 'b10d03159ba3678d';
export const S1_REF_HASH_GER_POL_120T = '0533f5d56da9d1ea';
export const S1_REF_HASH_STRESS_INIT = '319aaad02d6166d8';
export const S1_REF_HASH_STRESS_20T = '5a3b31cd8ecf466b';

describe('Sandbox Batch S2 — Stress Preset & Pre/Post Optimization Hash Lock', () => {
  it('1. parses ?stress=late_war, ?perf=1, and ?expandStackProv in urlHarness', () => {
    const p = parseUrlHarness('?autotest=1&stress=late_war&perf=1&expandStackProv=245');
    expect(p.screen).toBe('game');
    expect(p.stress).toBe('late_war');
    expect(p.perf).toBe(true);
    expect(p.expandStackProv).toBe(245);
  });

  it('2. preserves exact S1 pre-optimization 1-year (1,460 tick) & GER_POL war state hashes', () => {
    const eng = new SimEngine(19360101, 'GER', LEGACY_S3_RULES_CONFIG);
    const t0 = performance.now();
    let worstDailyMs = 0;
    for (let i = 0; i < YEAR_TICKS_365; i++) {
      const s = performance.now();
      eng.stepTick();
      const dt = performance.now() - s;
      if (eng.tick % 4 === 0 && dt > worstDailyMs) worstDailyMs = dt;
    }
    const elapsed = performance.now() - t0;
    expect(eng.tick).toBe(YEAR_TICKS_365);
    expect(formatDateIso(eng.tick)).toBe('1936-12-31');
    expect(eng.computeStateHashHex()).toBe(S1_REF_HASH_1YR_GER);

    const warEng = new SimEngine(19360101, 'GER', LEGACY_S3_RULES_CONFIG);
    warEng.resetScenario({ scenarioId: '1936', countryTag: 'GER', seed: 19360101, mockWar: 'GER_POL', paused: true });
    warEng.stepMany(120);
    expect(warEng.computeStateHashHex()).toBe(S1_REF_HASH_GER_POL_120T);

    console.info(
      `[S2-bench 1yr] ${(elapsed / YEAR_TICKS_365).toFixed(3)} ms/tick, worstDaily=${worstDailyMs.toFixed(2)} ms, hash=${eng.computeStateHashHex()}`,
    );
  }, 30_000);

  it('3. builds synthetic late_war stress scenario (~600 divs / ~2,000 brigs / ~80 battles) deterministically', () => {
    expect(STRESS_LATE_WAR_LABEL_ZH).toContain('合成压力场景');

    const runStress = (startDate?: string) => {
      const eng = new SimEngine(19360101, 'GER', LEGACY_S3_RULES_CONFIG);
      eng.resetScenario({
        scenarioId: '1936',
        countryTag: 'GER',
        seed: 19360101,
        ...(startDate ? { startDate } : {}),
        stressPreset: 'late_war',
        paused: true,
      });
      const initHash = eng.computeStateHashHex();
      const army = eng.getArmySystemForTest();
      const combat = eng.getCombatSystemForTest();
      const initDivs = army.getAllDivisions().length;
      const initBrigs = army.getAllBrigades().length;
      const initBattles = combat.getActiveBattles().length;

      let worstDailyMs = 0;
      const t0 = performance.now();
      for (let i = 0; i < 20; i++) {
        const s = performance.now();
        eng.stepTick();
        const dt = performance.now() - s;
        if (eng.tick % 4 === 0 && dt > worstDailyMs) worstDailyMs = dt;
      }
      const elapsed = performance.now() - t0;
      return {
        dateIso: formatDateIso(eng.tick),
        initDivs,
        initBrigs,
        initBattles,
        initHash,
        endHash: eng.computeStateHashHex(),
        msPerTick: elapsed / 20,
        worstDailyMs,
      };
    };

    const r1 = runStress();
    const rDetA = runStress('1936-03-01');
    const rDetB = runStress('1936-03-01');

    expect(r1.initDivs).toBeGreaterThanOrEqual(550);
    expect(r1.initDivs).toBeLessThanOrEqual(660);
    expect(r1.initBrigs).toBeGreaterThanOrEqual(1900);
    expect(r1.initBrigs).toBeLessThanOrEqual(2200);
    expect(r1.initBattles).toBeGreaterThanOrEqual(75);
    expect(r1.initBattles).toBeLessThanOrEqual(85);
    expect(rDetA.initHash).toBe(rDetB.initHash);
    expect(rDetA.endHash).toBe(rDetB.endHash);
    expect(r1.initHash).toBe(S1_REF_HASH_STRESS_INIT);
    expect(r1.endHash).toBe(S1_REF_HASH_STRESS_20T);

    // Performance budget (2x margin; tightened after S2 sim optimizations)
    expect(r1.msPerTick).toBeLessThan(60);
    expect(r1.worstDailyMs).toBeLessThan(200);

    console.info(
      `[S2-bench stress] divs=${r1.initDivs} brigs=${r1.initBrigs} battles=${r1.initBattles} ` +
        `ms/tick=${r1.msPerTick.toFixed(2)} worstDaily=${r1.worstDailyMs.toFixed(2)} ms date=${r1.dateIso}`,
    );
  }, 45_000);
});
