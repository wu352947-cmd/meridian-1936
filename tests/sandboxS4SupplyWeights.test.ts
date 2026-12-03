import { describe, expect, it } from 'vitest';
import { LEGACY_S3_RULES_CONFIG } from '../src/sim/core/RulesConfig';
import { SimEngine } from '../src/sim/core/SimEngine';
import type { BrigadeType } from '../src/sim/data/brigadeTemplates';
import { estimateDivisionTemplate } from '../src/sim/systems/divisionTemplateMath';
import { createEmptyModifiers } from '../src/sim/systems/modifierTypes';
import {
  buildFastStackCounts,
  evaluateSupplyEffect,
  stepBrigadeSupplyTick,
} from '../src/sim/systems/supplyPenalties';
import {
  BRIGADE_SUPPLY_WEIGHT_PERMILLE,
  calcBrigadeSupplyLoadMilli,
  getBrigadeSupplyWeightPermille,
} from '../src/sim/systems/supplyTypes';

describe('Sandbox S4 — Per-Brigade Supply Load Weights (Sim & TO&E Desk Sync)', () => {
  it('1. enforces exact centralized original weights (INF/MTN/GAR 1000‰, ART 1200‰, MOT 1500‰, ARM 2000‰)', () => {
    expect(BRIGADE_SUPPLY_WEIGHT_PERMILLE).toEqual({
      INF: 1000,
      MTN: 1000,
      GAR: 1000,
      ART: 1200,
      MOT: 1500,
      ARM: 2000,
    });
    expect(calcBrigadeSupplyLoadMilli('INF')).toBe(15_000);
    expect(calcBrigadeSupplyLoadMilli('ART')).toBe(18_000);
    expect(calcBrigadeSupplyLoadMilli('MOT')).toBe(22_500);
    expect(calcBrigadeSupplyLoadMilli('ARM')).toBe(30_000);

    // supply_consumption modifier (-200‰ = -20%) scales brigade supply weight proportionally
    expect(getBrigadeSupplyWeightPermille('ARM', true, -200)).toBe(1600);
    expect(calcBrigadeSupplyLoadMilli('ARM', true, -200)).toBe(24_000);
  });

  it('2. overloads same-province ARM concentration sooner than INF concentration, while respecting supplyWeights flag', () => {
    const eng = new SimEngine(19360701, 'GER');
    const army = eng.getArmySystemForTest();
    // Pick a province where supply S=60 (Cap=4 standard brigades = 4000‰)
    const testProv = 247;

    const inf3 = [
      army.spawnBrigadeForTest('GER', 'INF', testProv, null, 1000, 1000),
      army.spawnBrigadeForTest('GER', 'INF', testProv, null, 1000, 1000),
      army.spawnBrigadeForTest('GER', 'INF', testProv, null, 1000, 1000),
    ];
    const arm3 = [
      army.spawnBrigadeForTest('POL', 'ARM', testProv, null, 1000, 1000),
      army.spawnBrigadeForTest('POL', 'ARM', testProv, null, 1000, 1000),
      army.spawnBrigadeForTest('POL', 'ARM', testProv, null, 1000, 1000),
    ];

    stepBrigadeSupplyTick([...inf3, ...arm3], {
      getSupply: () => 60, // Cap = 4 (4000‰)
      getAttritionMultPermille: () => 1000,
      useSupplyWeights: true,
    });

    // 3 INF = 3000‰ <= 4000‰ -> OK; 3 ARM = 6000‰ > 4000‰ -> LOW (overloaded!)
    for (const b of inf3) expect(b.supplyStatus).toBe('ok');
    for (const b of arm3) expect(b.supplyStatus).toBe('low');

    const counter = buildFastStackCounts([...inf3, ...arm3], true);
    expect(counter.getLoadWeightPermille('GER', testProv)).toBe(3000);
    expect(counter.getLoadWeightPermille('POL', testProv)).toBe(6000);

    const effArm = evaluateSupplyEffect(60, 3, 0, counter.getLoadWeightPermille('POL', testProv));
    expect(effArm.status).toBe('low');
    expect(effArm.combatMultPermille).toBeLessThan(900);
    expect(effArm.noteZh).toContain('超载 6/4');

    // With supply_consumption = -350‰ (3 ARM * 1300 = 3900 <= 4000), overload clears!
    stepBrigadeSupplyTick(arm3, {
      getSupply: () => 60,
      getAttritionMultPermille: () => 1000,
      useSupplyWeights: true,
      getSupplyConsumptionMod: () => -350,
    });
    for (const b of arm3) expect(b.supplyStatus).toBe('ok');

    // With legacy supplyWeights = false, 3 ARM in S=60 stays OK (3 <= 4)
    const legEng = new SimEngine(19360701, 'GER', LEGACY_S3_RULES_CONFIG);
    expect(legEng.getRulesConfig().supplyWeights).toBe(false);
    stepBrigadeSupplyTick(arm3, {
      getSupply: () => 60,
      getAttritionMultPermille: () => 1000,
      useSupplyWeights: false,
    });
    for (const b of arm3) expect(b.supplyStatus).toBe('ok');
  });

  it('3. matches TO&E Desk estimateDivisionTemplate supply weights identically to sim buildFastStackCounts', () => {
    const eng = new SimEngine(19360702, 'GER');
    const army = eng.getArmySystemForTest();
    const combos: BrigadeType[][] = [
      ['INF', 'ART'],
      ['ARM', 'MOT', 'ART'],
      ['ARM', 'ARM', 'MOT', 'ART'],
      ['GAR'],
      ['MTN', 'MTN', 'ART'],
    ];
    const mods = createEmptyModifiers();
    mods.supply_consumption = -100; // -10%

    for (let idx = 0; idx < combos.length; idx++) {
      const slots = combos[idx]!;
      const provId = 200 + idx;
      const brigs = slots.map((t) => army.spawnBrigadeForTest('GER', t, provId, null, 1000, 1000));

      const estBase = estimateDivisionTemplate(slots);
      const simBase = buildFastStackCounts(brigs, true).getLoadWeightPermille('GER', provId);
      expect(estBase.supplyWeightPermille).toBe(simBase);
      expect(estBase.supplyLoadMilli).toBe(simBase * 15);

      const estMod = estimateDivisionTemplate(slots, { nationMods: mods });
      const simMod = buildFastStackCounts(brigs, true, () => -100).getLoadWeightPermille('GER', provId);
      expect(estMod.supplyWeightPermille).toBe(simMod);
      expect(estMod.supplyLoadMilli).toBe(simMod * 15);
    }
  });
});
