/**
 * Combat Batch B tests — Simplified single frontline, single arrow replacement,
 * and versioned legacy save migration.
 */
import { describe, expect, it } from 'vitest';
import {
  migrateArmySaveState,
  SAVE_SCHEMA_VERSION,
  type LegacySavePayload,
} from '../src/sim/core/SaveMigration';
import { SNAPSHOT_VERSION } from '../src/sim/core/SnapshotCodec';
import { getCapitalProvince } from '../src/sim/data/provinces1936';
import {
  buildFrontlineOrder,
  extractSingleFrontlineChain,
  shortenArmyNameZh,
  splitFrontlineComponents,
} from '../src/sim/systems/armyOrderSystem';
import { ArmySystem } from '../src/sim/systems/armySystem';

describe('Combat Batch B — Simplified Frontline, Single Arrow & Save Migration', () => {
  it('1. enforces a single continuous frontline per army and prevents overlap across armies on same target', () => {
    const sys = new ArmySystem();
    sys.reset();
    const gerArmies = sys.getArmiesFor('GER');
    expect(gerArmies.length).toBeGreaterThanOrEqual(2);
    const a1 = gerArmies[0]!;
    const a2 = gerArmies[1]!;

    // Place a1 in East Prussia (250) and a2 in Silesia/Neumark (245)
    for (const bid of a1.brigadeIds) sys.getBrigade(bid)!.provinceId = 250;
    for (const bid of a2.brigadeIds) sys.getBrigade(bid)!.provinceId = 245;

    expect(sys.bindFrontline('GER', a1.id, 'POL', 0)).toBe(true);
    expect(sys.bindFrontline('GER', a2.id, 'POL', 0)).toBe(true);

    expect(a1.frontline).not.toBeNull();
    expect(a2.frontline).not.toBeNull();
    // Each army must have strictly 1 contiguous frontline component (no split sub-frontlines)
    expect(splitFrontlineComponents(a1.frontline!.friendlyProvIds).length).toBe(1);
    expect(splitFrontlineComponents(a2.frontline!.friendlyProvIds).length).toBe(1);
    // Zero overlapping border provinces between armies (no multi-color stacked lines)
    const set1 = new Set(a1.frontline!.friendlyProvIds);
    for (const pid of a2.frontline!.friendlyProvIds) {
      expect(set1.has(pid)).toBe(false);
    }
  });

  it('2. allows at most one offensive arrow per army and replaces previous arrow on redraw', () => {
    const sys = new ArmySystem();
    sys.reset();
    const a1 = sys.getArmiesFor('GER')[0]!;
    for (const bid of a1.brigadeIds) sys.getBrigade(bid)!.provinceId = 245;
    expect(sys.bindFrontline('GER', a1.id, 'POL', 0)).toBe(true);

    const warsaw = getCapitalProvince('POL')!;
    expect(sys.setOffensiveArrow('GER', a1.id, 245, 390)).toBe(true);
    const firstArrowId = a1.arrow!.id;
    expect(a1.arrow!.targetProvId).toBe(390);

    // Dragging a new arrow replaces the previous one cleanly
    expect(sys.setOffensiveArrow('GER', a1.id, 245, warsaw.id)).toBe(true);
    expect(a1.arrow!.id).not.toBe(firstArrowId);
    expect(a1.arrow!.targetProvId).toBe(warsaw.id);
    expect(shortenArmyNameZh('第1东方集团军')).toBe('第1东方');
    expect(shortenArmyNameZh('第2莱茵集团军')).toBe('第2莱茵');
  });

  it('3. merges legacy v1 multi-segment frontlines and multi-arrows into v2 single frontline on load', () => {
    expect(SAVE_SCHEMA_VERSION).toBeGreaterThanOrEqual(2);
    expect(SNAPSHOT_VERSION).toBeGreaterThanOrEqual(3);

    const fullGerPol = buildFrontlineOrder('GER', 'POL')!;
    const segEast = {
      targetTag: 'POL',
      friendlyProvIds: [250, 251, 252, 253],
      borderPairs: fullGerPol.borderPairs.filter((p) => [250, 251, 252, 253].includes(p.friendlyProvId)),
    };
    const segWest = {
      targetTag: 'POL',
      friendlyProvIds: [248, 222, 245, 235, 247],
      borderPairs: fullGerPol.borderPairs.filter((p) => [248, 222, 245, 235, 247].includes(p.friendlyProvId)),
    };
    // Verify raw merged has 2 components before collapsing
    expect(splitFrontlineComponents([...segEast.friendlyProvIds, ...segWest.friendlyProvIds]).length).toBe(2);
    const collapsed = extractSingleFrontlineChain(fullGerPol, new Set([250]));
    expect(splitFrontlineComponents(collapsed.friendlyProvIds).length).toBe(1);
    expect(collapsed.friendlyProvIds).toContain(250);

    const sys = new ArmySystem();
    sys.reset();
    const baseExport = sys.exportSaveState();
    const ger1 = baseExport.armies.find((a) => a.owner === 'GER')!;
    for (const bid of ger1.brigadeIds) {
      const b = baseExport.brigades.find((x) => x.id === bid)!;
      b.provinceId = 245;
    }

    const legacyPayload: LegacySavePayload = {
      version: 1,
      brigades: baseExport.brigades,
      armies: baseExport.armies.map((a) =>
        a.id === ger1.id
          ? {
              ...a,
              posture: undefined,
              frontline: null,
              frontlines: [segEast, segWest],
              arrow: null,
              arrows: [
                { id: 1, armyId: a.id, targetTag: 'POL', startProvId: 250, targetProvId: 383, waypointProvIds: [250, 383], active: false },
                { id: 2, armyId: a.id, targetTag: 'POL', startProvId: 245, targetProvId: 384, waypointProvIds: [245, 384], active: true },
              ],
            }
          : a,
      ),
    };

    const migrated = migrateArmySaveState(legacyPayload);
    expect(migrated.version).toBe(SAVE_SCHEMA_VERSION);
    expect(migrated.migratedFromVersion).toBe(1);
    const mGer1 = migrated.armies.find((a) => a.id === ger1.id)!;
    expect(mGer1.frontline).not.toBeNull();
    expect(splitFrontlineComponents(mGer1.frontline!.friendlyProvIds).length).toBe(1);
    expect(mGer1.frontline!.friendlyProvIds).toContain(245);
    expect(mGer1.arrow?.id).toBe(2);
    expect(mGer1.posture).toBe('advance');

    // Loading directly into ArmySystem applies migration seamlessly
    const loadedSys = new ArmySystem();
    loadedSys.importSaveState(legacyPayload);
    const loadedGer1 = loadedSys.getArmy(ger1.id)!;
    expect(loadedGer1.frontline).not.toBeNull();
    expect(splitFrontlineComponents(loadedGer1.frontline!.friendlyProvIds).length).toBe(1);
    expect(loadedGer1.arrow?.targetProvId).toBe(384);
  });
});
