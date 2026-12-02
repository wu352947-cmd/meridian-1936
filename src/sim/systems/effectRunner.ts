/**
 * Declarative ConditionExpr evaluator & EffectAction interpreter (Carbon §12.2).
 * Shared by DirectiveSystem and EventEngine — zero hardcoded nation branches.
 * Pure TypeScript — zero DOM/PIXI references.
 */
import { dateStringToTick } from '../core/ClockCalendar';
import type { BrigadeType } from '../data/brigadeTemplates';
import type { DivisionCadre, DivisionKind } from '../data/divisionKinds';
import type { TechBranchId } from '../data/techTree1936';
import type { ConditionExpr, EffectAction } from '../schema/directiveEventSchema';
import type { GovernanceLawId, GovernanceSlot } from './governanceTypes';
import type { BuildingType, EquipmentType } from './industryTypes';
import type { ModifierKey } from './modifierTypes';

export interface EffectWorldContext {
  getTick(): number;
  getCrisisPermille(): number;
  hasCompletedDirective(tag: string, directiveId: string): boolean;
  getProvinceOwner(provId: number): string;
  getProvinceController(provId: number): string;
  getRegionOwner(regionId: number): string;
  isAtWar(tag: string, withTag?: string): boolean;
  getWarDays(tagA: string, tagB: string): number;
  getSurrenderPermille(tag: string): number;
  hasLaw(tag: string, lawId: GovernanceLawId, slot?: GovernanceSlot): boolean;
  countryExists(tag: string): boolean;

  addModifier(tag: string, key: ModifierKey, value: number, labelZh: string, durationDays?: number): void;
  addBuilding(tag: string, regionId: number | undefined, building: BuildingType, count: number): void;
  addTechBonus(tag: string, category: TechBranchId | 'any', bonusPermille: number, uses: number): void;
  addAp(tag: string, amount: number): void;
  addCohesion(tag: string, amountPermille: number): void;
  addReadiness(tag: string, amountPermille: number): void;
  addCrisis(amountPermille: number): void;
  addEquipment(tag: string, eqType: EquipmentType, amount: number): void;
  addManpower(tag: string, amount: number): void;
  addResearchSlot(tag: string, count: number): void;
  transferProvinces(provinceIds: readonly number[], toTag: string, addCore?: boolean, removeCoreFrom?: string): void;
  createCountry(opts: {
    tag: string;
    fromTag?: string;
    provinceIds: readonly number[];
    capitalProvId: number;
    addCore?: boolean;
    atWarWith?: string;
    puppetOf?: string;
    brigadeCount?: number;
  }): void;
  annexCountry(targetTag: string, byTag: string, addCore?: boolean, absorbArmy?: boolean): void;
  createPuppet(targetTag: string, overlordTag: string, provinceIds?: readonly number[], capitalProvId?: number): void;
  declareWar(attackerTag: string, targetTag: string): void;
  whitePeace(tagA: string, tagB: string): void;
  signNonAggression(tagA: string, tagB: string, days?: number): void;
  setGuarantee(guarantorTag: string, targetTag: string): void;
  spawnVolunteerBrigade(opts: {
    senderTag: string;
    recipientTag: string;
    template?: BrigadeType;
    provinceId?: number;
    rifleCost?: number;
    doctrineBonusPermille?: number;
  }): void;
  setFort(provinceIds: readonly number[], level: number): void;
  triggerEvent(eventId: string, targetTag?: string): void;
  spawnExpansionDivisions?(
    targetTag: string,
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
    }[],
  ): void;
}

export function evaluateCondition(expr: ConditionExpr, actorTag: string, ctx: EffectWorldContext): boolean {
  if ('minDate' in expr) {
    const t = dateStringToTick(expr.minDate);
    return t !== null && ctx.getTick() >= t;
  }
  if ('maxDate' in expr) {
    const t = dateStringToTick(expr.maxDate);
    return t !== null && ctx.getTick() <= t;
  }
  if ('completedDirective' in expr) {
    if (typeof expr.completedDirective === 'string') {
      return ctx.hasCompletedDirective(actorTag, expr.completedDirective);
    }
    return ctx.hasCompletedDirective(expr.completedDirective.tag, expr.completedDirective.id);
  }
  if ('ownsProvince' in expr) {
    if (typeof expr.ownsProvince === 'number') {
      return ctx.getProvinceOwner(expr.ownsProvince) === actorTag;
    }
    return ctx.getProvinceOwner(expr.ownsProvince.provId) === expr.ownsProvince.tag;
  }
  if ('ownsRegion' in expr) {
    if (typeof expr.ownsRegion === 'number') {
      return ctx.getRegionOwner(expr.ownsRegion) === actorTag;
    }
    return ctx.getRegionOwner(expr.ownsRegion.regionId) === expr.ownsRegion.tag;
  }
  if ('provinceControlledBy' in expr) {
    return ctx.getProvinceController(expr.provinceControlledBy.provId) === expr.provinceControlledBy.tag;
  }
  if ('crisisAtLeast' in expr) {
    return ctx.getCrisisPermille() >= expr.crisisAtLeast;
  }
  if ('atWar' in expr) {
    if (typeof expr.atWar === 'boolean') return ctx.isAtWar(actorTag) === expr.atWar;
    if ('tag' in expr.atWar) return ctx.isAtWar(expr.atWar.tag, expr.atWar.withTag);
    return ctx.isAtWar(actorTag, expr.atWar.withTag);
  }
  if ('hasLaw' in expr) {
    if (typeof expr.hasLaw === 'string') return ctx.hasLaw(actorTag, expr.hasLaw);
    return ctx.hasLaw(expr.hasLaw.tag ?? actorTag, expr.hasLaw.lawId, expr.hasLaw.slot);
  }
  if ('countryExists' in expr) return ctx.countryExists(expr.countryExists);
  if ('countryNotExists' in expr) return !ctx.countryExists(expr.countryNotExists);
  if ('warDaysAtLeast' in expr) {
    return ctx.getWarDays(expr.warDaysAtLeast.tagA, expr.warDaysAtLeast.tagB) >= expr.warDaysAtLeast.days;
  }
  if ('surrenderedAtLeast' in expr) {
    return ctx.getSurrenderPermille(expr.surrenderedAtLeast.tag) >= expr.surrenderedAtLeast.permille;
  }
  if ('all' in expr) return expr.all.every((c) => evaluateCondition(c, actorTag, ctx));
  if ('any' in expr) return expr.any.some((c) => evaluateCondition(c, actorTag, ctx));
  if ('not' in expr) return !evaluateCondition(expr.not, actorTag, ctx);
  return false;
}

export function executeEffects(effects: readonly EffectAction[], actorTag: string, ctx: EffectWorldContext): void {
  for (const eff of effects) {
    const tgt = 'targetTag' in eff && eff.targetTag ? eff.targetTag : actorTag;
    switch (eff.type) {
      case 'ADD_MODIFIER':
        ctx.addModifier(tgt, eff.key, eff.value, eff.labelZh, eff.durationDays);
        break;
      case 'ADD_BUILDING':
        ctx.addBuilding(tgt, eff.regionId, eff.building, eff.count);
        break;
      case 'ADD_TECH_BONUS':
        ctx.addTechBonus(tgt, eff.category, eff.bonusPermille, eff.uses);
        break;
      case 'ADD_AP':
        ctx.addAp(tgt, eff.amount);
        break;
      case 'ADD_COHESION':
        ctx.addCohesion(tgt, eff.amountPermille);
        break;
      case 'ADD_READINESS':
        ctx.addReadiness(tgt, eff.amountPermille);
        break;
      case 'ADD_CRISIS':
        ctx.addCrisis(eff.amountPermille);
        break;
      case 'ADD_EQUIPMENT':
        ctx.addEquipment(tgt, eff.eqType, eff.amount);
        break;
      case 'ADD_MANPOWER':
        ctx.addManpower(tgt, eff.amount);
        break;
      case 'ADD_RESEARCH_SLOT':
        ctx.addResearchSlot(tgt, eff.count);
        break;
      case 'TRANSFER_PROVINCES':
        ctx.transferProvinces(eff.provinceIds, eff.toTag, eff.addCore, eff.removeCoreFrom);
        break;
      case 'CREATE_COUNTRY':
        ctx.createCountry(eff);
        break;
      case 'ANNEX_COUNTRY':
        ctx.annexCountry(eff.targetTag, eff.byTag ?? actorTag, eff.addCore, eff.absorbArmy);
        break;
      case 'CREATE_PUPPET':
        ctx.createPuppet(eff.targetTag, eff.overlordTag ?? actorTag, eff.provinceIds, eff.capitalProvId);
        break;
      case 'DECLARE_WAR':
        ctx.declareWar(eff.attackerTag ?? actorTag, eff.targetTag);
        break;
      case 'WHITE_PEACE':
        ctx.whitePeace(eff.tagA ?? actorTag, eff.tagB);
        break;
      case 'SIGN_NON_AGGRESSION':
        ctx.signNonAggression(eff.tagA ?? actorTag, eff.tagB, eff.days);
        break;
      case 'SET_GUARANTEE':
        ctx.setGuarantee(eff.guarantorTag ?? actorTag, eff.targetTag);
        break;
      case 'SPAWN_VOLUNTEER_BRIGADE':
        ctx.spawnVolunteerBrigade({ ...eff, senderTag: eff.senderTag ?? actorTag });
        break;
      case 'SET_FORT':
        ctx.setFort(eff.provinceIds, eff.level);
        break;
      case 'TRIGGER_EVENT':
        ctx.triggerEvent(eff.eventId, eff.targetTag);
        break;
      case 'SPAWN_EXPANSION_DIVISIONS':
        ctx.spawnExpansionDivisions?.(tgt, eff.divisions);
        break;
    }
  }
}
