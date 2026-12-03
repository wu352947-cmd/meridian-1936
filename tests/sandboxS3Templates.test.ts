import { describe, expect, it } from 'vitest';
import { SimEngine } from '../src/sim/core/SimEngine';
import {
  BUILTIN_DIVISION_TEMPLATE_SPECS,
  canAddBrigadeToSlots,
  canRemoveSlotAt,
  DIVISION_TEMPLATE_RULES,
  getDivisionMaxSlots,
  validateDivisionTemplateSlots,
} from '../src/sim/data/divisionTemplateRules';

describe('Sandbox S3 — Division Templates & Constraints', () => {
  it('seeds 5 builtin templates per nation and keeps historical S1 divisions templateId = null', () => {
    const eng = new SimEngine(19360101, 'GER');
    const snap = eng.getArmySnapshot();
    expect(snap.divisionTemplates.length).toBe(BUILTIN_DIVISION_TEMPLATE_SPECS.length);
    expect(snap.divisionTemplates.every((t) => t.builtin && t.owner === 'GER')).toBe(true);

    const byName = new Map(snap.divisionTemplates.map((t) => [t.nameZh, t]));
    expect(byName.get('步兵师')?.slots).toEqual(['INF', 'ART']);
    expect(byName.get('装甲师')?.slots).toEqual(['ARM', 'MOT']);
    expect(byName.get('摩托化师')?.slots).toEqual(['MOT', 'ART']);
    expect(byName.get('山地师')?.slots).toEqual(['MTN']);
    expect(byName.get('骑兵师')?.slots).toEqual(['INF']);
    expect(byName.get('骑兵师')?.kind).toBe('CAV_DIV');

    // Historical S1 divisions keep templateId === null and original S1 maxSlots
    expect(snap.divisions.length).toBeGreaterThan(100);
    expect(snap.divisions.every((d) => d.templateId === null && d.templateNameZh === null)).toBe(true);
    const infDiv = snap.divisions.find((d) => d.owner === 'GER' && d.kind === 'INF_DIV');
    expect(infDiv?.maxSlots).toBe(2);
    expect(getDivisionMaxSlots('INF_DIV', null, null)).toBe(2);
    expect(getDivisionMaxSlots('INF_DIV', 99, 4)).toBe(4);
  });

  it('enforces slot count (1-4), frontline >= 1, support <= 2, and ARM <= 2', () => {
    expect(validateDivisionTemplateSlots([]).ok).toBe(false);
    expect(validateDivisionTemplateSlots(['ART']).ok).toBe(false);
    expect(validateDivisionTemplateSlots(['INF', 'ART', 'ART', 'ART']).ok).toBe(false);
    expect(validateDivisionTemplateSlots(['ARM', 'ARM', 'ARM']).ok).toBe(false);
    expect(validateDivisionTemplateSlots(['INF', 'INF', 'INF', 'ART', 'ART']).ok).toBe(false);

    expect(validateDivisionTemplateSlots(['INF']).ok).toBe(true);
    expect(validateDivisionTemplateSlots(['ARM', 'ARM', 'MOT', 'ART']).ok).toBe(true);
    expect(validateDivisionTemplateSlots(['INF', 'INF', 'ART', 'ART']).ok).toBe(true);

    expect(canAddBrigadeToSlots(['INF', 'ART', 'ART'], 'ART').ok).toBe(false);
    expect(canAddBrigadeToSlots(['ARM', 'ARM'], 'ARM').ok).toBe(false);
    expect(canAddBrigadeToSlots(['INF', 'INF', 'INF', 'ART'], 'INF').ok).toBe(false);
    expect(canRemoveSlotAt(['INF', 'ART'], 0).ok).toBe(false); // would leave only support ART
    expect(canRemoveSlotAt(['INF'], 0).ok).toBe(false);        // would leave 0 slots
    expect(canRemoveSlotAt(['INF', 'ART'], 1).ok).toBe(true);
  });

  it('rejects illegal SAVE_DIVISION_TEMPLATE and DELETE_DIVISION_TEMPLATE commands in sim', () => {
    const eng = new SimEngine(19360101, 'GER');
    const army = eng.getArmySystemForTest();
    const builtinInf = army.getDivisionTemplatesFor('GER').find((t) => t.builtin && t.kind === 'INF_DIV')!;

    // Builtin cannot be overwritten or deleted
    expect(army.saveDivisionTemplate('GER', { id: builtinInf.id, nameZh: '改名步师', slots: ['INF', 'INF'], createdTick: 0 }).ok).toBe(false);
    expect(army.deleteDivisionTemplate('GER', builtinInf.id).ok).toBe(false);

    // Invalid slot combos rejected via command queue
    const beforeCount = army.getDivisionTemplatesFor('GER').length;
    eng.applyImmediate({
      tick: 0, actorTag: 'GER', type: 'SAVE_DIVISION_TEMPLATE',
      payload: { nameZh: '纯炮师', slots: ['ART', 'ART'] },
    });
    eng.applyImmediate({
      tick: 0, actorTag: 'GER', type: 'SAVE_DIVISION_TEMPLATE',
      payload: { nameZh: '三装师', slots: ['ARM', 'ARM', 'ARM'] },
    });
    expect(army.getDivisionTemplatesFor('GER').length).toBe(beforeCount);

    // Create up to MAX_CUSTOM_PER_NATION (12), then 13th must be rejected
    const createdIds: number[] = [];
    for (let i = 1; i <= DIVISION_TEMPLATE_RULES.MAX_CUSTOM_PER_NATION; i++) {
      eng.applyImmediate({
        tick: 0, actorTag: 'GER', type: 'SAVE_DIVISION_TEMPLATE',
        payload: { nameZh: `装甲战斗群 ${i}`, kind: 'PZ_DIV', slots: ['ARM', 'MOT', 'ART'] },
      });
      const customs = army.getDivisionTemplatesFor('GER').filter((t) => !t.builtin);
      expect(customs.length).toBe(i);
      createdIds.push(customs[customs.length - 1]!.id);
    }
    // 13th custom rejected
    eng.applyImmediate({
      tick: 0, actorTag: 'GER', type: 'SAVE_DIVISION_TEMPLATE',
      payload: { nameZh: '超限范本 13', slots: ['INF', 'INF'] },
    });
    expect(army.getDivisionTemplatesFor('GER').filter((t) => !t.builtin).length).toBe(12);

    // Update existing custom in place works
    eng.applyImmediate({
      tick: 0, actorTag: 'GER', type: 'SAVE_DIVISION_TEMPLATE',
      payload: { id: createdIds[0]!, nameZh: '重装突破群', kind: 'PZ_DIV', slots: ['ARM', 'ARM', 'MOT', 'ART'] },
    });
    const updated = army.getDivisionTemplate(createdIds[0]!);
    expect(updated?.nameZh).toBe('重装突破群');
    expect(updated?.slots).toEqual(['ARM', 'ARM', 'MOT', 'ART']);

    // Delete custom succeeds when unused
    eng.applyImmediate({
      tick: 0, actorTag: 'GER', type: 'DELETE_DIVISION_TEMPLATE',
      payload: { templateId: createdIds[0]! },
    });
    expect(army.getDivisionTemplate(createdIds[0]!)).toBeUndefined();
    expect(army.getDivisionTemplatesFor('GER').filter((t) => !t.builtin).length).toBe(11);
  });
});
