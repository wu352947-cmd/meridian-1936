import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/core/ClockCalendar';
import { SimEngine } from '../src/sim/core/SimEngine';
import { getCapitalProvince } from '../src/sim/data/provinces1936';

describe('Sandbox Batch S1 — Overseas Recall, Peacetime Fill Caps & Training Division Attachment', () => {
  it('1. keeps overseas pools off-map and recalls after exact recallDays without exceeding recallMaxPermille', () => {
    const eng = new SimEngine(19360101, 'FRA');
    const army = eng.getArmySystemForTest();
    const initialMapDivs = army.getDivisionsFor('FRA').length;
    expect(initialMapDivs).toBe(25); // 5 colonial divs are NOT on European map

    // Domestic manpower pool excludes overseas 200,000 account
    const pool0 = army.getOverseasPoolsFor('FRA')[0]!;
    expect(pool0.manpower).toBe(200_000);

    // FRA has 5 colonial INF_DIV at 500‰ recallMax -> max 2 recallable
    eng.applyImmediate({ tick: 0, actorTag: 'FRA', type: 'RECALL_OVERSEAS_DIVISION', payload: { kind: 'INF_DIV' } });
    eng.applyImmediate({ tick: 0, actorTag: 'FRA', type: 'RECALL_OVERSEAS_DIVISION', payload: { kind: 'INF_DIV' } });
    // 3rd recall MUST be rejected by recallMaxPermille (500‰ of 5 = 2)
    eng.applyImmediate({ tick: 0, actorTag: 'FRA', type: 'RECALL_OVERSEAS_DIVISION', payload: { kind: 'INF_DIV' } });

    expect(army.getOverseasRecallsFor('FRA').length).toBe(2);
    expect(pool0.divisions[0]!.count).toBe(3);
    expect(pool0.recalledCount).toBe(2);
    expect(pool0.manpower).toBeLessThan(200_000);

    // Day 29: still in transit, NOT on map yet
    eng.stepMany(29 * TICKS_PER_DAY);
    expect(army.getDivisionsFor('FRA').length).toBe(initialMapDivs);
    expect(army.getOverseasRecallsFor('FRA').length).toBe(2);

    // Day 30: both arrive in Paris as cadre divisions (600‰)
    eng.stepMany(1 * TICKS_PER_DAY);
    expect(army.getOverseasRecallsFor('FRA').length).toBe(0);
    const divsAfter = army.getDivisionsFor('FRA');
    expect(divsAfter.length).toBe(initialMapDivs + 2);
    const recalled = divsAfter.filter((d) => d.sourceId === 'overseas_recall');
    expect(recalled.length).toBe(2);
    for (const d of recalled) {
      expect(d.cadre).toBe('cadre');
      expect(d.fillCapPermille).toBe(600);
      const b = army.getBrigade(d.brigadeIds[0]!)!;
      expect(b.strengthPermille).toBe(600);
      expect(b.provinceId).toBe(getCapitalProvince('FRA')!.id);
    }
  });

  it('2. caps peacetime reinforcement at fillCapPermille and lifts cap to 1000‰ on war or general mobilization', () => {
    const eng = new SimEngine(19360101, 'SOV');
    const army = eng.getArmySystemForTest();

    const activeDiv = army.getDivisionsFor('SOV').find((d) => d.cadre === 'active' && d.kind === 'INF_DIV')!;
    const cadreDiv = army.getDivisionsFor('SOV').find((d) => d.cadre === 'cadre' && d.kind === 'INF_DIV')!;
    const terrDiv = army.getDivisionsFor('SOV').find((d) => d.cadre === 'territorial' && d.kind === 'INF_DIV')!;

    const bAct = army.getBrigade(activeDiv.brigadeIds[0]!)!;
    const bCad = army.getBrigade(cadreDiv.brigadeIds[0]!)!;
    const bTer = army.getBrigade(terrDiv.brigadeIds[0]!)!;

    // Drop each below its peacetime cap and verify reinforcement stops strictly at cap during peace
    bAct.strengthPermille = 700;
    bCad.strengthPermille = 450;
    bTer.strengthPermille = 200;

    eng.stepMany(15 * TICKS_PER_DAY);
    expect(bAct.strengthPermille).toBe(850);
    expect(bCad.strengthPermille).toBe(600);
    expect(bTer.strengthPermille).toBe(350);

    // Extra days in peace must never exceed fillCapPermille
    eng.stepMany(10 * TICKS_PER_DAY);
    expect(bAct.strengthPermille).toBe(850);
    expect(bCad.strengthPermille).toBe(600);
    expect(bTer.strengthPermille).toBe(350);

    // Trigger General Mobilization -> cap lifts to 1000‰ and brigades reinforce to 1000‰
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'SOV',
      type: 'TRIGGER_GENERAL_MOBILIZATION',
      payload: { enabled: true },
    });
    expect(eng.getArmySnapshot('SOV').generalMobilizationActive).toBe(true);
    eng.stepMany(35 * TICKS_PER_DAY);
    expect(bAct.strengthPermille).toBe(1000);
    expect(bCad.strengthPermille).toBe(1000);
    expect(bTer.strengthPermille).toBe(1000);

    // Also verify war declaration lifts cap automatically without explicit general mobilization command
    const engWar = new SimEngine(19360101, 'GER');
    const gerArmy = engWar.getArmySystemForTest();
    const gerBrig = gerArmy.getAllBrigades().find((b) => b.owner === 'GER')!;
    expect(gerBrig.strengthPermille).toBe(850);
    engWar.declareMockWar('GER', 'POL');
    engWar.stepMany(10 * TICKS_PER_DAY);
    expect(gerBrig.strengthPermille).toBe(1000);
  });

  it('3. attaches newly trained brigade into specified division with open slot, else creates 新编第N师', () => {
    const eng = new SimEngine(19360101, 'SOV');
    const army = eng.getArmySystemForTest();
    const terrDiv = army.getDivisionsFor('SOV').find((d) => d.cadre === 'territorial' && d.brigadeIds.length === 1)!;
    const divsBefore = army.getDivisionsFor('SOV').length;

    // 1) Train ART targeting 1-brigade territorial INF_DIV (maxSlots = 2) -> merges into that division!
    eng.applyImmediate({
      tick: 0,
      actorTag: 'SOV',
      type: 'QUEUE_TRAINING',
      payload: { template: 'ART', divisionId: terrDiv.id, armyId: terrDiv.armyId },
    });
    // 2) Train INF without target division -> creates 新编第1师
    eng.applyImmediate({
      tick: 0,
      actorTag: 'SOV',
      type: 'QUEUE_TRAINING',
      payload: { template: 'INF' },
    });

    eng.stepMany(46 * TICKS_PER_DAY);
    expect(terrDiv.brigadeIds.length).toBe(2);
    expect(army.getDivisionsFor('SOV').length).toBe(divsBefore + 1);
    expect(army.getDivisionsFor('SOV').some((d) => d.nameZh === '新编第1师')).toBe(true);
  });
});
