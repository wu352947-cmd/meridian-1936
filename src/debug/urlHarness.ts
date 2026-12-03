import type { SimSpeed } from '../sim/core/ClockCalendar';
import { BRIGADE_TEMPLATES, type BrigadeType } from '../sim/data/brigadeTemplates';
import type { DiplomacyActionKind } from '../sim/systems/diplomacyTypes';
import {
  CONSCRIPTION_LAW_SPECS,
  ECONOMY_LAW_SPECS,
  TRADE_LAW_SPECS,
  type GovernanceLawId,
  type GovernanceSlot,
} from '../sim/systems/governanceTypes';
import { EQUIPMENT_LIST, type BuildingType, type EquipmentType } from '../sim/systems/industryTypes';
import type { MapMode } from '../types/map';

export type ScreenMode = 'country_select' | 'game';
export type DrawerTab = 'directives' | 'diplomacy' | 'industry' | 'tech' | 'logistics' | 'army' | 'battle';
export type IndustrySubTab = 'production' | 'construction' | 'trade' | 'chronicle';
export type ArmySubTab = 'oob' | 'forces' | 'training' | 'editor';

export interface UrlHarnessParams {
  autotest: boolean;
  screen: ScreenMode;
  scenario: '1936';
  country: string;
  date: string | null;
  tick: number | null;
  seed: number;
  paused: boolean | null;
  speed: SimSpeed | null;
  panel: DrawerTab | null;
  subtab: IndustrySubTab | null;
  armySubtab: ArmySubTab | null;
  autotrade: boolean | null;
  queue: Array<{ regionId: number; building: BuildingType }>;
  crisisPermille: number | null;
  ap: number | null;
  mobilizationPermille: number | null;
  atWar: boolean;
  atWarMajor: boolean;
  homelandInvaded: boolean;
  armyInferior: boolean;
  laws: Array<{ slot: GovernanceSlot; lawId: GovernanceLawId }>;
  research: string[];
  demoFrontline: string | null;
  mockWar: string | null;
  selectArmy: number | null;
  train: BrigadeType[];
  mapmode: MapMode;
  cam: { x: number; y: number; zoom: number } | null;
  selectProv: number | null;
  selectBattle: number | null;
  hoverProv: number | null;
  lang: 'zh' | 'en';
  about: boolean;
  colorblind: boolean;
  motorized: boolean;
  triggerEvent: string | null;
  demoEvent: string | null;
  hoverOption: number | null;
  previewDeclareWar: string | null;
  mockPeaceConference: string | null;
  mockVictoryLedger: boolean;
  diploTarget: string | null;
  hoverDiploAction: DiplomacyActionKind | null;
  // Combat Batch A harness parameters
  selectBrigades: number[];
  selectStackProv: number | null;
  previewMoveTo: number | null;
  waypoints: number[];
  hoverAttack: number | null;
  demoBattleReport: boolean;
  demoPincer: boolean;
  demoSplitGroups: boolean;
  hideTicker: boolean;
  // Combat Batch B harness parameters
  encircleDays: number | null;
  demoEncircleWarning: boolean;
  demoBreakout: boolean;
  demoEncircleWipeout: boolean;
  armyPosture: string | null;
  // Sandbox Batch S1 harness parameters
  selectDivision: number | null;
  demoRecall: number | null;
  // Sandbox Batch S2 harness parameters
  stress: string | null;
  perf: boolean;
  expandStackProv: number | null;
  // Sandbox Batch S3 harness parameters
  demoToe: 'custom' | 'train' | 'reorg' | null;
  // Sandbox Batch S4 harness parameters
  chronicleEq: EquipmentType | null;
  demoS4: 'upgrade_1941' | 'editor_gen' | 'supply_weights' | null;
}

const VALID_MODES = new Set<MapMode>([
  'political',
  'terrain',
  'supply',
  'diplomacy',
  'industry',
  'air_sea',
]);

const VALID_PANELS = new Set<DrawerTab>([
  'directives',
  'diplomacy',
  'industry',
  'tech',
  'logistics',
  'army',
  'battle',
]);

const VALID_SUBTABS = new Set<IndustrySubTab>(['production', 'construction', 'trade', 'chronicle']);
const VALID_ARMY_SUBTABS = new Set<ArmySubTab>(['oob', 'forces', 'training', 'editor']);
const VALID_BUILDINGS = new Set<BuildingType>(['CIV', 'MIL', 'DOC', 'INFRA', 'SYNTH']);
const VALID_EQ_TYPES = new Set<EquipmentType>(EQUIPMENT_LIST);

export function parseUrlHarness(search: string = window.location.search): UrlHarnessParams {
  const sp = new URLSearchParams(search);
  const autotest = sp.get('autotest') === '1';

  const rawMode = sp.get('mapmode') as MapMode | null;
  const mapmode: MapMode = rawMode && VALID_MODES.has(rawMode) ? rawMode : 'political';

  const rawPanel = sp.get('panel') as DrawerTab | null;
  const panel: DrawerTab | null = rawPanel && VALID_PANELS.has(rawPanel) ? rawPanel : null;

  const rawSubtab = sp.get('subtab');
  const subtab: IndustrySubTab | null =
    rawSubtab && VALID_SUBTABS.has(rawSubtab as IndustrySubTab) ? (rawSubtab as IndustrySubTab) : null;
  const rawArmySubtab = sp.get('armySubtab') ?? rawSubtab;
  const armySubtab: ArmySubTab | null =
    rawArmySubtab && VALID_ARMY_SUBTABS.has(rawArmySubtab as ArmySubTab)
      ? (rawArmySubtab as ArmySubTab)
      : null;

  const rawAutoTrade = sp.get('autotrade');
  const autotrade: boolean | null =
    rawAutoTrade === '1' || rawAutoTrade === 'true'
      ? true
      : rawAutoTrade === '0' || rawAutoTrade === 'false'
        ? false
        : null;

  const queue: Array<{ regionId: number; building: BuildingType }> = [];
  const rawQueue = sp.get('queue');
  if (rawQueue) {
    for (const part of rawQueue.split(',')) {
      const [ridStr, bStr] = part.trim().split(':');
      const regionId = Number.parseInt(ridStr ?? '', 10);
      const building = (bStr ?? '').trim().toUpperCase() as BuildingType;
      if (Number.isFinite(regionId) && regionId > 0 && VALID_BUILDINGS.has(building)) {
        queue.push({ regionId, building });
      }
    }
  }

  const rawCountry = (sp.get('country') ?? '').trim().toUpperCase();
  const country = /^[A-Z]{3}$/.test(rawCountry) ? rawCountry : 'GER';

  const rawDate = sp.get('date');
  const date = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim()) ? rawDate.trim() : null;

  const rawSeed = sp.get('seed');
  const parsedSeed = rawSeed ? Number.parseInt(rawSeed, 10) : NaN;
  const seed = Number.isFinite(parsedSeed) && parsedSeed > 0 ? parsedSeed : 19360101;

  const rawSpeed = sp.get('speed');
  const parsedSpeed = rawSpeed !== null ? Number.parseInt(rawSpeed, 10) : NaN;
  const speed: SimSpeed | null =
    Number.isFinite(parsedSpeed) && parsedSpeed >= 0 && parsedSpeed <= 4
      ? (parsedSpeed as SimSpeed)
      : null;

  const rawPaused = sp.get('paused');
  const paused: boolean | null =
    rawPaused === '1' || rawPaused === 'true'
      ? true
      : rawPaused === '0' || rawPaused === 'false'
        ? false
        : null;

  // Screen resolution: explicit ?screen= wins; else ?scenario=/?country=/?date=/?panel= enters game directly;
  // default webpage landing opens country_select.
  const rawScreen = sp.get('screen');
  let screen: ScreenMode = 'country_select';
  if (rawScreen === 'country_select') {
    screen = 'country_select';
  } else if (
    rawScreen === 'game' ||
    sp.has('scenario') ||
    sp.has('country') ||
    sp.has('date') ||
    sp.has('triggerEvent') ||
    sp.has('demoEvent') ||
    sp.has('previewDeclareWar') ||
    sp.has('mockPeaceConference') ||
    sp.has('mockVictoryLedger') ||
    sp.has('demoBattleReport') ||
    sp.has('demoPincer') ||
    sp.has('demoSplitGroups') ||
    sp.has('demoEncircleWarning') ||
    sp.has('demoBreakout') ||
    sp.has('demoEncircleWipeout') ||
    sp.has('mockWar') ||
    sp.has('stress') ||
    sp.has('demoToe') ||
    sp.has('demoS4') ||
    panel !== null
  ) {
    screen = 'game';
  }

  let cam: { x: number; y: number; zoom: number } | null = null;
  const rawCam = sp.get('cam');
  if (rawCam) {
    const parts = rawCam.split(',').map((s) => Number(s.trim()));
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      cam = { x: parts[0]!, y: parts[1]!, zoom: parts[2]! };
    }
  }

  const parseIntOrNull = (v: string | null): number | null => {
    if (!v) return null;
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const parseNonNegNum = (v: string | null): number | null => {
    if (v === null || v.trim() === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  const crisisPct = parseNonNegNum(sp.get('crisis'));
  const crisisPermille = crisisPct !== null ? Math.min(1000, Math.round(crisisPct * 10)) : null;
  const ap = parseNonNegNum(sp.get('ap'));
  const mobPct = parseNonNegNum(sp.get('mobilization'));
  const mobilizationPermille = mobPct !== null ? Math.min(1000, Math.round(mobPct * 10)) : null;
  const isFlag = (k: string): boolean => {
    const v = sp.get(k);
    return v === '1' || v === 'true';
  };

  const laws: Array<{ slot: GovernanceSlot; lawId: GovernanceLawId }> = [];
  const rawLaws = sp.get('laws') ?? sp.get('law');
  if (rawLaws) {
    for (const part of rawLaws.split(',')) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const pieces = cleaned.split(':');
      const lawId = (pieces.length === 2 ? pieces[1] : pieces[0])!.trim() as GovernanceLawId;
      if (lawId in ECONOMY_LAW_SPECS) laws.push({ slot: 'economy', lawId });
      else if (lawId in CONSCRIPTION_LAW_SPECS) laws.push({ slot: 'conscription', lawId });
      else if (lawId in TRADE_LAW_SPECS) laws.push({ slot: 'trade', lawId });
    }
  }

  const research: string[] = [];
  const rawResearch = sp.get('research');
  if (rawResearch) {
    for (const part of rawResearch.split(',')) {
      const tid = part.trim();
      if (tid) research.push(tid);
    }
  }

  const rawDemoFrontline = sp.get('demoFrontline')?.trim() ?? '';
  const demoFrontline = rawDemoFrontline ? rawDemoFrontline.toUpperCase() : null;

  const rawMockWar = sp.get('mockWar')?.trim() ?? '';
  const mockWar = rawMockWar ? rawMockWar.toUpperCase() : null;
  const tick = parseIntOrNull(sp.get('tick'));
  const selectArmy = parseIntOrNull(sp.get('selectArmy'));

  const train: BrigadeType[] = [];
  const rawTrain = sp.get('train');
  if (rawTrain) {
    for (const part of rawTrain.split(',')) {
      const bt = part.trim().toUpperCase() as BrigadeType;
      if (bt in BRIGADE_TEMPLATES) train.push(bt);
    }
  }

  const rawTriggerEvent = sp.get('triggerEvent')?.trim() ?? '';
  const triggerEvent = rawTriggerEvent ? rawTriggerEvent : null;
  const rawDemoEvent = sp.get('demoEvent')?.trim() ?? '';
  const demoEvent = rawDemoEvent ? rawDemoEvent : null;
  const rawHoverOpt = sp.get('hoverOption');
  const parsedHoverOpt = rawHoverOpt !== null && rawHoverOpt.trim() !== '' ? Number.parseInt(rawHoverOpt, 10) : NaN;
  const hoverOption = Number.isFinite(parsedHoverOpt) && parsedHoverOpt >= 0 ? parsedHoverOpt : null;

  const rawPrevWar = (sp.get('previewDeclareWar') ?? '').trim().toUpperCase();
  const previewDeclareWar = /^[A-Z]{3}$/.test(rawPrevWar) ? rawPrevWar : null;
  const rawMockPeace = (sp.get('mockPeaceConference') ?? '').trim();
  const mockPeaceConference = rawMockPeace ? rawMockPeace : null;
  const mockVictoryLedger = isFlag('mockVictoryLedger');
  const rawDiploTarget = (sp.get('diploTarget') ?? '').trim().toUpperCase();
  const diploTarget = /^[A-Z]{3}$/.test(rawDiploTarget) ? rawDiploTarget : null;
  const rawHoverDiplo = (sp.get('hoverDiploAction') ?? '').trim() as DiplomacyActionKind;
  const hoverDiploAction = rawHoverDiplo ? rawHoverDiplo : null;

  const parseIdList = (raw: string | null): number[] => {
    if (!raw) return [];
    const out: number[] = [];
    for (const part of raw.split(',')) {
      const n = Number.parseInt(part.trim(), 10);
      if (Number.isFinite(n) && n > 0) out.push(n);
    }
    return out;
  };
  const selectBrigades = parseIdList(sp.get('selectBrigades'));
  const selectStackProv = parseIntOrNull(sp.get('selectStackProv'));
  const previewMoveTo = parseIntOrNull(sp.get('previewMoveTo'));
  const waypoints = parseIdList(sp.get('waypoints'));
  const hoverAttack = parseIntOrNull(sp.get('hoverAttack'));
  const demoBattleReport = isFlag('demoBattleReport');
  const demoPincer = isFlag('demoPincer');
  const demoSplitGroups = isFlag('demoSplitGroups');
  const hideTicker = isFlag('hideTicker');
  const encircleDays = parseIntOrNull(sp.get('encircleDays'));
  const demoEncircleWarning = isFlag('demoEncircleWarning');
  const demoBreakout = isFlag('demoBreakout');
  const demoEncircleWipeout = isFlag('demoEncircleWipeout');
  const rawPosture = sp.get('armyPosture')?.trim().toLowerCase() ?? '';
  const armyPosture = rawPosture ? rawPosture : null;
  const selectDivision = parseIntOrNull(sp.get('selectDivision'));
  const demoRecall = parseIntOrNull(sp.get('demoRecall'));
  const rawStress = sp.get('stress')?.trim().toLowerCase() ?? '';
  const stress = rawStress ? rawStress : null;
  const perf = isFlag('perf');
  const expandStackProv = parseIntOrNull(sp.get('expandStackProv'));
  const rawDemoToe = sp.get('demoToe')?.trim().toLowerCase() ?? '';
  const demoToe: 'custom' | 'train' | 'reorg' | null =
    rawDemoToe === 'custom' || rawDemoToe === 'train' || rawDemoToe === 'reorg' ? rawDemoToe : null;
  const rawChronicleEq = (sp.get('chronicleEq') ?? '').trim().toUpperCase() as EquipmentType;
  const chronicleEq: EquipmentType | null = VALID_EQ_TYPES.has(rawChronicleEq) ? rawChronicleEq : null;
  const rawDemoS4 = sp.get('demoS4')?.trim().toLowerCase() ?? '';
  const demoS4: 'upgrade_1941' | 'editor_gen' | 'supply_weights' | null =
    rawDemoS4 === 'upgrade_1941' || rawDemoS4 === 'editor_gen' || rawDemoS4 === 'supply_weights'
      ? rawDemoS4
      : null;

  return {
    autotest,
    screen,
    scenario: '1936',
    country,
    date,
    tick,
    seed,
    paused,
    speed,
    panel,
    subtab,
    armySubtab,
    autotrade,
    queue,
    crisisPermille,
    ap,
    mobilizationPermille,
    atWar: isFlag('atWar'),
    atWarMajor: isFlag('atWarMajor'),
    homelandInvaded: isFlag('homelandInvaded'),
    armyInferior: isFlag('armyInferior'),
    laws,
    research,
    demoFrontline,
    mockWar,
    selectArmy,
    train,
    mapmode,
    cam,
    selectProv: parseIntOrNull(sp.get('selectProv')),
    selectBattle: parseIntOrNull(sp.get('selectBattle')),
    hoverProv: parseIntOrNull(sp.get('hoverProv')),
    lang: sp.get('lang') === 'en' ? 'en' : 'zh',
    about: sp.get('modal') === 'credits' || sp.get('about') === '1',
    colorblind: isFlag('cb') || isFlag('colorblind'),
    motorized: isFlag('motorized'),
    triggerEvent,
    demoEvent,
    hoverOption,
    previewDeclareWar,
    mockPeaceConference,
    mockVictoryLedger,
    diploTarget,
    hoverDiploAction,
    selectBrigades,
    selectStackProv,
    previewMoveTo,
    waypoints,
    hoverAttack,
    demoBattleReport,
    demoPincer,
    demoSplitGroups,
    hideTicker,
    encircleDays,
    demoEncircleWarning,
    demoBreakout,
    demoEncircleWipeout,
    armyPosture,
    selectDivision,
    demoRecall,
    stress,
    perf,
    expandStackProv,
    demoToe,
    chronicleEq,
    demoS4,
  };
}

declare global {
  interface Window {
    __MERIDIAN_READY__?: boolean;
    __MERIDIAN_DEBUG__?: {
      setCamera: (x: number, y: number, zoom: number) => void;
      getCamera: () => { x: number; y: number; zoom: number };
      selectProvince: (id: number | null) => void;
      hoverProvince: (id: number | null) => void;
      setMapMode: (mode: MapMode) => void;
      setExpandedStack?: (key: string | null) => void;
      getPerf?: () => {
        rebuildMs: number;
        lastFullRebuildMs: number;
        visibleCounters: number;
        lodTier: number;
        poolAllocated: number;
        textureCacheSize: number;
        textureCacheHits: number;
        textureCacheMisses: number;
        panFastPathHits: number;
        dirtySkips: number;
        simMsPerTick: number;
        lastTickMs: number;
        worstDailyMs: number;
        snapshotBytes: number;
      };
      getStats: () => {
        landCount: number;
        seaCount: number;
        zoom: number;
        lodTier?: number;
        tick: number;
        playerTag: string;
        screen: ScreenMode;
      };
    };
  }
}
