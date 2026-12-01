import { describe, expect, it } from 'vitest';
import { FIXED_SCALE } from '../src/sim/core/FixedMath';
import type { SimNationSnapshot } from '../src/sim/core/SnapshotCodec';
import { ALL_PLAYABLE_NATIONS_1936 } from '../src/sim/data/nations1936';
import { getRegionDef, REGIONS_1936 } from '../src/sim/data/regions1936';
import { DiplomacySystem } from '../src/sim/systems/diplomacySystem';
import {
  advancePeaceConferenceRound,
  finalizePeaceConference,
} from '../src/sim/systems/peaceConferenceFinalize';
import { PeaceConferenceSystem } from '../src/sim/systems/peaceConferenceSystem';
import { canVictorAnnexContiguously, findLandlockedEnclaves } from '../src/sim/systems/peaceRegionGraph';
import { WorldPoliticsState } from '../src/sim/systems/worldPoliticsState';

function makeNations(): SimNationSnapshot[] {
  return ALL_PLAYABLE_NATIONS_1936.map((p) => ({
    tag: p.tag,
    apPermille: 100 * FIXED_SCALE,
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
}

describe('Batch 09 Two-Round Peace Conference, Score Conservation & Contiguity', () => {
  it('1. enforces exact Peace Score conservation and rejects non-contiguous landlocked enclaves', () => {
    const pol = new WorldPoliticsState();
    const dip = new DiplomacySystem();
    const peace = new PeaceConferenceSystem();
    pol.reset();
    dip.reset();
    const nations = makeNations();

    // Simulate GER having annexed AUS and CZE before losing to GBR, FRA, SOV
    const regOwner = new Map<number, string>(REGIONS_1936.map((r) => [r.id, r.owner]));
    for (const r of REGIONS_1936) {
      if (r.owner === 'AUS' || r.owner === 'CZE') {
        regOwner.set(r.id, 'GER');
        for (const pid of r.provinceIds) pol.setOwner(pid, 'GER');
      }
    }
    pol.markAnnexed('AUS');
    pol.markAnnexed('CZE');

    const conf = peace.openConference({
      warId: 1,
      titleZh: '1945 欧洲善后和约大会',
      winners: ['GBR', 'FRA', 'SOV'],
      losers: ['GER', 'ITA'],
      playerTag: 'FRA',
      nations,
      politics: pol,
      getRegionOwner: (rid) => regOwner.get(rid) ?? '',
      contributions: {
        GBR: { brigadesDestroyed: 28, vpCaptured: 140, bombingEscort: 0 },
        FRA: { brigadesDestroyed: 22, vpCaptured: 110, bombingEscort: 0 },
        SOV: { brigadesDestroyed: 50, vpCaptured: 250, bombingEscort: 0 },
      },
    });

    // SOV has highest score due to 50% war contribution
    const sovP = conf.winners.find((w) => w.tag === 'SOV')!;
    const fraP = conf.winners.find((w) => w.tag === 'FRA')!;
    expect(sovP.initialScore).toBeGreaterThan(fraP.initialScore);

    // Find a landlocked GER-held region NOT adjacent to FRA (e.g. a Czech or Austrian inland region)
    const nonContig = conf.loserRegionIds.find(
      (rid) => !getRegionDef(rid)!.isCoastal && !canVictorAnnexContiguously('FRA', rid, conf.plannedOwnerByRegion),
    );
    expect(nonContig).toBeDefined();
    const rejected = peace.submitDemand('FRA', 'annex_region', { regionId: nonContig }, pol, nations);
    expect(rejected.ok).toBe(false);
    expect(rejected.reasonZh).toContain('内陆飞地');

    // Find a contiguous German border region adjacent to FRA -> accepted & exact cost deducted
    const contig = conf.loserRegionIds.find(
      (rid) => regOwner.get(rid) === 'GER' && canVictorAnnexContiguously('FRA', rid, conf.plannedOwnerByRegion),
    );
    expect(contig).toBeDefined();
    const beforeRem = fraP.remainingScore;
    const okAnnex = peace.submitDemand('FRA', 'annex_region', { regionId: contig }, pol, nations);
    expect(okAnnex.ok).toBe(true);
    expect(fraP.spentScore + fraP.remainingScore).toBe(fraP.initialScore);
    expect(beforeRem - fraP.remainingScore).toBe(conf.demands[0]!.cost);

    // Undo refunds exact points
    const demId = conf.demands[0]!.id;
    expect(peace.undoDemand(demId, 'FRA', nations)).toBe(true);
    expect(fraP.remainingScore).toBe(beforeRem);
    expect(fraP.spentScore).toBe(0);

    // FRA liberates AUS -> constitutional republic earns +150 victory bonus
    expect(peace.submitDemand('FRA', 'liberate_nation', { targetTag: 'AUS' }, pol, nations).ok).toBe(true);
    expect(fraP.liberationVictoryBonus).toBe(150);

    // Advance to Round 2 -> AI (GBR, SOV) bid strictly contiguously
    expect(advancePeaceConferenceRound(peace, pol, nations)).toBe(true);
    expect(conf.round).toBe(2);

    // Verify exact score conservation across ALL victors
    for (const w of conf.winners) {
      const sumDem = conf.demands.filter((d) => d.victorTag === w.tag).reduce((s, d) => s + d.cost, 0);
      expect(w.spentScore).toBe(sumDem);
      expect(w.spentScore + w.remainingScore).toBe(w.initialScore);
    }

    // Verify ZERO landlocked enclaves created for ANY victor!
    for (const w of conf.winners) {
      expect(findLandlockedEnclaves(w.tag, conf.plannedOwnerByRegion)).toEqual([]);
    }
  });

  it('2. finalizes liberation, puppeting, contiguous annexation, and 5-year 20% CIV reparations cleanly', () => {
    const pol = new WorldPoliticsState();
    const dip = new DiplomacySystem();
    const peace = new PeaceConferenceSystem();
    pol.reset();
    dip.reset();
    const nations = makeNations();

    const regOwner = new Map<number, string>(REGIONS_1936.map((r) => [r.id, r.owner]));
    for (const r of REGIONS_1936) {
      if (r.owner === 'AUS') {
        regOwner.set(r.id, 'GER');
        for (const pid of r.provinceIds) pol.setOwner(pid, 'GER');
      }
    }
    pol.markAnnexed('AUS');

    peace.openConference({
      warId: 7,
      titleZh: '战后善后和约大会',
      winners: ['GBR', 'FRA'],
      losers: ['GER'],
      playerTag: 'GBR',
      nations,
      politics: pol,
      getRegionOwner: (rid) => regOwner.get(rid) ?? '',
      contributions: {
        GBR: { brigadesDestroyed: 30, vpCaptured: 160, bombingEscort: 0 },
        FRA: { brigadesDestroyed: 20, vpCaptured: 100, bombingEscort: 0 },
      },
    });

    expect(peace.submitDemand('GBR', 'liberate_nation', { targetTag: 'AUS' }, pol, nations).ok).toBe(true);
    expect(peace.submitDemand('GBR', 'puppet_nation', { targetTag: 'GER' }, pol, nations).ok).toBe(true);
    expect(peace.submitDemand('GBR', 'war_reparations', { targetTag: 'GER' }, pol, nations).ok).toBe(true);

    let territoryRebuilt = false;
    const finalized = finalizePeaceConference(peace, {
      tick: 1000,
      nations,
      politics: pol,
      diplomacy: dip,
      transferRegionTo: (rid, toTag, addCore) => {
        regOwner.set(rid, toTag);
        for (const pid of getRegionDef(rid)!.provinceIds) pol.setOwner(pid, toTag, addCore);
      },
      restoreLiberatedNation: (tag, rids, _lib) => {
        pol.unmarkAnnexed(tag);
        for (const rid of rids) {
          regOwner.set(rid, tag);
          for (const pid of getRegionDef(rid)!.provinceIds) pol.setOwner(pid, tag, true);
        }
      },
      setNationRegime: (tag, regime) => {
        const n = nations.find((x) => x.tag === tag);
        if (n) n.regime = regime;
      },
      endWarPair: () => {},
      onTerritoryChanged: () => {
        territoryRebuilt = true;
      },
      onDispatch: () => {},
    });

    expect(finalized).toBe(true);
    expect(territoryRebuilt).toBe(true);
    expect(pol.countryExists('AUS')).toBe(true);
    expect(pol.getOverlord('GER')).toBe('GBR');
    expect(nations.find((n) => n.tag === 'GER')!.regime).toBe('republic');
    expect(dip.getFaction('GER')?.id).toBe('allies');
    expect(dip.reparations.some((r) => r.payerTag === 'GER' && r.receiverTag === 'GBR' && r.sharePermille === 200)).toBe(true);
    expect(peace.totalLiberationBonus).toBe(150);
  });
});
