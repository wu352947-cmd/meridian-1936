import { describe, expect, it } from 'vitest';
import { FIXED_SCALE } from '../src/sim/core/FixedMath';
import type { SimNationSnapshot } from '../src/sim/core/SnapshotCodec';
import { ALL_PLAYABLE_NATIONS_1936 } from '../src/sim/data/nations1936';
import { SIM_PROVINCES } from '../src/sim/data/provinces1936';
import {
  calcCapitulationThreshold,
  calcCapitulationThresholdPermille,
  isMajorPower,
  stepCapitulationDaily,
} from '../src/sim/systems/capitulationSystem';
import { recordWarPairInLedger } from '../src/sim/systems/diplomacyRuntime';
import { DiplomacySystem } from '../src/sim/systems/diplomacySystem';
import { LandCombatSystem } from '../src/sim/systems/landCombatSystem';
import { buildVictoryLedger, computeCommanderGrade, hasEuropeanHegemony } from '../src/sim/systems/victoryLedger';
import { WorldPoliticsState } from '../src/sim/systems/worldPoliticsState';

function makeNations(): SimNationSnapshot[] {
  return ALL_PLAYABLE_NATIONS_1936.map((p) => ({
    tag: p.tag,
    apPermille: 100 * FIXED_SCALE,
    apDailyPermille: 2000,
    cohesionPermille: p.cohesion,
    readinessPermille: p.readiness,
    manpowerK: p.manpowerK,
    civ: p.civ,
    mil: p.mil,
    doc: p.doc,
    steelNet: p.steel,
    oilNet: p.oil,
    rareNet: p.rare,
    brigades: p.brigades,
    ships: p.ships,
    airWings: p.airWings,
    researchSlots: p.researchSlots,
    regime: p.regime,
    isMajor: p.isMajor,
  }));
}

describe('Batch 09 Capitulation Threshold, Exile Resistance & Victory Ledger', () => {
  it('1. computes T_cap accurately across cohesion levels and enforces [0.08, 0.35] clamps', () => {
    expect(calcCapitulationThreshold(0.50)).toBeCloseTo(0.20, 6);
    expect(calcCapitulationThreshold(0.38)).toBeCloseTo(0.218, 6); // France 38% cohesion
    expect(calcCapitulationThreshold(0.95)).toBeCloseTo(0.1325, 6); // High-cohesion USSR
    expect(calcCapitulationThreshold(1.50)).toBeCloseTo(0.08, 6); // lower clamp 0.08
    expect(calcCapitulationThreshold(-0.60)).toBeCloseTo(0.35, 6); // upper clamp 0.35

    expect(calcCapitulationThresholdPermille(500)).toBe(200);
    expect(calcCapitulationThresholdPermille(380)).toBe(218);
    expect(calcCapitulationThresholdPermille(1400)).toBe(80);
    expect(calcCapitulationThresholdPermille(-600)).toBe(350);

    // Higher cohesion produces strictly lower capitulation threshold (fights longer)
    expect(calcCapitulationThresholdPermille(900)).toBeLessThan(calcCapitulationThresholdPermille(380));

    // Industrial major promotion (>= 80 total factories)
    expect(isMajorPower({ tag: 'POL', isMajor: false, civ: 20, mil: 20, doc: 5 })).toBe(false);
    expect(isMajorPower({ tag: 'POL', isMajor: false, civ: 45, mil: 30, doc: 5 })).toBe(true);
  });

  it('2. transitions FRA to exile while GBR stands, and opens Peace Conference when last faction Major falls', () => {
    const sys = new DiplomacySystem();
    const pol = new WorldPoliticsState();
    const combat = new LandCombatSystem();
    sys.reset();
    pol.reset();
    combat.reset();
    combat.setOwnerLookup((pid) => pol.getOwner(pid));
    const nations = makeNations();

    // GER at war with Allies (FRA + GBR)
    combat.declareWar('GER', 'FRA');
    combat.declareWar('GER', 'GBR');
    recordWarPairInLedger(sys, 'GER', 'FRA', 0);
    recordWarPairInLedger(sys, 'GER', 'GBR', 0);

    // Occupy >= 85% of metro France VP so heldPermille < 218
    const fraMetro = SIM_PROVINCES.filter((p) => p.owner === 'FRA' && p.cy < 2520 && p.cx < 3100)
      .sort((a, b) => b.vp - a.vp);
    for (let i = 0; i < Math.ceil(fraMetro.length * 0.85); i++) {
      combat.setController(fraMetro[i]!.id, 'GER');
    }

    const res1 = stepCapitulationDaily(sys, {
      tick: 4,
      nations,
      politics: pol,
      getController: combat.getController,
      setController: (pid, ctrl) => combat.setController(pid, ctrl),
      areAtWar: combat.areAtWar,
      getHostileTagsFor: (t) => combat.getHostileTagsFor(t),
      internNationArmy: () => {},
      onDispatch: () => {},
    });

    // FRA capitulated -> EXILED because GBR (Allies Major) still fights; NO Peace Conference yet!
    expect(res1.capitulatedNow).toContain('FRA');
    expect(sys.capitulated.get('FRA')?.exiled).toBe(true);
    expect(sys.capitulated.get('FRA')?.occupierTag).toBe('GER');
    expect(res1.peaceTriggers.length).toBe(0);

    // Now occupy >= 92% of GBR metro VP -> last Major Power of Allies falls -> Peace Conference triggers!
    const gbrMetro = SIM_PROVINCES.filter((p) => p.owner === 'GBR' && p.cy < 2520 && p.cx < 3100)
      .sort((a, b) => b.vp - a.vp);
    for (let i = 0; i < Math.ceil(gbrMetro.length * 0.92); i++) {
      combat.setController(gbrMetro[i]!.id, 'GER');
    }

    const res2 = stepCapitulationDaily(sys, {
      tick: 8,
      nations,
      politics: pol,
      getController: combat.getController,
      setController: (pid, ctrl) => combat.setController(pid, ctrl),
      areAtWar: combat.areAtWar,
      getHostileTagsFor: (t) => combat.getHostileTagsFor(t),
      internNationArmy: () => {},
      onDispatch: () => {},
    });

    expect(res2.capitulatedNow).toContain('GBR');
    expect(sys.capitulated.get('GBR')?.exiled).toBe(false);
    expect(res2.peaceTriggers.length).toBe(1);
    expect(res2.peaceTriggers[0]!.winners).toContain('GER');
    expect(res2.peaceTriggers[0]!.losers).toContain('FRA');
    expect(res2.peaceTriggers[0]!.losers).toContain('GBR');
  });

  it('3. detects European faction hegemony and computes S/A/B/C Commander Rating', () => {
    const sys = new DiplomacySystem();
    const pol = new WorldPoliticsState();
    const combat = new LandCombatSystem();
    sys.reset();
    pol.reset();
    combat.reset();
    const nations = makeNations();

    expect(hasEuropeanHegemony(sys, 'GBR', nations, pol)).toBe(false);
    sys.capitulated.set('GER', { occupierTag: 'GBR', exiled: false, tick: 100 });
    sys.capitulated.set('ITA', { occupierTag: 'GBR', exiled: false, tick: 100 });
    sys.capitulated.set('SOV', { occupierTag: 'GBR', exiled: false, tick: 100 });
    expect(hasEuropeanHegemony(sys, 'GBR', nations, pol)).toBe(true);

    expect(computeCommanderGrade(90)).toBe('S');
    expect(computeCommanderGrade(72)).toBe('A');
    expect(computeCommanderGrade(55)).toBe('B');
    expect(computeCommanderGrade(40)).toBe('C');

    const ledger = buildVictoryLedger({
      kind: 'hegemony',
      tick: 14600,
      playerTag: 'GBR',
      nations,
      sys,
      politics: pol,
      getController: combat.getController,
      techCompletedCount: 16,
      playerCasualties: 120_000,
      enemyBrigadesDestroyed: 80,
      liberationBonus: 300,
    });
    expect(['S', 'A', 'B', 'C']).toContain(ledger.grade);
    expect(ledger.totalScore).toBeGreaterThan(0);
    expect(ledger.timeline.length).toBeGreaterThanOrEqual(4);
  });
});
