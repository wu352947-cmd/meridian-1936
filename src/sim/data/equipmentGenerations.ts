/**
 * Sandbox Batch S4: Equipment Generation Catalog, National Display Names &
 * Deterministic Fixed-Point Stat Interpolation. Pure TypeScript — zero DOM/PIXI.
 * All combat multipliers are original Meridian 1936 design values (gen0 = 1000‰).
 */
import rawBundle from '../../../public/data/europe_1936/equipment_generations.json';
import { clampInt, FIXED_SCALE, mulFixed } from '../core/FixedMath';
import { BRIGADE_TEMPLATES, type BrigadeType } from './brigadeTemplates';
import { EQUIPMENT_LIST, type EquipmentType } from '../systems/industryTypes';

export interface EquipmentGenerationSpec {
  id: string;
  genIndex: number;
  year: number;
  unlockTech: string | null;
  genericNameZh: string;
  unitCostPermille: number;
  attackMult: number;
  defenseMult: number;
  breakthroughMult: number;
  armorMult: number;
  piercingMult: number;
  speedMult: number;
}

export interface NationalEquipmentVariant {
  genIndex: number;
  nameZh: string;
  year: number;
}

export interface NationalEquipmentLineConfig {
  /** Optional cap on domestic generation index (when set, nation stays at <= nationalCap). */
  nationalCap?: number;
  variants: readonly NationalEquipmentVariant[];
}

interface RawEquipmentGenerationsBundle {
  version: number;
  types: Record<EquipmentType, readonly EquipmentGenerationSpec[]>;
  national: Record<string, Partial<Record<EquipmentType, NationalEquipmentLineConfig>>>;
}

const BUNDLE = rawBundle as unknown as RawEquipmentGenerationsBundle;

export const EQUIPMENT_GENERATIONS: Readonly<Record<EquipmentType, readonly EquipmentGenerationSpec[]>> = BUNDLE.types;
export const NATIONAL_EQUIPMENT_CATALOG: Readonly<
  Record<string, Partial<Record<EquipmentType, NationalEquipmentLineConfig>>>
> = BUNDLE.national;

export const CHRONICLE_NATION_TAGS = ['GER', 'FRA', 'GBR', 'SOV', 'POL', 'ITA'] as const;

export function getEquipmentGenList(eqType: EquipmentType): readonly EquipmentGenerationSpec[] {
  return EQUIPMENT_GENERATIONS[eqType];
}

export function getMaxGenIndex(eqType: EquipmentType): number {
  return Math.max(0, EQUIPMENT_GENERATIONS[eqType].length - 1);
}

export function getEquipmentGenSpec(eqType: EquipmentType, genIndex: number): EquipmentGenerationSpec {
  const list = EQUIPMENT_GENERATIONS[eqType];
  const idx = clampInt(Math.trunc(genIndex), 0, list.length - 1);
  return list[idx]!;
}

export function getNationalCap(tag: string, eqType: EquipmentType): number | undefined {
  return NATIONAL_EQUIPMENT_CATALOG[tag]?.[eqType]?.nationalCap;
}

/** Highest generation index unlocked for a nation by completed techs (respecting optional nationalCap). */
export function getMaxUnlockedGen(
  tag: string,
  eqType: EquipmentType,
  isTechCompleted: (techId: string) => boolean,
  capOverride?: number,
): number {
  const list = EQUIPMENT_GENERATIONS[eqType];
  let best = 0;
  for (let i = 1; i < list.length; i++) {
    const spec = list[i]!;
    if (spec.unlockTech === null || isTechCompleted(spec.unlockTech)) {
      best = spec.genIndex;
    }
  }
  const cap = capOverride ?? getNationalCap(tag, eqType);
  if (typeof cap === 'number' && Number.isFinite(cap)) {
    return clampInt(Math.min(best, Math.trunc(cap)), 0, list.length - 1);
  }
  return best;
}

export interface NationalEquipmentDisplay {
  nameZh: string;
  year: number;
  isNational: boolean;
  genIndex: number;
}

/** Resolve national display name & year for (tag, eqType, genIndex), falling back to generic name. */
export function getNationalEquipmentDisplay(
  tag: string,
  eqType: EquipmentType,
  genIndex: number,
): NationalEquipmentDisplay {
  const spec = getEquipmentGenSpec(eqType, genIndex);
  const cfg = NATIONAL_EQUIPMENT_CATALOG[tag]?.[eqType];
  const variant = cfg?.variants.find((v) => v.genIndex === spec.genIndex);
  if (variant) {
    return { nameZh: variant.nameZh, year: variant.year, isNational: true, genIndex: spec.genIndex };
  }
  return { nameZh: spec.genericNameZh, year: spec.year, isNational: false, genIndex: spec.genIndex };
}

export type EquipStatField =
  | 'attackMult'
  | 'defenseMult'
  | 'breakthroughMult'
  | 'armorMult'
  | 'piercingMult'
  | 'speedMult';

/** Linear integer interpolation of a generation stat multiplier (permille) for genMilli (genIndex * 1000). */
export function interpolateGenStatMultPermille(
  eqType: EquipmentType,
  genMilli: number,
  field: EquipStatField,
): number {
  const list = EQUIPMENT_GENERATIONS[eqType];
  if (list.length === 0) return FIXED_SCALE;
  const maxMilli = (list.length - 1) * FIXED_SCALE;
  const clamped = clampInt(Math.trunc(genMilli), 0, maxMilli);
  const lo = Math.floor(clamped / FIXED_SCALE);
  const frac = clamped - lo * FIXED_SCALE;
  const a = list[lo]![field];
  if (frac === 0 || lo >= list.length - 1) return a;
  const b = list[lo + 1]![field];
  return a + Math.floor(((b - a) * frac + (FIXED_SCALE >> 1)) / FIXED_SCALE);
}

export interface BrigadeEquipmentMultipliers {
  attackMult: number;
  defenseMult: number;
  breakthroughMult: number;
  armorMult: number;
  piercingMult: number;
  speedMult: number;
}

export const NEUTRAL_EQUIP_MULTS: Readonly<BrigadeEquipmentMultipliers> = {
  attackMult: FIXED_SCALE,
  defenseMult: FIXED_SCALE,
  breakthroughMult: FIXED_SCALE,
  armorMult: FIXED_SCALE,
  piercingMult: FIXED_SCALE,
  speedMult: FIXED_SCALE,
};

/** Primary equipment type displayed for each brigade template in UI and TO&E desk. */
export const BRIGADE_PRIMARY_EQUIPMENT: Readonly<Record<BrigadeType, EquipmentType>> = {
  INF: 'INF_EQ',
  MTN: 'INF_EQ',
  GAR: 'INF_EQ',
  ART: 'ART_EQ',
  MOT: 'MOT_EQ',
  ARM: 'ARM_EQ',
};

/**
 * Compute deterministic permille stat multipliers for a brigade from its per-type eqGenMilli.
 * Multiplies across all required equipment types of the brigade template (gen0 = 1000‰ identity).
 */
export function computeBrigadeEquipmentMultipliers(
  template: BrigadeType,
  eqGenMilli?: Readonly<Partial<Record<EquipmentType, number>>>,
): BrigadeEquipmentMultipliers {
  if (!eqGenMilli) return NEUTRAL_EQUIP_MULTS;
  const spec = BRIGADE_TEMPLATES[template];
  let attackMult = FIXED_SCALE;
  let defenseMult = FIXED_SCALE;
  let breakthroughMult = FIXED_SCALE;
  let armorMult = FIXED_SCALE;
  let piercingMult = FIXED_SCALE;
  let speedMult = FIXED_SCALE;

  for (let i = 0; i < spec.equipment.length; i++) {
    const eqType = spec.equipment[i]!.type;
    const gm = eqGenMilli[eqType] ?? 0;
    if (gm <= 0) continue;
    attackMult = mulFixed(attackMult, interpolateGenStatMultPermille(eqType, gm, 'attackMult'));
    defenseMult = mulFixed(defenseMult, interpolateGenStatMultPermille(eqType, gm, 'defenseMult'));
    breakthroughMult = mulFixed(breakthroughMult, interpolateGenStatMultPermille(eqType, gm, 'breakthroughMult'));
    armorMult = mulFixed(armorMult, interpolateGenStatMultPermille(eqType, gm, 'armorMult'));
    piercingMult = mulFixed(piercingMult, interpolateGenStatMultPermille(eqType, gm, 'piercingMult'));
    speedMult = mulFixed(speedMult, interpolateGenStatMultPermille(eqType, gm, 'speedMult'));
  }
  return { attackMult, defenseMult, breakthroughMult, armorMult, piercingMult, speedMult };
}

export function getAllEquipmentTypes(): readonly EquipmentType[] {
  return EQUIPMENT_LIST;
}
