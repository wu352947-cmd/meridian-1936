/**
 * Deterministic Batch 09 URL-Harness Demo Presets for Peace Conference, War Preview & Victory Ledger.
 * Ensures HUD clock date is always historically self-consistent (never 1936-01-01 for 1939/1945 demos).
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { dateStringToTick, TICKS_PER_DAY } from '../core/ClockCalendar';
import type { SimNationSnapshot } from '../core/SnapshotCodec';
import { REGIONS_1936 } from '../data/regions1936';
import { recordWarPairInLedger } from './diplomacyRuntime';
import type { DiplomacySystem } from './diplomacySystem';
import { advancePeaceConferenceRound } from './peaceConferenceFinalize';
import type { PeaceConferenceSystem } from './peaceConferenceSystem';
import type { WorldPoliticsState } from './worldPoliticsState';

export interface MockPeaceHost {
  setTick: (t: number) => void;
  setCrisis: (c: number) => void;
  setPlayerTag: (tag: string) => void;
  getPlayerTag: () => string;
  nations: readonly SimNationSnapshot[];
  politics: WorldPoliticsState;
  diplomacy: DiplomacySystem;
  peace: PeaceConferenceSystem;
  getRegionOwner: (rid: number) => string;
  transferRegionTo: (rid: number, toTag: string, addCore: boolean) => void;
  internNationArmy?: (tag: string) => void;
  openWarPair: (a: string, b: string) => void;
  onTerritoryChanged: () => void;
}

/** Deterministic `?mockPeaceConference=allies_win` 1945 Allied Victory Conference setup. */
export function applyMockPeaceAlliesWin(host: MockPeaceHost): void {
  const veTick = dateStringToTick('1945-05-08') ?? 13660;
  host.setTick(veTick);
  host.setCrisis(880);

  const winners = ['GBR', 'FRA', 'SOV'];
  const losers = ['GER', 'ITA'];
  if (!winners.includes(host.getPlayerTag())) {
    host.setPlayerTag('GBR');
  }

  // Reflect Axis wartime expansion before collapse: GER absorbed AUS, CZE, western POL
  for (const r of REGIONS_1936) {
    if (r.owner === 'AUS' || r.owner === 'CZE' || (r.owner === 'POL' && r.cx < 2240)) {
      host.transferRegionTo(r.id, 'GER', false);
    }
  }
  host.politics.markAnnexed('AUS');
  host.politics.markAnnexed('CZE');

  for (const w of winners) {
    for (const l of losers) {
      host.openWarPair(w, l);
      recordWarPairInLedger(host.diplomacy, w, l, veTick - 2000 * TICKS_PER_DAY, '欧洲反法西斯大战');
    }
  }
  host.diplomacy.capitulated.set('GER', { occupierTag: 'SOV', exiled: false, tick: veTick });
  host.diplomacy.capitulated.set('ITA', { occupierTag: 'GBR', exiled: false, tick: veTick - 200 });
  host.internNationArmy?.('GER');
  host.internNationArmy?.('ITA');

  const conf = host.peace.openConference({
    warId: host.diplomacy.wars[0]?.id ?? 1,
    titleZh: '1945 欧洲善后和约大会（盟军胜利）',
    winners,
    losers,
    playerTag: host.getPlayerTag(),
    nations: host.nations,
    politics: host.politics,
    getRegionOwner: host.getRegionOwner,
    contributions: {
      SOV: { brigadesDestroyed: 46, vpCaptured: 240, bombingEscort: 0 },
      GBR: { brigadesDestroyed: 31, vpCaptured: 165, bombingEscort: 0 },
      FRA: { brigadesDestroyed: 23, vpCaptured: 115, bombingEscort: 0 },
    },
  });

  // Pre-stage deterministic player + Round 1 AI showcase bids so the map & ledger show
  // immediate liberated/redrawn borders and live Round 2 bidding without border gore
  host.peace.submitDemand(host.getPlayerTag(), 'liberate_nation', { targetTag: 'POL' }, host.politics, host.nations);
  advancePeaceConferenceRound(host.peace, host.politics, host.nations);

  // Mirror planned conference claims onto live map territory preview for crisp visual inspection
  for (const dem of conf.demands) {
    if (dem.action === 'liberate_nation' && dem.targetTag) {
      host.politics.unmarkAnnexed(dem.targetTag);
      const opt = conf.liberatable.find((l) => l.tag === dem.targetTag);
      if (opt) {
        for (const rid of opt.regionIds) {
          if (conf.plannedOwnerByRegion.get(rid) === opt.tag) {
            host.transferRegionTo(rid, opt.tag, true);
          }
        }
      }
    } else if (dem.action === 'annex_region' && dem.regionId !== undefined) {
      host.transferRegionTo(dem.regionId, dem.victorTag, false);
    }
  }
  host.onTerritoryChanged();
}

/** Ensures 1939 pre-war guarantee context for `?previewDeclareWar=POL` with consistent 1939 clock. */
export function prepareDeclareWarPreviewContext(
  targetTag: string,
  host: {
    getTick: () => number;
    getPlayerTag: () => string;
    getCrisis: () => number;
    setCrisis: (v: number) => void;
    politics: WorldPoliticsState;
    diplomacy: DiplomacySystem;
    transferProvinces?: (pids: readonly number[], toTag: string, addCore?: boolean) => void;
  },
): void {
  const actor = host.getPlayerTag();
  if (actor === 'GER' && targetTag === 'POL') {
    if (host.getCrisis() < 680) host.setCrisis(680);
    // Align 1939-09-01 Central Europe borders (Anschluss + Sudetenland) if player GER skipped AI directives
    if (host.transferProvinces && host.politics.countryExists('AUS')) {
      const ausIds = host.politics.getOwnedProvinceIds('AUS');
      if (ausIds.length > 0) host.transferProvinces(ausIds, 'GER', true);
      host.politics.markAnnexed('AUS');
      host.transferProvinces([37, 44, 45], 'GER', true);
    }
    host.politics.setGuarantee('GBR', 'POL');
    host.politics.setGuarantee('FRA', 'POL');
  }
  // Ensure ready ultimatum exists so preview modal demonstrates ready-to-declare state
  const exists = host.diplomacy.ultimatums.some((u) => u.attackerTag === actor && u.targetTag === targetTag);
  if (!exists) {
    const t = host.getTick();
    host.diplomacy.ultimatums.push({
      id: host.diplomacy.nextUltimatumId++,
      attackerTag: actor,
      targetTag,
      startTick: Math.max(0, t - 30 * TICKS_PER_DAY),
      readyTick: t,
      daysTotal: 30,
    });
  }
  host.diplomacy.revision += 1;
}
