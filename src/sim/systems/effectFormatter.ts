/**
 * Human-readable Chinese preview formatter for EffectAction & ConditionExpr.
 * Used by DirectiveTreeModal & DispatchEventModal hover previews so zero numeric effects are hidden.
 * Pure TypeScript — zero DOM/PIXI references.
 */
import { getCountryInfo } from '../../data/countries1936';
import { getRegionDef } from '../data/regions1936';
import type { ConditionExpr, EffectAction } from '../schema/directiveEventSchema';
import { BUILDING_SPECS, EQUIPMENT_SPECS } from './industryTypes';

const BRANCH_ZH: Record<string, string> = {
  infantry_artillery: '步炮工程',
  armor_doctrine: '机动装甲',
  air_navy_radar: '海空雷达',
  industry_chem: '战时工业',
  any: '任意学科',
};

function nationName(tag?: string): string {
  if (!tag) return '本国';
  return getCountryInfo(tag).shortZh;
}

export interface EffectPreviewLine {
  text: string;
  tone: 'pos' | 'neg' | 'warn' | 'neutral';
}

export function formatEffectPreviewZh(eff: EffectAction, actorTag?: string): EffectPreviewLine {
  const tgt = 'targetTag' in eff && eff.targetTag && eff.targetTag !== actorTag ? `${nationName(eff.targetTag)} ` : '';
  switch (eff.type) {
    case 'ADD_MODIFIER': {
      const dur = eff.durationDays ? `（持续 ${eff.durationDays} 天）` : '';
      const good = eff.key === 'supply_consumption' || eff.key === 'training_time' ? eff.value < 0 : eff.value >= 0;
      return { text: `${tgt}${eff.labelZh}${dur}`, tone: good ? 'pos' : 'neg' };
    }
    case 'ADD_BUILDING': {
      const bName = BUILDING_SPECS[eff.building].nameZh;
      const rName = eff.regionId ? (getRegionDef(eff.regionId)?.nameZh ?? `行政区#${eff.regionId}`) : '本土核心区';
      return { text: `${tgt}${rName} +${eff.count} ${bName}`, tone: 'pos' };
    }
    case 'ADD_TECH_BONUS': {
      const pct = Math.round(eff.bonusPermille / 10);
      const cat = eff.labelZh ?? `${BRANCH_ZH[eff.category] ?? eff.category}科研`;
      return { text: `${tgt}${cat}速度 +${pct}%（${eff.uses} 次）`, tone: 'pos' };
    }
    case 'ADD_AP':
      return { text: `${tgt}行政点 AP ${eff.amount >= 0 ? '+' : ''}${eff.amount}`, tone: eff.amount >= 0 ? 'pos' : 'neg' };
    case 'ADD_COHESION': {
      const pct = (eff.amountPermille / 10).toFixed(eff.amountPermille % 10 === 0 ? 0 : 1);
      return { text: `${tgt}凝聚度 ${eff.amountPermille >= 0 ? '+' : ''}${pct}%`, tone: eff.amountPermille >= 0 ? 'pos' : 'neg' };
    }
    case 'ADD_READINESS': {
      const pct = (eff.amountPermille / 10).toFixed(eff.amountPermille % 10 === 0 ? 0 : 1);
      return { text: `${tgt}动员度 ${eff.amountPermille >= 0 ? '+' : ''}${pct}%`, tone: eff.amountPermille >= 0 ? 'pos' : 'neg' };
    }
    case 'ADD_CRISIS': {
      const pct = (eff.amountPermille / 10).toFixed(eff.amountPermille % 10 === 0 ? 0 : 1);
      return { text: `欧洲危机度 ${eff.amountPermille >= 0 ? '+' : ''}${pct}%`, tone: eff.amountPermille > 0 ? 'warn' : 'pos' };
    }
    case 'ADD_EQUIPMENT': {
      const eName = EQUIPMENT_SPECS[eff.eqType].shortZh;
      return { text: `${tgt}${eName}库存 ${eff.amount >= 0 ? '+' : ''}${eff.amount}`, tone: eff.amount >= 0 ? 'pos' : 'neg' };
    }
    case 'ADD_MANPOWER':
      return {
        text: `${tgt}可用兵源 ${eff.amount >= 0 ? '+' : ''}${eff.amount >= 10000 ? `${(eff.amount / 10000).toFixed(1)}万` : eff.amount}`,
        tone: eff.amount >= 0 ? 'pos' : 'neg',
      };
    case 'ADD_RESEARCH_SLOT':
      return { text: `${tgt}科研槽 +${eff.count}`, tone: 'pos' };
    case 'TRANSFER_PROVINCES':
      return {
        text: `割让 ${eff.provinceIds.length} 省予${nationName(eff.toTag)}${eff.addCore ? '（含核心宣称）' : ''}`,
        tone: 'warn',
      };
    case 'CREATE_COUNTRY':
      return {
        text: `建立${nationName(eff.tag)}（${eff.provinceIds.length} 省${eff.puppetOf ? `，${nationName(eff.puppetOf)}傀儡` : ''}）`,
        tone: 'warn',
      };
    case 'ANNEX_COUNTRY':
      return {
        text: `${nationName(eff.byTag ?? actorTag)}合并${nationName(eff.targetTag)}${eff.addCore ? '（核心整合）' : ''}`,
        tone: 'warn',
      };
    case 'CREATE_PUPPET':
      return {
        text: `${nationName(eff.targetTag)}成为${nationName(eff.overlordTag ?? actorTag)}附庸政权`,
        tone: 'warn',
      };
    case 'DECLARE_WAR':
      return {
        text: `${nationName(eff.attackerTag ?? actorTag)}向${nationName(eff.targetTag)}宣战`,
        tone: 'neg',
      };
    case 'WHITE_PEACE':
      return { text: `${nationName(eff.tagA ?? actorTag)}与${nationName(eff.tagB)}签署停战协定`, tone: 'pos' };
    case 'SIGN_NON_AGGRESSION':
      return { text: `${nationName(eff.tagA ?? actorTag)}与${nationName(eff.tagB)}签署互不侵犯条约`, tone: 'neutral' };
    case 'SET_GUARANTEE':
      return { text: `${nationName(eff.guarantorTag ?? actorTag)}独立担保${nationName(eff.targetTag)}`, tone: 'pos' };
    case 'SPAWN_VOLUNTEER_BRIGADE': {
      const rifles = eff.rifleCost ?? 1500;
      const docPct = Math.round((eff.doctrineBonusPermille ?? 100) / 10);
      return {
        text: `向${nationName(eff.recipientTag)}派驻 1 旅远征志愿军（划拨 ${rifles} 步枪，获陆战学说 +${docPct}%）`,
        tone: 'pos',
      };
    }
    case 'SET_FORT':
      return { text: `加固 ${eff.provinceIds.length} 处边境要塞至 ${eff.level} 级`, tone: 'pos' };
    case 'TRIGGER_EVENT':
      return { text: `触发后续加急电报链`, tone: 'neutral' };
    case 'SPAWN_EXPANSION_DIVISIONS':
      return { text: `${tgt}扩编新组建 ${eff.divisions.length} 个师级作战单位`, tone: 'pos' };
  }
}

export function formatConditionHintZh(expr: ConditionExpr): string {
  if ('minDate' in expr) return `日期 ≥ ${expr.minDate}`;
  if ('maxDate' in expr) return `日期 ≤ ${expr.maxDate}`;
  if ('crisisAtLeast' in expr) return `欧洲危机度 ≥ ${Math.round(expr.crisisAtLeast / 10)}%`;
  if ('ownsRegion' in expr) {
    const rid = typeof expr.ownsRegion === 'number' ? expr.ownsRegion : expr.ownsRegion.regionId;
    return `拥有${getRegionDef(rid)?.nameZh ?? `行政区#${rid}`}`;
  }
  if ('ownsProvince' in expr) {
    const pid = typeof expr.ownsProvince === 'number' ? expr.ownsProvince : expr.ownsProvince.provId;
    return `拥有省 #${pid}`;
  }
  if ('provinceControlledBy' in expr) return `${nationName(expr.provinceControlledBy.tag)}控制省 #${expr.provinceControlledBy.provId}`;
  if ('completedDirective' in expr) {
    const id = typeof expr.completedDirective === 'string' ? expr.completedDirective : expr.completedDirective.id;
    return `需完成前置方略 ${id}`;
  }
  if ('atWar' in expr) {
    if (typeof expr.atWar === 'boolean') return expr.atWar ? '处于战争状态' : '处于和平状态';
    if ('withTag' in expr.atWar && expr.atWar.withTag) return `与${nationName(expr.atWar.withTag)}交战中`;
    return '处于战争状态';
  }
  if ('hasLaw' in expr) return '需满足特定政务法令';
  if ('countryExists' in expr) return `${nationName(expr.countryExists)}存在`;
  if ('countryNotExists' in expr) return `${nationName(expr.countryNotExists)}已不复存在`;
  if ('warDaysAtLeast' in expr) return `交战满 ${expr.warDaysAtLeast.days} 天`;
  if ('surrenderedAtLeast' in expr) return `${nationName(expr.surrenderedAtLeast.tag)}投降度 ≥ ${Math.round(expr.surrenderedAtLeast.permille / 10)}%`;
  if ('all' in expr) return expr.all.map(formatConditionHintZh).join(' 且 ');
  if ('any' in expr) return expr.any.map(formatConditionHintZh).join(' 或 ');
  if ('not' in expr) return `不满足（${formatConditionHintZh(expr.not)}）`;
  return '需满足特定前置条件';
}
