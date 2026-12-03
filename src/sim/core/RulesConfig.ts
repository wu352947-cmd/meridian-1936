/**
 * Simulation feature flags for Sandbox Batch S4+ (deterministic & serializable).
 * Turning both equipmentGenerations and supplyWeights off restores bit-exact S3 behavior.
 */
export interface RulesConfig {
  /** Enable per-generation stockpiles, auto-upgrade production lines, brigade retrofitting & gen stat multipliers. */
  equipmentGenerations: boolean;
  /** Enable per-brigade-type supply load weights (INF/MTN/GAR 1000‰, ART 1200‰, MOT 1500‰, ARM 2000‰). */
  supplyWeights: boolean;
}

export const DEFAULT_RULES_CONFIG: Readonly<RulesConfig> = {
  equipmentGenerations: true,
  supplyWeights: true,
};

export const LEGACY_S3_RULES_CONFIG: Readonly<RulesConfig> = {
  equipmentGenerations: false,
  supplyWeights: false,
};

export function resolveRulesConfig(partial?: Partial<RulesConfig>): RulesConfig {
  return {
    equipmentGenerations: partial?.equipmentGenerations ?? DEFAULT_RULES_CONFIG.equipmentGenerations,
    supplyWeights: partial?.supplyWeights ?? DEFAULT_RULES_CONFIG.supplyWeights,
  };
}
