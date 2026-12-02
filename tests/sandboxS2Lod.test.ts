import { describe, expect, it } from 'vitest';
import {
  computeWorldViewportBounds,
  formatDivisionCornerCode,
  isPointInWorldBounds,
  LOD_THRESHOLDS,
  resolveUnitLod,
} from '../src/render/lodDefines';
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

describe('Sandbox S2: 3-tier semantic zoom LOD, hysteresis, stacks & viewport culling', () => {
  const provById = makeProvMap();

  it('resolves L0/L1/L2 thresholds and enforces ±0.05 hysteresis anti-jitter', () => {
    expect(LOD_THRESHOLDS.L0_MAX).toBe(0.9);
    expect(LOD_THRESHOLDS.L1_MAX).toBe(1.8);
    expect(LOD_THRESHOLDS.HYSTERESIS).toBe(0.05);

    // Cold resolution
    expect(resolveUnitLod(0.65, null)).toBe(0);
    expect(resolveUnitLod(0.90, null)).toBe(1);
    expect(resolveUnitLod(1.35, null)).toBe(1);
    expect(resolveUnitLod(1.80, null)).toBe(1);
    expect(resolveUnitLod(1.85, null)).toBe(2);

    // L0 <-> L1 hysteresis band [0.85, 0.95]
    expect(resolveUnitLod(0.94, 0)).toBe(0);
    expect(resolveUnitLod(0.96, 0)).toBe(1);
    expect(resolveUnitLod(0.86, 1)).toBe(1);
    expect(resolveUnitLod(0.84, 1)).toBe(0);

    // L1 <-> L2 hysteresis band [1.75, 1.85]
    expect(resolveUnitLod(1.84, 1)).toBe(1);
    expect(resolveUnitLod(1.86, 1)).toBe(2);
    expect(resolveUnitLod(1.76, 2)).toBe(2);
    expect(resolveUnitLod(1.74, 2)).toBe(1);
  });

  it('formats concise division corner codes', () => {
    expect(formatDivisionCornerCode('第2步兵师', 'INF_DIV', 'INF')).toBe('2步');
    expect(formatDivisionCornerCode('第1装甲师', 'PZ_DIV', 'ARM')).toBe('1装');
    expect(formatDivisionCornerCode('第14山地师', 'MTN_DIV', 'MTN')).toBe('14山');
  });

  it('builds accurate L0 ArmyGroup/Army badges with cross-LOD selection preservation', () => {
    const engine = new SimEngine(19360101, 'GER');
    const army = engine.getArmySnapshot();
    const gerGroup = army.armyGroups.find((g) => g.owner === 'GER')!;
    expect(gerGroup).toBeDefined();

    // Select a single GER division -> parent ArmyGroup badge at L0 must be highlighted
    const gerDiv = army.divisions.find((d) => d.owner === 'GER' && d.armyId !== null)!;
    const boxes = buildLodLayoutBoxes({
      tier: 0, cam: { x: 1850, y: 1550, zoom: 0.55, vw: 1440, vh: 900 }, provById,
      armies: army.armies, armyGroups: army.armyGroups, divisions: army.divisions, brigades: army.brigades,
      playerTag: 'GER', enemyTags: new Set(), frontlineTargetTags: new Set(),
      selectedBrigadeIds: new Set(gerDiv.brigadeIds), selectedArmyId: gerDiv.armyId, selectedArmyGroupId: null,
      groupSlotByBrigade: new Map(), flashKeys: new Set(), expandedStackKey: null,
    });

    const agBox = boxes.find((b) => b.key === `AG:${gerGroup.id}`);
    expect(agBox).toBeDefined();
    expect(agBox!.badgeKind).toBe('army_group');
    expect(agBox!.selected).toBe(true);
    expect(agBox!.item.brigadeIds.length).toBeGreaterThan(0);
    expect(agBox!.countLabel).toMatch(/^\d+师\/\d+旅$/);
    expect(new Set(boxes.map((b) => b.key)).size).toBe(boxes.length);
  });

  it('collapses L1 multi-division provinces into ×N师 stacks and fans them out when expanded', () => {
    const engine = new SimEngine(19360101, 'GER');
    engine.resetScenario({ scenarioId: '1936', countryTag: 'GER', seed: 19360101, mockWar: 'GER_POL_HOLD', paused: true });
    const army = engine.getArmySnapshot();

    // Find a GER province with >= 2 divisions
    const countByProv = new Map<number, number>();
    for (const d of army.divisions) {
      if (d.owner === 'GER' && d.provinceId !== null) {
        countByProv.set(d.provinceId, (countByProv.get(d.provinceId) ?? 0) + 1);
      }
    }
    const stackEntry = Array.from(countByProv.entries()).find(([, c]) => c >= 2)!;
    expect(stackEntry).toBeDefined();
    const [stackProvId, divCount] = stackEntry;
    const stackKey = `${stackProvId}:GER`;
    const prov = provById.get(stackProvId)!;
    const cam = { x: prov.cx, y: prov.cy, zoom: 1.3, vw: 1440, vh: 900 };

    const collapsed = buildLodLayoutBoxes({
      tier: 1, cam, provById, armies: army.armies, armyGroups: army.armyGroups,
      divisions: army.divisions, brigades: army.brigades, playerTag: 'GER',
      enemyTags: new Set(['POL']), frontlineTargetTags: new Set(),
      selectedBrigadeIds: new Set(), selectedArmyId: null, selectedArmyGroupId: null,
      groupSlotByBrigade: new Map(), flashKeys: new Set(), expandedStackKey: null,
    });
    const stackBox = collapsed.find((b) => b.item.stackKey === stackKey);
    expect(stackBox).toBeDefined();
    expect(stackBox!.badgeKind).toBe('division_stack');
    expect(stackBox!.countLabel).toBe(`×${divCount}师`);

    const expanded = buildLodLayoutBoxes({
      tier: 1, cam, provById, armies: army.armies, armyGroups: army.armyGroups,
      divisions: army.divisions, brigades: army.brigades, playerTag: 'GER',
      enemyTags: new Set(['POL']), frontlineTargetTags: new Set(),
      selectedBrigadeIds: new Set(), selectedArmyId: null, selectedArmyGroupId: null,
      groupSlotByBrigade: new Map(), flashKeys: new Set(), expandedStackKey: stackKey,
    });
    const fanned = expanded.filter((b) => b.item.stackKey === stackKey);
    expect(fanned.length).toBe(Math.min(12, divCount));
    expect(fanned.every((b) => b.badgeKind === 'division' && b.isExpandedFanItem === true)).toBe(true);
  });

  it('culls off-screen units strictly and assigns matching L2 division group colors', () => {
    const engine = new SimEngine(19360101, 'GER');
    const army = engine.getArmySnapshot();
    const berlin = provById.get(army.divisions.find((d) => d.owner === 'GER')!.provinceId!)!;
    const cam = { x: berlin.cx, y: berlin.cy, zoom: 2.2, vw: 1440, vh: 900 };
    const bounds = computeWorldViewportBounds(cam);

    const boxes = buildLodLayoutBoxes({
      tier: 2, cam, provById, armies: army.armies, armyGroups: army.armyGroups,
      divisions: army.divisions, brigades: army.brigades, playerTag: 'GER',
      enemyTags: new Set(), frontlineTargetTags: new Set(),
      selectedBrigadeIds: new Set(), selectedArmyId: null, selectedArmyGroupId: null,
      groupSlotByBrigade: new Map(), flashKeys: new Set(), expandedStackKey: null,
    });
    expect(boxes.length).toBeGreaterThan(0);
    expect(boxes.length).toBeLessThan(army.brigades.length);
    for (const box of boxes) {
      const p = provById.get(box.item.provinceId)!;
      expect(isPointInWorldBounds(p.cx, p.cy, bounds)).toBe(true);
      if (box.item.divisionId !== null) expect(box.divGroupColor).toBeDefined();
    }
    // Same division brigades share identical divGroupColor
    const byDiv = new Map<number, Set<number>>();
    for (const box of boxes) {
      if (box.item.divisionId === null || box.divGroupColor === undefined) continue;
      (byDiv.get(box.item.divisionId) ?? byDiv.set(box.item.divisionId, new Set()).get(box.item.divisionId)!).add(box.divGroupColor);
    }
    for (const cols of byDiv.values()) expect(cols.size).toBe(1);
  });
});
