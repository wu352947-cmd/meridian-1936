/**
 * Combat Batch A unit & integration tests (click-to-order, route preview, waypoints,
 * split/merge/groups, attack odds bands, battle report card, pincer directions, date-skip).
 */
import { describe, expect, it } from 'vitest';
import { SimEngine } from '../src/sim/core/SimEngine';
import { getOwnerProvinces, getSimProvince, SIM_PROVINCES } from '../src/sim/data/provinces1936';
import { ArmySystem } from '../src/sim/systems/armySystem';
import { updateBrigadeReadinessTick } from '../src/sim/systems/arrowExecution';
import { findMultiLegLandPath } from '../src/sim/systems/pathfinding';
import {
  buildOrderAccessContext,
  buildRoutePreview,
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

  it('3. matches route preview exact tick count & days to actual march arrival tick count', () => {
    const army = new ArmySystem();
    army.reset();
    const gerBrigs = army.getAllBrigades().filter((b) => b.owner === 'GER');
    const b = gerBrigs[0]!;
    const gerProvs = getOwnerProvinces('GER');
    // Pick a distant reachable GER province (at least 3 hops away)
    const startId = b.provinceId;
    const farProv = gerProvs.find((p) => {
      if (p.id === startId) return false;
      const r = findMultiLegLandPath({
        startProvId: startId,
        waypointProvIds: [p.id],
        ownerTag: 'GER',
        speedTenth: 40,
      });
      return Boolean(r && r.path.length >= 3);
    });
    expect(farProv).toBeDefined();

    const snap = army.getSnapshotFor('GER', () => 0, 0);
    const bSnap = snap.brigades.find((x) => x.id === b.id)!;
    const ctx = buildOrderAccessContext('GER', null, null);
    const preview = buildRoutePreview([bSnap], snap.armies, 'GER', snap.playerArmySpeedModPermille, [farProv!.id], ctx, true);
    expect(preview).not.toBeNull();
    expect(preview!.totalTicks).toBeGreaterThan(0);
    expect(preview!.totalDays).toBe(Math.max(1, Math.ceil(preview!.totalTicks / 4)));

    // Execute real march and count ticks to arrival
    expect(army.marchBrigades('GER', [b.id], farProv!.id, 0)).toBe(1);
    let ticks = 0;
    while (b.provinceId !== farProv!.id && ticks < 400) {
      army.stepTick(() => 0);
      ticks += 1;
    }
    expect(b.provinceId).toBe(farProv!.id);
    expect(ticks).toBe(preview!.totalTicks);
  });

  it('4. splices Shift waypoints deterministically via MARCH_BRIGADES_VIA and visits waypoint in order', () => {
    const gerProvs = getOwnerProvinces('GER');
    // Find a valid start -> wp -> goal triple inside GER where direct path does NOT pass through wp
    const startProv = gerProvs[0]!;
    let wpId = -1;
    let goalId = -1;
    for (const g of gerProvs) {
      if (g.id === startProv.id) continue;
      const direct = findMultiLegLandPath({
        startProvId: startProv.id,
        waypointProvIds: [g.id],
        ownerTag: 'GER',
        speedTenth: 40,
      });
      if (!direct || direct.path.length < 2) continue;
      const directSet = new Set(direct.path);
      const detour = gerProvs.find((w) => {
        if (w.id === startProv.id || w.id === g.id || directSet.has(w.id)) return false;
        const via = findMultiLegLandPath({
          startProvId: startProv.id,
          waypointProvIds: [w.id, g.id],
          ownerTag: 'GER',
          speedTenth: 40,
        });
        return Boolean(via && via.legs.length === 2);
      });
      if (detour) {
        wpId = detour.id;
        goalId = g.id;
        break;
      }
    }
    expect(wpId).toBeGreaterThan(0);
    expect(goalId).toBeGreaterThan(0);

    const runViaSim = () => {
      const eng = new SimEngine(19360808, 'GER');
      eng.resetScenario({ scenarioId: '1936', countryTag: 'GER', seed: 19360808 });
      const snap0 = eng.getArmySnapshot('GER');
      const b0 = snap0.brigades.find((b) => b.owner === 'GER' && b.provinceId === startProv.id)
        ?? snap0.brigades.find((b) => b.owner === 'GER')!;
      // Re-resolve waypoints from b0.provinceId if needed
      const start = b0.provinceId;
      const multi = findMultiLegLandPath({
        startProvId: start,
        waypointProvIds: [wpId, goalId],
        ownerTag: 'GER',
        speedTenth: 40,
      });
      expect(multi).not.toBeNull();
      eng.enqueueCommand({
        tick: 0,
        actorTag: 'GER',
        type: 'MARCH_BRIGADES_VIA',
        payload: { brigadeIds: [b0.id], waypointProvIds: [wpId, goalId] },
      });
      let visitedWp = false;
      let arrivedGoal = false;
      for (let t = 0; t < 300; t++) {
        eng.stepTick();
        const cur = eng.getArmySnapshot('GER').brigades.find((x) => x.id === b0.id)!;
        if (cur.provinceId === wpId) visitedWp = true;
        if (cur.provinceId === goalId && visitedWp) {
          arrivedGoal = true;
          break;
        }
      }
      return { visitedWp, arrivedGoal, hash: eng.computeStateHash() };
    };

    const r1 = runViaSim();
    const r2 = runViaSim();
    expect(r1.visitedWp).toBe(true);
    expect(r1.arrivedGoal).toBe(true);
    expect(r1.hash).toBe(r2.hash);
  });
});
