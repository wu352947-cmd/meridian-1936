import { describe, expect, it } from 'vitest';
import {
  CHRONICLE_NATION_TAGS,
  computeBrigadeEquipmentMultipliers,
  EQUIPMENT_GENERATIONS,
  getEquipmentGenList,
  getEquipmentGenSpec,
  getMaxUnlockedGen,
  getNationalEquipmentDisplay,
  interpolateGenStatMultPermille,
  NATIONAL_EQUIPMENT_CATALOG,
} from '../src/sim/data/equipmentGenerations';
import { getTechNode, TECH_NODES } from '../src/sim/data/techTree1936';
import { EQUIPMENT_LIST, type EquipmentType } from '../src/sim/systems/industryTypes';

const LAND_EQ_TYPES: readonly EquipmentType[] = ['INF_EQ', 'ART_EQ', 'MOT_EQ', 'ARM_EQ'];
const TECH_ID_SET = new Set(TECH_NODES.map((n) => n.id));

describe('Sandbox S4 — Equipment Generations Catalog & Sources Integrity', () => {
  it('1. validates 3–5 gens per EquipmentType, unique IDs, gen0 = 1000‰ baseline, monotonic years, and valid unlockTech', () => {
    const seenIds = new Set<string>();

    for (const eq of EQUIPMENT_LIST) {
      const list = getEquipmentGenList(eq);
      expect(list.length).toBeGreaterThanOrEqual(3);
      expect(list.length).toBeLessThanOrEqual(5);

      let prevYear = 0;
      for (let i = 0; i < list.length; i++) {
        const spec = list[i]!;
        expect(seenIds.has(spec.id)).toBe(false);
        seenIds.add(spec.id);
        expect(spec.genIndex).toBe(i);
        expect(spec.year).toBeGreaterThan(prevYear);
        prevYear = spec.year;
        expect(spec.genericNameZh.trim().length).toBeGreaterThan(0);

        if (i === 0) {
          expect(spec.year).toBe(1936);
          expect(spec.unlockTech).toBeNull();
          expect(spec.unitCostPermille).toBe(1000);
          expect(spec.attackMult).toBe(1000);
          expect(spec.defenseMult).toBe(1000);
          expect(spec.breakthroughMult).toBe(1000);
          expect(spec.armorMult).toBe(1000);
          expect(spec.piercingMult).toBe(1000);
          expect(spec.speedMult).toBe(1000);
        } else {
          expect(spec.unitCostPermille).toBeGreaterThanOrEqual(1050);
          expect(spec.unitCostPermille).toBeLessThanOrEqual(1500);
          if (spec.unlockTech !== null) {
            expect(TECH_ID_SET.has(spec.unlockTech)).toBe(true);
            expect(getTechNode(spec.unlockTech)).not.toBeNull();
          }
        }
      }
    }

    // AIR_TAC / AIR_STR / CONVOY carry names & cost only (no combat multipliers in S4)
    for (const nonLand of ['AIR_TAC', 'AIR_STR', 'CONVOY'] as const) {
      for (const spec of EQUIPMENT_GENERATIONS[nonLand]) {
        expect(spec.attackMult).toBe(1000);
        expect(spec.defenseMult).toBe(1000);
        expect(spec.breakthroughMult).toBe(1000);
        expect(spec.armorMult).toBe(1000);
        expect(spec.piercingMult).toBe(1000);
        expect(spec.speedMult).toBe(1000);
      }
    }
  });

  it('2. covers GER/FRA/GBR/SOV/POL/ITA land equipment with strictly monotonic years and clean generic fallback', () => {
    for (const tag of CHRONICLE_NATION_TAGS) {
      const nationCfg = NATIONAL_EQUIPMENT_CATALOG[tag];
      expect(nationCfg).toBeDefined();

      for (const eq of LAND_EQ_TYPES) {
        const lineCfg = nationCfg![eq];
        expect(lineCfg).toBeDefined();
        expect(lineCfg!.variants.length).toBeGreaterThanOrEqual(1);
        expect(lineCfg!.variants[0]!.genIndex).toBe(0);

        let prevYear = 0;
        let prevGen = -1;
        for (const v of lineCfg!.variants) {
          expect(v.genIndex).toBeGreaterThan(prevGen);
          expect(v.year).toBeGreaterThan(prevYear);
          expect(v.year).toBeGreaterThanOrEqual(1936);
          expect(v.year).toBeLessThanOrEqual(1945);
          expect(v.nameZh.trim().length).toBeGreaterThan(0);
          // Compliance: no Nazi symbols or SS runes in any national display name
          expect(v.nameZh).not.toMatch(/卐|卍|SS/i);
          prevGen = v.genIndex;
          prevYear = v.year;
        }
      }
    }

    // Specific spot checks & fallback for nations without late-war domestic models (e.g., POL ARM_EQ gen2)
    expect(getNationalEquipmentDisplay('GER', 'ARM_EQ', 1).nameZh).toBe('三号战车');
    expect(getNationalEquipmentDisplay('SOV', 'ARM_EQ', 1).nameZh).toBe('T-34 中型战车');
    expect(getNationalEquipmentDisplay('GBR', 'ART_EQ', 2).nameZh).toBe('25 磅野战炮');

    const polLateArm = getNationalEquipmentDisplay('POL', 'ARM_EQ', 2);
    expect(polLateArm.isNational).toBe(false);
    expect(polLateArm.nameZh).toBe(getEquipmentGenSpec('ARM_EQ', 2).genericNameZh);

    // Optional nationalCap restricts max unlocked generation when provided
    const allTechs = () => true;
    expect(getMaxUnlockedGen('GER', 'ARM_EQ', allTechs)).toBe(3);
    expect(getMaxUnlockedGen('POL', 'ARM_EQ', allTechs, 0)).toBe(0);
  });

  it('3. interpolates generation stat multipliers deterministically and keeps gen0 identity = 1000‰', () => {
    // gen0 yields exact 1000‰ identity across all brigade stats
    const baseArm = computeBrigadeEquipmentMultipliers('ARM', { INF_EQ: 0, MOT_EQ: 0, ARM_EQ: 0 });
    expect(baseArm).toEqual({
      attackMult: 1000,
      defenseMult: 1000,
      breakthroughMult: 1000,
      armorMult: 1000,
      piercingMult: 1000,
      speedMult: 1000,
    });

    // Fractional interpolation at gen 1.5 for ARM_EQ: midpoint between gen1 (1120) and gen2 (1240) = 1180
    expect(interpolateGenStatMultPermille('ARM_EQ', 1500, 'attackMult')).toBe(1180);
    expect(interpolateGenStatMultPermille('ARM_EQ', 1500, 'armorMult')).toBe(1180);

    // Combined tech + gen3 ARM multiplier stays bounded and reasonable (tech +63% * gen3 1.36x <= 2.3x)
    const maxArm = computeBrigadeEquipmentMultipliers('ARM', { INF_EQ: 4000, MOT_EQ: 2000, ARM_EQ: 3000 });
    expect(maxArm.attackMult).toBeGreaterThan(1360);
    expect(maxArm.attackMult).toBeLessThan(1850);
    expect(maxArm.armorMult).toBe(1380);
    expect(maxArm.speedMult).toBeGreaterThan(1100);
  });
});
