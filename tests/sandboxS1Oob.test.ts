import { describe, expect, it } from 'vitest';
import { SimEngine } from '../src/sim/core/SimEngine';
import { MAX_ARMY_DIVISIONS } from '../src/sim/data/divisionKinds';
import { ALL_PLAYABLE_NATIONS_1936 } from '../src/sim/data/nations1936';
import { RHINELAND_DMZ_PROVINCE_IDS } from '../src/sim/data/oob1936';
import { GBR_OVERSEAS_MANPOWER } from '../src/sim/data/oob1936/gbr';

describe('Sandbox Batch S1 — 1936-01-01 Historical OOB, Army Hierarchy & Rhineland Rule', () => {
  it('1. matches exact §2 opening division, cavalry brigade, cadre, and overseas counts for all 6 majors and 25 minors', () => {
    const eng = new SimEngine(19360101, 'GER');
    const army = eng.getArmySystemForTest();
    const countKind = (tag: string, kind: string) =>
      army.getDivisionsFor(tag).filter((d) => d.kind === kind).length;

    // GER: 24 INF_DIV + 3 PZ_DIV + 2 CAV_DIV, all active 850‰, verified:true
    const gerDivs = army.getDivisionsFor('GER');
    expect(countKind('GER', 'INF_DIV')).toBe(24);
    expect(countKind('GER', 'PZ_DIV')).toBe(3);
    expect(countKind('GER', 'CAV_DIV')).toBe(2);
    expect(gerDivs.length).toBe(29);
    for (const d of gerDivs) {
      expect(d.cadre).toBe('active');
      expect(d.fillCapPermille).toBe(850);
      expect(d.verified).toBe(true);
    }

    // FRA: 20 INF_DIV + 4 CAV_DIV + 1 PZ_DIV (mechanized cav); overseas 5 INF_DIV + 200k, 30d
    expect(countKind('FRA', 'INF_DIV')).toBe(20);
    expect(countKind('FRA', 'CAV_DIV')).toBe(4);
    expect(countKind('FRA', 'PZ_DIV')).toBe(1);
    const fraPools = army.getOverseasPoolsFor('FRA');
    expect(fraPools.length).toBe(1);
    expect(fraPools[0]!.divisions).toEqual([{ kind: 'INF_DIV', count: 5 }]);
    expect(fraPools[0]!.manpower).toBe(200_000);
    expect(fraPools[0]!.recallDays).toBe(30);

    // GBR: 5 INF_DIV + 1 CAV_BDE; overseas manpower = 191,000 - 90,000 = 101,000, 1 recallable INF_DIV, 45d
    expect(countKind('GBR', 'INF_DIV')).toBe(5);
    expect(countKind('GBR', 'CAV_BDE')).toBe(1);
    const gbrPools = army.getOverseasPoolsFor('GBR');
    expect(gbrPools.length).toBe(1);
    expect(gbrPools[0]!.manpower).toBe(GBR_OVERSEAS_MANPOWER);
    expect(gbrPools[0]!.manpower).toBe(101_000);
    expect(gbrPools[0]!.divisions).toEqual([{ kind: 'INF_DIV', count: 1 }]);
    expect(gbrPools[0]!.recallDays).toBe(45);

    // SOV: 73 European INF_DIV (18 active + 13 mixed + 42 territorial) + 5 PZ_DIV placeholder; Far East 13 INF + 1 CAV, 60d
    const sovInf = army.getDivisionsFor('SOV').filter((d) => d.kind === 'INF_DIV');
    expect(sovInf.length).toBe(73);
    expect(sovInf.filter((d) => d.cadre === 'active').length).toBe(18);
    expect(sovInf.filter((d) => d.cadre === 'cadre').length).toBe(13);
    expect(sovInf.filter((d) => d.cadre === 'territorial').length).toBe(42);
    expect(countKind('SOV', 'PZ_DIV')).toBe(5);
    for (const d of army.getDivisionsFor('SOV')) expect(d.verified).toBe(false);
    const sovPools = army.getOverseasPoolsFor('SOV');
    expect(sovPools.length).toBe(1);
    expect(sovPools[0]!.divisions).toEqual([
      { kind: 'INF_DIV', count: 13 },
      { kind: 'CAV_DIV', count: 1 },
    ]);
    expect(sovPools[0]!.recallDays).toBe(60);

    // POL: 30 INF_DIV + 13 CAV_BDE
    expect(countKind('POL', 'INF_DIV')).toBe(30);
    expect(countKind('POL', 'CAV_BDE')).toBe(13);

    // ITA: 31 INF_DIV (cadre 600‰, verified:false) + 3 CAV_DIV + 4 MTN_DIV (no Trento at 1936-01-01)
    const itaInf = army.getDivisionsFor('ITA').filter((d) => d.kind === 'INF_DIV');
    expect(itaInf.length).toBe(31);
    for (const d of itaInf) {
      expect(d.cadre).toBe('cadre');
      expect(d.fillCapPermille).toBe(600);
      expect(d.verified).toBe(false);
    }
    expect(countKind('ITA', 'CAV_DIV')).toBe(3);
    expect(countKind('ITA', 'MTN_DIV')).toBe(4);
    expect(countKind('ITA', 'MOT_DIV')).toBe(0);

    // Remaining 25 nations: paired from legacy brigades, marked verified:false
    const majors = new Set(['GER', 'FRA', 'GBR', 'SOV', 'POL', 'ITA']);
    for (const p of ALL_PLAYABLE_NATIONS_1936) {
      if (majors.has(p.tag)) continue;
      expect(army.getBrigadeCount(p.tag), `Legacy brigade count mismatch for ${p.tag}`).toBe(p.brigades);
      const divs = army.getDivisionsFor(p.tag);
      expect(divs.length).toBe(Math.ceil(p.brigades / 2));
      for (const d of divs) expect(d.verified).toBe(false);
    }

    // Total opening brigades stays within Carbon 650-record budget
    expect(army.getAllBrigades().length).toBeLessThanOrEqual(650);
  });

  it('2. enforces <= 8 divisions per army and validates REASSIGN_DIVISION command', () => {
    const eng = new SimEngine(19360101, 'GER');
    const army = eng.getArmySystemForTest();

    for (const a of army.getAllArmies()) {
      expect(a.divisionIds.length, `Army ${a.owner}:${a.nameZh} exceeds 8 divisions`).toBeLessThanOrEqual(MAX_ARMY_DIVISIONS);
    }

    // GER army 2 starts full at 8 divisions; moving a division from army 1 into army 2 MUST fail
    const gerArmies = army.getArmiesFor('GER');
    const army1 = gerArmies[0]!; // 7 divs
    const army2 = gerArmies[1]!; // 8 divs
    const army3 = gerArmies[2]!; // 7 divs
    expect(army2.divisionIds.length).toBe(MAX_ARMY_DIVISIONS);
    const movingDivId = army1.divisionIds[0]!;

    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'REASSIGN_DIVISION',
      payload: { divisionId: movingDivId, armyId: army2.id },
    });
    expect(army.getDivision(movingDivId)!.armyId).toBe(army1.id);

    // Moving into army3 (7 < 8) succeeds and syncs both armies' divisionIds and derived brigadeIds
    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'REASSIGN_DIVISION',
      payload: { divisionId: movingDivId, armyId: army3.id },
    });
    const moved = army.getDivision(movingDivId)!;
    expect(moved.armyId).toBe(army3.id);
    expect(army3.divisionIds).toContain(movingDivId);
    expect(army1.divisionIds).not.toContain(movingDivId);
    for (const bid of moved.brigadeIds) {
      expect(army.getBrigade(bid)!.armyId).toBe(army3.id);
      expect(army3.brigadeIds).toContain(bid);
      expect(army1.brigadeIds).not.toContain(bid);
    }
  });

  it('3. enforces Rhineland DMZ at 1936-01-01 and lifts restriction after ger_rhineland completes', () => {
    const eng = new SimEngine(19360101, 'GER');
    const army = eng.getArmySystemForTest();

    expect(eng.isRhinelandDemilitarized()).toBe(true);
    for (const b of army.getAllBrigades().filter((x) => x.owner === 'GER')) {
      expect(RHINELAND_DMZ_PROVINCE_IDS.has(b.provinceId), `GER brigade ${b.id} placed in Rhineland DMZ prov ${b.provinceId}`).toBe(false);
    }

    // Attempt to march a western German brigade into Rhineland (232 Koblenz) prior to ger_rhineland -> blocked
    const nearWest = army.getAllBrigades().find((b) => b.owner === 'GER' && (b.provinceId === 228 || b.provinceId === 214))!;
    expect(nearWest).toBeDefined();
    const startProv = nearWest.provinceId;
    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'MARCH_BRIGADES',
      payload: { brigadeIds: [nearWest.id], targetProvId: 232 },
    });
    expect(nearWest.path.length).toBe(0);
    expect(nearWest.provinceId).toBe(startProv);

    // Complete ger_rhineland -> DMZ lifted, march into 232 Koblenz now succeeds
    eng.getDirectiveSystemForTest().forceCompleteForTest('GER', 'ger_rhineland', eng.getEffectContextForTest());
    expect(eng.isRhinelandDemilitarized()).toBe(false);
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'GER',
      type: 'MARCH_BRIGADES',
      payload: { brigadeIds: [nearWest.id], targetProvId: 232 },
    });
    expect(nearWest.path.length).toBeGreaterThan(0);
    expect(nearWest.moveTargetProvId).toBe(232);
  });
});
