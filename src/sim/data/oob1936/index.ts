/**
 * Unified 1936-01-01 OOB Registry + Garrison Province Resolver (Sandbox Batch S1).
 * Resolves major nations from verified/sourced tables and minor nations via legacy pairing.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import type { NationStartProfile } from '../nations1936';
import { getCapitalProvince, getOwnerProvinces, getSimProvince } from '../provinces1936';
import { FRA_OOB_1936 } from './fra';
import { GBR_OOB_1936 } from './gbr';
import { GER_OOB_1936 } from './ger';
import { ITA_OOB_1936 } from './ita';
import { buildLegacyMinorOob } from './minors';
import { POL_OOB_1936 } from './pol';
import { SOV_OOB_1936 } from './sov';
import { RHINELAND_DMZ_PROVINCE_IDS, type NationOob1936, type OobDivisionSeed } from './types';

export { RHINELAND_DMZ_PROVINCE_IDS } from './types';
export type {
  NationOob1936,
  OobArmyGroupSeed,
  OobArmySeed,
  OobDivisionSeed,
  OobOverseasPoolSeed,
} from './types';

const MAJOR_OOB_BY_TAG: Readonly<Record<string, NationOob1936>> = {
  GER: GER_OOB_1936,
  FRA: FRA_OOB_1936,
  GBR: GBR_OOB_1936,
  SOV: SOV_OOB_1936,
  POL: POL_OOB_1936,
  ITA: ITA_OOB_1936,
};

export function getOpeningOobForNation(profile: NationStartProfile): NationOob1936 {
  return MAJOR_OOB_BY_TAG[profile.tag] ?? buildLegacyMinorOob(profile);
}

/**
 * Resolve garrison province for an opening division:
 * 1. First valid province in `provHints` owned by `tag` (and outside Rhineland DMZ for GER).
 * 2. Fallback to ranked owned provinces (excluding Rhineland DMZ for GER), round-robin by index.
 */
export function resolveOpeningDivisionProvince(
  tag: string,
  divSeed: OobDivisionSeed,
  fallbackIndex: number,
): number {
  const isForbidden = (pid: number): boolean => tag === 'GER' && RHINELAND_DMZ_PROVINCE_IDS.has(pid);

  for (const hintId of divSeed.provHints) {
    const p = getSimProvince(hintId);
    if (p && p.owner === tag && !isForbidden(p.id)) {
      return p.id;
    }
  }

  const owned = getOwnerProvinces(tag)
    .filter((p) => !isForbidden(p.id))
    .sort((a, b) => (b.isCapital ? 1 : 0) - (a.isCapital ? 1 : 0) || b.vp - a.vp || a.id - b.id);

  if (owned.length > 0) {
    return owned[fallbackIndex % owned.length]!.id;
  }
  return getCapitalProvince(tag)?.id ?? getOwnerProvinces(tag)[0]?.id ?? 1;
}
