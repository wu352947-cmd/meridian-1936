/**
 * Combat Batch B tests — Breakout Command (ORDER_BREAKOUT):
 * - Rejects non-encircled brigades inside sim
 * - Applies +250 permille (+25%) attack bonus in battle breakdown & odds appraisal
 * - Success occupies adjacent enemy province & clears encirclement upon reconnection
 * - Failure inflicts extra +150 permille (+15%) strength/org loss
 */
import { describe, expect, it } from 'vitest';
import { SimEngine } from '../src/sim/core/SimEngine';
import {
  BREAKOUT_ATTACK_BONUS_PERMILLE,
  BREAKOUT_FAIL_EXTRA_LOSS_PERMILLE,
} from '../src/sim/systems/encirclementDefines';
import { evaluateAttackOdds } from '../src/ui/attackOddsHelper';
import { buildOrderAccessContext } from '../src/ui/combatOrderHelper';

describe('Combat Batch B — Breakout Command, Bonus, Escape & Fail Penalty', () => {
  it('1. rejects ORDER_BREAKOUT for non-encircled brigades inside sim', () => {
    const eng = new SimEngine(19390910, 'POL');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'POL',
      seed: 19390910,
      mockWar: 'GER_POL_POCKET',
      paused: true,
    });
    const armySys = eng.getArmySystemForTest();
    // Pick a Polish brigade outside the pocket (e.g., at Warsaw 384 adjacent to GER-held Lodz 403)
    const freePol = armySys.getAllBrigades().find((b) => b.owner === 'POL' && !b.encircled && b.provinceId === 384);
    expect(freePol).toBeDefined();

    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'POL',
      type: 'ORDER_BREAKOUT',
      payload: { brigadeIds: [freePol!.id], targetProvId: 403 },
    });
    expect(freePol!.inCombatBattleId).toBeNull();
    expect(eng.getCombatSnapshot().battles.length).toBe(0);
  });

  it('2. applies +25% breakout attack bonus in combat & odds card, and clears encirclement on victory', () => {
    const eng = new SimEngine(19390911, 'POL');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'POL',
      seed: 19390911,
      mockWar: 'GER_POL_POCKET',
      paused: true,
    });
    const armySys = eng.getArmySystemForTest();
    const combatSys = eng.getCombatSystemForTest();

    // Advance 2 days so trapped POL brigades at 389 have encircledDays = 2
    eng.stepMany(8);
    const pocketAt389 = armySys
      .getAllBrigades()
      .filter((b) => b.owner === 'POL' && b.provinceId === 389 && b.encircled);
    expect(pocketAt389.length).toBe(2);
    for (const b of pocketAt389) {
      b.orgPermille = 950;
      b.strengthPermille = 1000;
    }

    // Leave only 1 weakened GER defender in Lodz (403) without frontline reinforcements
    for (const a of armySys.getArmiesFor('GER')) {
      a.frontline = null;
      a.arrow = null;
    }
    for (const g of armySys.getAllBrigades().filter((b) => b.owner === 'GER')) {
      g.path = [];
      g.moveTargetProvId = null;
      if (g.provinceId === 403) g.provinceId = 231;
    }
    const weakDef = armySys.spawnBrigadeForTest('GER', 'INF', 403, null, 120, 220);
    expect(weakDef.provinceId).toBe(403);
    for (const b of pocketAt389) {
      b.zeroSupplyTicks = 0;
    }

    // Check read-only attack odds helper reflects breakout +25%
    const aSnap = eng.getArmySnapshot('POL');
    const cSnap = eng.getCombatSnapshot();
    const ctx = buildOrderAccessContext('POL', cSnap, eng.getDiplomacySnapshot('POL'));
    const selSnap = aSnap.brigades.filter((b) => pocketAt389.some((x) => x.id === b.id));
    const estNorm = evaluateAttackOdds({
      selectedBrigades: selSnap,
      allBrigades: aSnap.brigades,
      armies: aSnap.armies,
      targetProvId: 403,
      playerTag: 'POL',
      ctx,
      simTick: eng.tick,
      etaDays: 1,
      isBreakout: false,
    })!;
    const estBreakout = evaluateAttackOdds({
      selectedBrigades: selSnap,
      allBrigades: aSnap.brigades,
      armies: aSnap.armies,
      targetProvId: 403,
      playerTag: 'POL',
      ctx,
      simTick: eng.tick,
      etaDays: 1,
      isBreakout: true,
    })!;
    expect(estBreakout.score).toBeGreaterThanOrEqual(estNorm.score);
    expect(estBreakout.factors.some((f) => f.labelZh.includes('突围 +25%'))).toBe(true);

    // Execute ORDER_BREAKOUT on 403
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'POL',
      type: 'ORDER_BREAKOUT',
      payload: { brigadeIds: pocketAt389.map((b) => b.id), targetProvId: 403 },
    });

    // Step 1 tick -> battle active with exact +250 permille breakout factor
    eng.stepTick();
    const battleSnap = eng.getCombatSnapshot().battles.find((bt) => bt.provinceId === 403);
    expect(battleSnap).toBeDefined();
    const bFactor = battleSnap!.attackerFront[0]!.breakdown.factors.find((f) => f.key === 'breakout');
    expect(bFactor?.multPermille).toBe(1000 + BREAKOUT_ATTACK_BONUS_PERMILLE);

    // Continue until POL captures 403 -> reconnects Greater Poland pocket to Warsaw & clears encircled!
    let escaped = false;
    for (let t = 0; t < 40; t++) {
      eng.stepTick();
      if (combatSys.getController(403) === 'POL') {
        escaped = true;
        break;
      }
    }
    expect(escaped).toBe(true);
    for (const b of pocketAt389) {
      expect(b.encircled).toBe(false);
      expect(b.encircledDays).toBe(0);
    }
  });

  it('3. applies extra +15% strength/org loss when a breakout assault fails', () => {
    const eng = new SimEngine(19390912, 'POL');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'POL',
      seed: 19390912,
      mockWar: 'GER_POL_POCKET',
      paused: true,
    });
    const armySys = eng.getArmySystemForTest();
    const trapped = armySys.getAllBrigades().find((b) => b.owner === 'POL' && b.provinceId === 389 && b.encircled)!;
    // Set very low org (25 permille) and full strength (900) attacking heavily defended GER province 403
    trapped.orgPermille = 25;
    trapped.strengthPermille = 900;
    for (let k = 0; k < 4; k++) {
      armySys.spawnBrigadeForTest('GER', 'ARM', 403, null, 1000, 1000);
    }

    const strBefore = trapped.strengthPermille;
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'POL',
      type: 'ORDER_BREAKOUT',
      payload: { brigadeIds: [trapped.id], targetProvId: 403 },
    });

    // Step until breakout fails (battle ends with defender_won)
    for (let t = 0; t < 16; t++) {
      eng.stepTick();
      if (trapped.inCombatBattleId === null) break;
    }
    expect(trapped.inCombatBattleId).toBeNull();
    // Strength lost must include at least the +150 permille breakout failure extra penalty
    expect(strBefore - trapped.strengthPermille).toBeGreaterThanOrEqual(BREAKOUT_FAIL_EXTRA_LOSS_PERMILLE);
  });
});
