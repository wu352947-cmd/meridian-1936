/**
 * F6 Army Drawer — Brigade Templates (6 fixed types) & Active Training Queue Tab.
 */
import { useState } from 'preact/hooks';
import {
  BRIGADE_TEMPLATES,
  BRIGADE_TYPE_ORDER,
  COMBAT_SLOT_RULES,
  type BrigadeType,
} from '../../sim/data/brigadeTemplates';
import { getCapitalProvince, getOwnerProvinces } from '../../sim/data/provinces1936';
import type { ArmySystemSnapshot } from '../../sim/systems/armyTypes';
import { estimateDivisionTemplate } from '../../sim/systems/divisionTemplateMath';
import { EQUIPMENT_SPECS } from '../../sim/systems/industryTypes';
import { calcTargetTrainDaysFixed } from '../../sim/systems/trainingSystem';
import { selectedProvSig } from '../mapStore';
import { armySubTabSig, simGovernanceSig, simIndustrySig, type AppActions } from '../store/simStore';
import { ArmyTemplateIcon } from './ArmyTemplateIcon';

interface Props {
  tag: string;
  armySnap: ArmySystemSnapshot;
  actions: AppActions;
}

function fmtMp(n: number): string {
  return n >= 10_000 ? `${(n / 10_000).toFixed(1)}万` : n.toLocaleString('en-US');
}

export function ArmyTrainingTab({ tag, armySnap, actions }: Props) {
  const ownProvs = getOwnerProvinces(tag);
  const capital = getCapitalProvince(tag);
  const [deployProvId, setDeployProvId] = useState<number>(capital?.id ?? ownProvs[0]?.id ?? 0);
  const [targetDivId, setTargetDivId] = useState<number | null>(null);
  const openSlotDivs = armySnap.divisions.filter(
    (d) => d.owner === tag && d.brigadeIds.length < d.maxSlots,
  );
  const templates = armySnap.divisionTemplates ?? [];
  const ownArmies = armySnap.armies.filter((a) => a.owner === tag);
  const defaultArmyId = ownArmies[0]?.id ?? null;
  const activeDivId = openSlotDivs.some((d) => d.id === targetDivId) ? targetDivId : null;
  const selectedProv = selectedProvSig.value;
  const activeDeployId = ownProvs.some((p) => p.id === deployProvId)
    ? deployProvId
    : (capital?.id ?? ownProvs[0]?.id ?? 0);

  const ind = simIndustrySig.value;
  const gov = simGovernanceSig.value;
  const availMp = gov && gov.tag === tag ? gov.manpower.available : 0;
  const stockByType = new Map<string, number>();
  if (ind && ind.tag === tag) {
    for (const l of ind.lines) stockByType.set(l.type, Math.floor(l.stockpileFixed / 1000));
  }
  const modPerm = armySnap.trainingTimeModPermille;
  const modPct = Math.round(modPerm / 10);

  return (
    <div class="army-tab-body">
      <div class="army-slot-rule-bar">
        <span class="army-rule-tag">宽度槽</span>
        <span class="mono-num">
          基础 {COMBAT_SLOT_RULES.base.frontline}前+{COMBAT_SLOT_RULES.base.support}支 · 山/沼{' '}
          {COMBAT_SLOT_RULES.narrowTerrains.frontline}+{COMBAT_SLOT_RULES.narrowTerrains.support} · 都市{' '}
          {COMBAT_SLOT_RULES.urban.frontline}+{COMBAT_SLOT_RULES.urban.support} · 夹击 +
          {COMBAT_SLOT_RULES.flankingBonusPerDirection.frontline}/+
          {COMBAT_SLOT_RULES.flankingBonusPerDirection.support}
        </span>
      </div>

      <div class="army-deploy-row">
        <label class="army-deploy-label" for="army-deploy-select">
          部署省
        </label>
        <select
          id="army-deploy-select"
          class="army-select"
          value={activeDeployId}
          onChange={(e) => {
            const pid = Number((e.target as HTMLSelectElement).value);
            setDeployProvId(pid);
            actions.focusProvince(pid, false);
          }}
        >
          {ownProvs.slice(0, 28).map((p) => (
            <option key={p.id} value={p.id}>
              {p.isCapital ? `★ ${p.nameZh}` : p.nameZh}
            </option>
          ))}
        </select>
        {selectedProv && !selectedProv.isSea && selectedProv.owner === tag && (
          <button
            type="button"
            class="staff-btn army-mini-btn"
            onClick={() => setDeployProvId(selectedProv.id)}
            title={`设为当前选中省：${selectedProv.nameZh}`}
          >
            用选中省
          </button>
        )}
      </div>

      <div class="army-deploy-row">
        <label class="army-deploy-label" for="army-div-select">
          归属师
        </label>
        <select
          id="army-div-select"
          class="army-select"
          value={activeDivId ?? ''}
          onChange={(e) => {
            const v = (e.target as HTMLSelectElement).value;
            setTargetDivId(v ? Number(v) : null);
          }}
        >
          <option value="">自动成立“新编第N师”</option>
          {openSlotDivs.slice(0, 30).map((d) => (
            <option key={d.id} value={d.id}>
              并入：{d.nameZh} ({d.brigadeIds.length}/{d.maxSlots}旅)
            </option>
          ))}
        </select>
      </div>

      <section class="army-card">
        <div class="army-card-head">
          <h3>训练队列 ({armySnap.trainingQueue.length})</h3>
          <span class="army-card-note mono-num">
            待部署 {fmtMp(armySnap.inTrainingManpower)}
            {modPct !== 0 ? ` · 耗时 ${modPct > 0 ? `+${modPct}%` : `${modPct}%`}` : ''}
          </span>
        </div>
        {armySnap.trainingQueue.length === 0 ? (
          <div class="army-empty">暂无在训编队，可按师范本征编或使用单旅补编。</div>
        ) : (
          <div class="army-queue-list">
            {armySnap.trainingQueue.map((ord) => {
              const tmpl = BRIGADE_TEMPLATES[ord.template];
              const pct = Math.round(ord.progressPermille / 10);
              const eqPct = Math.round(ord.equipmentRatioPermille / 10);
              const shortLabel = ord.shortageType ? EQUIPMENT_SPECS[ord.shortageType].shortZh : '';
              const isDivOrder = Boolean(ord.divisionTemplateId != null && ord.divisionSlots && ord.divisionSlots.length > 0);
              const isReorgOrder = Boolean(ord.isReorg);
              const titleText = isDivOrder
                ? `${ord.divisionTemplateNameZh ?? '整师范本'}`
                : isReorgOrder
                  ? `改组补旅 · ${ord.divisionNameZh ?? '本国师'} + ${tmpl.shortZh}旅`
                  : tmpl.nameZh;
              return (
                <div class={`army-queue-item${isDivOrder ? ' is-division-order' : ''}${isReorgOrder ? ' is-reorg-order' : ''}`} key={ord.id}>
                  <div class="army-queue-top">
                    <div class="army-queue-name">
                      <ArmyTemplateIcon type={ord.template} width={22} height={15} />
                      <span>{titleText}</span>
                      {isDivOrder && (
                        <span class="army-div-order-badge mono-num">整师 · {ord.divisionSlots!.length}旅</span>
                      )}
                      {isReorgOrder && <span class="army-reorg-order-badge">改组补编</span>}
                    </div>
                    <span class="mono-num army-queue-eta">
                      {pct}% · 剩 {ord.remainingDays}/{ord.totalDays}日
                    </span>
                    <button
                      type="button"
                      class="army-cancel-btn"
                      onClick={() => actions.cancelTraining(ord.id)}
                      title="取消训练并退还人力与装备"
                    >
                      ×
                    </button>
                  </div>
                  {isDivOrder && ord.divisionSlots && (
                    <div class="army-div-slot-strip">
                      {ord.divisionSlots.map((st, idx) => (
                        <span key={`${ord.id}-${idx}`} class="army-div-slot-chip">
                          <ArmyTemplateIcon type={st} width={16} height={11} />
                          <span>{BRIGADE_TEMPLATES[st].shortZh}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  <div class="army-prog-track">
                    <div class="army-prog-fill" style={`width:${Math.max(4, pct)}%`} />
                  </div>
                  <div class="army-queue-meta mono-num">
                    <button
                      type="button"
                      class="army-deploy-link"
                      onClick={() => actions.focusProvince(ord.deployProvId, false)}
                      title="在地图上高亮此部署省"
                    >
                      部署：{ord.deployProvNameZh}
                    </button>
                    <span>人力 {fmtMp(ord.manpowerAllocated)}</span>
                    <span class={eqPct < 100 ? 'army-warn' : 'army-ok'}>
                      {eqPct < 100 ? `装备 ${eqPct}%（缺${shortLabel}）` : '满编 100%'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section class="army-card">
        <div class="army-card-head">
          <h3>按师范本征编 ({templates.length})</h3>
          <button
            type="button"
            class="oob-edit-btn"
            onClick={() => { armySubTabSig.value = 'editor'; }}
          >
            打开编制桌 →
          </button>
        </div>
        <div class="army-div-tmpl-list">
          {templates.map((dt) => {
            const est = estimateDivisionTemplate(dt.slots, { trainingTimeModPermille: modPerm });
            const canMp = availMp >= est.manpower;
            const slotStr = dt.slots.map((s) => BRIGADE_TEMPLATES[s].shortZh).join(' + ');
            return (
              <div class="army-div-tmpl-row" key={dt.id}>
                <div class="army-div-tmpl-info">
                  <div class="army-div-tmpl-title">
                    <span class={`toe-lib-tag${dt.builtin ? '' : ' is-custom-tag'}`}>{dt.builtin ? '标准' : '自拟'}</span>
                    <span>{dt.nameZh}</span>
                    <span class="mono-num army-div-tmpl-slots">{dt.slots.length}旅</span>
                  </div>
                  <div class="army-div-tmpl-sub mono-num">
                    {slotStr} · {fmtMp(est.manpower)}
                  </div>
                </div>
                <button
                  type="button"
                  class="staff-btn army-train-btn"
                  disabled={!canMp}
                  onClick={() => {
                    actions.queueDivisionTraining(dt.id, activeDeployId, defaultArmyId);
                    actions.focusProvince(activeDeployId, false);
                  }}
                  title={canMp ? `按「${dt.nameZh}」征编整师（耗时 ${est.trainDays} 日）` : `可用人力不足（需 ${fmtMp(est.manpower)}）`}
                >
                  +训师
                  <em class="mono-num">{est.trainDays}日</em>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section class="army-card">
        <div class="army-card-head">
          <h3>六类标准作战旅模板</h3>
          <span class="army-card-note mono-num">可用人力 {fmtMp(availMp)}</span>
        </div>
        <div class="army-tmpl-list">
          {BRIGADE_TYPE_ORDER.map((bt: BrigadeType) => {
            const t = BRIGADE_TEMPLATES[bt];
            const days = Math.ceil(calcTargetTrainDaysFixed(bt, modPerm) / 1000);
            const canMp = availMp >= t.manpower;
            const eqParts = t.equipment.map((req) => {
              const have = stockByType.get(req.type) ?? 0;
              return { ...req, have, ok: have >= req.amount };
            });
            const allEqOk = eqParts.every((e) => e.ok);
            return (
              <div class="army-tmpl-row" key={bt}>
                <div class="army-tmpl-head">
                  <div class="army-tmpl-id">
                    <ArmyTemplateIcon type={bt} />
                    <div>
                      <div class="army-tmpl-name">
                        {t.nameZh}
                        <span class={`army-role-pill ${t.role}`}>
                          {t.role === 'frontline' ? '前锋' : '支援'}
                        </span>
                      </div>
                      <div class="army-tmpl-stats mono-num">
                        Org {t.maxOrg} · 攻{t.attack}/防{t.defense}/突{t.breakthrough} · 甲{t.armor}/{t.piercing} · 速{t.speed.toFixed(1)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    class={`staff-btn army-train-btn${!allEqOk ? ' is-short' : ''}`}
                    disabled={!canMp}
                    onClick={() => actions.queueTraining(bt, activeDeployId, undefined, activeDivId)}
                    title={
                      !canMp
                        ? `可用人力不足（需 ${t.manpower.toLocaleString('en-US')}）`
                        : allEqOk
                          ? `征编 1 个${t.nameZh}（耗时 ${days} 日）`
                          : `装备不足：可按短缺比例降编开训（耗时 ${days} 日）`
                    }
                  >
                    +开训
                    <em class="mono-num">{days}日</em>
                  </button>
                </div>
                <div class="army-tmpl-cost mono-num">
                  <span class={canMp ? '' : 'army-warn'}>人力 {(t.manpower / 1000).toFixed(0)}k</span>
                  {eqParts.map((ep) => (
                    <span key={ep.type} class={ep.ok ? 'army-eq-ok' : 'army-warn'}>
                      {EQUIPMENT_SPECS[ep.type].shortZh} {ep.amount}
                      <small>({ep.have})</small>
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
