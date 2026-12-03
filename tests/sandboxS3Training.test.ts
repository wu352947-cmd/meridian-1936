import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/core/ClockCalendar';
import { SimEngine } from '../src/sim/core/SimEngine';
import { getPeacetimeFillCap, WARTIME_FILL_CAP_PERMILLE } from '../src/sim/data/divisionKinds';
import { getCapitalProvince } from '../src/sim/data/provinces1936';
import { estimateDivisionTemplate } from '../src/sim/systems/divisionTemplateMath';

describe('Sandbox S3 — Template Division Training (QUEUE_DIVISION_TRAINING)', () => {
  it('deducts full division manpower up front, blocks template delete while training, and spawns division + N brigades with peacetime fill cap', () => {
    const eng = new SimEngine(19360101, 'GER');
    const army = eng.getArmySystemForTest();
    const berlin = getCapitalProvince('GER')!;

    // Create custom 3-brigade armored battlegroup [ARM, MOT, ART]
    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'SAVE_DIVISION_TEMPLATE',
      payload: { nameZh: '装甲战斗群', kind: 'PZ_DIV', slots: ['ARM', 'MOT', 'ART'] },
    });
    const custom = army.getDivisionTemplatesFor('GER').find((t) => !t.builtin)!;
    const est = estimateDivisionTemplate(custom.slots);

    const mpBefore = eng.getGovernanceSnapshot('GER').manpower.available;
    const divsBefore = army.getDivisionsFor('GER').length;
    const brigsBefore = army.getBrigadeCount('GER');
    const targetArmy = army.getArmiesFor('GER')[0]!;

    // Queue division training
    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'QUEUE_DIVISION_TRAINING',
      payload: { templateId: custom.id, deployProvId: berlin.id, armyId: targetArmy.id },
    });

    const snapQueued = eng.getArmySnapshot('GER');
    expect(snapQueued.trainingQueue.length).toBe(1);
    const ord = snapQueued.trainingQueue[0]!;
    expect(ord.divisionTemplateId).toBe(custom.id);
    expect(ord.divisionTemplateNameZh).toBe('装甲战斗群');
    expect(ord.divisionSlots).toEqual(['ARM', 'MOT', 'ART']);
    expect(ord.manpowerAllocated).toBe(est.manpower);

    // Manpower immediately reserved by full division requirement
    const mpAfterQueue = eng.getGovernanceSnapshot('GER').manpower.available;
    expect(mpBefore - mpAfterQueue).toBe(est.manpower);

    // Template cannot be deleted while referenced by an active division training order
    expect(army.deleteDivisionTemplate('GER', custom.id).ok).toBe(false);

    // Step exact training days (plus 1 tick margin if modifiers exist)
    const daysToRun = ord.totalDays;
    eng.stepMany(daysToRun * TICKS_PER_DAY);

    const snapDone = eng.getArmySnapshot('GER');
    expect(snapDone.trainingQueue.length).toBe(0);

    // Verify division and all 3 brigades deployed with proper divisionId/templateId & peacetime 850‰ cap
    const newDiv = snapDone.divisions.find((d) => d.owner === 'GER' && d.templateId === custom.id);
    expect(newDiv).toBeDefined();
    expect(newDiv!.brigadeIds.length).toBe(3);
    expect(newDiv!.maxSlots).toBe(3);
    expect(newDiv!.templateNameZh).toBe('装甲战斗群');
    expect(newDiv!.fillCapPermille).toBe(getPeacetimeFillCap('active'));
    expect(newDiv!.effectiveFillCapPermille).toBe(850);

    const newBrigs = newDiv!.brigadeIds.map((bid) => army.getBrigade(bid)!);
    expect(newBrigs.map((b) => b.template)).toEqual(['ARM', 'MOT', 'ART']);
    expect(newBrigs.every((b) => b.divisionId === newDiv!.id)).toBe(true);
    expect(newBrigs.every((b) => b.provinceId === berlin.id)).toBe(true);
    expect(newBrigs.every((b) => b.strengthPermille <= getPeacetimeFillCap('active'))).toBe(true);
    expect(army.getDivisionsFor('GER').length).toBeGreaterThanOrEqual(divsBefore + 1);
    expect(army.getBrigadeCount('GER')).toBeGreaterThanOrEqual(brigsBefore + 3);
  });

  it('rejects QUEUE_DIVISION_TRAINING when nation lacks sufficient manpower and lifts fill cap under mobilization', () => {
    // LUX has tiny manpower pool -> cannot afford a 4-brigade [INF, INF, INF, ART] division (36,000 men)
    const luxEng = new SimEngine(19360101, 'LUX');
    const luxArmy = luxEng.getArmySystemForTest();
    luxEng.applyImmediate({
      tick: 0,
      actorTag: 'LUX',
      type: 'SAVE_DIVISION_TEMPLATE',
      payload: { nameZh: '重装步兵师', kind: 'INF_DIV', slots: ['INF', 'INF', 'INF', 'ART'] },
    });
    const heavy = luxArmy.getDivisionTemplatesFor('LUX').find((t) => !t.builtin)!;
    const avail = luxEng.getGovernanceSnapshot('LUX').manpower.available;
    expect(avail).toBeLessThan(36_000);

    luxEng.applyImmediate({
      tick: 0,
      actorTag: 'LUX',
      type: 'QUEUE_DIVISION_TRAINING',
      payload: { templateId: heavy.id, armyId: null },
    });
    expect(luxEng.getArmySnapshot('LUX').trainingQueue.length).toBe(0);

    // Wartime / general mobilization lifts new division fill cap to 1000‰
    const gerEng = new SimEngine(19360101, 'GER');
    const gerArmy = gerEng.getArmySystemForTest();
    const builtinInf = gerArmy.getDivisionTemplatesFor('GER').find((t) => t.builtin && t.kind === 'INF_DIV')!;
    gerEng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'TRIGGER_GENERAL_MOBILIZATION',
      payload: { enabled: true },
    });
    gerEng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'QUEUE_DIVISION_TRAINING',
      payload: { templateId: builtinInf.id, deployProvId: getCapitalProvince('GER')!.id, armyId: null },
    });
    const days = gerEng.getArmySnapshot('GER').trainingQueue[0]!.totalDays;
    gerEng.stepMany(days * TICKS_PER_DAY);
    const trained = gerEng.getArmySnapshot('GER').divisions.find((d) => d.owner === 'GER' && d.templateId === builtinInf.id)!;
    expect(trained).toBeDefined();
    expect(trained.effectiveFillCapPermille).toBe(WARTIME_FILL_CAP_PERMILLE);
    expect(trained.brigadeIds.length).toBe(2);
    expect(trained.avgStrengthPermille).toBeGreaterThan(850);
  });
});
