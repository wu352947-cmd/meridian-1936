import { describe, expect, it } from 'vitest';
import { dateStringToTick, formatDateIso, TICKS_PER_DAY } from '../src/sim/core/ClockCalendar';
import { SimEngine } from '../src/sim/core/SimEngine';
import { SIM_PROVINCES } from '../src/sim/data/provinces1936';

describe('Batch 09 SimEngine End-to-End Integration (Crisis, Transit Rule, Embargo, Capitulation & Peace)', () => {
  it('1. enforces opening 5% crisis, annual Jan 1 -2% peace decay, and exact determinism', () => {
    const run = (seed: number) => {
      const eng = new SimEngine(seed, 'SWI');
      expect(eng.crisisPermille).toBe(50);
      eng.crisisPermille = 160;
      // Step across Jan 1, 1937 (1936 is leap year: 366 days)
      const jan1_1937 = dateStringToTick('1937-01-01')!;
      // Step to Dec 31, 1936 first, record crisis, then cross Jan 1, 1937
      eng.stepMany(jan1_1937 - TICKS_PER_DAY);
      const beforeNewYear = eng.crisisPermille;
      eng.stepMany(TICKS_PER_DAY);
      const afterNewYear = eng.crisisPermille;
      return { beforeNewYear, afterNewYear, hash: eng.computeStateHashHex(), date: formatDateIso(eng.tick) };
    };

    const a = run(19360101);
    const b = run(19360101);
    expect(a.date).toBe('1937-01-01');
    // Annual peacetime decay -20 permille (-2%) applied on Jan 1 when no major power is at war
    expect(a.beforeNewYear - a.afterNewYear).toBe(20);
    expect(a.hash).toBe(b.hash);
  }, 30_000);

  it('2. allows military access transit but strictly forbids attacking enemy directly from neutral transit territory', () => {
    const eng = new SimEngine(19360101, 'GER');
    const dip = eng.getDiplomacySystemForTest();
    const combat = eng.getCombatSystemForTest();
    const army = eng.getArmySystemForTest();

    // Find neutral transit province (BEL) bordering GER and another (or same) bordering FRA
    const belProvs = SIM_PROVINCES.filter((p) => p.owner === 'BEL');
    const belNearGer = belProvs.find((bp) =>
      bp.neighbors.some((nid) => SIM_PROVINCES.find((x) => x.id === nid)?.owner === 'GER'),
    )!;
    const belNearFra = belProvs.find((bp) =>
      bp.neighbors.some((nid) => SIM_PROVINCES.find((x) => x.id === nid)?.owner === 'FRA'),
    )!;
    expect(belNearGer).toBeDefined();
    expect(belNearFra).toBeDefined();
    const adjGer = belNearGer.neighbors.find((nid) => SIM_PROVINCES.find((x) => x.id === nid)?.owner === 'GER')!;
    const adjFra = belNearFra.neighbors.find((nid) => SIM_PROVINCES.find((x) => x.id === nid)?.owner === 'FRA')!;

    // GER at war with FRA; BEL is neutral and grants GER military access
    combat.declareWar('GER', 'FRA');
    dip.setMilAccess('BEL', 'GER', true);
    const b = army.spawnEventBrigade('GER', 'INF', adjGer, '测试步兵旅');

    // Step 1: GER CAN march into neutral BEL with military access
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'GER',
      type: 'MARCH_BRIGADES',
      payload: { brigadeIds: [b.id], targetProvId: belNearGer.id },
    });
    expect(b.path).toEqual([belNearGer.id]);
    // Place brigade in neutral BEL bordering FRA
    b.provinceId = belNearFra.id;
    b.path = [];

    // Step 2: From neutral BEL, GER CANNOT step directly into hostile FRA province adjFra!
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'GER',
      type: 'MARCH_BRIGADES',
      payload: { brigadeIds: [b.id], targetProvId: adjFra },
    });
    expect(b.path[0]).not.toBe(adjFra);
    // Even if forced onto path directly, onBeforeEnterProvince blocks the cross-border attack
    b.path = [adjFra];
    eng.stepMany(8);
    expect(b.provinceId).toBe(belNearFra.id);
    expect(combat.getController(adjFra)).toBe('FRA');
  });

  it('3. triggers 00:00 capitulation, opens Peace Conference, and rebuilds territory on finalize', () => {
    const eng = new SimEngine(19360101, 'GER');
    const pol = eng.getPoliticsForTest();
    const combat = eng.getCombatSystemForTest();

    // GER declares war on standalone POL (no guarantors)
    eng.getEffectContextForTest().declareWar('GER', 'POL');
    // Occupy 95% of POL VP mid-day (tick 2 = 12:00), should NOT capitulate until next 00:00!
    eng.stepMany(2);
    const polProvs = SIM_PROVINCES.filter((p) => p.owner === 'POL').sort((a, b) => b.vp - a.vp);
    for (let i = 0; i < Math.ceil(polProvs.length * 0.95); i++) {
      combat.setController(polProvs[i]!.id, 'GER');
    }
    expect(eng.getPeaceConferenceSnapshot()).toBeNull();

    // Advance remaining 2 ticks to reach next 00:00 daily boundary
    eng.stepMany(2);
    expect(eng.getDiplomacySystemForTest().capitulated.has('POL')).toBe(true);
    const conf = eng.getPeaceConferenceSnapshot();
    expect(conf).not.toBeNull();
    expect(conf!.winners.some((w) => w.tag === 'GER')).toBe(true);

    // Pick a contiguous Polish region and finalize peace
    const contig = conf!.regions.find((r) => r.contiguousForPlayer)!;
    expect(contig).toBeDefined();
    const revBefore = pol.revision;
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'GER',
      type: 'PEACE_SUBMIT_DEMAND',
      payload: { action: 'annex_region', regionId: contig.regionId },
    });
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'GER',
      type: 'PEACE_FINALIZE',
      payload: {},
    });
    expect(eng.getPeaceConferenceSnapshot()).toBeNull();
    expect(pol.revision).toBeGreaterThan(revBefore);
    expect(combat.areAtWar('GER', 'POL')).toBe(false);
  });

  it('4. initializes mockPeaceConference=allies_win at consistent 1945-05-08 date (never 1936-01-01)', () => {
    const eng = new SimEngine(19360101, 'GBR');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'GBR',
      seed: 19360101,
      mockPeaceConference: 'allies_win',
      paused: true,
    });
    expect(formatDateIso(eng.tick)).toBe('1945-05-08');
    const conf = eng.getPeaceConferenceSnapshot();
    expect(conf).not.toBeNull();
    expect(conf!.round).toBe(2);
    expect(conf!.winners.map((w) => w.tag)).toEqual(['GBR', 'FRA', 'SOV']);
  });
});
