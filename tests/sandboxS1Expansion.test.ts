import { describe, expect, it } from 'vitest';
import { dateStringToTick, formatDateIso, TICKS_PER_DAY } from '../src/sim/core/ClockCalendar';
import { SimEngine } from '../src/sim/core/SimEngine';
import { MAX_ARMY_DIVISIONS } from '../src/sim/data/divisionKinds';

describe('Sandbox Batch S1 — 1936 Expansion Events (ITA Trento & GER Autumn) & 1-Year Determinism', () => {
  it('1. forms Italian Trento MOT_DIV on 1936-06-02 and German +12 cadre INF_DIV on 1936-10-01 (36 ID + 3 Pz)', () => {
    const eng = new SimEngine(19360101, 'GER');
    const army = eng.getArmySystemForTest();

    // Advance to 1936-06-01: Trento must NOT exist yet
    eng.stepMany(dateStringToTick('1936-06-01')!);
    expect(formatDateIso(eng.tick)).toBe('1936-06-01');
    expect(army.getDivisionsFor('ITA').some((d) => d.kind === 'MOT_DIV')).toBe(false);

    // Advance 1 day -> 1936-06-02: Trento MOT_DIV forms in Trento (316)
    eng.stepMany(TICKS_PER_DAY);
    expect(formatDateIso(eng.tick)).toBe('1936-06-02');
    expect(eng.getEventEngineForTest().hasFired('ita_trento_motorized_1936')).toBe(true);
    const trento = army.getDivisionsFor('ITA').find((d) => d.nameZh === '特伦托摩托化师');
    expect(trento).toBeDefined();
    expect(trento!.kind).toBe('MOT_DIV');
    expect(trento!.brigadeIds.length).toBe(2);
    expect(army.getBrigade(trento!.brigadeIds[0]!)!.provinceId).toBe(316);

    // Advance to 1936-09-30: GER still has 24 INF_DIV + 3 PZ_DIV
    eng.stepMany(dateStringToTick('1936-09-30')! - eng.tick);
    expect(army.getDivisionsFor('GER').filter((d) => d.kind === 'INF_DIV').length).toBe(24);
    expect(army.getDivisionsFor('GER').filter((d) => d.kind === 'PZ_DIV').length).toBe(3);

    // Advance 1 day -> 1936-10-01: GER expands to 36 INF_DIV + 3 PZ_DIV (12 new cadre divs at 400‰, cap 600‰)
    eng.stepMany(TICKS_PER_DAY);
    expect(formatDateIso(eng.tick)).toBe('1936-10-01');
    expect(eng.getEventEngineForTest().hasFired('ger_autumn_1936_expansion')).toBe(true);
    const gerInf = army.getDivisionsFor('GER').filter((d) => d.kind === 'INF_DIV');
    const gerPz = army.getDivisionsFor('GER').filter((d) => d.kind === 'PZ_DIV');
    expect(gerInf.length).toBe(36);
    expect(gerPz.length).toBe(3);

    const expanded = gerInf.filter((d) => d.sourceId === 'ger_wiki_1936_autumn');
    expect(expanded.length).toBe(12);
    for (const d of expanded) {
      expect(d.cadre).toBe('cadre');
      expect(d.fillCapPermille).toBe(600);
      expect(d.brigadeIds.length).toBe(1);
      expect(army.getBrigade(d.brigadeIds[0]!)!.strengthPermille).toBe(400);
    }
    // Every GER army still respects <= 8 divisions
    for (const a of army.getArmiesFor('GER')) {
      expect(a.divisionIds.length).toBeLessThanOrEqual(MAX_ARMY_DIVISIONS);
    }

    // Step 15 more days in peace: cadre divisions reinforce smoothly and cap strictly at 600‰
    eng.stepMany(15 * TICKS_PER_DAY);
    for (const d of expanded) {
      expect(army.getBrigade(d.brigadeIds[0]!)!.strengthPermille).toBe(600);
    }
  }, 15_000);

  it('2. executes historical 1936 expansion events cleanly during ?date=1936-10-15 skip with zero blocking modals', () => {
    const eng = new SimEngine(19360101, 'GER');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'GER',
      seed: 19360101,
      startDate: '1936-10-15',
      paused: true,
    });
    expect(formatDateIso(eng.tick)).toBe('1936-10-15');
    expect(eng.getEventSnapshot().pending).toBeNull();
    const snap = eng.getArmySnapshot('GER');
    const gerDivs = snap.divisions.filter((d) => d.owner === 'GER');
    expect(gerDivs.filter((d) => d.kind === 'INF_DIV').length).toBe(36);
    expect(gerDivs.filter((d) => d.kind === 'PZ_DIV').length).toBe(3);
    expect(snap.divisions.some((d) => d.owner === 'ITA' && d.nameZh === '特伦托摩托化师')).toBe(true);
  }, 15_000);

  it('3. maintains bit-exact determinism across two full 1-year (1,460 ticks) S1 runs with recalls & expansions', () => {
    const runYear = () => {
      const eng = new SimEngine(19360101, 'SOV');
      eng.applyImmediate({ tick: 0, actorTag: 'SOV', type: 'RECALL_OVERSEAS_DIVISION', payload: { kind: 'INF_DIV' } });
      eng.applyImmediate({ tick: 0, actorTag: 'FRA', type: 'RECALL_OVERSEAS_DIVISION', payload: { kind: 'INF_DIV' } });
      eng.stepMany(1460);
      return {
        hash: eng.computeStateHashHex(),
        sovDivs: eng.getArmySystemForTest().getDivisionsFor('SOV').length,
        gerInf: eng.getArmySystemForTest().getDivisionsFor('GER').filter((d) => d.kind === 'INF_DIV').length,
        itaTrento: eng.getArmySystemForTest().getDivisionsFor('ITA').some((d) => d.nameZh === '特伦托摩托化师'),
      };
    };

    const a = runYear();
    const b = runYear();
    expect(a).toEqual(b);
    expect(a.sovDivs).toBe(79); // 78 opening + 1 recalled from Far East
    expect(a.gerInf).toBe(36);
    expect(a.itaTrento).toBe(true);
  }, 30_000);
});
