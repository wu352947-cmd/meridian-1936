/**
 * Sandbox Batch S1: Division kinds, default brigade slot compositions,
 * and peacetime fill-cap constants. Pure TypeScript, zero DOM/PIXI.
 *
 * NOTE: Peacetime fill caps (850 / 600 / 350 permille) are game-design values,
 * not historical TO&E figures; wartime or general mobilization lifts the cap to 1000.
 */
import type { BrigadeType } from './brigadeTemplates';

export type DivisionKind = 'INF_DIV' | 'PZ_DIV' | 'MOT_DIV' | 'CAV_DIV' | 'MTN_DIV' | 'CAV_BDE';

export type DivisionCadre = 'active' | 'cadre' | 'territorial';

/** Maximum number of divisions per army (replaces legacy 16-brigade cap; 8x2 = 16). */
export const MAX_ARMY_DIVISIONS = 8;

/**
 * Peacetime strength fill caps (permille, design values — NOT historical data):
 * - active (现役): 850‰
 * - cadre (混合/基干): 600‰
 * - territorial (领土): 350‰
 */
export const CADRE_FILL_CAP_PERMILLE: Readonly<Record<DivisionCadre, number>> = {
  active: 850,
  cadre: 600,
  territorial: 350,
};

/** Wartime / General Mobilization fill cap (100%). */
export const WARTIME_FILL_CAP_PERMILLE = 1000;

/** Daily reinforcement step permille when supplied & below effective cap. */
export const DAILY_REINFORCE_STEP_PERMILLE = 25;

/** Default maximum recallable fraction of an overseas pool (50%). */
export const DEFAULT_OVERSEAS_RECALL_MAX_PERMILLE = 500;

export const CADRE_LABEL_ZH: Readonly<Record<DivisionCadre, string>> = {
  active: '现役',
  cadre: '基干',
  territorial: '领土',
};

export interface DivisionKindSpec {
  kind: DivisionKind;
  nameZh: string;
  shortZh: string;
  unitSuffixZh: string;
  maxSlots: number;
  defaultSlots: readonly BrigadeType[];
  /** True when INF brigades represent cavalry (S1 avoids adding a new combat template). */
  isCavalryDisplay: boolean;
}

export const DIVISION_KIND_SPECS: Readonly<Record<DivisionKind, DivisionKindSpec>> = {
  INF_DIV: {
    kind: 'INF_DIV',
    nameZh: '步兵师',
    shortZh: '步师',
    unitSuffixZh: '步兵师',
    maxSlots: 2,
    defaultSlots: ['INF', 'ART'],
    isCavalryDisplay: false,
  },
  PZ_DIV: {
    kind: 'PZ_DIV',
    nameZh: '装甲师',
    shortZh: '装师',
    unitSuffixZh: '装甲师',
    maxSlots: 2,
    defaultSlots: ['ARM', 'MOT'],
    isCavalryDisplay: false,
  },
  MOT_DIV: {
    kind: 'MOT_DIV',
    nameZh: '摩托化师',
    shortZh: '摩师',
    unitSuffixZh: '摩托化师',
    maxSlots: 2,
    defaultSlots: ['MOT', 'ART'],
    isCavalryDisplay: false,
  },
  CAV_DIV: {
    kind: 'CAV_DIV',
    nameZh: '骑兵师',
    shortZh: '骑师',
    unitSuffixZh: '骑兵师',
    maxSlots: 1,
    defaultSlots: ['INF'],
    isCavalryDisplay: true,
  },
  MTN_DIV: {
    kind: 'MTN_DIV',
    nameZh: '山地师',
    shortZh: '山师',
    unitSuffixZh: '山地师',
    maxSlots: 1,
    defaultSlots: ['MTN'],
    isCavalryDisplay: false,
  },
  CAV_BDE: {
    kind: 'CAV_BDE',
    nameZh: '骑兵旅',
    shortZh: '骑旅',
    unitSuffixZh: '骑兵旅',
    maxSlots: 1,
    defaultSlots: ['INF'],
    isCavalryDisplay: true,
  },
};

export const DIVISION_KIND_ORDER: readonly DivisionKind[] = [
  'INF_DIV',
  'PZ_DIV',
  'MOT_DIV',
  'CAV_DIV',
  'MTN_DIV',
  'CAV_BDE',
];

/**
 * Resolve default brigade templates for a division kind + cadre status.
 * INF_DIV active/mixed = [INF, ART]; territorial or newly raised cadre = [INF].
 */
export function getDefaultDivisionSlots(
  kind: DivisionKind,
  cadre: DivisionCadre,
  mixedWithArtillery = false,
): readonly BrigadeType[] {
  if (kind === 'INF_DIV') {
    if (cadre === 'active') return ['INF', 'ART'];
    if (cadre === 'cadre' && mixedWithArtillery) return ['INF', 'ART'];
    return ['INF'];
  }
  return DIVISION_KIND_SPECS[kind].defaultSlots;
}

export function getPeacetimeFillCap(cadre: DivisionCadre): number {
  return CADRE_FILL_CAP_PERMILLE[cadre];
}

export function inferDivisionKindFromTemplates(templates: readonly BrigadeType[]): DivisionKind {
  if (templates.includes('ARM')) return 'PZ_DIV';
  if (templates.includes('MOT')) return 'MOT_DIV';
  if (templates.includes('MTN')) return 'MTN_DIV';
  return 'INF_DIV';
}
