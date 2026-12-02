/**
 * Declarative ConditionExpr, EffectAction, Directive & Dispatch Event schemas (Carbon §12.2).
 * Shared by DirectiveSystem, EventEngine, EffectRunner and UI preview formatters.
 * Pure TypeScript — zero DOM/PIXI references.
 */
import type { BrigadeType } from '../data/brigadeTemplates';
import type { DivisionCadre, DivisionKind } from '../data/divisionKinds';
import type { GovernanceLawId, GovernanceSlot } from '../systems/governanceTypes';
import type { BuildingType, EquipmentType } from '../systems/industryTypes';
import type { ModifierKey } from '../systems/modifierTypes';
import type { TechBranchId } from '../data/techTree1936';

export type ConditionExpr =
  | { minDate: string }
  | { maxDate: string }
  | { completedDirective: string | { tag: string; id: string } }
  | { ownsProvince: number | { tag: string; provId: number } }
  | { ownsRegion: number | { tag: string; regionId: number } }
  | { provinceControlledBy: { provId: number; tag: string } }
  | { crisisAtLeast: number }
  | { atWar: boolean | { withTag: string } | { tag: string; withTag?: string } }
  | { hasLaw: GovernanceLawId | { tag?: string; slot?: GovernanceSlot; lawId: GovernanceLawId } }
  | { countryExists: string }
  | { countryNotExists: string }
  | { warDaysAtLeast: { tagA: string; tagB: string; days: number } }
  | { surrenderedAtLeast: { tag: string; permille: number } }
  | { all: readonly ConditionExpr[] }
  | { any: readonly ConditionExpr[] }
  | { not: ConditionExpr };

export type EffectAction =
  | { type: 'ADD_MODIFIER'; key: ModifierKey; value: number; labelZh: string; targetTag?: string; durationDays?: number }
  | { type: 'ADD_BUILDING'; regionId?: number; building: BuildingType; count: number; targetTag?: string }
  | { type: 'ADD_TECH_BONUS'; category: TechBranchId | 'any'; bonusPermille: number; uses: number; labelZh?: string; targetTag?: string }
  | { type: 'ADD_AP'; amount: number; targetTag?: string }
  | { type: 'ADD_COHESION'; amountPermille: number; targetTag?: string }
  | { type: 'ADD_READINESS'; amountPermille: number; targetTag?: string }
  | { type: 'ADD_CRISIS'; amountPermille: number }
  | { type: 'ADD_EQUIPMENT'; eqType: EquipmentType; amount: number; targetTag?: string }
  | { type: 'ADD_MANPOWER'; amount: number; targetTag?: string }
  | { type: 'ADD_RESEARCH_SLOT'; count: number; targetTag?: string }
  | { type: 'TRANSFER_PROVINCES'; provinceIds: readonly number[]; toTag: string; addCore?: boolean; removeCoreFrom?: string }
  | {
      type: 'CREATE_COUNTRY';
      tag: string;
      fromTag?: string;
      provinceIds: readonly number[];
      capitalProvId: number;
      addCore?: boolean;
      atWarWith?: string;
      puppetOf?: string;
      brigadeCount?: number;
    }
  | { type: 'ANNEX_COUNTRY'; targetTag: string; byTag?: string; addCore?: boolean; absorbArmy?: boolean }
  | {
      type: 'CREATE_PUPPET';
      targetTag: string;
      overlordTag?: string;
      provinceIds?: readonly number[];
      capitalProvId?: number;
    }
  | { type: 'DECLARE_WAR'; attackerTag?: string; targetTag: string }
  | { type: 'WHITE_PEACE'; tagA?: string; tagB: string }
  | { type: 'SIGN_NON_AGGRESSION'; tagA?: string; tagB: string; days?: number }
  | { type: 'SET_GUARANTEE'; guarantorTag?: string; targetTag: string }
  | {
      type: 'SPAWN_VOLUNTEER_BRIGADE';
      senderTag?: string;
      recipientTag: string;
      template?: BrigadeType;
      provinceId?: number;
      rifleCost?: number;
      doctrineBonusPermille?: number;
    }
  | { type: 'SET_FORT'; provinceIds: readonly number[]; level: number }
  | { type: 'TRIGGER_EVENT'; eventId: string; targetTag?: string }
  | {
      type: 'SPAWN_EXPANSION_DIVISIONS';
      targetTag?: string;
      divisions: readonly {
        nameZh: string;
        kind: DivisionKind;
        cadre: DivisionCadre;
        fillCapPermille?: number;
        startStrengthPermille?: number;
        provinceId?: number;
        armyNameZh?: string;
        sourceId: string;
        verified: boolean;
      }[];
    };

export const REGISTERED_EFFECT_TYPES: ReadonlySet<EffectAction['type']> = new Set<EffectAction['type']>([
  'ADD_MODIFIER',
  'ADD_BUILDING',
  'ADD_TECH_BONUS',
  'ADD_AP',
  'ADD_COHESION',
  'ADD_READINESS',
  'ADD_CRISIS',
  'ADD_EQUIPMENT',
  'ADD_MANPOWER',
  'ADD_RESEARCH_SLOT',
  'TRANSFER_PROVINCES',
  'CREATE_COUNTRY',
  'ANNEX_COUNTRY',
  'CREATE_PUPPET',
  'DECLARE_WAR',
  'WHITE_PEACE',
  'SIGN_NON_AGGRESSION',
  'SET_GUARANTEE',
  'SPAWN_VOLUNTEER_BRIGADE',
  'SET_FORT',
  'TRIGGER_EVENT',
  'SPAWN_EXPANSION_DIVISIONS',
]);

export type DirectiveBranchId = 'economy' | 'military' | 'diplomacy';

export interface DirectiveNodeDef {
  id: string;
  title: string;
  subtitleZh?: string;
  branch: DirectiveBranchId;
  icon: string;
  days: 28 | 42;
  col: number;
  row: number;
  prerequisites: readonly string[];
  anyOfPrerequisites?: readonly string[];
  mutuallyExclusive: readonly string[];
  availableIf?: ConditionExpr;
  effects: readonly EffectAction[];
  aiWeight: { historical: number; alt: number };
}

export interface DirectiveTreeFile {
  treeId: string;
  titleZh: string;
  nodes: readonly DirectiveNodeDef[];
}

export interface StandingDirectiveDef {
  id: string;
  title: string;
  icon: string;
  summaryZh: string;
  noteZh?: string;
  effects: readonly EffectAction[];
}

export interface DispatchOptionDef {
  id: string;
  label: string;
  historical?: boolean;
  effects: readonly EffectAction[];
  aiChance: number;
  aiAltChance?: number;
}

export interface DispatchTriggerDef {
  minDate?: string;
  maxDate?: string;
  completedDirective?: string | { tag: string; id: string };
  provinceControlledBy?: { provId: number; tag: string };
  condition?: ConditionExpr;
  fireOnce: true;
  manualOnly?: boolean;
}

export interface DispatchEventDef {
  id: string;
  code: string;
  title: string;
  dateHint: string;
  locationZh: string;
  targetTag: string;
  isMajorDecision: boolean;
  /** When true, historical 1-option OOB expansion executes immediately on date trigger (even during ?date= skip). */
  autoExecuteOnFire?: boolean;
  stampZh: string;
  bodyZh: string;
  trigger: DispatchTriggerDef;
  options: readonly DispatchOptionDef[];
}
