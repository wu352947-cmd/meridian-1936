/**
 * Shared types for 1936-01-01 historical OOB seed tables (Sandbox Batch S1).
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import type { BrigadeType } from '../brigadeTemplates';
import type { DivisionCadre, DivisionKind } from '../divisionKinds';

/**
 * Versailles Rhineland Demilitarized Zone provinces on the 1936 Europe map.
 * GER places zero opening troops here and may not march/deploy into them
 * while at peace until completing directive `ger_rhineland`.
 */
export const RHINELAND_DMZ_PROVINCE_IDS: ReadonlySet<number> = new Set<number>([
  189, // 萨尔兰
  208, // 卡尔斯鲁厄
  209, // 弗赖堡
  211, // 埃森鲁尔
  212, // 杜塞尔多夫
  215, // 北莱茵
  232, // 科布伦茨
  233, // 莱茵兰
  234, // 美因茨
]);

export interface OobArmyGroupSeed {
  key: string;
  nameZh: string;
}

export interface OobArmySeed {
  key: string;
  nameZh: string;
  groupKey: string | null;
  colorIndex: number;
  commanderId?: string | null;
}

export interface OobDivisionSeed {
  nameZh: string;
  kind: DivisionKind;
  cadre: DivisionCadre;
  /** Standing mixed INF_DIV (SOV mixed 13, ITA 31) carry [INF, ART] at 600‰ fill cap. */
  mixedWithArtillery?: boolean;
  /** Optional explicit brigade slot templates (used for paired legacy minor divisions). */
  slotsOverride?: readonly BrigadeType[];
  /** Preferred garrison province IDs (military district / historic HQ); fallback to scoring. */
  provHints: readonly number[];
  armyKey: string;
  sourceId: string;
  verified: boolean;
}

export interface OobOverseasPoolSeed {
  owner: string;
  regionZh: string;
  divisions: readonly { kind: DivisionKind; count: number }[];
  manpower: number;
  recallDays: number;
  recallMaxPermille: number;
  sourceId: string;
  verified: boolean;
}

export interface NationOob1936 {
  tag: string;
  armyGroups: readonly OobArmyGroupSeed[];
  armies: readonly OobArmySeed[];
  divisions: readonly OobDivisionSeed[];
  overseasPools: readonly OobOverseasPoolSeed[];
}
