import { describe, expect, it } from 'vitest';
import {
  BATTLE_SEAL_DECLUTTER,
  clusterBattleSeals,
  isBattleSealPinned,
  type BattleScreenItem,
} from '../src/render/battleSealDeclutter';
import type { ProvinceBattleSnap } from '../src/sim/systems/combatTypes';

function makeBattle(id: number, provId: number, attackerTag: string, defenderTag: string, brigId = id * 10): ProvinceBattleSnap {
  return {
    id,
    provinceId: provId,
    provinceNameZh: `省${provId}`,
    terrain: 'plains',
    river: 'none',
    fortLevel: 0,
    attackerTag,
    defenderTag,
    startTick: 0,
    durationTicks: 4,
    attackDirections: 1,
    maxFrontline: 6,
    maxSupport: 3,
    advantageScore: 0,
    attackerFront: [
      {
        brigadeId: brigId,
        owner: attackerTag,
        nameZh: `旅${brigId}`,
        template: 'INF',
        role: 'frontline',
        orgPermille: 1000,
        strengthPermille: 1000,
        entrenchPermille: 0,
        planPermille: 0,
        fromProvId: provId + 1000,
        breakdown: {
          brigadeId: brigId,
          nameZh: `旅${brigId}`,
          template: 'INF',
          role: 'frontline',
          isAttacking: true,
          baseAtkFixed: 100,
          effAtkFixed: 100,
          baseGuardFixed: 100,
          effGuardFixed: 100,
          armor: 0,
          enemyMaxPiercing: 0,
          armorAdvantage: false,
          exposedArtPenalty: false,
          factors: [],
        },
      },
    ],
    attackerSupport: [],
    attackerReserves: [],
    defenderFront: [],
    defenderSupport: [],
    defenderReserves: [],
    defenderEntrenchAvgPermille: 0,
    attackerPlanAvgPermille: 0,
  };
}

describe('Sandbox S3 §0 — L1 dense battle seal screen-grid decluttering', () => {
  it('keeps all seals individual when count <= threshold or zoom enters L2', () => {
    const items: BattleScreenItem[] = [];
    for (let i = 0; i < BATTLE_SEAL_DECLUTTER.SCREEN_COUNT_THRESHOLD; i++) {
      items.push({ battle: makeBattle(i + 1, 100 + i, 'FRA', 'ITA'), px: 200 + (i % 3) * 15, py: 200 + (i % 3) * 15, pinned: false });
    }
    const below = clusterBattleSeals(items, { zoom: 1.15, hoveredClusterKey: null });
    expect(below.activeClusterCount).toBe(0);
    expect(below.entries.length).toBe(items.length);

    // Push past threshold, then verify L2 zoom still expands everything
    items.push({ battle: makeBattle(99, 199, 'FRA', 'ITA'), px: 210, py: 210, pinned: false });
    const l2 = clusterBattleSeals(items, { zoom: 1.95, hoveredClusterKey: null });
    expect(l2.activeClusterCount).toBe(0);
    expect(l2.entries.length).toBe(items.length);
  });

  it('clusters dense non-pinned seals while keeping player and selected-unit battles individual, and expands on hover', () => {
    const selectedBrig = new Set<number>([50]);
    const selectedProvs = new Set<number>();
    const items: BattleScreenItem[] = [];
    for (let i = 1; i <= 30; i++) {
      const isPlayer = i <= 4;
      const isSelectedUnit = i === 5;
      const b = makeBattle(i, 200 + i, isPlayer ? 'GER' : 'FRA', isPlayer ? 'SOV' : 'ITA', i * 10);
      const pinned = isBattleSealPinned(b, 'GER', null, selectedBrig, selectedProvs);
      if (isPlayer || isSelectedUnit) expect(pinned).toBe(true);
      else expect(pinned).toBe(false);
      // Group non-pinned battles tightly into 3 grid cells
      const gx = (i % 3) * 180 + 160;
      const gy = 260 + (i % 4) * 12;
      items.push({ battle: b, px: gx, py: gy, pinned });
    }

    const res = clusterBattleSeals(items, { zoom: 1.15, hoveredClusterKey: null });
    expect(res.activeClusterCount).toBeGreaterThanOrEqual(2);
    const singles = res.entries.filter((e) => e.kind === 'single');
    const clusters = res.entries.filter((e) => e.kind === 'cluster');
    // All 4 GER battles + 1 selected-unit battle remain unclustered singles
    expect(singles.filter((s) => s.pinned).length).toBe(5);
    expect(clusters.every((c) => c.battles.length >= 2)).toBe(true);

    // Hovering a cluster expands its exact battles and returns stable hover bounds
    const firstCluster = clusters[0]!;
    const hovered = clusterBattleSeals(items, { zoom: 1.15, hoveredClusterKey: firstCluster.key });
    expect(hovered.activeClusterCount).toBe(res.activeClusterCount - 1);
    expect(hovered.expandedHoverBounds?.key).toBe(firstCluster.key);
    expect(hovered.entries.filter((e) => e.kind === 'single').length).toBe(singles.length + firstCluster.battles.length);
  });
});
