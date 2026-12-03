import { describe, expect, it } from 'vitest';
import { formatDateIso, YEAR_TICKS_365 } from '../src/sim/core/ClockCalendar';
import { LEGACY_S3_RULES_CONFIG } from '../src/sim/core/RulesConfig';
import {
  migrateArmySaveState,
  SAVE_SCHEMA_VERSION,
  type LegacySavePayload,
} from '../src/sim/core/SaveMigration';
import { SimEngine } from '../src/sim/core/SimEngine';
import { BUILTIN_DIVISION_TEMPLATE_SPECS } from '../src/sim/data/divisionTemplateRules';
import { getCapitalProvince } from '../src/sim/data/provinces1936';
import { ArmySystem } from '../src/sim/systems/armySystem';

/** S2 1-year (1,460 tick) reference hash for seed=19360101 GER without TO&E Desk commands. */
const S2_REF_HASH_1YR_GER = 'b10d03159ba3678d';

describe('Sandbox S3 — Save Migration v3→v4 & 1-Year Determinism', () => {
  it('1. migrates v3 saves to v4+: injects builtin templates, sets existing divisions templateId=null, preserves single-brigade training', () => {
    expect(SAVE_SCHEMA_VERSION).toBeGreaterThanOrEqual(4);

    const src = new ArmySystem();
    src.reset();
    const berlin = getCapitalProvince('GER')!;
    const legacyOrd = src.queueTraining('GER', 'INF', berlin.id, src.getArmiesFor('GER')[0]!.id, 0, {
      getAvailableManpower: () => 500_000,
      consumeEquipment: (_t, _e, u) => u,
      refundEquipment: () => {},
    });
    expect(legacyOrd).not.toBeNull();
    legacyOrd!.progressDaysFixed = 12_000; // 12 days into single-brigade training

    // Build a v3 payload (no divisionTemplates field, divisions lack templateId)
    const exportedV4 = src.exportSaveState();
    const legacyV3: LegacySavePayload = {
      version: 3,
      armies: exportedV4.armies,
      brigades: exportedV4.brigades,
      divisions: exportedV4.divisions.map(({ templateId: _drop, ...rest }) => rest),
      armyGroups: exportedV4.armyGroups,
      training: exportedV4.training,
      overseasPools: exportedV4.overseasPools,
      overseasRecalls: exportedV4.overseasRecalls,
      generalMobilizedTags: exportedV4.generalMobilizedTags,
    };

    const migrated = migrateArmySaveState(legacyV3);
    expect(migrated.version).toBe(SAVE_SCHEMA_VERSION);
    expect(migrated.migratedFromVersion).toBe(3);

    // Every existing v3 division receives templateId = null
    expect(migrated.divisions.length).toBeGreaterThan(100);
    expect(migrated.divisions.every((d) => d.templateId === null)).toBe(true);

    // Builtin templates injected for every nation present in the save
    const gerBuiltins = migrated.divisionTemplates.filter((t) => t.owner === 'GER' && t.builtin);
    expect(gerBuiltins.length).toBe(BUILTIN_DIVISION_TEMPLATE_SPECS.length);

    // In-progress single-brigade training order preserved intact
    expect(migrated.training.length).toBe(1);
    expect(migrated.training[0]!.template).toBe('INF');
    expect(migrated.training[0]!.progressDaysFixed).toBe(12_000);
    expect(migrated.training[0]!.divisionTemplateId).toBeNull();

    // Load into ArmySystem and verify v4 round-trip with custom templates
    const dst = new ArmySystem();
    dst.importSaveState(legacyV3);
    expect(dst.getDivisionTemplatesFor('GER').length).toBe(BUILTIN_DIVISION_TEMPLATE_SPECS.length);
    const saved = dst.saveDivisionTemplate('GER', {
      nameZh: '突击步兵师',
      kind: 'INF_DIV',
      slots: ['INF', 'INF', 'ART'],
      createdTick: 16,
    });
    expect(saved.ok).toBe(true);

    const v4Out = dst.exportSaveState();
    const dst2 = new ArmySystem();
    dst2.importSaveState(v4Out);
    expect(dst2.getDivisionTemplatesFor('GER').some((t) => !t.builtin && t.nameZh === '突击步兵师')).toBe(true);
  });

  it('2. matches S2 reference 1-year hash bit-identically when the Staff TO&E Desk is not used', () => {
    const eng = new SimEngine(19360101, 'GER', LEGACY_S3_RULES_CONFIG);
    eng.stepMany(YEAR_TICKS_365);
    expect(formatDateIso(eng.tick)).toBe('1936-12-31');
    expect(eng.computeStateHashHex()).toBe(S2_REF_HASH_1YR_GER);
  }, 30_000);

  it('3. produces bit-identical 1-year hashes across two runs using a fixed TO&E Desk command sequence', () => {
    const runWithDesk = () => {
      const eng = new SimEngine(19360101, 'GER');
      const army = eng.getArmySystemForTest();
      const berlin = getCapitalProvince('GER')!;
      const army1 = army.getArmiesFor('GER')[0]!;
      const histDiv = army.getDivisionsFor('GER').find((d) => d.kind === 'INF_DIV')!;

      // Tick 0: create 2 custom templates, delete 1 unused one, queue division training
      eng.applyImmediate({
        tick: 0,
        actorTag: 'GER',
        type: 'SAVE_DIVISION_TEMPLATE',
        payload: { nameZh: '装甲战斗群', kind: 'PZ_DIV', slots: ['ARM', 'MOT', 'ART'] },
      });
      eng.applyImmediate({
        tick: 0,
        actorTag: 'GER',
        type: 'SAVE_DIVISION_TEMPLATE',
        payload: { nameZh: '临时草案', kind: 'INF_DIV', slots: ['INF', 'GAR'] },
      });
      const customs = army.getDivisionTemplatesFor('GER').filter((t) => !t.builtin);
      const battleGroup = customs.find((t) => t.nameZh === '装甲战斗群')!;
      const tempDraft = customs.find((t) => t.nameZh === '临时草案')!;

      eng.applyImmediate({
        tick: 0,
        actorTag: 'GER',
        type: 'DELETE_DIVISION_TEMPLATE',
        payload: { templateId: tempDraft.id },
      });
      eng.applyImmediate({
        tick: 0,
        actorTag: 'GER',
        type: 'QUEUE_DIVISION_TRAINING',
        payload: { templateId: battleGroup.id, deployProvId: berlin.id, armyId: army1.id },
      });

      // Step 20 days, then reorganize a historical division into the custom template
      eng.stepMany(20 * 4);
      eng.applyImmediate({
        tick: eng.tick,
        actorTag: 'GER',
        type: 'REORGANIZE_DIVISION',
        payload: { divisionId: histDiv.id, templateId: battleGroup.id },
      });

      // Run remainder of 1 year (total 1,460 ticks)
      eng.stepMany(YEAR_TICKS_365 - eng.tick);
      return {
        tick: eng.tick,
        dateIso: formatDateIso(eng.tick),
        hash: eng.computeStateHashHex(),
        divs: army.getDivisionsFor('GER').length,
        brigs: army.getBrigadeCount('GER'),
        reorgedSlots: army.getDivision(histDiv.id)?.brigadeIds.length ?? 0,
      };
    };

    const a = runWithDesk();
    const b = runWithDesk();
    expect(a.tick).toBe(YEAR_TICKS_365);
    expect(a.dateIso).toBe('1936-12-31');
    expect(a.reorgedSlots).toBe(3);
    expect(a.hash).toBe(b.hash);
    expect(a.hash).not.toBe(S2_REF_HASH_1YR_GER);
    expect(a.divs).toBe(b.divs);
    expect(a.brigs).toBe(b.brigs);
  }, 45_000);
});
