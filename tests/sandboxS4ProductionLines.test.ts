import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/core/ClockCalendar';
import { FIXED_SCALE } from '../src/sim/core/FixedMath';
import { LEGACY_S3_RULES_CONFIG } from '../src/sim/core/RulesConfig';
import { SimEngine } from '../src/sim/core/SimEngine';
import { getEquipmentGenSpec } from '../src/sim/data/equipmentGenerations';
import { EQUIPMENT_SPECS } from '../src/sim/systems/industryTypes';
import { calcLineDailyUnitsFixed } from '../src/sim/systems/industryMath';

function advanceUntilTechCompleted(eng: SimEngine, tag: string, techId: string, maxDays = 600): number {
  const tech = eng.getTechSystemForTest();
  for (let day = 1; day <= maxDays; day++) {
    eng.stepMany(TICKS_PER_DAY);
    if (tech.isCompleted(tag, techId)) return day;
  }
  throw new Error(`Tech ${techId} did not complete for ${tag} within ${maxDays} days`);
}

describe('Sandbox S4 — Per-Generation Stockpile & Production Lines', () => {
  it('1. auto-upgrades ARM_EQ line after medium_tank_1939 unlocks, drops mastery by 10% (min 30%), and produces gen1 next day', () => {
    const eng = new SimEngine(19360101, 'GER');
    // Assign plenty of MIL factories to ARM_EQ so mastery grows visibly before tech finishes
    eng.applyImmediate({ tick: 0, actorTag: 'GER', type: 'SET_LINE_FACTORIES', payload: { eqType: 'ARM_EQ', factories: 6 } });
    // Start researching medium_tank_1939 (GER starts with light_tank_1936)
    eng.applyImmediate({ tick: 0, actorTag: 'GER', type: 'START_RESEARCH', payload: { techId: 'medium_tank_1939' } });

    const snap0 = eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ARM_EQ')!;
    expect(snap0.activeGen).toBe(0);
    expect(snap0.activeModelNameZh).toBe('二号战车');
    expect(snap0.stockByGenFixed[0]).toBe(snap0.stockpileFixed);
    expect(snap0.stockByGenFixed[1]).toBe(0);

    // Step day-by-day until the day BEFORE completion so we can measure exact mastery drop
    const tech = eng.getTechSystemForTest();
    let prevMastery = snap0.masteryPermille;
    let completedDay = 0;
    for (let day = 1; day <= 600; day++) {
      prevMastery = eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ARM_EQ')!.masteryPermille;
      eng.stepMany(TICKS_PER_DAY);
      if (tech.isCompleted('GER', 'medium_tank_1939')) {
        completedDay = day;
        break;
      }
    }
    expect(completedDay).toBeGreaterThan(80);
    expect(prevMastery).toBeGreaterThan(500);

    // Immediately on completion day: activeGen switched to 1 (三号战车), mastery dropped by ~100‰ (not reset to 0!),
    // gen1 stockpile is still 0 (that day's output was gen0), and daily preview uses gen1 cost (1150‰)
    const onDone = eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ARM_EQ')!;
    expect(onDone.activeGen).toBe(1);
    expect(onDone.maxUnlockedGen).toBe(1);
    expect(onDone.activeModelNameZh).toBe('三号战车');
    expect(onDone.activeModelYear).toBe(1939);
    expect(onDone.unitCostPermille).toBe(getEquipmentGenSpec('ARM_EQ', 1).unitCostPermille);
    expect(onDone.stockByGenFixed[1]).toBe(0);
    // Mastery grew 1 daily step then dropped 100‰ -> strictly below prevMastery by ~90-100‰, and well above 300‰ floor
    expect(onDone.masteryPermille).toBeLessThan(prevMastery - 80);
    expect(onDone.masteryPermille).toBeGreaterThan(300);

    // Next day (次日): new output goes into stockByGenFixed[1], gen0 bucket stays fixed, total === sum(buckets)
    const gen0Before = onDone.stockByGenFixed[0]!;
    const expectedNextDay = onDone.dailyUnitsFixed;
    expect(expectedNextDay).toBeGreaterThan(0);

    eng.stepMany(TICKS_PER_DAY);
    const nextDay = eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ARM_EQ')!;
    expect(nextDay.stockByGenFixed[0]).toBe(gen0Before);
    expect(nextDay.stockByGenFixed[1]).toBe(expectedNextDay);
    const sum = nextDay.stockByGenFixed.reduce((a, b) => a + b, 0);
    expect(nextDay.stockpileFixed).toBe(sum);

    // Verify gen1 unitCostPermille (1150‰) reduces daily output vs gen0 (1000‰) for identical mastery
    const outG0 = calcLineDailyUnitsFixed(EQUIPMENT_SPECS.ARM_EQ, 6, 500_000, 600, 1000, 1000, 1000);
    const outG1 = calcLineDailyUnitsFixed(EQUIPMENT_SPECS.ARM_EQ, 6, 500_000, 600, 1000, 1000, 1150);
    expect(outG1).toBeLessThan(outG0);
    expect(outG1).toBeGreaterThan(Math.floor((outG0 * 800) / FIXED_SCALE));
  });

  it('2. respects lockGen to stay on gen0 after tech unlock and drops mastery cleanly when unlocked', () => {
    const eng = new SimEngine(19360101, 'GER');
    eng.applyImmediate({ tick: 0, actorTag: 'GER', type: 'SET_LINE_FACTORIES', payload: { eqType: 'ARM_EQ', factories: 5 } });
    // Lock ARM_EQ at gen0 before researching medium_tank_1939
    eng.applyImmediate({ tick: 0, actorTag: 'GER', type: 'SET_LINE_LOCK_GEN', payload: { eqType: 'ARM_EQ', lockGen: 0 } });
    eng.applyImmediate({ tick: 0, actorTag: 'GER', type: 'START_RESEARCH', payload: { techId: 'medium_tank_1939' } });

    advanceUntilTechCompleted(eng, 'GER', 'medium_tank_1939');
    const afterTech = eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ARM_EQ')!;
    expect(afterTech.maxUnlockedGen).toBe(1);
    expect(afterTech.lockGen).toBe(0);
    expect(afterTech.activeGen).toBe(0);
    expect(afterTech.activeModelNameZh).toBe('二号战车');

    // Produce 2 more days while locked: output still enters gen0, gen1 stays 0
    const g0Before = afterTech.stockByGenFixed[0]!;
    eng.stepMany(TICKS_PER_DAY * 2);
    const lockedAfter = eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ARM_EQ')!;
    expect(lockedAfter.stockByGenFixed[0]).toBeGreaterThan(g0Before);
    expect(lockedAfter.stockByGenFixed[1]).toBe(0);

    // Clear lockGen -> switches to gen1 immediately with -100‰ mastery drop (floored at 300‰)
    const masteryBeforeUnlock = lockedAfter.masteryPermille;
    eng.applyImmediate({ tick: eng.tick, actorTag: 'GER', type: 'SET_LINE_LOCK_GEN', payload: { eqType: 'ARM_EQ', lockGen: null } });
    const unlocked = eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ARM_EQ')!;
    expect(unlocked.lockGen).toBeNull();
    expect(unlocked.activeGen).toBe(1);
    expect(unlocked.activeModelNameZh).toBe('三号战车');
    expect(unlocked.masteryPermille).toBe(Math.max(300, masteryBeforeUnlock - 100));

    // Next day produces gen1
    eng.stepMany(TICKS_PER_DAY);
    const nextSnap = eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ARM_EQ')!;
    expect(nextSnap.stockByGenFixed[1]).toBeGreaterThan(0);
  });

  it('3. disables generation switching and keeps all production in gen0 when RulesConfig.equipmentGenerations=false', () => {
    const eng = new SimEngine(19360101, 'GER', LEGACY_S3_RULES_CONFIG);
    eng.applyImmediate({ tick: 0, actorTag: 'GER', type: 'SET_LINE_FACTORIES', payload: { eqType: 'ARM_EQ', factories: 4 } });
    eng.applyImmediate({ tick: 0, actorTag: 'GER', type: 'START_RESEARCH', payload: { techId: 'medium_tank_1939' } });
    advanceUntilTechCompleted(eng, 'GER', 'medium_tank_1939');
    eng.stepMany(TICKS_PER_DAY * 2);

    const line = eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ARM_EQ')!;
    expect(line.activeGen).toBe(0);
    expect(line.unitCostPermille).toBe(1000);
    expect(line.stockByGenFixed[1]).toBe(0);
    expect(line.stockByGenFixed[0]).toBe(line.stockpileFixed);
  });
});
