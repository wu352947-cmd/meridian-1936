import { describe, expect, it } from 'vitest';
import {
  migrateArmySaveState,
  SAVE_SCHEMA_VERSION,
  type LegacySavePayload,
} from '../src/sim/core/SaveMigration';
import { ArmySystem } from '../src/sim/systems/armySystem';
import type { BrigadeState } from '../src/sim/systems/armyTypes';

function makeLegacyBrigade(id: number, owner: string, template: BrigadeState['template'], armyId: number | null): Omit<BrigadeState, 'divisionId'> {
  return {
    id,
    owner,
    template,
    nameZh: `第${id}旅`,
    provinceId: 216,
    armyId,
    orgPermille: 1000,
    strengthPermille: 1000,
    path: [],
    moveProgressFixed: 0,
    moveEdgeCostFixed: 0,
    moveTargetProvId: null,
    manualOverride: false,
    entrenchPermille: 0,
    planPermille: 0,
    inCombatBattleId: null,
    retreating: false,
    zeroSupplyTicks: 0,
    supplyStatus: 'ok',
    supplyValue: 100,
    encircled: false,
    encircledDays: 0,
  };
}

describe('Sandbox Batch S1 — Save Schema v3 Migration (Divisions & Army Groups)', () => {
  it('1. migrates legacy v2 saves by pairing brigades (same template preferred), setting fillCap=1000, and grouping armies per nation', () => {
    expect(SAVE_SCHEMA_VERSION).toBeGreaterThanOrEqual(3);

    const legacyV2: LegacySavePayload = {
      version: 2,
      armies: [
        { id: 1, owner: 'GER', nameZh: '第1东方集团军', color: '#C84B31', commanderId: null, brigadeIds: [1, 2, 3, 4, 5], posture: 'hold' },
        { id: 2, owner: 'GER', nameZh: '第2莱茵集团军', color: '#3A6EA5', commanderId: null, brigadeIds: [6, 7], posture: 'hold' },
        { id: 3, owner: 'FRA', nameZh: '第1阿尔萨斯集团军', color: '#5A8A4F', commanderId: null, brigadeIds: [8, 9, 10], posture: 'hold' },
      ],
      brigades: [
        makeLegacyBrigade(1, 'GER', 'INF', 1),
        makeLegacyBrigade(2, 'GER', 'ARM', 1),
        makeLegacyBrigade(3, 'GER', 'INF', 1),
        makeLegacyBrigade(4, 'GER', 'ARM', 1),
        makeLegacyBrigade(5, 'GER', 'ART', 1),
        makeLegacyBrigade(6, 'GER', 'INF', 2),
        makeLegacyBrigade(7, 'GER', 'INF', 2),
        makeLegacyBrigade(8, 'FRA', 'INF', 3),
        makeLegacyBrigade(9, 'FRA', 'INF', 3),
        makeLegacyBrigade(10, 'FRA', 'MTN', 3),
        makeLegacyBrigade(11, 'GER', 'GAR', null), // unassigned brigade still gets a divisionId
      ],
    };

    const migrated = migrateArmySaveState(legacyV2);
    expect(migrated.version).toBe(SAVE_SCHEMA_VERSION);
    expect(migrated.migratedFromVersion).toBe(2);

    // Every single brigade receives a valid divisionId
    const divById = new Map(migrated.divisions.map((d) => [d.id, d]));
    for (const b of migrated.brigades) {
      expect(b.divisionId).not.toBeNull();
      expect(divById.get(b.divisionId!)!.brigadeIds).toContain(b.id);
      expect(b.strengthPermille).toBe(1000);
    }

    // All migrated divisions have fillCapPermille = 1000 so legacy saves never lose strength
    for (const d of migrated.divisions) {
      expect(d.fillCapPermille).toBe(1000);
    }

    // Same-template pairing inside Army 1: [1(INF),3(INF)], [2(ARM),4(ARM)], [5(ART)]
    const gerA1 = migrated.armies.find((a) => a.id === 1)!;
    expect(gerA1.divisionIds.length).toBe(3);
    const a1Divs = gerA1.divisionIds.map((id) => divById.get(id)!);
    expect(a1Divs[0]!.brigadeIds).toEqual([1, 3]);
    expect(a1Divs[1]!.brigadeIds).toEqual([2, 4]);
    expect(a1Divs[1]!.kind).toBe('PZ_DIV');
    expect(a1Divs[2]!.brigadeIds).toEqual([5]);

    // 1 ArmyGroup per nation containing all legacy armies of that nation
    const gerAg = migrated.armyGroups.filter((g) => g.owner === 'GER');
    const fraAg = migrated.armyGroups.filter((g) => g.owner === 'FRA');
    expect(gerAg.length).toBe(1);
    expect(gerAg[0]!.armyIds).toEqual([1, 2]);
    expect(fraAg.length).toBe(1);
    expect(fraAg[0]!.armyIds).toEqual([3]);

    // Loading into ArmySystem restores complete division/army/armyGroup consistency
    const sys = new ArmySystem();
    sys.importSaveState(legacyV2);
    expect(sys.getAllBrigades().every((b) => b.divisionId !== null)).toBe(true);
    expect(sys.getArmyGroupsFor('GER').length).toBe(1);
    expect(sys.getArmy(1)!.divisionIds.length).toBe(3);
    expect(sys.getArmy(1)!.brigadeIds.length).toBe(5);
  });

  it('2. round-trips v3 ArmySystem save state including divisions, armyGroups, overseas pools and recalls', () => {
    const src = new ArmySystem();
    src.reset();
    src.recallOverseasDivision('SOV', { kind: 'INF_DIV' });
    src.setGeneralMobilization('GER', true);
    const exported = src.exportSaveState();
    expect(exported.version).toBe(SAVE_SCHEMA_VERSION);
    expect(exported.divisions.length).toBe(src.getAllDivisions().length);
    expect(exported.armyGroups.length).toBe(src.getAllArmyGroups().length);
    expect(exported.overseasRecalls.length).toBe(1);
    expect(exported.generalMobilizedTags).toContain('GER');

    const dst = new ArmySystem();
    dst.importSaveState(exported);
    expect(dst.getAllDivisions().length).toBe(src.getAllDivisions().length);
    expect(dst.getAllArmyGroups().length).toBe(src.getAllArmyGroups().length);
    expect(dst.getOverseasRecallsFor('SOV').length).toBe(1);
    expect(dst.isGeneralMobilized('GER')).toBe(true);
  });
});
