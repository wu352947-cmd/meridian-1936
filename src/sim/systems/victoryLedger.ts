/**
 * Batch 09 Campaign End-Game & Hegemony Victory Ledger (Carbon §4.14).
 * Evaluates S / A / B / C Commander Rating at 1945-12-31 24:00 or upon European Faction Hegemony.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { dateStringToTick, formatDateIso } from '../core/ClockCalendar';
import type { SimNationSnapshot } from '../core/SnapshotCodec';
import { SIM_PROVINCES } from '../data/provinces1936';
import { isMajorPower } from './capitulationSystem';
import type { DiplomacySystem } from './diplomacySystem';
import type { WorldPoliticsState } from './worldPoliticsState';

export type CommanderGrade = 'S' | 'A' | 'B' | 'C';

export interface VictoryTimelineEntry {
  dateIso: string;
  titleZh: string;
}

export interface VictoryLedgerSnapshot {
  kind: 'hegemony' | 'end_1945';
  titleZh: string;
  subtitleZh: string;
  grade: CommanderGrade;
  totalScore: number; // 0..100
  playerTag: string;
  factionNameZh: string;
  dateIso: string;
  metrics: {
    factionIndustry: number;
    controlledVpPct: number;
    techCompleted: number;
    casualtyRatioPct: number;
    liberationBonus: number;
  };
  scores: {
    industry: number; // 0..30
    vp: number; // 0..35
    tech: number; // 0..20
    casualties: number; // 0..15
  };
  timeline: VictoryTimelineEntry[];
  dismissed: boolean;
}

export const END_1945_TICK = dateStringToTick('1946-01-01') ?? 14612;

export function hasEuropeanHegemony(
  sys: DiplomacySystem,
  playerTag: string,
  nations: readonly SimNationSnapshot[],
  politics: WorldPoliticsState,
): boolean {
  const playerFac = sys.getFaction(playerTag);
  if (!playerFac) return false;
  const survivingOtherMajorFactions = [...sys.factions.values()].filter((f) => {
    if (f.id === playerFac.id) return false;
    return f.members.some((m) => {
      if (!politics.countryExists(m) || sys.capitulated.has(m)) return false;
      const n = nations.find((x) => x.tag === m);
      return n ? isMajorPower(n) : false;
    });
  });
  return survivingOtherMajorFactions.length === 0;
}

export function computeCommanderGrade(totalScore: number): CommanderGrade {
  if (totalScore >= 85) return 'S';
  if (totalScore >= 68) return 'A';
  if (totalScore >= 50) return 'B';
  return 'C';
}

export interface VictoryBuildInput {
  kind: 'hegemony' | 'end_1945';
  tick: number;
  playerTag: string;
  nations: readonly SimNationSnapshot[];
  sys: DiplomacySystem;
  politics: WorldPoliticsState;
  getController: (provId: number) => string;
  techCompletedCount: number;
  playerCasualties: number;
  enemyBrigadesDestroyed: number;
  liberationBonus: number;
  timelineEvents?: VictoryTimelineEntry[];
}

export function buildVictoryLedger(inp: VictoryBuildInput): VictoryLedgerSnapshot {
  const playerFac = inp.sys.getFaction(inp.playerTag);
  const alliedTags = new Set<string>(playerFac ? playerFac.members : [inp.playerTag]);
  // Include puppets of faction members
  for (const n of inp.nations) {
    const ov = inp.politics.getOverlord(n.tag);
    if (ov && alliedTags.has(ov)) alliedTags.add(n.tag);
  }

  let factionIndustry = 0;
  for (const n of inp.nations) {
    if (alliedTags.has(n.tag) && inp.politics.countryExists(n.tag)) {
      factionIndustry += n.civ + n.mil + n.doc;
    }
  }

  let totalEuVp = 0;
  let alliedVp = 0;
  for (const p of SIM_PROVINCES) {
    if (p.vp <= 0) continue;
    totalEuVp += p.vp;
    if (alliedTags.has(inp.getController(p.id))) alliedVp += p.vp;
  }
  const controlledVpPct = totalEuVp > 0 ? Math.round((alliedVp * 100) / totalEuVp) : 0;

  const estEnemyLost = Math.max(10_000, inp.enemyBrigadesDestroyed * 10_000);
  const casDenom = Math.max(1, inp.playerCasualties + estEnemyLost);
  const casualtyRatioPct = Math.round((inp.playerCasualties * 100) / casDenom);

  const indScore = Math.min(30, Math.round((factionIndustry / 240) * 30));
  const vpScore = Math.min(35, Math.round((controlledVpPct / 60) * 35));
  const techScore = Math.min(20, Math.round((inp.techCompletedCount / 18) * 20));
  const casScore = Math.max(0, Math.min(15, Math.round(((100 - casualtyRatioPct) / 100) * 15)));
  const bonusPts = Math.min(10, Math.floor(inp.liberationBonus / 30));
  const totalScore = Math.min(100, indScore + vpScore + techScore + casScore + bonusPts);

  const defaultTimeline: VictoryTimelineEntry[] = [
    { dateIso: '1936-01-01', titleZh: '欧洲参谋部总图启幕，危机度 5%' },
    { dateIso: '1938-09-29', titleZh: '中欧危机升温与同盟体系重组' },
    { dateIso: '1939-09-01', titleZh: '欧陆全面战争爆发，各阵营启动总体战' },
    { dateIso: formatDateIso(inp.tick), titleZh: inp.kind === 'hegemony' ? '本阵营独霸欧洲，史诗终局达成' : '1945 十年历史档案终局封卷' },
  ];

  return {
    kind: inp.kind,
    titleZh: inp.kind === 'hegemony' ? '欧洲霸权史诗胜利' : '十年历史档案总结册 (1936–1945)',
    subtitleZh:
      inp.kind === 'hegemony'
        ? '其余两大军事阵营均已战败或瓦解，本阵营确立战后欧洲主导秩序。'
        : '1936–1945 十年大战圆满收官，参谋部按工业、版图、科研与伤亡比评定历史统帅等级。',
    grade: computeCommanderGrade(totalScore),
    totalScore,
    playerTag: inp.playerTag,
    factionNameZh: playerFac?.nameZh ?? '独立主权国',
    dateIso: formatDateIso(inp.tick),
    metrics: {
      factionIndustry,
      controlledVpPct,
      techCompleted: inp.techCompletedCount,
      casualtyRatioPct,
      liberationBonus: inp.liberationBonus,
    },
    scores: {
      industry: indScore,
      vp: vpScore,
      tech: techScore,
      casualties: casScore,
    },
    timeline: inp.timelineEvents && inp.timelineEvents.length > 0 ? inp.timelineEvents : defaultTimeline,
    dismissed: false,
  };
}
