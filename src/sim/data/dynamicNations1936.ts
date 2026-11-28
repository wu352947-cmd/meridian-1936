/**
 * Dynamic nation templates created during 1936-1945 historical events (SPA, VIC).
 * Pure TypeScript — zero DOM/PIXI references.
 */
import type { NationStartProfile } from './nations1936Core';

export const DYNAMIC_NATION_PROFILES: Readonly<Record<string, NationStartProfile>> = {
  SPA: {
    tag: 'SPA',
    regime: 'autocracy',
    factionLabelZh: '伊比利亚国民阵营',
    isMajor: false,
    civ: 5,
    mil: 4,
    doc: 2,
    researchSlots: 2,
    manpowerK: 180,
    apStart: 80,
    cohesion: 660,
    readiness: 520,
    steel: 10,
    oil: 0,
    rare: 2,
    brigades: 8,
    ships: 3,
    airWings: 1,
    ratings: { industry: 28, manpower: 32, army: 36, navy: 16, air: 12 },
    landmarkId: 'seville',
    briefZh: '西班牙内战中从共和国分裂出的国民军政权，以塞维利亚、北部堡垒与西属摩洛哥为根据地。',
  },
  VIC: {
    tag: 'VIC',
    regime: 'autocracy',
    factionLabelZh: '中立傀儡行政区',
    isMajor: false,
    civ: 8,
    mil: 4,
    doc: 4,
    researchSlots: 3,
    manpowerK: 140,
    apStart: 60,
    cohesion: 520,
    readiness: 220,
    steel: 14,
    oil: 2,
    rare: 2,
    brigades: 6,
    ships: 12,
    airWings: 2,
    ratings: { industry: 34, manpower: 28, army: 22, navy: 24, air: 14 },
    landmarkId: 'clermont',
    briefZh: '法兰西停战后成立的南部与北非中立傀儡行政区，北部与大西洋沿岸仍由占领当局控制。',
  },
};

export function getDynamicNationProfile(tag: string): NationStartProfile | null {
  return DYNAMIC_NATION_PROFILES[tag] ?? null;
}
