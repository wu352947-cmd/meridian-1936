import { describe, expect, it } from 'vitest';
import { ALL_STAMP_ICONS, getDirectiveStampSvg } from '../src/assets/icons/directiveStamps';
import { parseUrlHarness } from '../src/debug/urlHarness';
import { SeededRng } from '../src/sim/core/SeededRng';
import {
  ALL_DIRECTIVE_TREES,
  DIRECTIVE_TREES,
  STANDING_DIRECTIVES,
} from '../src/sim/data/directives1936';
import { getSimProvince } from '../src/sim/data/provinces1936';
import { getRegionDef } from '../src/sim/data/regions1936';
import { REGISTERED_EFFECT_TYPES } from '../src/sim/schema/directiveEventSchema';
import { DirectiveSystem } from '../src/sim/systems/directiveSystem';
import { DIRECTIVE_DAILY_AP_PERMILLE } from '../src/sim/systems/directiveTypes';
import type { EffectWorldContext } from '../src/sim/systems/effectRunner';
import { EQUIPMENT_LIST } from '../src/sim/systems/industryTypes';
import { buildDirectiveTreeGeometry } from '../src/ui/modals/directiveOrthogonalLayout';

function createStubCtx(completedChecker: (tag: string, id: string) => boolean): EffectWorldContext {
  const noop = () => {};
  return {
    getTick: () => 0,
    getCrisisPermille: () => 500,
    hasCompletedDirective: completedChecker,
    getProvinceOwner: (pid) => getSimProvince(pid)?.owner ?? '',
    getProvinceController: (pid) => getSimProvince(pid)?.owner ?? '',
    getRegionOwner: (rid) => getRegionDef(rid)?.owner ?? '',
    isAtWar: () => false,
    getWarDays: () => 0,
    getSurrenderPermille: () => 0,
    hasLaw: () => false,
    countryExists: () => true,
    addModifier: noop,
    addBuilding: noop,
    addTechBonus: noop,
    addAp: noop,
    addCohesion: noop,
    addReadiness: noop,
    addCrisis: noop,
    addEquipment: noop,
    addManpower: noop,
    addResearchSlot: noop,
    transferProvinces: noop,
    createCountry: noop,
    annexCountry: noop,
    createPuppet: noop,
    declareWar: noop,
    whitePeace: noop,
    signNonAggression: noop,
    setGuarantee: noop,
    spawnVolunteerBrigade: noop,
    setFort: noop,
    triggerEvent: noop,
  };
}

describe('Batch 08 State Directive Trees & Engine Rules', () => {
  it('1. statically validates all 7 directive trees (counts, IDs, DAG, mutual-exclusion symmetry & deadlock freedom, unique col/row)', () => {
    const expectedCounts: Record<string, number> = {
      GER: 24, GBR: 22, FRA: 22, SOV: 24, ITA: 20, POL: 20, GENERIC: 16,
    };
    expect(ALL_DIRECTIVE_TREES.length).toBe(7);
    expect(STANDING_DIRECTIVES.length).toBe(4);

    const globalIds = new Set<string>();
    for (const tree of ALL_DIRECTIVE_TREES) {
      expect(tree.nodes.length, `Node count mismatch for ${tree.treeId}`).toBe(expectedCounts[tree.treeId]);
      const byId = new Map(tree.nodes.map((n) => [n.id, n]));
      expect(byId.size, `Duplicate ID in ${tree.treeId}`).toBe(tree.nodes.length);

      const coords = new Set<string>();
      const branchCount = { economy: 0, military: 0, diplomacy: 0 };
      let hasMutex = false;

      for (const n of tree.nodes) {
        expect(globalIds.has(n.id), `Global duplicate ID ${n.id}`).toBe(false);
        globalIds.add(n.id);
        expect([28, 42]).toContain(n.days);
        branchCount[n.branch] += 1;

        const key = `${n.col},${n.row}`;
        expect(coords.has(key), `Overlapping (col,row) ${key} on ${tree.treeId}:${n.id}`).toBe(false);
        coords.add(key);

        for (const pre of n.prerequisites) {
          expect(pre, `Self-prereq on ${n.id}`).not.toBe(n.id);
          const preNode = byId.get(pre);
          expect(preNode, `Missing prereq ${pre} in ${tree.treeId}`).toBeDefined();
          expect(preNode!.row, `Non-downward prereq ${pre}->${n.id}`).toBeLessThan(n.row);
        }
        for (const pre of n.anyOfPrerequisites ?? []) {
          expect(pre, `Self anyOfPrereq on ${n.id}`).not.toBe(n.id);
          const preNode = byId.get(pre);
          expect(preNode, `Missing anyOfPrereq ${pre} in ${tree.treeId}`).toBeDefined();
          expect(preNode!.row, `Non-downward anyOfPrereq ${pre}->${n.id}`).toBeLessThan(n.row);
        }
        for (const ex of n.mutuallyExclusive) {
          hasMutex = true;
          expect(ex, `Self mutex on ${n.id}`).not.toBe(n.id);
          const peer = byId.get(ex);
          expect(peer, `Missing mutex peer ${ex} in ${tree.treeId}`).toBeDefined();
          expect(peer!.mutuallyExclusive, `Asymmetric mutex ${n.id}<->${ex}`).toContain(n.id);
          // Deadlock check: neither may require the other as a direct prerequisite
          expect(n.prerequisites).not.toContain(ex);
          expect(peer!.prerequisites).not.toContain(n.id);
        }
        expect(n.effects.length, `Empty effects on ${n.id}`).toBeGreaterThan(0);
        for (const eff of n.effects) {
          expect(REGISTERED_EFFECT_TYPES.has(eff.type), `Unregistered effect ${eff.type}`).toBe(true);
          if (eff.type === 'ADD_BUILDING' && eff.regionId !== undefined) {
            expect(getRegionDef(eff.regionId), `Invalid regionId ${eff.regionId}`).not.toBeNull();
          }
          if (eff.type === 'ADD_EQUIPMENT') {
            expect(EQUIPMENT_LIST, `Invalid eqType ${eff.eqType} on ${n.id}`).toContain(eff.eqType);
          }
          if (eff.type === 'SET_FORT') {
            for (const pid of eff.provinceIds) {
              expect(getSimProvince(pid), `Invalid fort provId ${pid}`).not.toBeNull();
            }
          }
        }
      }

      // Acyclicity via Kahn topological sort over prerequisites + anyOfPrerequisites
      const indeg = new Map<string, number>();
      const adj = new Map<string, string[]>();
      for (const n of tree.nodes) {
        const deps = [...n.prerequisites, ...(n.anyOfPrerequisites ?? [])];
        indeg.set(n.id, deps.length);
        for (const d of deps) {
          const list = adj.get(d) ?? [];
          list.push(n.id);
          adj.set(d, list);
        }
      }
      const q = tree.nodes.filter((n) => (indeg.get(n.id) ?? 0) === 0).map((n) => n.id);
      let visited = 0;
      while (q.length > 0) {
        const cur = q.shift()!;
        visited += 1;
        for (const nxt of adj.get(cur) ?? []) {
          const nd = (indeg.get(nxt) ?? 1) - 1;
          indeg.set(nxt, nd);
          if (nd === 0) q.push(nxt);
        }
      }
      expect(visited, `Cycle detected in ${tree.treeId}`).toBe(tree.nodes.length);
      expect(hasMutex, `Missing mutually exclusive fork in ${tree.treeId}`).toBe(true);
      if (tree.treeId !== 'GENERIC') {
        expect(branchCount.economy).toBeGreaterThanOrEqual(6);
        expect(branchCount.military).toBeGreaterThanOrEqual(6);
        expect(branchCount.diplomacy).toBeGreaterThanOrEqual(8);
      }
    }
    expect(DIRECTIVE_TREES.GBR!.treeId).toBe('GBR');
  });

  it('2. enforces 1-at-a-time, 28/42-day completion, 0.5 AP/day, 50% day refund on abort without AP refund, and standing unlock at 10', () => {
    const ds = new DirectiveSystem();
    ds.reset(true);
    const ctx = createStubCtx((t, id) => ds.hasCompleted(t, id));
    const rng = new SeededRng(19360101);
    const apByTag = new Map<string, number>([['GER', 100_000]]); // 100.0 AP

    expect(ds.startDirective('GER', 'ger_four_year_plan', ctx)).toBe(true);
    // Cannot start a second simultaneous directive
    expect(ds.startDirective('GER', 'ger_rhineland', ctx)).toBe(false);

    // Advance 10 days -> consumes 5.0 AP (5,000 permille)
    for (let day = 0; day < 10; day++) {
      ds.stepDaily({
        playerTag: 'GER',
        rng,
        effectCtx: ctx,
        consumeDailyAp: (tag, cost) => {
          const cur = apByTag.get(tag) ?? 0;
          if (cur < cost) return false;
          apByTag.set(tag, cur - cost);
          return true;
        },
      });
    }
    expect(apByTag.get('GER')).toBe(100_000 - 10 * DIRECTIVE_DAILY_AP_PERMILLE);
    expect(ds.getSnapshotFor('GER', ctx).active?.elapsedDays).toBe(10);

    // Abort after 10 days: refunds 50% = 5 days banked, NO AP refunded
    const apBeforeCancel = apByTag.get('GER')!;
    const refundedDays = ds.cancelDirective('GER');
    expect(refundedDays).toBe(5);
    expect(apByTag.get('GER')).toBe(apBeforeCancel);
    expect(ds.getSnapshotFor('GER', ctx).active).toBeNull();
    expect(ds.getSnapshotFor('GER', ctx).bankedDays).toBe(5);

    // Starting a 28-day directive immediately applies the 5 banked days -> completes in 23 more days
    expect(ds.startDirective('GER', 'ger_rhineland', ctx)).toBe(true);
    expect(ds.getSnapshotFor('GER', ctx).active?.elapsedDays).toBe(5);
    for (let day = 0; day < 23; day++) {
      ds.stepDaily({
        playerTag: 'GER',
        rng,
        effectCtx: ctx,
        consumeDailyAp: (tag, cost) => {
          const cur = apByTag.get(tag) ?? 0;
          if (cur < cost) return false;
          apByTag.set(tag, cur - cost);
          return true;
        },
      });
    }
    expect(ds.hasCompleted('GER', 'ger_rhineland')).toBe(true);

    // Standing directives remain locked until >= 10 completed
    expect(ds.setStandingDirective('GER', 'standing_mil_overdrive')).toBe(false);
    for (const node of DIRECTIVE_TREES.GER!.nodes.slice(0, 10)) {
      ds.forceCompleteForTest('GER', node.id);
    }
    expect(ds.isStandingUnlocked('GER')).toBe(true);
    expect(ds.setStandingDirective('GER', 'standing_mil_overdrive')).toBe(true);
    expect(ds.getStandingModifiers('GER').mil_output).toBe(100);
    expect(ds.setStandingDirective('GER', 'standing_pacification')).toBe(true);
    expect(ds.getStandingModifiers('GER').resistance_decay).toBe(3);
  });

  it('3. verifies orthogonal SVG connectors never intersect any card interior across all 7 trees, stamps are clean, and urlHarness parses triggerEvent', () => {
    const banned = /swastika|hakenkreuz|卐|卍|fasces|ss[-_ ]?rune/i;
    for (const icon of ALL_STAMP_ICONS) {
      const svg = getDirectiveStampSvg(icon);
      expect(svg.startsWith('<svg ')).toBe(true);
      expect(banned.test(svg)).toBe(false);
    }

    for (const tree of ALL_DIRECTIVE_TREES) {
      const geo = buildDirectiveTreeGeometry(tree.nodes);
      const boxes = [...geo.boxes.values()];
      for (const edge of geo.edges) {
        for (let i = 0; i < edge.points.length - 1; i++) {
          const [x1, y1] = edge.points[i]!;
          const [x2, y2] = edge.points[i + 1]!;
          const minX = Math.min(x1, x2);
          const maxX = Math.max(x1, x2);
          const minY = Math.min(y1, y2);
          const maxY = Math.max(y1, y2);
          for (const b of boxes) {
            // Segment strictly enters interior of a card box (1px margin inside border)
            const hitsInterior =
              maxX > b.x + 1 && minX < b.x + b.w - 1 && maxY > b.y + 1 && minY < b.y + b.h - 1;
            expect(hitsInterior, `Edge ${edge.key} crosses card ${b.id} in ${tree.treeId}`).toBe(false);
          }
        }
      }
    }

    const parsed = parseUrlHarness('?autotest=1&scenario=1936&country=FRA&triggerEvent=munich_crisis&hoverOption=1');
    expect(parsed.screen).toBe('game');
    expect(parsed.country).toBe('FRA');
    expect(parsed.triggerEvent).toBe('munich_crisis');
    expect(parsed.hoverOption).toBe(1);
  });
});
