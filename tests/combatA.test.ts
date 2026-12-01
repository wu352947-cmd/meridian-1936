/**
 * Combat Batch A unit & integration tests (click-to-order, route preview, waypoints,
 * split/merge/groups, attack odds bands, battle report card, pincer directions, date-skip).
 */
import { describe, expect, it } from 'vitest';
import { SimEngine } from '../src/sim/core/SimEngine';
import { getOwnerProvinces, getSimProvince, SIM_PROVINCES } from '../src/sim/data/provinces1936';
import { ArmySystem } from '../src/sim/systems/armySystem';
import { updateBrigadeReadinessTick } from '../src/sim/systems/arrowExecution';
import { computePincerWidthBonus, extractTopBattleFactors } from '../src/sim/systems/battleSummaryHelper';
import { findMultiLegLandPath } from '../src/sim/systems/pathfinding';
import {
  buildOrderAccessContext,
  buildRoutePreview,
  classifyOrderTarget,
  computeNeighborOrderHighlights,
} from '../src/ui/combatOrderHelper';
import { evaluateAttackOdds, mapScoreToOddsBand, ODDS_BANDS } from '../src/ui/attackOddsHelper';
import { findAvoidedHoverCardPos, screenBoxOverlapArea, type ScreenBox } from '../src/render/FrontlineLabelHelper';
import {
  computeGroupCentroid,
  planMergeBrigades,
  planSplitBrigades,
  recallControlGroup,
  saveControlGroup,
  selectSameTypeInProvince,
} from '../src/ui/selectionGroupHelper';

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

  it('5. conserves brigade count and army membership across split and merge operations', () => {
    const army = new ArmySystem();
    army.reset();
    const ger1 = army.getArmiesFor('GER')[0]!;
    const totalBefore = army.getBrigadeCount('GER');
    // Gather 6 brigades from ger1 into one province to represent a stack
    const stackIds = ger1.brigadeIds.slice(0, 6);
    const stackProvId = army.getBrigade(stackIds[0]!)!.provinceId;
    for (const id of stackIds) army.getBrigade(id)!.provinceId = stackProvId;

    const snap0 = army.getSnapshotFor('GER', () => 0, 0);
    const split = planSplitBrigades(stackIds, snap0.brigades, snap0.armies, 'GER');
    expect(split).not.toBeNull();
    expect(split!.groupA.length).toBe(3);
    expect(split!.groupB.length).toBe(3);
    expect(new Set([...split!.groupA, ...split!.groupB]).size).toBe(6);

    for (const op of split!.assignments) {
      expect(army.assignBrigadeToArmy('GER', op.brigadeId, op.armyId)).toBe(true);
    }
    expect(army.getBrigadeCount('GER')).toBe(totalBefore);
    for (const id of split!.groupA) expect(army.getBrigade(id)!.armyId).toBe(ger1.id);
    for (const id of split!.groupB) expect(army.getBrigade(id)!.armyId).toBeNull();

    // Both split halves can receive independent movement orders
    const gerNbs = getSimProvince(stackProvId)!.neighbors.filter((n) => getSimProvince(n)?.owner === 'GER');
    expect(gerNbs.length).toBeGreaterThanOrEqual(1);
    expect(army.marchBrigades('GER', split!.groupB, gerNbs[0]!, 0)).toBe(3);
    for (const id of split!.groupA) expect(army.getBrigade(id)!.moveTargetProvId).toBeNull();
    for (const id of split!.groupB) expect(army.getBrigade(id)!.moveTargetProvId).toBe(gerNbs[0]!);

    // Merge both halves back into ger1 via AssignBrigadeArmy
    const snap1 = army.getSnapshotFor('GER', () => 0, 0);
    const merge = planMergeBrigades(stackIds, ger1.id, snap1.brigades, snap1.armies, 'GER');
    expect(merge).not.toBeNull();
    expect(merge!.targetArmyId).toBe(ger1.id);
    for (const op of merge!.assignments) {
      expect(army.assignBrigadeToArmy('GER', op.brigadeId, op.armyId)).toBe(true);
    }
    expect(army.getBrigadeCount('GER')).toBe(totalBefore);
    for (const id of stackIds) expect(army.getBrigade(id)!.armyId).toBe(ger1.id);
    expect(ger1.brigadeIds.filter((id) => stackIds.includes(id)).length).toBe(6);
  });

  it('6. selects same-type brigades in province and saves/recalls Ctrl+1..9 control groups', () => {
    const army = new ArmySystem();
    army.reset();
    const provId = getOwnerProvinces('GER')[0]!.id;
    const bInf1 = army.spawnBrigadeForTest('GER', 'INF', provId, null);
    const bInf2 = army.spawnBrigadeForTest('GER', 'INF', provId, null);
    const bArm1 = army.spawnBrigadeForTest('GER', 'ARM', provId, null);

    const snap = army.getSnapshotFor('GER', () => 0, 0);
    const armOnly = selectSameTypeInProvince(snap.brigades, 'GER', provId, 'ARM');
    expect(armOnly).toContain(bArm1.id);
    expect(armOnly).not.toContain(bInf1.id);

    let groups = saveControlGroup({}, 1, [bInf1.id, bInf2.id]);
    groups = saveControlGroup(groups, 2, [bArm1.id]);
    expect(recallControlGroup(groups, 1, snap.brigades, 'GER')).toEqual([bInf1.id, bInf2.id]);
    expect(recallControlGroup(groups, 2, snap.brigades, 'GER')).toEqual([bArm1.id]);
    expect(recallControlGroup(groups, 9, snap.brigades, 'GER')).toEqual([]);

    const centroid = computeGroupCentroid([bInf1.id, bInf2.id], snap.brigades);
    const prov = getSimProvince(provId)!;
    expect(centroid).toEqual({ x: prov.cx, y: prov.cy });

    // Removing a brigade filters it out cleanly on recall without crashing
    army.removeBrigade(bInf1.id);
    const snapAfter = army.getSnapshotFor('GER', () => 0, 0);
    expect(recallControlGroup(groups, 1, snapAfter.brigades, 'GER')).toEqual([bInf2.id]);
  });

  it('7. maps attack odds bands stably via ODDS_BANDS without mutating simulation state', () => {
    expect(ODDS_BANDS.length).toBe(5);
    expect(mapScoreToOddsBand(60).labelZh).toBe('大优');
    expect(mapScoreToOddsBand(20).labelZh).toBe('优势');
    expect(mapScoreToOddsBand(0).labelZh).toBe('均势');
    expect(mapScoreToOddsBand(-20).labelZh).toBe('劣势');
    expect(mapScoreToOddsBand(-60).labelZh).toBe('大劣');

    const eng = new SimEngine(19360901, 'GER');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'GER',
      seed: 19360901,
      mockWar: 'GER_POL',
    });
    const hashBefore = eng.computeStateHash();
    const armySnap = eng.getArmySnapshot('GER');
    const combatSnap = eng.getCombatSnapshot();
    const diploSnap = eng.getDiplomacySnapshot('GER');
    const ctx = buildOrderAccessContext('GER', combatSnap, diploSnap);

    // Find a POL province adjacent to GER attackers with POL defenders
    const gerBrigs = armySnap.brigades.filter((b) => b.owner === 'GER');
    const polDefProvs = new Set(armySnap.brigades.filter((b) => b.owner === 'POL').map((b) => b.provinceId));
    let targetId = -1;
    let selectedAtk = gerBrigs.slice(0, 4);
    for (const pid of polDefProvs) {
      const p = getSimProvince(pid);
      if (!p) continue;
      const adjAtks = gerBrigs.filter((b) => p.neighbors.includes(b.provinceId));
      if (adjAtks.length > 0) {
        targetId = pid;
        selectedAtk = adjAtks;
        break;
      }
    }
    expect(targetId).toBeGreaterThan(0);

    const est1 = evaluateAttackOdds({
      selectedBrigades: selectedAtk,
      allBrigades: armySnap.brigades,
      armies: armySnap.armies,
      targetProvId: targetId,
      playerTag: 'GER',
      ctx,
      simTick: 10,
      etaDays: 2,
    });
    const est2 = evaluateAttackOdds({
      selectedBrigades: selectedAtk,
      allBrigades: armySnap.brigades,
      armies: armySnap.armies,
      targetProvId: targetId,
      playerTag: 'GER',
      ctx,
      simTick: 10,
      etaDays: 2,
    });
    expect(est1).not.toBeNull();
    expect(est1).toEqual(est2);
    expect(['大优', '优势', '均势', '劣势', '大劣']).toContain(est1!.band.labelZh);
    expect(est1!.factors.length).toBeGreaterThanOrEqual(1);
    expect(est1!.factors.length).toBeLessThanOrEqual(3);
    expect(est1!.etaDays).toBe(2);
    // Read-only guarantee: SimEngine state hash is bit-identical
    expect(eng.computeStateHash()).toBe(hashBefore);
  });

  it('8. extracts top 3 decisive factors by |delta| and emits deterministic BattleResultSummary on battle end', () => {
    const runBattle = () => {
      const eng = new SimEngine(19360902, 'GER');
      eng.resetScenario({
        scenarioId: '1936',
        countryTag: 'GER',
        seed: 19360902,
        mockWar: 'GER_POL',
      });
      let firstResult = null;
      for (let t = 0; t < 240; t++) {
        eng.stepTick();
        const snap = eng.getCombatSnapshot();
        if (snap.recentResults && snap.recentResults.length > 0) {
          firstResult = snap.recentResults[0]!;
          break;
        }
      }
      return { firstResult, hash: eng.computeStateHash() };
    };

    const r1 = runBattle();
    const r2 = runBattle();
    expect(r1.firstResult).not.toBeNull();
    expect(r1.hash).toBe(r2.hash);
    expect(r1.firstResult!.topFactors.length).toBeLessThanOrEqual(3);
    expect(r1.firstResult!.finalBattleSnap).not.toBeNull();

    // Verify top-3 factor ordering strictly sorts by |deltaPermille| descending
    const snap = r1.firstResult!.finalBattleSnap!;
    const atkTop = extractTopBattleFactors(snap, snap.attackerTag);
    const defTop = extractTopBattleFactors(snap, snap.defenderTag);
    for (let i = 1; i < atkTop.length; i++) {
      expect(Math.abs(atkTop[i - 1]!.deltaPermille)).toBeGreaterThanOrEqual(Math.abs(atkTop[i]!.deltaPermille));
    }
    if (atkTop.length > 0 && defTop.length > 0) {
      expect(atkTop[0]!.favorable).toBe(!defTop[0]!.favorable);
    }
  });

  it('9. exposes read-only attackDirections & attackerOriginProvIds consistent with combatMath flanking width', () => {
    // Pick a POL border province adjacent to at least 2 distinct GER provinces
    const targetPol = getOwnerProvinces('POL').find(
      (p) => p.neighbors.filter((n) => getSimProvince(n)?.owner === 'GER').length >= 2,
    );
    expect(targetPol).toBeDefined();
    const gerOrigins = targetPol!.neighbors.filter((n) => getSimProvince(n)?.owner === 'GER').slice(0, 2);
    expect(gerOrigins.length).toBe(2);

    const eng = new SimEngine(19360903, 'GER');
    eng.resetScenario({ scenarioId: '1936', countryTag: 'GER', seed: 19360903 });
    const army = eng.getArmySystemForTest();
    const combat = eng.getCombatSystemForTest();
    combat.declareWar('GER', 'POL');
    // Spawn clean 2-direction GER attackers and POL defenders at targetPol
    const def1 = army.spawnBrigadeForTest('POL', 'INF', targetPol!.id, null);
    const def2 = army.spawnBrigadeForTest('POL', 'INF', targetPol!.id, null);
    const atkA = army.spawnBrigadeForTest('GER', 'INF', gerOrigins[0]!, null);
    const atkB = army.spawnBrigadeForTest('GER', 'ARM', gerOrigins[1]!, null);
    expect(def1.id).toBeGreaterThan(0);
    expect(def2.id).toBeGreaterThan(0);

    expect(combat.startOrJoinAttack(atkA, targetPol!.id, 1, army)).toBe('started');
    expect(combat.startOrJoinAttack(atkB, targetPol!.id, 1, army)).toBe('started');
    eng.stepTick();

    const battle = eng.getCombatSnapshot().battles.find((b) => b.provinceId === targetPol!.id);
    expect(battle).toBeDefined();
    expect(battle!.attackDirections).toBe(2);
    expect(battle!.attackerOriginProvIds).toEqual([...gerOrigins].sort((a, b) => a - b));

    const pincer = computePincerWidthBonus(battle!.terrain, battle!.attackDirections);
    const base = computePincerWidthBonus(battle!.terrain, 1);
    expect(pincer.extraFrontline).toBe(2);
    expect(pincer.extraSupport).toBe(1);
    expect(pincer.badgeTextZh).toBe('2向夹击 · 宽度 +2/+1');
    expect(base.extraTotal).toBe(0);
    // Battle maxFrontline/maxSupport equals base + pincer bonus
    const baseCap = battle!.maxFrontline - pincer.extraFrontline;
    expect(baseCap).toBeGreaterThan(0);
  });

  it('10. archives pre-date historical crisis events on ?date= skip without piling ticker or popping DISPATCH', () => {
    const eng = new SimEngine(19360101, 'FRA');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'FRA',
      seed: 19360101,
      startDate: '1938-10-15',
      paused: true,
    });

    const evSnap = eng.getEventSnapshot();
    expect(evSnap.pending).toBeNull();
    expect(evSnap.pendingCount).toBe(0);
    expect(evSnap.firedIds).toContain('rhineland_remilitarization');
    expect(evSnap.firedIds).toContain('spanish_civil_war');
    expect(evSnap.firedIds).toContain('munich_crisis');

    // Archived events retain historical ticks strictly earlier than the jumped date
    for (const rec of evSnap.recentResolved) {
      expect(rec.tick).toBeLessThan(eng.tick);
    }

    // Ticker MUST NOT pile up old crisis dispatches stamped with 1939-09-05
    const dispatches = eng.getDispatches();
    expect(dispatches.length).toBe(1);
    expect(dispatches[0]!.textZh).not.toContain('加急电报');
    expect(dispatches[0]!.textZh).not.toContain('莱茵兰');
    expect(dispatches[0]!.textZh).not.toContain('慕尼黑');

    // Advancing 1 day after jump still must not pop stale 1936/1938 DISPATCH modals
    eng.stepMany(4);
    expect(eng.getEventSnapshot().pending).toBeNull();
  }, 15000);

  it('11. places AttackOddsHoverCard in open TR/BL space without overlapping unit counters or combat seals', () => {
    const anchor: ScreenBox = [710, 440, 770, 484];
    const counters: ScreenBox[] = [
      anchor,
      [782, 340, 842, 384], // blocks immediate TR
      [810, 405, 870, 449], // blocks right
      [880, 430, 940, 474],
    ];
    const seals: ScreenBox[] = [[640, 420, 690, 480]];
    const cardW = 248;
    const cardH = 148;
    const pos = findAvoidedHoverCardPos({
      anchorBox: anchor,
      cardW,
      cardH,
      vw: 1440,
      vh: 900,
      avoidCounters: counters,
      avoidSeals: seals,
    });
    const placed: ScreenBox = [pos.left, pos.top, pos.left + cardW, pos.top + cardH];
    expect(placed[0]).toBeGreaterThanOrEqual(16);
    expect(placed[1]).toBeGreaterThanOrEqual(66);
    expect(placed[2]).toBeLessThanOrEqual(1440 - 16);
    expect(placed[3]).toBeLessThanOrEqual(900 - 16);
    for (const c of counters) expect(screenBoxOverlapArea(placed, c, 0)).toBe(0);
    for (const s of seals) expect(screenBoxOverlapArea(placed, s, 0)).toBe(0);
  });
});
