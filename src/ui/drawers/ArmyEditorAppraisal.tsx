/**
 * Right column of the Staff TO&E Desk ("参谋估算"):
 * Pure read-only appraisal derived strictly from divisionTemplateMath (manpower, equipment,
 * train days, uniform supply load, Combat Batch A odds bands vs 1936 reference infantry division,
 * and active constraint alerts). Zero fake win-rate percentages.
 */
import { DIVISION_TEMPLATE_RULES } from '../../sim/data/divisionTemplateRules';
import type { DivisionTemplateEstimate } from '../../sim/systems/divisionTemplateMath';
import { EQUIPMENT_SPECS } from '../../sim/systems/industryTypes';
import { SUPPLY_DEFINES } from '../../sim/systems/supplyTypes';

interface Props {
  estimate: DivisionTemplateEstimate;
  availableManpower: number;
  stockByType: ReadonlyMap<string, number>;
  trainingTimeModPermille: number;
}

function fmtMp(n: number): string {
  return n >= 10_000 ? `${(n / 10_000).toFixed(1)}万` : n.toLocaleString('en-US');
}

export function ArmyEditorAppraisal({ estimate, availableManpower, stockByType, trainingTimeModPermille }: Props) {
  const mpShort = availableManpower < estimate.manpower;
  const modPct = Math.round(trainingTimeModPermille / 10);

  const notices: Array<{ tone: 'warn' | 'err' | 'ok'; text: string }> = [];
  if (!estimate.valid) {
    for (const err of estimate.validation.errors) {
      notices.push({ tone: 'err', text: err.reasonZh });
    }
  } else {
    if (estimate.slotCount >= DIVISION_TEMPLATE_RULES.MAX_SLOTS) {
      notices.push({ tone: 'warn', text: `旅槽已满（${estimate.slotCount}/${DIVISION_TEMPLATE_RULES.MAX_SLOTS}）` });
    }
    if (estimate.supportCount >= DIVISION_TEMPLATE_RULES.MAX_SUPPORT) {
      notices.push({ tone: 'warn', text: `支援槽已满（上限 ${DIVISION_TEMPLATE_RULES.MAX_SUPPORT}）` });
    }
    if (estimate.armCount >= DIVISION_TEMPLATE_RULES.MAX_ARM) {
      notices.push({ tone: 'warn', text: `装甲旅已达上限（${DIVISION_TEMPLATE_RULES.MAX_ARM}）` });
    }
    if (notices.length === 0) {
      notices.push({ tone: 'ok', text: '符合陆军编制约束' });
    }
  }

  return (
    <section class="toe-appraisal" aria-label="参谋估算（只读）">
      <div class="toe-col-head">
        <span>参谋估算</span>
        <span class="toe-readonly-tag">只读</span>
      </div>

      <div class="toe-kv-grid mono-num">
        <div class="toe-kv-box">
          <span class="toe-kv-label">编成人力</span>
          <strong class={mpShort ? 'toe-val-warn' : ''}>{fmtMp(estimate.manpower)}</strong>
          <small class={mpShort ? 'toe-val-warn' : ''}>可用 {fmtMp(availableManpower)}</small>
        </div>
        <div class="toe-kv-box">
          <span class="toe-kv-label">训练周期</span>
          <strong>{estimate.trainDays} 日</strong>
          <small>{modPct !== 0 ? `国策修正 ${modPct > 0 ? `+${modPct}%` : `${modPct}%`}` : `基准 ${estimate.baseTrainDays} 日`}</small>
        </div>
        <div class="toe-kv-box" title={`按现有补给堆叠规则：每旅占 ${SUPPLY_DEFINES.supplyPerBrigade} 补给点`}>
          <span class="toe-kv-label">补给负荷</span>
          <strong>{estimate.supplyLoadPoints} 点</strong>
          <small>{estimate.supplyBrigadeSlots} 旅容额</small>
        </div>
        <div class="toe-kv-box">
          <span class="toe-kv-label">整师机速</span>
          <strong>{(estimate.minSpeedTenth / 10).toFixed(1)}</strong>
          <small>km/h（木桶）</small>
        </div>
      </div>

      <div class="toe-subblock">
        <div class="toe-subhead">
          <span>装备需求汇总</span>
          <span class="mono-num">库存对照</span>
        </div>
        <div class="toe-eq-list mono-num">
          {estimate.equipment.map((item) => {
            const have = stockByType.get(item.type) ?? 0;
            const ok = have >= item.amount;
            return (
              <div class="toe-eq-row" key={item.type}>
                <span>{EQUIPMENT_SPECS[item.type].shortZh}</span>
                <span class={ok ? 'toe-eq-ok' : 'toe-val-warn'}>
                  {item.amount} <small>(存 {have})</small>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div class="toe-subblock">
        <div class="toe-subhead">
          <span>攻防分档预估</span>
          <span>对 1936 步师·平原</span>
        </div>
        <div class="toe-odds-rows">
          <div class="toe-odds-row">
            <span class="toe-odds-label">进攻分档</span>
            <span class={`odds-band-pill is-${estimate.attackBand.tone}`}>{estimate.attackBand.labelZh}</span>
          </div>
          <div class="toe-odds-row">
            <span class="toe-odds-label">防守分档</span>
            <span class={`odds-band-pill is-${estimate.defenseBand.tone}`}>{estimate.defenseBand.labelZh}</span>
          </div>
        </div>
        <div class="toe-odds-note">参照：[主力步兵+重炮] 满编满组织、无堑壕无补给罚</div>
      </div>

      <div class="toe-subblock">
        <div class="toe-subhead">
          <span>编制约束核查</span>
          <span class="mono-num">
            {estimate.slotCount}/{DIVISION_TEMPLATE_RULES.MAX_SLOTS}槽 · 支{estimate.supportCount}/{DIVISION_TEMPLATE_RULES.MAX_SUPPORT} · 甲{estimate.armCount}/{DIVISION_TEMPLATE_RULES.MAX_ARM}
          </span>
        </div>
        <ul class="toe-notice-list">
          {notices.map((n) => (
            <li key={n.text} class={`toe-notice is-${n.tone}`}>
              {n.text}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
