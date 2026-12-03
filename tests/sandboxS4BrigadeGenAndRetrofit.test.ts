import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/core/ClockCalendar';
import { FIXED_SCALE } from '../src/sim/core/FixedMath';
import { SimEngine } from '../src/sim/core/SimEngine';
import { getCapitalProvince } from '../src/sim/data/provinces1936';
import { computeUnitCombatBreakdown } from '../src/sim/systems/combatMath';
import {
  DAILY_RETROFIT_CAP_PERMILLE,
  getBrigadeEffectiveSpeedTenth,
  stepBrigadeRetrofitDaily,
} from '../src/sim/systems/equipmentRetrofit';
import { createEmptyModifiers } from '../src/sim/systems/modifierTypes';

describe('Sandbox S4 — Brigade Generations, Newest-First Training/Reinforce, Daily Retrofit & Stat Channels', () => {
  it('1. draws newest stockpile first on training, refunds exact gens on cancel, and blends newest on reinforcement', () => {
    const eng = new SimEngine(19360101, 'GER');
    const ind = eng.getIndustrySystemForTest();
    const army = eng.getArmySystemForTest();
    const berlin = getCapitalProvince('GER')!;

    // Seed exact 30 gen1 ARM_EQ (三号战车) alongside opening gen0 ARM_EQ
    ind.addEquipmentImmediate('GER', 'ARM_EQ', 30, 1);
    const beforeBuckets = ind.getStockByGenFixed('GER', 'ARM_EQ');
    const g0Before = Math.floor(beforeBuckets[0]! / FIXED_SCALE);
    const g1Before = Math.floor(beforeBuckets[1]! / FIXED_SCALE);
    expect(g1Before).toBe(30);

    // Queue 1 ARM brigade (needs 50 ARM_EQ): must draw all 30 gen1 + 20 gen0 -> avgGenMilli = 600
    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'QUEUE_TRAINING',
      payload: { template: 'ARM', deployProvId: berlin.id, armyId: null },
    });
    const afterQueueBuckets = ind.getStockByGenFixed('GER', 'ARM_EQ');
    expect(Math.floor(afterQueueBuckets[1]! / FIXED_SCALE)).toBe(0);
    expect(Math.floor(afterQueueBuckets[0]! / FIXED_SCALE)).toBe(g0Before - 20);

    // Cancel and verify exact per-generation restoration
    const ordId = eng.getArmySnapshot('GER').trainingQueue[0]!.id;
    eng.applyImmediate({ tick: 0, actorTag: 'GER', type: 'CANCEL_TRAINING', payload: { orderId: ordId } });
    const afterCancel = ind.getStockByGenFixed('GER', 'ARM_EQ');
    expect(Math.floor(afterCancel[1]! / FIXED_SCALE)).toBe(30);
    expect(Math.floor(afterCancel[0]! / FIXED_SCALE)).toBe(g0Before);

    // Re-queue and complete training -> deployed brigade carries eqGenMilli.ARM_EQ = 600
    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'QUEUE_TRAINING',
      payload: { template: 'ARM', deployProvId: berlin.id, armyId: null },
    });
    const idsBefore = new Set(army.getAllBrigades().map((b) => b.id));
    eng.stepMany(61 * TICKS_PER_DAY);
    const deployed = army.getAllBrigades().find((b) => !idsBefore.has(b.id) && b.template === 'ARM')!;
    expect(deployed).toBeDefined();
    expect(deployed.eqGenMilli?.ARM_EQ).toBe(600);

    // Reinforcement newest-first: pick an opening ARM brigade in a non-overloaded province, drop to 500‰, inject gen2 ARM_EQ
    const existingArm = army.getAllBrigades().find(
      (b) => b.owner === 'GER' && b.template === 'ARM' && b.id !== deployed.id && b.supplyStatus === 'ok',
    ) ?? deployed;
    existingArm.strengthPermille = 500;
    existingArm.eqGenMilli = { INF_EQ: 0, MOT_EQ: 0, ARM_EQ: 0 };
    ind.addEquipmentImmediate('GER', 'ARM_EQ', 100, 2);
    eng.stepMany(1 * TICKS_PER_DAY);
    expect(existingArm.strengthPermille).toBeGreaterThan(500);
    expect(existingArm.eqGenMilli.ARM_EQ!).toBeGreaterThan(0);
  });

  it('2. retrofits idle supplied brigades up to 5%/day returning old gear, and blocks combat/encircled/unsupplied', () => {
    const eng = new SimEngine(19360101, 'GER');
    const ind = eng.getIndustrySystemForTest();
    const army = eng.getArmySystemForTest();
    const berlin = getCapitalProvince('GER')!;

    // Spawn 4 isolated ARM brigades (1000‰ strength, gen0) in Berlin for deterministic retrofit checks
    const bIdle = army.spawnBrigadeForTest('GER', 'ARM', berlin.id, null, 1000, 1000);
    const bCombat = army.spawnBrigadeForTest('GER', 'ARM', berlin.id, null, 1000, 1000);
    const bEnc = army.spawnBrigadeForTest('GER', 'ARM', berlin.id, null, 1000, 1000);
    const bNoSup = army.spawnBrigadeForTest('GER', 'ARM', berlin.id, null, 1000, 1000);
    bCombat.inCombatBattleId = 77;
    bEnc.encircled = true;
    bNoSup.supplyStatus = 'starving';
    bNoSup.supplyValue = 0;

    // Seed 50 gen1 ARM_EQ (exact full brigade requirement)
    const g0Init = Math.floor(ind.getStockByGenFixed('GER', 'ARM_EQ')[0]! / FIXED_SCALE);
    ind.addEquipmentImmediate('GER', 'ARM_EQ', 50, 1);

    // Run 1 retrofit step over ONLY these 4 brigades
    const upgraded = stepBrigadeRetrofitDaily([bIdle, bCombat, bEnc, bNoSup], {
      consumeStrictlyNewer: (tag, eq, maxU, curM) => ind.consumeEquipmentStrictlyNewer(tag, eq, maxU, curM),
      refundAtGen: (tag, eq, u, g) => ind.refundEquipmentAtGen(tag, eq, u, g),
    });
    expect(upgraded).toBe(1);

    // 5% of 50 ARM_EQ = 2 units/day -> +40 milli on Day 1; 2 gen1 consumed & 2 gen0 returned (conserved!)
    expect(DAILY_RETROFIT_CAP_PERMILLE).toBe(50);
    expect(bIdle.eqGenMilli?.ARM_EQ).toBe(40);
    const after1 = ind.getStockByGenFixed('GER', 'ARM_EQ');
    expect(Math.floor(after1[1]! / FIXED_SCALE)).toBe(48);
    expect(Math.floor(after1[0]! / FIXED_SCALE)).toBe(g0Init + 2);

    // Combat, encircled, and unsupplied brigades must stay strictly at gen0
    expect(bCombat.eqGenMilli?.ARM_EQ ?? 0).toBe(0);
    expect(bEnc.eqGenMilli?.ARM_EQ ?? 0).toBe(0);
    expect(bNoSup.eqGenMilli?.ARM_EQ ?? 0).toBe(0);

    // 24 more daily swaps complete full 100% retrofit to gen1 (1000 milli) with exact conservation (50 gen0 returned)
    for (let d = 0; d < 24; d++) {
      stepBrigadeRetrofitDaily([bIdle], {
        consumeStrictlyNewer: (tag, eq, maxU, curM) => ind.consumeEquipmentStrictlyNewer(tag, eq, maxU, curM),
        refundAtGen: (tag, eq, u, g) => ind.refundEquipmentAtGen(tag, eq, u, g),
      });
    }
    expect(bIdle.eqGenMilli?.ARM_EQ).toBe(1000);
    const after25 = ind.getStockByGenFixed('GER', 'ARM_EQ');
    expect(Math.floor(after25[1]! / FIXED_SCALE)).toBe(0);
    expect(Math.floor(after25[0]! / FIXED_SCALE)).toBe(g0Init + 50);
  });

  it('3. applies generation multipliers strictly through existing stat channels with gen0 identity = 1000‰', () => {
    const mods = createEmptyModifiers();
    const baseInput = {
      brigadeId: 1,
      nameZh: '第1装甲旅',
      template: 'ARM' as const,
      strengthPermille: 1000,
      entrenchPermille: 0,
      planPermille: 0,
      isAttacking: true,
      terrain: 'plains' as const,
      river: 'none' as const,
      fortLevel: 0,
      hasAttackerArtillery: false,
      hasFrontlineCover: true,
      enemyMaxPiercing: 46,
      commanderId: null,
      nationMods: mods,
    };

    const bdNone = computeUnitCombatBreakdown(baseInput);
    const bdGen0 = computeUnitCombatBreakdown({ ...baseInput, eqGenMilli: { INF_EQ: 0, MOT_EQ: 0, ARM_EQ: 0 } });
    const bdGen2 = computeUnitCombatBreakdown({ ...baseInput, eqGenMilli: { INF_EQ: 0, MOT_EQ: 0, ARM_EQ: 2000 } });

    // gen0 === undefined bit-for-bit, and same factor list (no new combat formula!)
    expect(bdGen0.effAtkFixed).toBe(bdNone.effAtkFixed);
    expect(bdGen0.effGuardFixed).toBe(bdNone.effGuardFixed);
    expect(bdGen0.armor).toBe(bdNone.armor);
    expect(bdGen2.factors.length).toBe(bdNone.factors.length);

    // ARM_EQ gen2 = 1240‰ attack/breakthrough/armor -> armor 45 * 1.24 = 56 > enemyMaxPiercing(46)
    expect(bdGen2.baseAtkFixed).toBe(Math.floor((38_000 * 1240 + 500) / 1000));
    expect(bdGen2.baseGuardFixed).toBe(Math.floor((42_000 * 1240 + 500) / 1000));
    expect(bdGen2.armor).toBe(56);
    expect(bdGen0.armorAdvantage).toBe(false);
    expect(bdGen2.armorAdvantage).toBe(true);

    // MOT_EQ gen2 (1160‰ speedMult) increases MOT speed via existing speedTenth channel
    expect(getBrigadeEffectiveSpeedTenth({ template: 'MOT', eqGenMilli: { MOT_EQ: 0 } }, true)).toBe(90);
    expect(getBrigadeEffectiveSpeedTenth({ template: 'MOT', eqGenMilli: { MOT_EQ: 2000 } }, true)).toBe(104);
    expect(getBrigadeEffectiveSpeedTenth({ template: 'MOT', eqGenMilli: { MOT_EQ: 2000 } }, false)).toBe(90);
  });
});
