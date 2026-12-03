import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/core/ClockCalendar';
import { FIXED_SCALE } from '../src/sim/core/FixedMath';
import { SimEngine } from '../src/sim/core/SimEngine';
import { getSimProvince } from '../src/sim/data/provinces1936';
import { ENCIRCLED_SURRENDER_DAYS } from '../src/sim/systems/encirclementDefines';

describe('Sandbox S4 — Capture & Combat Loss by Equipment Generation', () => {
  it('1. credits captured loot at floor(eqGenMilli/1000) capped at victor maxUnlockedGen + 1', () => {
    const eng = new SimEngine(19390905, 'GER');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'GER',
      seed: 19390905,
      mockWar: 'GER_POL_POCKET',
      paused: true,
    });

    const army = eng.getArmySystemForTest();
    const ind = eng.getIndustrySystemForTest();
    for (const eq of ['INF_EQ', 'ART_EQ', 'MOT_EQ', 'ARM_EQ'] as const) {
      eng.applyImmediate({ tick: 0, actorTag: 'GER', type: 'SET_LINE_FACTORIES', payload: { eqType: eq, factories: 0 } });
    }

    const pocket = eng.getCombatSnapshot().pockets.find((p) => p.owner === 'POL')!;
    const pocketProv = army.getBrigade(pocket.brigadeIds[0]!)!.provinceId;
    const elitePolArm = army.spawnBrigadeForTest('POL', 'ARM', pocketProv, null, 900, 1000);
    elitePolArm.eqGenMilli = { INF_EQ: 1900, MOT_EQ: 1200, ARM_EQ: 2800 };
    eng.getCombatSystemForTest().scanPockets(army);

    // GER has maxUnlockedGen = 0 for ARM_EQ -> captured gen 2.8 (floor=2) caps at 0 + 1 = gen1
    expect(ind.getLineMaxUnlockedGen('GER', 'ARM_EQ')).toBe(0);
    expect(Math.floor(ind.getStockByGenFixed('GER', 'ARM_EQ')[1]! / FIXED_SCALE)).toBe(0);
    expect(Math.floor(ind.getStockByGenFixed('GER', 'ARM_EQ')[2]! / FIXED_SCALE)).toBe(0);

    // Step exact ENCIRCLED_SURRENDER_DAYS (check right after surrender before next day's retrofit drains gen1 stock)
    eng.stepMany(ENCIRCLED_SURRENDER_DAYS * TICKS_PER_DAY);
    expect(army.getBrigade(elitePolArm.id)).toBeUndefined();

    // 15% of 50 ARM_EQ = 7 tanks captured into gen1 (capped from raw gen2 by victor maxUnlocked 0 + 1 = 1)
    const armAfter = ind.getStockByGenFixed('GER', 'ARM_EQ').map((v) => Math.floor(v / FIXED_SCALE));
    expect(armAfter[1]!).toBeGreaterThanOrEqual(7);
    expect(armAfter[2]!).toBe(0);
  });

  it('2. allows capturing up to gen2 once victor unlocks gen1 (maxUnlockedGen + 1 = 2)', () => {
    const eng = new SimEngine(19390906, 'GER');
    eng.applyImmediate({ tick: 0, actorTag: 'GER', type: 'START_RESEARCH', payload: { techId: 'medium_tank_1939' } });
    const tech = eng.getTechSystemForTest();
    for (let d = 0; d < 600; d++) {
      eng.stepMany(TICKS_PER_DAY);
      if (tech.isCompleted('GER', 'medium_tank_1939')) break;
    }
    expect(tech.isCompleted('GER', 'medium_tank_1939')).toBe(true);

    const ind = eng.getIndustrySystemForTest();
    expect(ind.getLineMaxUnlockedGen('GER', 'ARM_EQ')).toBe(1);
    eng.applyImmediate({ tick: eng.tick, actorTag: 'GER', type: 'SET_LINE_FACTORIES', payload: { eqType: 'ARM_EQ', factories: 0 } });

    const army = eng.getArmySystemForTest();
    const combat = eng.getCombatSystemForTest();
    eng.declareMockWar('GER', 'POL');

    // Surround inland province 389 using its exact topological neighbors so it is a true isolated pocket
    const p389 = getSimProvince(389)!;
    combat.setController(p389.id, 'POL');
    for (const nb of p389.neighbors) combat.setController(nb, 'GER');

    const trappedArm = army.spawnBrigadeForTest('POL', 'ARM', p389.id, null, 900, 1000);
    trappedArm.eqGenMilli = { INF_EQ: 0, MOT_EQ: 0, ARM_EQ: 2700 };
    combat.scanPockets(army);
    expect(trappedArm.encircled).toBe(true);

    const g2Before = Math.floor(ind.getStockByGenFixed('GER', 'ARM_EQ')[2]! / FIXED_SCALE);
    for (let d = 0; d < ENCIRCLED_SURRENDER_DAYS + 1; d++) {
      eng.stepMany(TICKS_PER_DAY);
      if (!army.getBrigade(trappedArm.id)) break;
    }
    expect(army.getBrigade(trappedArm.id)).toBeUndefined();

    const g2After = Math.floor(ind.getStockByGenFixed('GER', 'ARM_EQ')[2]! / FIXED_SCALE);
    expect(g2After - g2Before).toBeGreaterThanOrEqual(7);
  });

  it('3. records combat equipment losses into per-generation buckets matching brigade eqGenMilli', () => {
    const eng = new SimEngine(19390907, 'GER');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'GER',
      seed: 19390907,
      mockWar: 'GER_POL_HOLD',
      paused: true,
    });

    const army = eng.getArmySystemForTest();
    const combat = eng.getCombatSystemForTest();

    // Put all POL brigades at gen 1.5 so any POL combat loss in this mock war isolates the gen1/gen2 proportional split cleanly
    const polDefs = army.getAllBrigades().filter((b) => b.owner === 'POL' && b.provinceId === 390);
    for (const extra of polDefs.slice(1)) army.removeBrigade(extra.id);
    const loneDef = polDefs[0] ?? army.spawnBrigadeForTest('POL', 'INF', 390, null, 1000, 1000);
    loneDef.template = 'INF';
    loneDef.strengthPermille = 1000;
    loneDef.orgPermille = 1000;
    loneDef.entrenchPermille = 0;
    for (const pb of army.getAllBrigades()) {
      if (pb.owner === 'POL') pb.eqGenMilli = { INF_EQ: 1500, ART_EQ: 1500, MOT_EQ: 1500, ARM_EQ: 1500 };
    }

    for (let i = 0; i < 4; i++) {
      const a = army.spawnBrigadeForTest('GER', 'ARM', 245, null, 1000, 1000);
      a.eqGenMilli = { INF_EQ: 2000, MOT_EQ: 2000, ARM_EQ: 2000 };
      a.manualOverride = true;
      expect(combat.startOrJoinAttack(a, 390, eng.tick, army)).toBe('started');
    }
    for (let i = 0; i < 2; i++) {
      const art = army.spawnBrigadeForTest('GER', 'ART', 245, null, 1000, 1000);
      art.eqGenMilli = { INF_EQ: 2000, ART_EQ: 2000 };
      art.manualOverride = true;
      expect(combat.startOrJoinAttack(art, 390, eng.tick, army)).toBe('started');
    }

    eng.stepMany(8);

    const polTot = combat.getDestroyedEquipment('POL');
    const polByGen = combat.getDestroyedEquipmentByGen('POL');

    // POL INF_EQ losses from gen 1.5 defender must land in gen1 & gen2 (not gen0!) and sum to total
    expect(polTot.INF_EQ ?? 0).toBeGreaterThan(0);
    const polInfArr = polByGen.INF_EQ!;
    expect(polInfArr[0]).toBe(0);
    expect(polInfArr[1]! + polInfArr[2]!).toBe(polTot.INF_EQ);
    expect(polInfArr[1]!).toBeGreaterThan(0);
    expect(polInfArr[2]!).toBeGreaterThan(0);
  });
});
