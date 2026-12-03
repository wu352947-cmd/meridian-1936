/**
 * Sandbox Batch S4: Shared UI formatting helpers for equipment generations,
 * newest-first issue previews, and brigade generation readouts.
 */
import { FIXED_SCALE } from '../../sim/core/FixedMath';
import {
  BRIGADE_PRIMARY_EQUIPMENT,
  getNationalEquipmentDisplay,
  type NationalEquipmentDisplay,
} from '../../sim/data/equipmentGenerations';
import type { BrigadeSnap } from '../../sim/systems/armyTypes';
import { getHighestStockedGen, sumStockByGen } from '../../sim/systems/industryGenHelper';
import type { EquipmentType, ProductionLineSnap } from '../../sim/systems/industryTypes';

export interface StockGenBucketSummary {
  genIndex: number;
  nameZh: string;
  year: number;
  count: number;
}

export interface LineGenStockSummary {
  entries: StockGenBucketSummary[];
  issueGenIndex: number;
  issueDisplay: NationalEquipmentDisplay;
  totalUnits: number;
}

const PRIMARY_EQ_LABEL_ZH: Readonly<Record<EquipmentType, string>> = {
  INF_EQ: '步兵',
  ART_EQ: '火炮',
  MOT_EQ: '摩托',
  ARM_EQ: '装甲',
  AIR_TAC: '战机',
  AIR_STR: '轰炸',
  CONVOY: '运输',
};

/** Summarize per-generation whole-unit stockpile and the newest generation that will be issued. */
export function getLineGenStockSummary(
  tag: string,
  eqType: EquipmentType,
  line: ProductionLineSnap | undefined,
): LineGenStockSummary {
  const buckets = line?.stockByGenFixed ?? [line?.stockpileFixed ?? 0];
  const entries: StockGenBucketSummary[] = [];
  for (let g = buckets.length - 1; g >= 0; g--) {
    const cnt = Math.floor((buckets[g] ?? 0) / FIXED_SCALE);
    if (cnt <= 0) continue;
    const disp = getNationalEquipmentDisplay(tag, eqType, g);
    entries.push({ genIndex: g, nameZh: disp.nameZh, year: disp.year, count: cnt });
  }
  const totalFixed = sumStockByGen(buckets);
  const totalUnits = Math.floor(totalFixed / FIXED_SCALE);
  const issueGenIndex = totalFixed >= FIXED_SCALE
    ? getHighestStockedGen(buckets)
    : (line?.activeGen ?? 0);
  const issueDisplay = getNationalEquipmentDisplay(tag, eqType, issueGenIndex);
  return { entries, issueGenIndex, issueDisplay, totalUnits };
}

export interface BrigadePrimaryGenReadout {
  eqType: EquipmentType;
  eqTagZh: string;
  genMilli: number;
  genValueText: string;
  displayNameZh: string;
  year: number;
  nextNameZh: string | null;
  isUpgraded: boolean;
  isRetrofitting: boolean;
}

/** Format a brigade's primary equipment generation (e.g. "装甲：三号战车 · 世代 1.6"). */
export function formatBrigadePrimaryGen(tag: string, brigade: BrigadeSnap): BrigadePrimaryGenReadout {
  const eqType = BRIGADE_PRIMARY_EQUIPMENT[brigade.template];
  const genMilli = Math.max(0, Math.trunc(brigade.eqGenMilli?.[eqType] ?? 0));
  const baseGen = Math.floor(genMilli / FIXED_SCALE);
  const frac = genMilli - baseGen * FIXED_SCALE;
  const disp = getNationalEquipmentDisplay(tag, eqType, baseGen);
  const nextDisp = frac > 0 ? getNationalEquipmentDisplay(tag, eqType, baseGen + 1) : null;
  return {
    eqType,
    eqTagZh: PRIMARY_EQ_LABEL_ZH[eqType],
    genMilli,
    genValueText: (genMilli / FIXED_SCALE).toFixed(1),
    displayNameZh: disp.nameZh,
    year: disp.year,
    nextNameZh: nextDisp && nextDisp.genIndex > baseGen ? nextDisp.nameZh : null,
    isUpgraded: genMilli > 0,
    isRetrofitting: frac > 0,
  };
}

/** Pick the highest-priority showcase brigade inside a division (ARM > MOT > ART > frontline). */
export function pickDivisionLeadBrigade(brigades: readonly BrigadeSnap[]): BrigadeSnap | null {
  if (brigades.length === 0) return null;
  const rank: Record<string, number> = { ARM: 4, MOT: 3, ART: 2, MTN: 1, INF: 1, GAR: 0 };
  let best = brigades[0]!;
  let bestRank = rank[best.template] ?? 0;
  let bestGen = best.eqGenMilli?.[BRIGADE_PRIMARY_EQUIPMENT[best.template]] ?? 0;
  for (let i = 1; i < brigades.length; i++) {
    const b = brigades[i]!;
    const r = rank[b.template] ?? 0;
    const g = b.eqGenMilli?.[BRIGADE_PRIMARY_EQUIPMENT[b.template]] ?? 0;
    if (r > bestRank || (r === bestRank && g > bestGen)) {
      best = b;
      bestRank = r;
      bestGen = g;
    }
  }
  return best;
}
