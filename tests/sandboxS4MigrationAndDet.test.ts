import { describe, expect, it } from 'vitest';
import { formatDateIso, TICKS_PER_DAY, YEAR_TICKS_365 } from '../src/sim/core/ClockCalendar';
import { DEFAULT_RULES_CONFIG, LEGACY_S3_RULES_CONFIG } from '../src/sim/core/RulesConfig';
import {
  migrateArmySaveState,
  SAVE_SCHEMA_VERSION,
  type LegacySavePayload,
} from '../src/sim/core/SaveMigration';
import { SimEngine } from '../src/sim/core/SimEngine';

/** S1/S2/S3 1-year (1,460 tick) reference hash for seed=19360101 GER with S4 flags disabled. */
export const S3_REF_HASH_1YR_GER = 'b10d03159ba3678d';
/** S4 1-year (1,460 tick) reference hash for seed=19360101 GER with default S4 flags enabled. */
export const S4_REF_HASH_1YR_GER = 'b48df86cfb83f5b8';

describe('Sandbox S4 — Save Migration v4→v5, Legacy Hash Lock & S4 Determinism/Perf', () => {
  it('1. migrates v4 save to v5 (stockpile->gen0, eqGenMilli=0, lockGen=null), loads and runs 60 days deterministically', () => {
    expect(SAVE_SCHEMA_VERSION).toBe(5);

    // Build a realistic v4 save using S3 rules path (single stockpileFixed, no stockByGen/lockGen/eqGenMilli)
    const s3Src = new SimEngine(19360101, 'GER', LEGACY_S3_RULES_CONFIG);
    s3Src.stepMany(10 * TICKS_PER_DAY);
    const exported = s3Src.exportSaveState();
    const legacyV4: LegacySavePayload = {
      version: 4,
      armies: exported.armies,
      brigades: exported.brigades.map(({ eqGenMilli: _drop, ...rest }) => rest),
      divisions: exported.divisions,
      armyGroups: exported.armyGroups,
      divisionTemplates: exported.divisionTemplates,
      training: exported.training,
      overseasPools: exported.overseasPools,
      overseasRecalls: exported.overseasRecalls,
      generalMobilizedTags: exported.generalMobilizedTags,
      industryLines: Object.fromEntries(
        Object.entries(exported.industryLines ?? {}).map(([tag, lines]) => [
          tag,
          lines.map((l) => ({
            type: l.type,
            factories: l.factories,
            masteryMicro: l.masteryMicro,
            masteryMaxMicro: l.masteryMaxMicro,
            stockpileFixed: l.stockpileFixed,
          })),
        ]),
      ),
    };

    const migrated = migrateArmySaveState(legacyV4);
    expect(migrated.version).toBe(5);
    expect(migrated.migratedFromVersion).toBe(4);
    expect(migrated.brigades.length).toBeGreaterThan(500);

    // Every migrated brigade has eqGenMilli initialized strictly to 0 across required types
    for (const b of migrated.brigades) {
      expect(b.eqGenMilli).toBeDefined();
      for (const v of Object.values(b.eqGenMilli!)) expect(v).toBe(0);
    }

    // Every migrated production line puts 100% stockpileFixed in gen0, higher buckets 0, lockGen = null
    const gerLines = migrated.industryLines!.GER!;
    expect(gerLines.length).toBe(7);
    for (const l of gerLines) {
      expect(l.lockGen).toBeNull();
      expect(l.activeGen).toBe(0);
      expect(l.stockByGen[0]).toBe(l.stockpileFixed);
      for (let g = 1; g < l.stockByGen.length; g++) expect(l.stockByGen[g]).toBe(0);
    }

    // Load v4 save into TWO fresh S4 SimEngine instances, run 60 days each -> bit-identical hashes
    const run60FromV4 = () => {
      const eng = new SimEngine(19360101, 'GER', DEFAULT_RULES_CONFIG);
      eng.importSaveState(legacyV4);
      eng.applyImmediate({ tick: eng.tick, actorTag: 'GER', type: 'START_RESEARCH', payload: { techId: 'inf_weapons_1' } });
      eng.stepMany(60 * TICKS_PER_DAY);
      return {
        hash: eng.computeStateHashHex(),
        tick: eng.tick,
        armStock: eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ARM_EQ')!.stockpileFixed,
      };
    };
    const rA = run60FromV4();
    const rB = run60FromV4();
    expect(rA.tick).toBe(60 * TICKS_PER_DAY);
    expect(rA.hash).toBe(rB.hash);
    expect(rA.armStock).toBe(rB.armStock);

    // Round-trip v5 preserves custom eqGenMilli, multi-gen stockByGen, and lockGen
    const v5Src = new SimEngine(19360101, 'GER', DEFAULT_RULES_CONFIG);
    v5Src.getIndustrySystemForTest().addEquipmentImmediate('GER', 'ARM_EQ', 42, 1);
    v5Src.applyImmediate({ tick: 0, actorTag: 'GER', type: 'SET_LINE_LOCK_GEN', payload: { eqType: 'ARM_EQ', lockGen: 0 } });
    const firstArm = v5Src.getArmySystemForTest().getAllBrigades().find((b) => b.owner === 'GER' && b.template === 'ARM')!;
    firstArm.eqGenMilli = { INF_EQ: 500, MOT_EQ: 0, ARM_EQ: 1600 };
    const v5Payload = v5Src.exportSaveState();

    const v5Dst = new SimEngine(19360101, 'GER', DEFAULT_RULES_CONFIG);
    v5Dst.importSaveState(v5Payload);
    const dstArm = v5Dst.getArmySystemForTest().getBrigade(firstArm.id)!;
    expect(dstArm.eqGenMilli?.ARM_EQ).toBe(1600);
    const dstLine = v5Dst.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ARM_EQ')!;
    expect(dstLine.lockGen).toBe(0);
    expect(Math.floor(dstLine.stockByGenFixed[1]! / 1000)).toBe(42);
  }, 30_000);

  it('2. matches S3 1-year reference hash bit-identically when both S4 flags are disabled', () => {
    const eng = new SimEngine(19360101, 'GER', LEGACY_S3_RULES_CONFIG);
    expect(eng.getRulesConfig()).toEqual({ equipmentGenerations: false, supplyWeights: false });
    eng.stepMany(YEAR_TICKS_365);
    expect(formatDateIso(eng.tick)).toBe('1936-12-31');
    expect(eng.computeStateHashHex()).toBe(S3_REF_HASH_1YR_GER);
  }, 30_000);

  it('3. produces bit-identical 1-year hashes with S4 flags enabled and keeps S2 late_war perf within budget', () => {
    const run1YrS4 = () => {
      const eng = new SimEngine(19360101, 'GER', DEFAULT_RULES_CONFIG);
      expect(eng.getRulesConfig()).toEqual({ equipmentGenerations: true, supplyWeights: true });
      eng.stepMany(YEAR_TICKS_365);
      return eng.computeStateHashHex();
    };
    const h1 = run1YrS4();
    const h2 = run1YrS4();
    expect(h1).toBe(h2);
    expect(h1).toBe(S4_REF_HASH_1YR_GER);
    expect(h1).not.toBe(S3_REF_HASH_1YR_GER);
    console.info(`[S4-ref 1yr GER default] hash=${h1}`);

    // Verify S2 late_war stress perf budget STILL passes with S4 default flags ON
    const stress = new SimEngine(19360101, 'GER', DEFAULT_RULES_CONFIG);
    stress.resetScenario({
      scenarioId: '1936',
      countryTag: 'GER',
      seed: 19360101,
      stressPreset: 'late_war',
      paused: true,
    });
    let worstDailyMs = 0;
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      const s = performance.now();
      stress.stepTick();
      const dt = performance.now() - s;
      if (stress.tick % 4 === 0 && dt > worstDailyMs) worstDailyMs = dt;
    }
    const msPerTick = (performance.now() - t0) / 20;
    expect(msPerTick).toBeLessThan(60);
    expect(worstDailyMs).toBeLessThan(200);
    console.info(`[S4-bench stress] ms/tick=${msPerTick.toFixed(2)} worstDaily=${worstDailyMs.toFixed(2)} ms`);
  }, 45_000);
});
