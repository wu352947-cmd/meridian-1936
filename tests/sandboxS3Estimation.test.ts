import { describe, expect, it } from 'vitest';
import { BRIGADE_TEMPLATES, type BrigadeType } from '../src/sim/data/brigadeTemplates';
import { DIVISION_TEMPLATE_RULES } from '../src/sim/data/divisionTemplateRules';
import { SIM_PROVINCES } from '../src/sim/data/provinces1936';
import { getRiverCrossing } from '../src/sim/data/riverCrossings1936';
import { getProvinceFortLevel } from '../src/sim/data/combatDefines';
import type { BrigadeSnap } from '../src/sim/systems/armyTypes';
import {
  estimateDivisionTemplate,
  REFERENCE_INFANTRY_SLOTS,
} from '../src/sim/systems/divisionTemplateMath';
import { SUPPLY_DEFINES } from '../src/sim/systems/supplyTypes';
import { evaluateAttackOdds } from '../src/ui/attackOddsHelper';

function makeFullBrigadeSnap(id: number, owner: string, template: BrigadeType, provId: number): BrigadeSnap {
  return {
    id,
    owner,
    template,
    nameZh: `测试第${id}旅`,
    provinceId: provId,
    divisionId: null,
    armyId: null,
    orgPermille: 1000,
    strengthPermille: 1000,
    movingToProvId: null,
    moveTargetProvId: null,
    moveProgressPermille: 0,
    etaTicks: 0,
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

function findCleanPlainsPair(): { fromProvId: number; targetProvId: number } {
  for (const target of SIM_PROVINCES) {
    if (target.terrain !== 'plains' || getProvinceFortLevel(target.id) > 0) continue;
    for (const nb of target.neighbors) {
      if (getRiverCrossing(nb, target.id) === 'none') {
        return { fromProvId: nb, targetProvId: target.id };
      }
    }
  }
  throw new Error('No clean plains adjacent province pair found');
}

describe('Sandbox S3 — Read-only Division Template Estimation Math', () => {
  it('sums manpower, equipment, train days, and uniform supply load accurately against hand calculations', () => {
    const slots: BrigadeType[] = ['ARM', 'MOT', 'ART'];
    const est = estimateDivisionTemplate(slots);

    expect(est.valid).toBe(true);
    // Manpower: ARM(8000) + MOT(10000) + ART(6000) = 24000
    expect(est.manpower).toBe(
      BRIGADE_TEMPLATES.ARM.manpower + BRIGADE_TEMPLATES.MOT.manpower + BRIGADE_TEMPLATES.ART.manpower,
    );
    // Equipment: INF_EQ 40+100+30=170, ART_EQ 10+45=55, MOT_EQ 20+35=55, ARM_EQ 50
    expect(est.equipmentByType.INF_EQ).toBe(170);
    expect(est.equipmentByType.ART_EQ).toBe(55);
    expect(est.equipmentByType.MOT_EQ).toBe(55);
    expect(est.equipmentByType.ARM_EQ).toBe(50);

    // Train days: max(60, 45, 45) + (3 - 1) * EXTRA_TRAIN_DAYS_PER_SLOT (5) = 70
    expect(est.baseTrainDays).toBe(60 + 2 * DIVISION_TEMPLATE_RULES.EXTRA_TRAIN_DAYS_PER_SLOT);
    expect(est.trainDays).toBe(70);

    // Supply load: S4 weighted default ARM(30) + MOT(22.5) + ART(18) = 70.5 pts; legacy uniform = 3 * 15 = 45 pts
    expect(est.supplyBrigadeSlots).toBe(3);
    expect(est.supplyWeightPermille).toBe(4700);
    expect(est.supplyLoadPoints).toBe(70.5);
    expect(estimateDivisionTemplate(slots, { useSupplyWeights: false }).supplyLoadPoints).toBe(
      3 * SUPPLY_DEFINES.supplyPerBrigade,
    );

    // Slowest brigade in [ARM(80), MOT(90), ART(40)] is ART (40 = 4.0 km/h)
    expect(est.minSpeedTenth).toBe(40);
  });

  it('matches evaluateAttackOdds identically on the exact same open-plains clear-day inputs and is deterministic', () => {
    const pair = findCleanPlainsPair();
    // Tick 600 = May 31 daytime (tick % 4 === 0 => 00:00? Wait: let's check tickToDate daytime: tick % 4 === 1 or 2 is daytime)
    const summerDayTick = 601; // 1936-05-31 06:00 (clear summer daytime)

    const cases: BrigadeType[][] = [
      ['INF', 'ART'],
      ['ARM', 'MOT', 'ART'],
      ['ARM', 'ARM', 'MOT', 'ART'],
      ['GAR'],
      ['INF', 'INF', 'INF', 'ART'],
    ];

    for (const slots of cases) {
      const estA = estimateDivisionTemplate(slots);
      const estB = estimateDivisionTemplate(slots);
      expect(estA).toEqual(estB);

      // Forward: slots attacking reference [INF, ART]
      const atkBrigs = slots.map((t, i) => makeFullBrigadeSnap(i + 1, 'GER', t, pair.fromProvId));
      const refDefBrigs = REFERENCE_INFANTRY_SLOTS.map((t, i) => makeFullBrigadeSnap(101 + i, 'POL', t, pair.targetProvId));
      const fwdOdds = evaluateAttackOdds({
        selectedBrigades: atkBrigs,
        allBrigades: [...atkBrigs, ...refDefBrigs],
        armies: [],
        targetProvId: pair.targetProvId,
        playerTag: 'GER',
        ctx: {
          controllerByProv: new Map([[pair.targetProvId, 'POL'], [pair.fromProvId, 'GER']]),
          hostileTags: new Set(['POL']),
          accessTags: new Set(),
          getController: (pid) => (pid === pair.targetProvId ? 'POL' : 'GER'),
        },
        simTick: summerDayTick,
        etaDays: 1,
      });
      expect(fwdOdds).not.toBeNull();
      expect(estA.attackScore).toBe(fwdOdds!.score);
      expect(estA.attackBand.id).toBe(fwdOdds!.band.id);

      // Reverse: reference [INF, ART] attacking slots (defense band = -attackerScore)
      const refAtkBrigs = REFERENCE_INFANTRY_SLOTS.map((t, i) => makeFullBrigadeSnap(201 + i, 'POL', t, pair.fromProvId));
      const ourDefBrigs = slots.map((t, i) => makeFullBrigadeSnap(301 + i, 'GER', t, pair.targetProvId));
      const revOdds = evaluateAttackOdds({
        selectedBrigades: refAtkBrigs,
        allBrigades: [...refAtkBrigs, ...ourDefBrigs],
        armies: [],
        targetProvId: pair.targetProvId,
        playerTag: 'POL',
        ctx: {
          controllerByProv: new Map([[pair.targetProvId, 'GER'], [pair.fromProvId, 'POL']]),
          hostileTags: new Set(['GER']),
          accessTags: new Set(),
          getController: (pid) => (pid === pair.targetProvId ? 'GER' : 'POL'),
        },
        simTick: summerDayTick,
        etaDays: 1,
      });
      expect(revOdds).not.toBeNull();
      expect(estA.defenseScore).toBe(-revOdds!.score);
    }

    // Stronger armored battlegroup should clearly beat single garrison on both attack and defense
    const armorGroup = estimateDivisionTemplate(['ARM', 'MOT', 'ART']);
    const singleGar = estimateDivisionTemplate(['GAR']);
    expect(armorGroup.attackScore).toBeGreaterThan(singleGar.attackScore);
    expect(armorGroup.defenseScore).toBeGreaterThan(singleGar.defenseScore);
    expect(armorGroup.attackBand.tone).toBe('good');
    expect(singleGar.attackBand.tone).toBe('bad');
  });
});
