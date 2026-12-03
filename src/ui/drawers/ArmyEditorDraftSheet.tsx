/**
 * Center column of the original Staff TO&E Desk ("参谋编制桌"):
 * Unfolded parchment drafting paper with ink ruling, vermilion staff seal,
 * vertical brigade slots 1..4 supporting drag-and-drop, click, and keyboard reorder/remove.
 */
import { useState } from 'preact/hooks';
import { BRIGADE_TEMPLATES, type BrigadeType } from '../../sim/data/brigadeTemplates';
import { DIVISION_KIND_SPECS, type DivisionKind } from '../../sim/data/divisionKinds';
import { canRemoveSlotAt, DIVISION_TEMPLATE_RULES } from '../../sim/data/divisionTemplateRules';
import { BRIGADE_PRIMARY_EQUIPMENT } from '../../sim/data/equipmentGenerations';
import type { DivisionTemplate } from '../../sim/systems/armyTypes';
import type { EquipmentType, ProductionLineSnap } from '../../sim/systems/industryTypes';
import { BRIGADE_SUPPLY_WEIGHT_PERMILLE } from '../../sim/systems/supplyTypes';
import { ArmyTemplateIcon } from './ArmyTemplateIcon';
import { getLineGenStockSummary } from './equipmentGenUiHelper';

const EDITABLE_KINDS: readonly DivisionKind[] = ['INF_DIV', 'PZ_DIV', 'MOT_DIV', 'MTN_DIV', 'CAV_DIV'];
const SLOT_NUM_ZH = ['壹', '贰', '叁', '肆'] as const;

export interface EditorDragPayload {
  source: 'palette' | 'slot';
  type: BrigadeType;
  fromIndex?: number;
}

interface Props {
  tag: string;
  linesByType: ReadonlyMap<EquipmentType, ProductionLineSnap>;
  activeTemplate: DivisionTemplate | null;
  draftName: string;
  draftKind: DivisionKind;
  draftSlots: BrigadeType[];
  isDirty: boolean;
  canSaveCustom: boolean;
  canSaveAsCopy: boolean;
  saveAsDisabledReason: string | null;
  canDelete: boolean;
  deleteDisabledReason: string | null;
  draggingSlotIdx: number | null;
  onNameChange: (name: string) => void;
  onKindChange: (kind: DivisionKind) => void;
  onInsertAt: (type: BrigadeType, index: number) => void;
  onMoveSlot: (fromIdx: number, toIdx: number) => void;
  onRemoveSlot: (idx: number) => void;
  onStartSlotDrag: (idx: number | null) => void;
  onSave: () => void;
  onSaveAsCopy: () => void;
  onDelete: () => void;
}

export function ArmyEditorDraftSheet(p: Props) {
  const [dropSlotIdx, setDropSlotIdx] = useState<number | null>(null);
  const isBuiltin = Boolean(p.activeTemplate?.builtin);

  const parsePayload = (e: DragEvent): EditorDragPayload | null => {
    const raw = e.dataTransfer?.getData('application/x-meridian-slot') || e.dataTransfer?.getData('text/plain');
    if (!raw) return null;
    try {
      return JSON.parse(raw) as EditorDragPayload;
    } catch {
      return null;
    }
  };

  const handleDropOnSlot = (e: DragEvent, targetIdx: number) => {
    e.preventDefault();
    setDropSlotIdx(null);
    const data = parsePayload(e);
    if (!data) return;
    if (data.source === 'palette') {
      p.onInsertAt(data.type, targetIdx);
    } else if (data.source === 'slot' && typeof data.fromIndex === 'number') {
      p.onMoveSlot(data.fromIndex, Math.min(targetIdx, p.draftSlots.length - 1));
    }
    p.onStartSlotDrag(null);
  };

  return (
    <section class="toe-sheet" aria-label="编制草案纸">
      <div class="toe-sheet-seal" aria-hidden="true">
        <span>{isBuiltin ? '标准制式' : '参谋草案'}</span>
      </div>

      <div class="toe-sheet-header">
        <div class="toe-sheet-kicker mono-num">
          {isBuiltin ? '陆军总参 · 标准编制表' : '陆军总参 · 自拟编制草案'}
          {p.isDirty && <em class="toe-dirty-dot"> · 未存</em>}
        </div>
        <div class="toe-name-row">
          <input
            type="text"
            class="toe-name-input"
            aria-label="范本名称"
            maxLength={DIVISION_TEMPLATE_RULES.MAX_NAME_LEN}
            value={p.draftName}
            placeholder="输入编制名称…"
            onInput={(e) => p.onNameChange((e.target as HTMLInputElement).value)}
          />
          <select
            class="toe-kind-sel"
            aria-label="师类别"
            value={p.draftKind}
            onChange={(e) => p.onKindChange((e.target as HTMLSelectElement).value as DivisionKind)}
          >
            {EDITABLE_KINDS.map((k) => (
              <option key={k} value={k}>
                {DIVISION_KIND_SPECS[k].nameZh}
              </option>
            ))}
          </select>
        </div>

        <div class="toe-sheet-actions">
          {!isBuiltin && p.activeTemplate && (
            <button
              type="button"
              class="toe-ink-btn is-primary"
              disabled={!p.canSaveCustom}
              onClick={p.onSave}
              title={p.canSaveCustom ? '保存对当前自拟范本的修改' : '请确保名称有效且满足旅槽约束'}
            >
              保存
            </button>
          )}
          <button
            type="button"
            class="toe-ink-btn"
            disabled={!p.canSaveAsCopy}
            onClick={p.onSaveAsCopy}
            title={p.saveAsDisabledReason ?? '将当前草案另存为新自拟范本'}
          >
            {isBuiltin ? '另存副本' : '另存为'}
          </button>
          <button
            type="button"
            class="toe-ink-btn is-danger"
            disabled={!p.canDelete}
            onClick={p.onDelete}
            title={p.deleteDisabledReason ?? '删除当前自拟范本'}
          >
            删除
          </button>
        </div>
      </div>

      <div class="toe-slots-list" role="list" aria-label="师旅槽位（1至4槽）">
        {[0, 1, 2, 3].map((idx) => {
          const bt = p.draftSlots[idx] ?? null;
          const isOver = dropSlotIdx === idx;
          if (!bt) {
            return (
              <div
                key={idx}
                role="listitem"
                class={`toe-slot-empty${isOver ? ' is-drag-over' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropSlotIdx(idx);
                }}
                onDragLeave={() => setDropSlotIdx((cur) => (cur === idx ? null : cur))}
                onDrop={(e) => handleDropOnSlot(e, idx)}
              >
                <span class="toe-slot-idx">{SLOT_NUM_ZH[idx]}</span>
                <span class="toe-slot-placeholder">空旅槽 · 拖入或点击左侧旅卡</span>
              </div>
            );
          }

          const spec = BRIGADE_TEMPLATES[bt];
          const remCheck = canRemoveSlotAt(p.draftSlots, idx);
          const isCav = p.draftKind === 'CAV_DIV' && bt === 'INF';
          const primaryEq = BRIGADE_PRIMARY_EQUIPMENT[bt];
          const genSummary = getLineGenStockSummary(p.tag, primaryEq, p.linesByType.get(primaryEq));
          const weightText = (BRIGADE_SUPPLY_WEIGHT_PERMILLE[bt] / 1000).toFixed(1);
          return (
            <div
              key={`${idx}-${bt}`}
              role="listitem"
              tabIndex={0}
              draggable
              class={`toe-slot-filled${isOver ? ' is-drag-over' : ''}${p.draggingSlotIdx === idx ? ' is-dragging' : ''}`}
              onDragStart={(e) => {
                const payload: EditorDragPayload = { source: 'slot', type: bt, fromIndex: idx };
                e.dataTransfer?.setData('application/x-meridian-slot', JSON.stringify(payload));
                e.dataTransfer?.setData('text/plain', JSON.stringify(payload));
                if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                p.onStartSlotDrag(idx);
              }}
              onDragEnd={() => {
                setDropSlotIdx(null);
                p.onStartSlotDrag(null);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDropSlotIdx(idx);
              }}
              onDragLeave={() => setDropSlotIdx((cur) => (cur === idx ? null : cur))}
              onDrop={(e) => handleDropOnSlot(e, idx)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp' && idx > 0) {
                  e.preventDefault();
                  p.onMoveSlot(idx, idx - 1);
                } else if (e.key === 'ArrowDown' && idx < p.draftSlots.length - 1) {
                  e.preventDefault();
                  p.onMoveSlot(idx, idx + 1);
                } else if ((e.key === 'Delete' || e.key === 'Backspace') && remCheck.ok) {
                  e.preventDefault();
                  p.onRemoveSlot(idx);
                }
              }}
            >
              <span class="toe-slot-idx">{SLOT_NUM_ZH[idx]}</span>
              <ArmyTemplateIcon type={bt} width={24} height={16} />
              <div class="toe-slot-body">
                <div class="toe-slot-title">
                  <span>{isCav ? '骑兵旅（步兵制式）' : spec.nameZh}</span>
                  <span class={`toe-role-stamp ${spec.role}`}>{spec.role === 'frontline' ? '前线' : '支援'}</span>
                </div>
                <div class="toe-slot-sub mono-num">
                  人力 {(spec.manpower / 1000).toFixed(0)}k · 攻{spec.attack}/防{spec.defense} · 速{spec.speed.toFixed(1)} · 补×{weightText}
                </div>
                <div class="toe-slot-eq" title={`配发主装备世代：${genSummary.issueDisplay.nameZh} (${genSummary.issueDisplay.year})`}>
                  主装备：{genSummary.issueDisplay.nameZh} <em class="mono-num">({genSummary.issueDisplay.year})</em>
                </div>
              </div>
              <div class="toe-slot-ctrls">
                <button
                  type="button"
                  class="toe-slot-btn"
                  disabled={idx === 0}
                  onClick={() => p.onMoveSlot(idx, idx - 1)}
                  title="上移槽位"
                  aria-label={`上移槽位 ${idx + 1}`}
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="toe-slot-btn"
                  disabled={idx >= p.draftSlots.length - 1}
                  onClick={() => p.onMoveSlot(idx, idx + 1)}
                  title="下移槽位"
                  aria-label={`下移槽位 ${idx + 1}`}
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="toe-slot-btn is-del"
                  disabled={!remCheck.ok}
                  onClick={() => p.onRemoveSlot(idx)}
                  title={remCheck.reasonZh ?? '移除此旅槽'}
                  aria-label={`移除槽位 ${idx + 1}`}
                >
                  ×
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div class="toe-sheet-foot">
        拖拽旅卡入槽 / 槽间排序 / 拖出移除 · 键盘方向键与 Delete 可达
      </div>
    </section>
  );
}
