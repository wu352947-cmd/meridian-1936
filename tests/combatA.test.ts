/**
 * Combat Batch A unit & integration tests (click-to-order, route preview, waypoints,
 * split/merge/groups, attack odds bands, battle report card, pincer directions, date-skip).
 */
import { describe, expect, it } from 'vitest';
import { getOwnerProvinces, getSimProvince, SIM_PROVINCES } from '../src/sim/data/provinces1936';
import { ArmySystem } from '../src/sim/systems/armySystem';
import { updateBrigadeReadinessTick } from '../src/sim/systems/arrowExecution';
import {
  buildOrderAccessContext,
  classifyOrderTarget,
  computeNeighborOrderHighlights,
} from '../src/ui/combatOrderHelper';

describe('Combat Batch A — Click-to-Order, Highlights & Manual Readiness', () => {
  it('1. classifies adjacent friendly/access as green move, war enemy as red attack, and neutral as blocked', () => {
    // Pick a GER border province adjacent to both GER and POL (and check neutral neighbors)
    const gerBorder = getOwnerProvinces('GER').find(
      (p) =>
        p.neighbors.some((n) => getSimProvince(n)?.owner === 'POL') &&
        p.neighbors.some((n) => getSimProvince(n)?.owner === 'GER'),
    );
    expect(gerBorder).toBeDefined();

    const gerNb = gerBorder!.neighbors.find((n) => getSimProvince(n)?.owner === 'GER')!;
    const polNb = gerBorder!.neighbors.find((n) => getSimProvince(n)?.owner === 'POL')!;

    // At peace: POL is neutral -> NOT highlighted, NOT attackable
    const peaceCtx = buildOrderAccessContext('GER', null, null);
    const hlPeace = computeNeighborOrderHighlights(
      [{ owner: 'GER', provinceId: gerBorder!.id }],
      'GER',
      peaceCtx,
    );
    expect(hlPeace.moveProvIds.has(gerNb)).toBe(true);
    expect(hlPeace.attackProvIds.has(polNb)).toBe(false);
    expect(classifyOrderTarget(polNb, [{ owner: 'GER', provinceId: gerBorder!.id }], 'GER', peaceCtx)).toBe('invalid');

    // At war with POL: POL neighbor turns red attackable, GER neighbor stays green movable
    const warCtx = buildOrderAccessContext(
      'GER',
      {
        wars: [['GER', 'POL']],
        battles: [],
        occupiedProvinces: [],
        pockets: [],
        recentWipeouts: [],
      },
      null,
    );
    const hlWar = computeNeighborOrderHighlights(
      [{ owner: 'GER', provinceId: gerBorder!.id }],
      'GER',
      warCtx,
    );
    expect(hlWar.moveProvIds.has(gerNb)).toBe(true);
    expect(hlWar.attackProvIds.has(polNb)).toBe(true);
    expect(classifyOrderTarget(gerNb, [{ owner: 'GER', provinceId: gerBorder!.id }], 'GER', warCtx)).toBe('adjacent_move');
    expect(classifyOrderTarget(polNb, [{ owner: 'GER', provinceId: gerBorder!.id }], 'GER', warCtx)).toBe('adjacent_attack');
    expect(classifyOrderTarget(gerBorder!.id, [{ owner: 'GER', provinceId: gerBorder!.id }], 'GER', warCtx)).toBe('same_province');

    // Distant GER province -> remote_move; distant POL province -> remote_attack
    const farGer = getOwnerProvinces('GER').find(
      (p) => p.id !== gerBorder!.id && !gerBorder!.neighbors.includes(p.id),
    )!;
    const farPol = getOwnerProvinces('POL').find((p) => !gerBorder!.neighbors.includes(p.id))!;
    expect(classifyOrderTarget(farGer.id, [{ owner: 'GER', provinceId: gerBorder!.id }], 'GER', warCtx)).toBe('remote_move');
    expect(classifyOrderTarget(farPol.id, [{ owner: 'GER', provinceId: gerBorder!.id }], 'GER', warCtx)).toBe('remote_attack');

    // Neutral transit rule: standing inside an allied/access country (ITA) cannot directly attack enemy neighbor
    const itaProv = SIM_PROVINCES.find(
      (p) => p.owner === 'ITA' && p.neighbors.some((n) => getSimProvince(n)?.owner === 'FRA'),
    )!;
    const fraNb = itaProv.neighbors.find((n) => getSimProvince(n)?.owner === 'FRA')!;
    const transitCtx = buildOrderAccessContext(
      'GER',
      {
        wars: [['GER', 'FRA']],
        battles: [],
        occupiedProvinces: [],
        pockets: [],
        recentWipeouts: [],
      },
      {
        revision: 1,
        playerTag: 'GER',
        crisisPermille: 100,
        relations: [],
        factions: [{ id: 'axis', nameZh: '轴心', leaderTag: 'GER', members: ['GER', 'ITA'] }],
        wars: [],
        ultimatums: [],
        pendingGuaranteeCalls: [],
        reparations: [],
        milAccessAll: [],
        guaranteesAll: [],
        exiledTags: [],
        capitulatedTags: [],
      },
    );
    const hlTransit = computeNeighborOrderHighlights(
      [{ owner: 'GER', provinceId: itaProv.id }],
      'GER',
      transitCtx,
    );
    expect(hlTransit.attackProvIds.has(fraNb)).toBe(false);
  });

  it('2. accumulates entrenchment & planning for stationary manualOverride brigades and retains both after returning to frontline', () => {
    const army = new ArmySystem();
    army.reset();
    army.applyDemoFrontline('GER_POL');
    const ger1 = army.getArmiesFor('GER')[0]!;
    expect(ger1.frontline).not.toBeNull();
    expect(ger1.arrow).not.toBeNull();

    const brig = army.getBrigade(ger1.brigadeIds[0]!)!;
    expect(ger1.frontline!.friendlyProvIds.includes(brig.provinceId)).toBe(true);
    brig.manualOverride = true;
    brig.entrenchPermille = 0;
    brig.planPermille = 0;

    // Stationary for 5 days (20 six-hour ticks) under manualOverride
    for (let tick = 1; tick <= 20; tick++) {
      updateBrigadeReadinessTick(army.getAllBrigades(), (id) => army.getArmy(id), tick);
    }
    expect(brig.manualOverride).toBe(true);
    expect(brig.entrenchPermille).toBeGreaterThanOrEqual(150);
    expect(brig.planPermille).toBeGreaterThanOrEqual(150);

    const savedEntrench = brig.entrenchPermille;
    const savedPlan = brig.planPermille;

    // "归队" clears manualOverride WITHOUT losing accumulated entrenchment or planning
    expect(army.unlockManualOverride('GER', brig.id)).toBe(true);
    expect(brig.manualOverride).toBe(false);
    expect(brig.entrenchPermille).toBe(savedEntrench);
    expect(brig.planPermille).toBe(savedPlan);

    // Marching clears entrenchment as before
    const nbGer = getSimProvince(brig.provinceId)!.neighbors.find((n) => getSimProvince(n)?.owner === 'GER')!;
    expect(army.marchBrigades('GER', [brig.id], nbGer, 0)).toBe(1);
    expect(brig.manualOverride).toBe(true);
    expect(brig.entrenchPermille).toBe(0);
  });
});
