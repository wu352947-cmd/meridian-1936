/**
 * Static loader for the 6 major + 1 generic State Directive trees and 4 Standing Directives.
 * Pure static JSON imports — safe in Web Worker, Node Vitest, and main thread UI.
 */
import rawGer from '../../../public/data/europe_1936/directives/ger.json';
import rawGbr from '../../../public/data/europe_1936/directives/gbr.json';
import rawFra from '../../../public/data/europe_1936/directives/fra.json';
import rawSov from '../../../public/data/europe_1936/directives/sov.json';
import rawIta from '../../../public/data/europe_1936/directives/ita.json';
import rawPol from '../../../public/data/europe_1936/directives/pol.json';
import rawGeneric from '../../../public/data/europe_1936/directives/generic.json';
import rawStanding from '../../../public/data/europe_1936/directives/standing.json';
import type {
  DirectiveNodeDef,
  DirectiveTreeFile,
  StandingDirectiveDef,
} from '../schema/directiveEventSchema';

export const MAJOR_DIRECTIVE_TAGS = ['GER', 'GBR', 'FRA', 'SOV', 'ITA', 'POL'] as const;

export const DIRECTIVE_TREES: Readonly<Record<string, DirectiveTreeFile>> = {
  GER: rawGer as unknown as DirectiveTreeFile,
  GBR: rawGbr as unknown as DirectiveTreeFile,
  FRA: rawFra as unknown as DirectiveTreeFile,
  SOV: rawSov as unknown as DirectiveTreeFile,
  ITA: rawIta as unknown as DirectiveTreeFile,
  POL: rawPol as unknown as DirectiveTreeFile,
  GENERIC: rawGeneric as unknown as DirectiveTreeFile,
};

export const ALL_DIRECTIVE_TREES: readonly DirectiveTreeFile[] = [
  DIRECTIVE_TREES.GER!,
  DIRECTIVE_TREES.GBR!,
  DIRECTIVE_TREES.FRA!,
  DIRECTIVE_TREES.SOV!,
  DIRECTIVE_TREES.ITA!,
  DIRECTIVE_TREES.POL!,
  DIRECTIVE_TREES.GENERIC!,
];

export const STANDING_DIRECTIVES: readonly StandingDirectiveDef[] =
  (rawStanding as unknown as { standing: StandingDirectiveDef[] }).standing;

const NODE_BY_ID = new Map<string, DirectiveNodeDef>();
const STANDING_BY_ID = new Map<string, StandingDirectiveDef>();

for (const tree of ALL_DIRECTIVE_TREES) {
  for (const n of tree.nodes) {
    NODE_BY_ID.set(n.id, n);
  }
}
for (const st of STANDING_DIRECTIVES) {
  STANDING_BY_ID.set(st.id, st);
}

export function getDirectiveTreeForTag(tag: string): DirectiveTreeFile {
  return DIRECTIVE_TREES[tag] ?? DIRECTIVE_TREES.GENERIC!;
}

export function getDirectiveNode(id: string): DirectiveNodeDef | null {
  return NODE_BY_ID.get(id) ?? null;
}

export function getStandingDirective(id: string): StandingDirectiveDef | null {
  return STANDING_BY_ID.get(id) ?? null;
}

/** Deterministic historical AI focus priority queues (used when historicalAi = true). */
export const HISTORICAL_AI_QUEUES: Readonly<Record<string, readonly string[]>> = {
  GER: [
    'ger_four_year_plan',
    'ger_rhineland',
    'ger_army_reorg',
    'ger_ruhr_armaments',
    'ger_mobile_armor',
    'ger_synthetic_fuel',
    'ger_air_support',
    'ger_panzer_corps',
    'ger_anschluss',
    'ger_silesian_foundry',
    'ger_sudeten_crisis',
    'ger_buna_rubber',
    'ger_bohemia_fate',
    'ger_molotov_pact',
    'ger_danzig_ultimatum',
    'ger_westwall_forts',
    'ger_case_yellow',
    'ger_research_institute',
    'ger_east_campaign',
    'ger_staff_doctrine',
  ],
  GBR: [
    'gbr_appeasement',
    'gbr_shadow_factories',
    'gbr_chain_home',
    'gbr_royal_navy_air',
    'gbr_fighter_command',
    'gbr_clyde_yards',
    'gbr_imperial_trade',
    'gbr_continental_balance',
    'gbr_rearmament',
    'gbr_guarantee_poland',
    'gbr_med_atlantic_escort',
    'gbr_royal_academy',
    'gbr_bef_motorized',
    'gbr_coastal_radar',
    'gbr_lend_lease_act',
    'gbr_normandy_front',
  ],
  FRA: [
    'fra_end_deadlock',
    'fra_foreign_review',
    'fra_anglo_french_entente',
    'fra_maginot_alps',
    'fra_industrial_recovery',
    'fra_defensive_fire',
    'fra_belgium_shield',
    'fra_national_arsenals',
    'fra_war_mobilization',
    'fra_joint_command',
    'fra_independent_armor',
    'fra_infantry_modern',
    'fra_cnrs_research',
    'fra_colonial_corps',
  ],
  SOV: [
    'sov_second_five_year',
    'sov_officer_purge',
    'sov_diplomatic_posture',
    'sov_eastern_buffer',
    'sov_eastward_relocation',
    'sov_officer_rebuild',
    'sov_ural_metallurgy',
    'sov_artillery_god',
    'sov_t34_program',
    'sov_deep_battle',
    'sov_baltic_security',
    'sov_karelia_claim',
    'sov_tractor_to_tank',
    'sov_patriotic_mobilization',
    'sov_siberian_reserves',
    'sov_bagration_plan',
  ],
  ITA: [
    'ita_po_valley_industry',
    'ita_mediterranean_ambition',
    'ita_pact_of_steel',
    'ita_med_shipyards',
    'ita_libya_highway',
    'ita_milan_arsenals',
    'ita_alpine_corps',
    'ita_desert_logistics',
    'ita_albania_foothold',
    'ita_regia_marina',
    'ita_balkan_campaign',
    'ita_suez_drive',
  ],
  POL: [
    'pol_cop_plan',
    'pol_two_front_doctrine',
    'pol_western_guarantees',
    'pol_cop_armaments',
    'pol_warsaw_forts',
    'pol_anglo_french_loans',
    'pol_infantry_rearm',
    'pol_plan_west',
    'pol_gdynia_port',
    'pol_vistula_artillery',
    'pol_national_redoubt',
  ],
};
