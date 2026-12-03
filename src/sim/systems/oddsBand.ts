/**
 * Shared qualitative combat odds bands over `computeAdvantageScore` in [-99, +99].
 * Used by both Combat Batch A (`attackOddsHelper.ts`) and Sandbox Batch S3 (`divisionTemplateMath.ts`).
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
export type OddsBandId = 'decisive_adv' | 'advantage' | 'even' | 'disadvantage' | 'decisive_disadv';

export interface OddsBandDef {
  id: OddsBandId;
  minScore: number;
  labelZh: string;
  tone: 'good' | 'mid' | 'bad';
}

export const ODDS_BANDS: readonly OddsBandDef[] = [
  { id: 'decisive_adv', minScore: 35, labelZh: '大优', tone: 'good' },
  { id: 'advantage', minScore: 12, labelZh: '优势', tone: 'good' },
  { id: 'even', minScore: -11, labelZh: '均势', tone: 'mid' },
  { id: 'disadvantage', minScore: -34, labelZh: '劣势', tone: 'bad' },
  { id: 'decisive_disadv', minScore: -100, labelZh: '大劣', tone: 'bad' },
] as const;

export function mapScoreToOddsBand(score: number): OddsBandDef {
  for (const band of ODDS_BANDS) {
    if (score >= band.minScore) return band;
  }
  return ODDS_BANDS[ODDS_BANDS.length - 1]!;
}
