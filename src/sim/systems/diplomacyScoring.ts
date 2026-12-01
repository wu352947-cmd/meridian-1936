/**
 * Deterministic transparent AI diplomatic acceptance scoring & opening opinion matrix (Carbon §4.3).
 * Exact formula: acceptScore = base + 0.5*opinion + regimeAffinity + threatFactor - distancePenalty
 * Neutral buffer states (SWI/SWE/TUR/IRE) apply neutralityBias (+120 resistance) unless directly
 * attacked or crisis >= 95% with a qualifying alt-history directive.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import type { SimNationSnapshot } from '../core/SnapshotCodec';
import type { RegimeType } from '../data/nations1936Core';
import { getCapitalProvince } from '../data/provinces1936';
import type { AcceptScoreBreakdown, AcceptScoreTerm, PowerSummary } from './diplomacyTypes';

export const NEUTRAL_BUFFER_TAGS: ReadonlySet<string> = new Set(['SWI', 'SWE', 'TUR', 'IRE']);
export const NEUTRALITY_BIAS = 120;

export const CRISIS_THRESHOLD_REARM = 250; // 25%
export const CRISIS_THRESHOLD_GUARANTEE_FULL = 500; // 50%
export const CRISIS_THRESHOLD_JOIN_FACTION = 750; // 75%
export const CRISIS_THRESHOLD_BUFFER_PULL = 950; // 95%

export const CRISIS_DELTA_ULTIMATUM = 80; // +8%
export const CRISIS_DELTA_MAJOR_WAR = 200; // +20%
export const CRISIS_DELTA_MINOR_WAR = 80; // +8%
export const CRISIS_ANNUAL_PEACE_DECAY = 20; // -2%

export type ScoredDiploProposal = 'non_aggression' | 'military_access' | 'invite_faction' | 'join_faction';

export interface ScoreEvalContext {
  proposal: ScoredDiploProposal;
  actorTag: string;
  targetTag: string;
  actorRegime: RegimeType;
  targetRegime: RegimeType;
  opinion: number; // [-100, +100]
  crisisPermille: number; // 0..1000
  sharesCommonEnemy: boolean;
  targetUnderThreat: boolean;
  targetAtWarWithActor: boolean;
  hasAltBufferDirective?: boolean;
}

const REGIME_AFFINITY: Record<RegimeType, Record<RegimeType, number>> = {
  republic: { republic: 25, autocracy: -30, collectivist: -20, neutral: 5 },
  autocracy: { republic: -30, autocracy: 25, collectivist: -35, neutral: 0 },
  collectivist: { republic: -20, autocracy: -35, collectivist: 30, neutral: -5 },
  neutral: { republic: 5, autocracy: 0, collectivist: -5, neutral: 15 },
};

const PROPOSAL_BASE: Record<ScoredDiploProposal, number> = {
  non_aggression: -5,
  military_access: -15,
  invite_faction: -25,
  join_faction: -15,
};

/** Deterministic integer capital-to-capital distance penalty (0..35). */
export function calcDistancePenalty(tagA: string, tagB: string): number {
  const capA = getCapitalProvince(tagA);
  const capB = getCapitalProvince(tagB);
  if (!capA || !capB) return 15;
  const dist = Math.round(Math.hypot(capA.cx - capB.cx, capA.cy - capB.cy));
  return Math.min(35, Math.floor(dist / 70));
}

export function evaluateAcceptScore(ctx: ScoreEvalContext): AcceptScoreBreakdown {
  const base = PROPOSAL_BASE[ctx.proposal];
  const opinionTerm = Math.trunc(ctx.opinion / 2); // exact deterministic 0.5 * opinion
  const regimeAffinity = REGIME_AFFINITY[ctx.actorRegime]?.[ctx.targetRegime] ?? 0;

  let threatFactor = Math.floor(ctx.crisisPermille / 25); // 0..40 from global crisis
  if (ctx.sharesCommonEnemy) threatFactor += 45;
  if (ctx.targetUnderThreat) threatFactor += 20;
  if (ctx.targetAtWarWithActor) threatFactor -= 200;

  const distancePenalty = calcDistancePenalty(ctx.actorTag, ctx.targetTag);

  const isBuffer = NEUTRAL_BUFFER_TAGS.has(ctx.targetTag);
  const bufferBypassed =
    ctx.sharesCommonEnemy ||
    (ctx.crisisPermille >= CRISIS_THRESHOLD_BUFFER_PULL && Boolean(ctx.hasAltBufferDirective));
  const neutralityBias =
    isBuffer && !bufferBypassed && (ctx.proposal === 'invite_faction' || ctx.proposal === 'military_access')
      ? NEUTRALITY_BIAS
      : isBuffer && !bufferBypassed && ctx.proposal === 'non_aggression'
        ? 0
        : 0;

  const total = base + opinionTerm + regimeAffinity + threatFactor - distancePenalty - neutralityBias;
  const terms: AcceptScoreTerm[] = [
    { labelZh: '基础意愿', value: base },
    { labelZh: `双边关系 (${ctx.opinion >= 0 ? '+' : ''}${ctx.opinion} × 0.5)`, value: opinionTerm },
    { labelZh: '政体契合度', value: regimeAffinity },
    { labelZh: ctx.sharesCommonEnemy ? '共同威胁与危机压力' : '欧洲危机威胁感知', value: threatFactor },
    { labelZh: '首都地理距离惩罚', value: -distancePenalty },
  ];
  if (neutralityBias > 0) {
    terms.push({ labelZh: '永久中立缓冲定力', value: -neutralityBias });
  }

  return {
    base,
    opinionTerm,
    regimeAffinity,
    threatFactor,
    distancePenalty,
    neutralityBias,
    total,
    accepted: total > 0,
    terms,
  };
}

/** Deterministic opening 1936 bilateral opinion pairs (symmetric). */
export const OPENING_OPINIONS_1936: ReadonlyArray<[string, string, number]> = [
  ['GBR', 'FRA', 70],
  ['GER', 'ITA', 40],
  ['GER', 'HUN', 35],
  ['GER', 'AUS', 30],
  ['GER', 'FRA', -45],
  ['GER', 'GBR', -25],
  ['GER', 'POL', -35],
  ['GER', 'CZE', -50],
  ['GER', 'SOV', -60],
  ['FRA', 'CZE', 55],
  ['FRA', 'POL', 45],
  ['FRA', 'BEL', 45],
  ['FRA', 'ROM', 35],
  ['FRA', 'YUG', 35],
  ['GBR', 'POR', 45],
  ['GBR', 'BEL', 40],
  ['GBR', 'HOL', 35],
  ['GBR', 'POL', 30],
  ['GBR', 'ITA', -25],
  ['FRA', 'ITA', -35],
  ['ITA', 'YUG', -35],
  ['SOV', 'POL', -45],
  ['SOV', 'FIN', -30],
  ['SOV', 'ROM', -30],
  ['SOV', 'FRA', 15],
  ['HUN', 'ROM', -40],
  ['HUN', 'CZE', -40],
  ['HUN', 'YUG', -30],
  ['POL', 'ROM', 30],
  ['POL', 'LIT', -35],
];

export function computePowerSummary(
  tags: readonly string[],
  nations: readonly SimNationSnapshot[],
): PowerSummary {
  const unique = [...new Set(tags)].sort();
  let brigades = 0;
  let mil = 0;
  let civ = 0;
  let manpowerK = 0;
  for (const tag of unique) {
    const n = nations.find((x) => x.tag === tag);
    if (!n) continue;
    brigades += n.brigades;
    mil += n.mil;
    civ += n.civ;
    manpowerK += n.manpowerK;
  }
  const score = brigades * 10 + mil * 8 + civ * 3 + Math.floor(manpowerK / 40);
  return { tags: unique, brigades, mil, civ, manpowerK, score };
}
