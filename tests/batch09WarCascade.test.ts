import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/core/ClockCalendar';
import { FIXED_SCALE } from '../src/sim/core/FixedMath';
import type { SimNationSnapshot } from '../src/sim/core/SnapshotCodec';
import { ALL_PLAYABLE_NATIONS_1936 } from '../src/sim/data/nations1936';
import { buildActionsStatus, executeDiploAction } from '../src/sim/systems/diplomacyActions';
import { DiplomacySystem } from '../src/sim/systems/diplomacySystem';
import { LandCombatSystem } from '../src/sim/systems/landCombatSystem';
import {
  buildDeclareWarPreview,
  executeDeclareWarWithCascade,
  resolveGuaranteeDecision,
  type WarCascadeHost,
} from '../src/sim/systems/warCascade';
import { WorldPoliticsState } from '../src/sim/systems/worldPoliticsState';

function makeHarness(playerTag = 'GER') {
  const sys = new DiplomacySystem();
  const pol = new WorldPoliticsState();
  const combat = new LandCombatSystem();
  sys.reset();
  pol.reset();
  combat.reset();
  const nations: SimNationSnapshot[] = ALL_PLAYABLE_NATIONS_1936.map((p) => ({
    tag: p.tag,
    apPermille: 200 * FIXED_SCALE,
    apDailyPermille: 2000,
    cohesionPermille: p.cohesion,
    readinessPermille: p.readiness,
    manpowerK: p.manpowerK,
    civ: p.civ,
    mil: p.mil,
    doc: p.doc,
    steelNet: p.steel,
    oilNet: p.oil,
    rareNet: p.rare,
    brigades: p.brigades,
    ships: p.ships,
    airWings: p.airWings,
    researchSlots: p.researchSlots,
    regime: p.regime,
    isMajor: p.isMajor,
  }));
  const completedDirectives = new Set<string>();
  const host: WarCascadeHost = {
    tick: 0,
    playerTag,
    crisisPermille: 50,
    nations,
    politics: pol,
    areAtWar: (a, b) => combat.areAtWar(a, b),
    getHostileTagsFor: (t) => combat.getHostileTagsFor(t),
    hasCompletedDirective: (t, id) => completedDirectives.has(`${t}:${id}`),
    spendAp: (t, amt) => {
      const n = nations.find((x) => x.tag === t);
      if (!n || n.apPermille < amt * FIXED_SCALE) return false;
      n.apPermille -= amt * FIXED_SCALE;
      return true;
    },
    addCrisis: (d) => {
      host.crisisPermille = Math.max(0, Math.min(1000, host.crisisPermille + d));
    },
    addCohesion: (t, d) => {
      const n = nations.find((x) => x.tag === t);
      if (n) n.cohesionPermille = Math.max(100, Math.min(1000, n.cohesionPermille + d));
    },
    addReadiness: (t, d) => {
      const n = nations.find((x) => x.tag === t);
      if (n) n.readinessPermille = Math.max(0, Math.min(1000, n.readinessPermille + d));
    },
    openWarPair: (a, b) => combat.declareWar(a, b),
    onPauseForPlayer: () => {},
    onDispatch: () => {},
  };
  return { sys, pol, combat, nations, host, completedDirectives };
}

describe('Batch 09 War Declaration Cascade, Guarantee Betrayal & 8 Diplomatic Actions', () => {
  it('1. previews and executes GER -> POL war cascade with GBR & FRA guarantors', () => {
    const { sys, pol, combat, nations, host } = makeHarness('GER');
    host.crisisPermille = 500;
    // GBR & FRA guarantee POL
    expect(executeDiploAction(sys, 'GBR', 'POL', 'guarantee', host)).toBe(true);
    expect(executeDiploAction(sys, 'FRA', 'POL', 'guarantee', host)).toBe(true);
    expect(pol.hasGuarantee('GBR', 'POL')).toBe(true);
    expect(pol.hasGuarantee('FRA', 'POL')).toBe(true);

    // GER fabricates ultimatum (autocracy = 30 days, +8% crisis, -50 AP)
    expect(executeDiploAction(sys, 'GER', 'POL', 'start_ultimatum', host)).toBe(true);
    expect(host.crisisPermille).toBe(580);
    // Blocked while preparing
    const midPreview = buildDeclareWarPreview(sys, 'GER', 'POL', host);
    expect(midPreview.canDeclareNow).toBe(false);
    expect(midPreview.directEnemies).toEqual(['POL']);
    expect(midPreview.guarantors).toEqual(['FRA', 'GBR']);

    // Advance 30 days -> ready!
    host.tick = 30 * TICKS_PER_DAY;
    const readyPreview = buildDeclareWarPreview(sys, 'GER', 'POL', host);
    expect(readyPreview.canDeclareNow).toBe(true);
    expect(readyPreview.crisisDeltaPermille).toBe(200);

    const gbrReadinessBefore = nations.find((n) => n.tag === 'GBR')!.readinessPermille;
    const res = executeDeclareWarWithCascade(sys, 'GER', 'POL', host);
    expect(res.ok).toBe(true);
    expect(combat.areAtWar('GER', 'POL')).toBe(true);
    expect(combat.areAtWar('GER', 'GBR')).toBe(true);
    expect(combat.areAtWar('GER', 'FRA')).toBe(true);
    expect(res.defendersEntered).toContain('POL');
    expect(res.defendersEntered).toContain('GBR');
    expect(res.defendersEntered).toContain('FRA');
    expect(nations.find((n) => n.tag === 'GBR')!.readinessPermille).toBe(gbrReadinessBefore + 100);
    expect(host.crisisPermille).toBe(780);
  });

  it('2. deducts -20% cohesion and avoids war when guarantor betrays guarantee', () => {
    const { sys, pol, combat, nations, host } = makeHarness('GBR');
    host.crisisPermille = 400;
    pol.setGuarantee('GBR', 'POL');
    const cohBefore = nations.find((n) => n.tag === 'GBR')!.cohesionPermille;

    // GER attacks POL; GBR is player -> receives pending guarantee call instead of auto-entering
    const res = executeDeclareWarWithCascade(sys, 'GER', 'POL', host, { bypassClaimCheck: true });
    expect(res.ok).toBe(true);
    expect(combat.areAtWar('GER', 'POL')).toBe(true);
    expect(combat.areAtWar('GER', 'GBR')).toBe(false);
    expect(sys.pendingGuaranteeCalls.length).toBe(1);

    // GBR chooses betrayal
    const ok = resolveGuaranteeDecision(sys, 'GBR', 'POL', 'GER', false, host);
    expect(ok).toBe(true);
    expect(combat.areAtWar('GER', 'GBR')).toBe(false);
    expect(pol.hasGuarantee('GBR', 'POL')).toBe(false);
    expect(nations.find((n) => n.tag === 'GBR')!.cohesionPermille).toBe(cohBefore - 200);
  });

  it('3. enforces crisis thresholds (25% guarantee, 75% republic join, >60% NAP denounce) and embargo <= -40', () => {
    const { sys, pol, nations, host } = makeHarness('GBR');
    host.crisisPermille = 150; // 15%
    const gbrPolActions = buildActionsStatus(sys, 'GBR', 'POL', host);
    const guar = gbrPolActions.find((a) => a.kind === 'guarantee')!;
    expect(guar.enabled).toBe(false);
    expect(guar.reasonZh).toContain('25%');

    // Raise to 25% -> guarantee unlocks
    host.crisisPermille = 250;
    expect(executeDiploAction(sys, 'GBR', 'POL', 'guarantee', host)).toBe(true);

    // Embargo requires opinion <= -40
    sys.getOrCreateRelation('GBR', 'GER').opinion = -25;
    expect(executeDiploAction(sys, 'GBR', 'GER', 'embargo', host)).toBe(false);
    sys.getOrCreateRelation('GBR', 'GER').opinion = -45;
    expect(executeDiploAction(sys, 'GBR', 'GER', 'embargo', host)).toBe(true);
    expect(sys.isEmbargoed('GBR', 'GER')).toBe(true);

    // NAP denounce requires crisis > 60% and costs -15% cohesion
    pol.signNonAggression('GER', 'SOV', 1460);
    host.crisisPermille = 600;
    expect(executeDiploAction(sys, 'GER', 'SOV', 'denounce_nap', host)).toBe(false);
    host.crisisPermille = 650;
    const gerCoh = nations.find((n) => n.tag === 'GER')!.cohesionPermille;
    expect(executeDiploAction(sys, 'GER', 'SOV', 'denounce_nap', host)).toBe(true);
    expect(nations.find((n) => n.tag === 'GER')!.cohesionPermille).toBe(gerCoh - 150);

    // Republic joining faction requires crisis >= 75% (CZE -> Allies)
    host.crisisPermille = 650;
    const czeJoinLow = buildActionsStatus(sys, 'CZE', 'FRA', host).find((a) => a.kind === 'join_faction')!;
    expect(czeJoinLow.enabled).toBe(false);
    expect(czeJoinLow.reasonZh).toContain('75%');
  });
});
