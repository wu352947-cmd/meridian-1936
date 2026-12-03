/**
 * Bottom shelf of the Staff TO&E Desk ("范本库与下达"):
 * Built-in + Custom template archive pills, deploy province & army selectors,
 * "按此范本训练" button, and "改组选中师" action with live diff preview & safety guards.
 */
import { BRIGADE_TEMPLATES } from '../../sim/data/brigadeTemplates';
import { MAX_ARMY_DIVISIONS } from '../../sim/data/divisionKinds';
import { DIVISION_TEMPLATE_RULES } from '../../sim/data/divisionTemplateRules';
import { getOwnerProvinces } from '../../sim/data/provinces1936';
import type { ArmySnap, ArmySystemSnapshot, DivisionSnap, DivisionTemplate } from '../../sim/systems/armyTypes';
import { computeDivisionReorgDiff, validateDivisionReorgState } from '../../sim/systems/divisionReorgHelper';
import { selectedProvSig } from '../mapStore';
import type { AppActions } from '../store/simStore';

interface Props {
  tag: string;
  armySnap: ArmySystemSnapshot;
  templates: DivisionTemplate[];
  activeTemplate: DivisionTemplate | null;
  isDirty: boolean;
  estimateManpower: number;
  availableManpower: number;
  deployProvId: number;
  targetArmyId: number | null;
  targetDivision: DivisionSnap | null;
  ownArmies: ArmySnap[];
  onSelectTemplate: (tmpl: DivisionTemplate) => void;
  onChangeDeployProv: (provId: number) => void;
  onChangeTargetArmy: (armyId: number | null) => void;
  onTrainTemplate: () => void;
  onReorganizeTarget: () => void;
  actions: AppActions;
}

export function ArmyEditorLibraryBar(p: Props) {
  const ownProvs = getOwnerProvinces(p.tag);
  const selectedProv = selectedProvSig.value;
  const customCount = p.templates.filter((t) => !t.builtin).length;

  const canTrain =
    Boolean(p.activeTemplate) &&
    !p.isDirty &&
    p.availableManpower >= p.estimateManpower &&
    p.deployProvId > 0;
  const trainReason = !p.activeTemplate
    ? '请先选择或保存范本'
    : p.isDirty
      ? '请先保存当前草案再按范本训练'
      : p.availableManpower < p.estimateManpower
        ? `可用人力不足（需 ${(p.estimateManpower / 10_000).toFixed(1)}万）`
        : `按「${p.activeTemplate.nameZh}」征编整师`;

  // Evaluate reorganization eligibility & live diff for the target division
  let reorgOk = false;
  let reorgHint = '在地图或序列页选中一个本国师即可改组';
  let reorgDiffBadge = '';

  if (p.targetDivision && p.activeTemplate) {
    if (p.isDirty) {
      reorgHint = '请先保存当前草案再改组';
    } else {
      const brigById = new Map(p.armySnap.brigades.map((b) => [b.id, b]));
      const curBrigs = p.targetDivision.brigadeIds
        .map((id) => brigById.get(id))
        .filter((b): b is NonNullable<typeof b> => Boolean(b));
      const stateCheck = validateDivisionReorgState(curBrigs, p.targetDivision.reorgPendingBrigades ?? 0);
      if (!stateCheck.ok) {
        reorgHint = stateCheck.reasonZh ?? '当前不可改组';
      } else {
        const diff = computeDivisionReorgDiff(curBrigs, p.activeTemplate.slots);
        if (
          diff.disbandIds.length === 0 &&
          diff.missingTypes.length === 0 &&
          p.targetDivision.templateId === p.activeTemplate.id
        ) {
          reorgHint = '该师已符合当前范本编制';
        } else if (p.availableManpower + diff.refundManpower < diff.missingManpower) {
          reorgHint = '可用人力不足，无法补齐改组缺编旅';
        } else {
          reorgOk = true;
          const parts: string[] = [];
          if (diff.disbandIds.length > 0) parts.push(`解散${diff.disbandIds.length}旅(退50%)`);
          if (diff.missingTypes.length > 0) parts.push(`补训${diff.missingTypes.length}旅`);
          reorgDiffBadge = parts.length > 0 ? parts.join(' · ') : '直接套用编制';
          reorgHint = `将《${p.targetDivision.nameZh}》改组为「${p.activeTemplate.nameZh}」：${reorgDiffBadge}`;
        }
      }
    }
  }

  return (
    <section class="toe-library" aria-label="范本库与下达指令">
      <div class="toe-lib-head">
        <span>范本库（内置 5 · 自拟 {customCount}/{DIVISION_TEMPLATE_RULES.MAX_CUSTOM_PER_NATION}）</span>
        {p.targetDivision && (
          <span class="toe-target-div-pill">
            改组目标：{p.targetDivision.nameZh} ({p.targetDivision.templateNameZh ?? '历史编制'})
          </span>
        )}
      </div>

      <div class="toe-lib-chips" role="listbox" aria-label="师编制范本列表">
        {p.templates.map((t) => {
          const active = p.activeTemplate?.id === t.id;
          const slotShort = t.slots.map((s) => BRIGADE_TEMPLATES[s].shortZh.slice(0, 1)).join('·');
          return (
            <button
              key={t.id}
              type="button"
              role="option"
              aria-selected={active}
              class={`toe-lib-chip${active ? ' is-active' : ''}${t.builtin ? ' is-builtin' : ' is-custom'}`}
              onClick={() => p.onSelectTemplate(t)}
            >
              <span class="toe-lib-tag">{t.builtin ? '标准' : '自拟'}</span>
              <span class="toe-lib-name">{t.nameZh}</span>
              <span class="toe-lib-slots mono-num">{slotShort}</span>
            </button>
          );
        })}
      </div>

      <div class="toe-order-bar">
        <select
          class="army-select toe-order-sel"
          aria-label="新编师部署省"
          value={p.deployProvId}
          onChange={(e) => {
            const pid = Number((e.target as HTMLSelectElement).value);
            p.onChangeDeployProv(pid);
            p.actions.focusProvince(pid, false);
          }}
        >
          {ownProvs.slice(0, 28).map((pr) => (
            <option key={pr.id} value={pr.id}>
              部署：{pr.isCapital ? `★ ${pr.nameZh}` : pr.nameZh}
            </option>
          ))}
        </select>

        {selectedProv && !selectedProv.isSea && selectedProv.owner === p.tag && (
          <button
            type="button"
            class="staff-btn army-mini-btn"
            onClick={() => p.onChangeDeployProv(selectedProv.id)}
            title={`设为当前选中省：${selectedProv.nameZh}`}
          >
            用选中省
          </button>
        )}

        <select
          class="army-select toe-order-sel"
          aria-label="新编师归属集团军"
          value={p.targetArmyId ?? ''}
          onChange={(e) => {
            const raw = (e.target as HTMLSelectElement).value;
            p.onChangeTargetArmy(raw ? Number(raw) : null);
          }}
        >
          <option value="">直属师</option>
          {p.ownArmies.map((a) => (
            <option key={a.id} value={a.id} disabled={a.divisionIds.length >= MAX_ARMY_DIVISIONS}>
              {a.nameZh} ({a.divisionIds.length}/{MAX_ARMY_DIVISIONS})
            </option>
          ))}
        </select>

        <button
          type="button"
          class="staff-btn toe-train-seal-btn"
          disabled={!canTrain}
          onClick={p.onTrainTemplate}
          title={trainReason}
        >
          按此范本训练
        </button>

        <button
          type="button"
          class="staff-btn toe-reorg-btn"
          disabled={!reorgOk}
          onClick={p.onReorganizeTarget}
          title={reorgHint}
        >
          改组选中师{reorgDiffBadge ? ` (${reorgDiffBadge})` : ''}
        </button>
      </div>
    </section>
  );
}
