/**
 * Opening OOB generator for the remaining 25 playable nations in 1936:
 * Pairs legacy opening brigades two-by-two into divisions (odd brigade forms a 1-brigade division),
 * marked `verified: false` ("沿用旧值") per Sandbox Batch S1 Brief §2.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import type { BrigadeType } from '../brigadeTemplates';
import { DIVISION_KIND_SPECS, inferDivisionKindFromTemplates, MAX_ARMY_DIVISIONS } from '../divisionKinds';
import type { NationStartProfile } from '../nations1936';
import { buildOpeningBrigadesForNation } from '../openingArmies1936';
import type { NationOob1936, OobArmyGroupSeed, OobArmySeed, OobDivisionSeed } from './types';

const SRC = 'legacy_minors_paired';

/** Pair legacy brigade templates deterministically (same-template / synergistic pairs first). */
function pairTemplates(
  items: readonly { template: BrigadeType; provinceId: number }[],
): Array<{ slots: BrigadeType[]; provId: number }> {
  const remaining = items.map((x, idx) => ({ ...x, idx }));
  const pairs: Array<{ slots: BrigadeType[]; provId: number }> = [];

  while (remaining.length > 0) {
    const first = remaining.shift()!;
    let partnerIdx = remaining.findIndex((x) => x.template === first.template);
    if (partnerIdx < 0 && remaining.length > 0) {
      // Pair ARM+MOT or INF+ART naturally when no identical template remains
      if (first.template === 'ARM') partnerIdx = remaining.findIndex((x) => x.template === 'MOT');
      else if (first.template === 'INF') partnerIdx = remaining.findIndex((x) => x.template === 'ART');
      if (partnerIdx < 0) partnerIdx = 0;
    }
    if (partnerIdx >= 0) {
      const partner = remaining.splice(partnerIdx, 1)[0]!;
      pairs.push({ slots: [first.template, partner.template], provId: first.provinceId });
    } else {
      pairs.push({ slots: [first.template], provId: first.provinceId });
    }
  }
  return pairs;
}

export function buildLegacyMinorOob(profile: NationStartProfile): NationOob1936 {
  const legacyBrigs = buildOpeningBrigadesForNation(profile);
  const pairs = pairTemplates(legacyBrigs);
  const armyCount = Math.max(1, Math.ceil(pairs.length / MAX_ARMY_DIVISIONS));

  const armyGroups: OobArmyGroupSeed[] =
    armyCount > 1 ? [{ key: `${profile.tag.toLowerCase()}_ag_1`, nameZh: '第1集团军群司令部' }] : [];
  const groupKey = armyGroups[0]?.key ?? null;

  const armies: OobArmySeed[] = [];
  for (let i = 0; i < armyCount; i++) {
    armies.push({
      key: `${profile.tag.toLowerCase()}_a_${i + 1}`,
      nameZh: `第${i + 1}野战集团军`,
      groupKey,
      colorIndex: i,
    });
  }

  const divisions: OobDivisionSeed[] = [];
  const kindOrd = new Map<string, number>();
  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i]!;
    const kind = inferDivisionKindFromTemplates(pair.slots);
    const ord = (kindOrd.get(kind) ?? 0) + 1;
    kindOrd.set(kind, ord);
    const armyIdx = Math.min(armyCount - 1, Math.floor(i / MAX_ARMY_DIVISIONS));
    divisions.push({
      nameZh: `第${ord}${DIVISION_KIND_SPECS[kind].unitSuffixZh}`,
      kind,
      cadre: 'active',
      slotsOverride: pair.slots,
      provHints: [pair.provId],
      armyKey: armies[armyIdx]!.key,
      sourceId: SRC,
      verified: false, // 沿用旧值
    });
  }

  return {
    tag: profile.tag,
    armyGroups,
    armies,
    divisions,
    overseasPools: [],
  };
}
