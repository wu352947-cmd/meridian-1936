import { describe, expect, it } from 'vitest';
import { applySpatialGridRepulsion, evaluateCameraRebuildPolicy, type RepulsionBox } from '../src/render/screenRepulsion';
import { buildLodLayoutBoxes } from '../src/render/unitLodLayout';
import { SimEngine } from '../src/sim/core/SimEngine';
import { SIM_PROVINCES } from '../src/sim/data/provinces1936';
import type { ProvinceRecord } from '../src/types/map';

function makeProvMap(): Map<number, ProvinceRecord> {
  const m = new Map<number, ProvinceRecord>();
  for (const p of SIM_PROVINCES) {
    m.set(p.id, {
      id: p.id, code: `P${p.id}`, nameZh: p.nameZh, nameEn: p.nameZh,
      owner: p.owner, core: p.owner, isSea: false, isCoastal: false,
      terrain: p.terrain, cx: p.cx, cy: p.cy, areaPx: 200, vp: p.vp,
      industry: 0, neighbors: [...p.neighbors],
    });
  }
  return m;
}

function makeDenseCluster(count: number): RepulsionBox[] {
  // 20 dense adjacent front-line provinces (5x4 grid, 120x105px apart) with 3-4 overlapping cards per province
  const out: RepulsionBox[] = [];
  for (let i = 0; i < count; i++) {
    const prov = i % 20;
    const gx = prov % 5;
    const gy = Math.floor(prov / 5);
    out.push({
      x: 200 + gx * 120 + ((i * 7) % 15) - 7,
      y: 160 + gy * 105 + ((i * 11) % 13) - 6,
      w: 46,
      h: 31,
    });
  }
  return out;
}

describe('Sandbox S2: Render performance (spatial-grid repulsion, pan fast-path, stress culling)', () => {
  it('resolves overlaps deterministically via O(n) spatial-hash grid repulsion', () => {
    const runA = makeDenseCluster(64);
    const runB = makeDenseCluster(64);

    const t0 = performance.now();
    const iterA = applySpatialGridRepulsion(runA, { padX: 4, padY: 5, maxIter: 20 });
    const elapsedMs = performance.now() - t0;
    const iterB = applySpatialGridRepulsion(runB, { padX: 4, padY: 5, maxIter: 20 });

    expect(iterA).toBe(iterB);
    expect(elapsedMs).toBeLessThan(25);
    for (let i = 0; i < runA.length; i++) {
      expect(runA[i]!.x).toBe(runB[i]!.x);
      expect(runA[i]!.y).toBe(runB[i]!.y);
    }

    // Verify all overlapping pairs are eliminated
    let overlaps = 0;
    for (let i = 0; i < runA.length; i++) {
      for (let j = i + 1; j < runA.length; j++) {
        const a = runA[i]!, b = runA[j]!;
        if (Math.abs(a.x - b.x) < 46 && Math.abs(a.y - b.y) < 31) overlaps += 1;
      }
    }
    expect(overlaps).toBe(0);
  });

  it('selects skip, pan_shift fast-path, or full_rebuild accurately', () => {
    const built = { x: 1800, y: 1500, zoom: 1.25, vw: 1440, vh: 900 };
    // Identical camera -> skip
    expect(evaluateCameraRebuildPolicy(true, false, built, built, built, 1, 1).kind).toBe('skip');

    // Small pan within 64px margin -> O(1) container pan_shift
    const smallPan = { x: 1824, y: 1516, zoom: 1.25, vw: 1440, vh: 900 };
    const shift = evaluateCameraRebuildPolicy(true, false, built, built, smallPan, 1, 1);
    expect(shift.kind).toBe('pan_shift');
    expect(shift.dxScreen).toBeCloseTo(-30, 5);
    expect(shift.dyScreen).toBeCloseTo(-20, 5);

    // Large pan beyond 64px margin -> full_rebuild
    const largePan = { x: 1880, y: 1500, zoom: 1.25, vw: 1440, vh: 900 };
    expect(evaluateCameraRebuildPolicy(true, false, built, smallPan, largePan, 1, 1).kind).toBe('full_rebuild');

    // Zoom or LOD tier change or dirty data -> full_rebuild
    expect(evaluateCameraRebuildPolicy(true, false, built, built, { ...built, zoom: 1.3 }, 1, 1).kind).toBe('full_rebuild');
    expect(evaluateCameraRebuildPolicy(true, false, built, built, built, 1, 2).kind).toBe('full_rebuild');
    expect(evaluateCameraRebuildPolicy(true, true, built, built, smallPan, 1, 1).kind).toBe('full_rebuild');
  });

  it('keeps stress_late_war visible counter counts bounded across L0/L1/L2 via semantic aggregation + culling', () => {
    const provById = makeProvMap();
    const eng = new SimEngine(19360101, 'GER');
    eng.resetScenario({
      scenarioId: '1936', countryTag: 'GER', seed: 19360101,
      startDate: '1936-03-01', stressPreset: 'late_war', paused: true,
    });
    const army = eng.getArmySnapshot();
    expect(army.brigades.length).toBeGreaterThanOrEqual(1900);

    const baseInp = {
      provById, armies: army.armies, armyGroups: army.armyGroups,
      divisions: army.divisions, brigades: army.brigades,
      playerTag: 'GER', enemyTags: new Set(['SOV', 'FRA', 'GBR', 'POL']),
      frontlineTargetTags: new Set<string>(), selectedBrigadeIds: new Set<number>(),
      selectedArmyId: null, selectedArmyGroupId: null,
      groupSlotByBrigade: new Map<number, number>(), flashKeys: new Set<string>(),
      expandedStackKey: null,
    };

    const l0 = buildLodLayoutBoxes({ ...baseInp, tier: 0, cam: { x: 1880, y: 1540, zoom: 0.68, vw: 1440, vh: 900 } });
    const l1 = buildLodLayoutBoxes({ ...baseInp, tier: 1, cam: { x: 2130, y: 1480, zoom: 1.28, vw: 1440, vh: 900 } });
    const l2 = buildLodLayoutBoxes({ ...baseInp, tier: 2, cam: { x: 2130, y: 1480, zoom: 2.15, vw: 1440, vh: 900 } });

    expect(l0.length).toBeGreaterThan(0);
    expect(l0.length).toBeLessThan(80);
    expect(l1.length).toBeGreaterThan(0);
    expect(l1.length).toBeLessThan(400);
    expect(l2.length).toBeGreaterThan(0);
    expect(l2.length).toBeLessThan(army.brigades.length);
  }, 20_000);
});
