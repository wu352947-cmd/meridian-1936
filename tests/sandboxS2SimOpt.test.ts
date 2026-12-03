import { describe, expect, it } from 'vitest';
import { YEAR_TICKS_365 } from '../src/sim/core/ClockCalendar';
import { LEGACY_S3_RULES_CONFIG } from '../src/sim/core/RulesConfig';
import { SimEngine } from '../src/sim/core/SimEngine';
import { getSimProvince } from '../src/sim/data/provinces1936';

const S1_REF_HASH_1YR_GER = 'b10d03159ba3678d';
const S1_REF_HASH_GER_POL_120T = '0533f5d56da9d1ea';

describe('Sandbox Batch S2 — Idle Brigade Skip, Spatial Index & Batched Land Combat', () => {
  it('1. skips settled non-moving / non-combat brigades in 6-hour stepping while preserving daily systems', () => {
    const eng = new SimEngine(19360101, 'GER');
    // Step 40 days so stationary brigades reach base entrenchment cap (180‰)
    eng.stepMany(160);
    const army = eng.getArmySystemForTest();
    const stats = army.getActiveBrigadeStats();

    expect(stats.total).toBeGreaterThanOrEqual(560);
    expect(stats.moving).toBe(0);
    expect(stats.skippedIdle).toBeGreaterThan(stats.total * 0.9);

    // Ordering 1 division to march activates ONLY its brigades for 6-hour movement
    const gerDiv = army.getDivisionsFor('GER')[0]!;
    const anchor = army.getBrigade(gerDiv.brigadeIds[0]!)!;
    const nbId = getSimProvince(anchor.provinceId)!.neighbors.find((nid) => getSimProvince(nid)?.owner === 'GER')!;
    expect(army.marchBrigades('GER', gerDiv.brigadeIds, nbId, 0)).toBe(gerDiv.brigadeIds.length);

    eng.stepTick();
    const afterStats = army.getActiveBrigadeStats();
    expect(afterStats.moving).toBe(gerDiv.brigadeIds.length);
    expect(afterStats.skippedIdle).toBeGreaterThan(afterStats.total - gerDiv.brigadeIds.length - 4);
  });

  it('2. resolves batched land combat with lazy battle snapshots & exact breakdown materialization', () => {
    const eng = new SimEngine(19360101, 'GER', LEGACY_S3_RULES_CONFIG);
    eng.resetScenario({ scenarioId: '1936', countryTag: 'GER', seed: 19360101, mockWar: 'GER_POL', paused: true });

    // Advance 6 ticks during active combat and verify snapshots materialize cleanly with full breakdown factors
    eng.stepMany(6);
    const snap = eng.getCombatSnapshot();
    expect(snap.battles.length).toBeGreaterThan(0);
    for (const bt of snap.battles) {
      const atkUnits = [...bt.attackerFront, ...bt.attackerSupport];
      const defUnits = [...bt.defenderFront, ...bt.defenderSupport];
      expect(atkUnits.length).toBeGreaterThan(0);
      expect(defUnits.length).toBeGreaterThan(0);
      expect(atkUnits[0]!.breakdown.factors.length).toBeGreaterThanOrEqual(8);
      expect(bt.advantageScore).toBeGreaterThanOrEqual(-99);
      expect(bt.advantageScore).toBeLessThanOrEqual(99);
    }

    // Complete 120 ticks and verify bit-exact match with S1 pre-optimization war hash
    eng.stepMany(114);
    expect(eng.computeStateHashHex()).toBe(S1_REF_HASH_GER_POL_120T);
  });

  it('3. preserves exact S1 1-year state hash and skips majority of non-engaged brigades under late_war stress', () => {
    const eng1yr = new SimEngine(19360101, 'GER', LEGACY_S3_RULES_CONFIG);
    eng1yr.stepMany(YEAR_TICKS_365);
    expect(eng1yr.computeStateHashHex()).toBe(S1_REF_HASH_1YR_GER);

    const stress = new SimEngine(19360101, 'GER');
    stress.resetScenario({
      scenarioId: '1936',
      countryTag: 'GER',
      seed: 19360101,
      startDate: '1936-03-01',
      stressPreset: 'late_war',
      paused: true,
    });
    stress.stepMany(20);
    const sStats = stress.getArmySystemForTest().getActiveBrigadeStats();
    expect(sStats.total).toBeGreaterThanOrEqual(1900);
    expect(sStats.skippedIdle).toBeGreaterThan(1000);
  }, 30_000);
});
