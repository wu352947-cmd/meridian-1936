import { describe, expect, it } from 'vitest';
import { SimEngine } from '../src/sim/core/SimEngine';
import { getCapitalProvince, getSimProvince } from '../src/sim/data/provinces1936';
import { getSharedDivisionId, resolveDivisionClickSelection } from '../src/ui/selectionGroupHelper';

describe('Sandbox Batch S1 — Division Default Selection, Alt Single-Brigade & Whole-Division Orders', () => {
  it('1. selects whole division by default (even if split across provinces) and single brigade on Alt+click', () => {
    const eng = new SimEngine(19360101, 'GER');
    const army = eng.getArmySystemForTest();
    const infDiv = army.getDivisionsFor('GER').find((d) => d.kind === 'INF_DIV' && d.brigadeIds.length === 2)!;
    expect(infDiv).toBeDefined();

    // Even when clicking only the first brigade's counter (or when its 2 brigades stand in different provinces)
    const [b1Id, b2Id] = infDiv.brigadeIds as [number, number];
    const snap = eng.getArmySnapshot('GER');

    const normalClick = resolveDivisionClickSelection([b1Id], snap.brigades, 'GER', false);
    expect(normalClick.singleBrigadeMode).toBe(false);
    expect(normalClick.divisionId).toBe(infDiv.id);
    expect(normalClick.brigadeIds).toEqual([b1Id, b2Id].sort((a, b) => a - b));
    expect(getSharedDivisionId(normalClick.brigadeIds, snap.brigades, 'GER')).toBe(infDiv.id);

    // Alt+click selects strictly the single brigade
    const altClick = resolveDivisionClickSelection([b1Id, b2Id], snap.brigades, 'GER', true);
    expect(altClick.singleBrigadeMode).toBe(true);
    expect(altClick.brigadeIds).toEqual([Math.min(b1Id, b2Id)]);
  });

  it('2. marches all brigades of a division to the same target, isolates Alt single-brigade override, and restores whole division on return-to-frontline', () => {
    const eng = new SimEngine(19360101, 'GER');
    const army = eng.getArmySystemForTest();
    const ger2 = army.getArmiesFor('GER')[1]!; // All mainland Saxony/Silesia/Brandenburg divisions
    const divId = ger2.divisionIds[0]!;
    const div = army.getDivision(divId)!;
    expect(div.brigadeIds.length).toBe(2);
    const [b1Id, b2Id] = div.brigadeIds as [number, number];
    const b1 = army.getBrigade(b1Id)!;
    const b2 = army.getBrigade(b2Id)!;

    // Bind frontline on GER Army 2 against POL (mainland GER-POL frontier)
    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'BIND_FRONTLINE',
      payload: { armyId: ger2.id, targetTag: 'POL' },
    });

    const berlinId = getCapitalProvince('GER')!.id;
    const rearProv = getSimProvince(berlinId)!.neighbors.find((nid) => getSimProvince(nid)?.owner === 'GER')!;
    // Alt+click single brigade order -> ONLY b1 gets manualOverride & marches to rearProv
    const altSel = resolveDivisionClickSelection([b1Id], eng.getArmySnapshot('GER').brigades, 'GER', true);
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'GER',
      type: 'MARCH_BRIGADES',
      payload: { brigadeIds: altSel.brigadeIds, targetProvId: rearProv },
    });
    expect(b1.manualOverride).toBe(true);
    expect(b1.moveTargetProvId).toBe(rearProv);
    expect(b2.manualOverride).toBe(false);

    // Default whole-division click -> BOTH brigades receive the exact same march target
    const divSel = resolveDivisionClickSelection([b1Id], eng.getArmySnapshot('GER').brigades, 'GER', false);
    const destProv = getSimProvince(rearProv)!.neighbors.find((nid) => nid !== berlinId && getSimProvince(nid)?.owner === 'GER')!;
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'GER',
      type: 'MARCH_BRIGADES',
      payload: { brigadeIds: divSel.brigadeIds, targetProvId: destProv },
    });
    expect(b1.manualOverride).toBe(true);
    expect(b2.manualOverride).toBe(true);
    expect(b1.moveTargetProvId).toBe(destProv);
    expect(b2.moveTargetProvId).toBe(destProv);

    // Whole-division return-to-frontline (UNLOCK_MANUAL_OVERRIDE with divisionId) clears both and rejoins army frontline
    b1.provinceId = berlinId;
    b2.provinceId = berlinId;
    b1.path = [];
    b2.path = [];
    b1.moveTargetProvId = null;
    b2.moveTargetProvId = null;
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'GER',
      type: 'UNLOCK_MANUAL_OVERRIDE',
      payload: { divisionId: div.id },
    });
    expect(b1.manualOverride).toBe(false);
    expect(b2.manualOverride).toBe(false);
    const frontSet = new Set(ger2.frontline!.friendlyProvIds);
    expect(b1.moveTargetProvId !== null && frontSet.has(b1.moveTargetProvId)).toBe(true);
    expect(b2.moveTargetProvId !== null && frontSet.has(b2.moveTargetProvId)).toBe(true);
  });
});
