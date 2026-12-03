/**
 * Sandbox Batch S3: Original Staff TO&E Desk ("参谋编制桌") inside F6 Army Drawer.
 * 3-column layout (Brigade Cards | Unfolded Draft Sheet | Read-Only Staff Appraisal) +
 * bottom Template Library & Train/Reorganize bar. Supports drag-and-drop, click, and keyboard.
 */
import { useEffect, useState } from 'preact/hooks';
import { BRIGADE_TEMPLATES, BRIGADE_TYPE_ORDER, type BrigadeType } from '../../sim/data/brigadeTemplates';
import type { DivisionKind } from '../../sim/data/divisionKinds';
import {
  canAddBrigadeToSlots,
  canRemoveSlotAt,
  DIVISION_TEMPLATE_RULES,
  resolveDivisionKindForTemplate,
} from '../../sim/data/divisionTemplateRules';
import { getCapitalProvince, getOwnerProvinces } from '../../sim/data/provinces1936';
import type { ArmySystemSnapshot, DivisionSnap, DivisionTemplate } from '../../sim/systems/armyTypes';
import { estimateDivisionTemplate } from '../../sim/systems/divisionTemplateMath';
import { EQUIPMENT_SPECS, type EquipmentType, type ProductionLineSnap } from '../../sim/systems/industryTypes';
import { BRIGADE_SUPPLY_WEIGHT_PERMILLE } from '../../sim/systems/supplyTypes';
import {
  armySubTabSig,
  editorSelectedTemplateIdSig,
  editorTargetDivisionIdSig,
  selectedBrigadeIdsSig,
  simGovernanceSig,
  simIndustrySig,
  type AppActions,
} from '../store/simStore';
import { ArmyEditorAppraisal } from './ArmyEditorAppraisal';
import { ArmyEditorDraftSheet, type EditorDragPayload } from './ArmyEditorDraftSheet';
import { ArmyEditorLibraryBar } from './ArmyEditorLibraryBar';
import { ArmyTemplateIcon } from './ArmyTemplateIcon';

interface Props {
  tag: string;
  armySnap: ArmySystemSnapshot;
  actions: AppActions;
}

export function ArmyEditorTab({ tag, armySnap, actions }: Props) {
  const templates = armySnap.divisionTemplates ?? [];
  const ownProvs = getOwnerProvinces(tag);
  const ownArmies = armySnap.armies.filter((a) => a.owner === tag);
  const ownDivisions = armySnap.divisions.filter((d) => d.owner === tag);
  const capital = getCapitalProvince(tag);

  const requestedTmplId = editorSelectedTemplateIdSig.value;
  const initialTmpl =
    (requestedTmplId !== null ? templates.find((t) => t.id === requestedTmplId) : null) ??
    templates[0] ??
    null;

  const [activeId, setActiveId] = useState<number | null>(initialTmpl?.id ?? null);
  const [draftName, setDraftName] = useState<string>(initialTmpl?.nameZh ?? '新编步兵师');
  const [draftKind, setDraftKind] = useState<DivisionKind>(initialTmpl?.kind ?? 'INF_DIV');
  const [draftSlots, setDraftSlots] = useState<BrigadeType[]>(initialTmpl ? [...initialTmpl.slots] : ['INF', 'ART']);
  const [deployProvId, setDeployProvId] = useState<number>(capital?.id ?? ownProvs[0]?.id ?? 0);
  const [targetArmyId, setTargetArmyId] = useState<number | null>(ownArmies[0]?.id ?? null);
  const [draggingSlotIdx, setDraggingSlotIdx] = useState<number | null>(null);
  const [trashHover, setTrashHover] = useState(false);
  const [pendingCopyName, setPendingCopyName] = useState<string | null>(null);

  const loadTemplate = (t: DivisionTemplate) => {
    setActiveId(t.id);
    setDraftName(t.nameZh);
    setDraftKind(t.kind);
    setDraftSlots([...t.slots]);
    editorSelectedTemplateIdSig.value = t.id;
  };

  // Sync if user clicked a template externally, saved a new copy, or deleted the currently viewed template
  useEffect(() => {
    if (pendingCopyName) {
      const created = [...templates].reverse().find((t) => !t.builtin && t.nameZh === pendingCopyName);
      if (created) {
        setPendingCopyName(null);
        loadTemplate(created);
        return;
      }
    }
    if (requestedTmplId !== null && requestedTmplId !== activeId) {
      const hit = templates.find((t) => t.id === requestedTmplId);
      if (hit) {
        loadTemplate(hit);
        return;
      }
    }
    if (activeId === null || !templates.some((t) => t.id === activeId)) {
      if (templates[0]) loadTemplate(templates[0]);
    }
  }, [templates.length, requestedTmplId, pendingCopyName, tag]);

  const activeTemplate = templates.find((t) => t.id === activeId) ?? null;
  const isDirty = Boolean(
    !activeTemplate ||
      draftName.trim() !== activeTemplate.nameZh ||
      draftKind !== activeTemplate.kind ||
      draftSlots.length !== activeTemplate.slots.length ||
      draftSlots.some((s, i) => s !== activeTemplate.slots[i]),
  );

  // Resolve target division for reorganization (explicit from OOB tab, or currently selected single division)
  let targetDivision: DivisionSnap | null = null;
  if (editorTargetDivisionIdSig.value !== null) {
    targetDivision = ownDivisions.find((d) => d.id === editorTargetDivisionIdSig.value) ?? null;
  }
  if (!targetDivision && selectedBrigadeIdsSig.value.length > 0) {
    const selSet = new Set(selectedBrigadeIdsSig.value);
    const matching = ownDivisions.filter((d) => d.brigadeIds.some((bid) => selSet.has(bid)));
    if (matching.length === 1) targetDivision = matching[0]!;
  }

  const ind = simIndustrySig.value;
  const gov = simGovernanceSig.value;
  const availMp = gov && gov.tag === tag ? gov.manpower.available : 0;
  const stockByType = new Map<string, number>();
  const linesByType = new Map<EquipmentType, ProductionLineSnap>();
  if (ind && ind.tag === tag) {
    for (const l of ind.lines) {
      stockByType.set(l.type, Math.floor(l.stockpileFixed / 1000));
      linesByType.set(l.type, l);
    }
  }

  const estimate = estimateDivisionTemplate(draftSlots, {
    trainingTimeModPermille: armySnap.trainingTimeModPermille,
  });

  const addBrigadeAt = (bt: BrigadeType, insertIdx?: number) => {
    const check = canAddBrigadeToSlots(draftSlots, bt);
    if (!check.ok) return;
    const next = [...draftSlots];
    const at = insertIdx !== undefined ? Math.max(0, Math.min(insertIdx, next.length)) : next.length;
    next.splice(at, 0, bt);
    setDraftSlots(next);
    setDraftKind((prev) => resolveDivisionKindForTemplate(next, prev));
  };

  const moveSlot = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || fromIdx >= draftSlots.length || toIdx < 0 || toIdx >= draftSlots.length) return;
    const next = [...draftSlots];
    const [item] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, item!);
    setDraftSlots(next);
  };

  const removeSlot = (idx: number) => {
    const check = canRemoveSlotAt(draftSlots, idx);
    if (!check.ok) return;
    const next = draftSlots.filter((_, i) => i !== idx);
    setDraftSlots(next);
    setDraftKind((prev) => resolveDivisionKindForTemplate(next, prev));
  };

  const customCount = templates.filter((t) => !t.builtin).length;
  const inUseByQueue = Boolean(
    activeTemplate &&
      (armySnap.trainingQueue.some((o) => o.divisionTemplateId === activeTemplate.id) ||
        ownDivisions.some((d) => d.templateId === activeTemplate.id && (d.reorgPendingBrigades ?? 0) > 0)),
  );
  const canSaveCustom = Boolean(activeTemplate && !activeTemplate.builtin && estimate.valid && draftName.trim().length > 0 && isDirty);
  const canSaveAsCopy = estimate.valid && draftName.trim().length > 0 && customCount < DIVISION_TEMPLATE_RULES.MAX_CUSTOM_PER_NATION;
  const saveAsDisabledReason =
    customCount >= DIVISION_TEMPLATE_RULES.MAX_CUSTOM_PER_NATION
      ? `自定义范本已达上限（${DIVISION_TEMPLATE_RULES.MAX_CUSTOM_PER_NATION}）`
      : !estimate.valid
        ? estimate.validation.errors[0]?.reasonZh ?? '旅槽配置不合法'
        : null;
  const canDelete = Boolean(activeTemplate && !activeTemplate.builtin && !inUseByQueue);
  const deleteDisabledReason = !activeTemplate
    ? '未选中范本'
    : activeTemplate.builtin
      ? '内置标准范本不可删除'
      : inUseByQueue
        ? '该范本正在训练队列或改组师中使用，不可删除'
        : null;

  const activeDeployId = ownProvs.some((p) => p.id === deployProvId) ? deployProvId : (capital?.id ?? ownProvs[0]?.id ?? 0);

  return (
    <div class="toe-desk-wrap">
      <div class="toe-desk-grid">
        {/* Left Column: 6 Brigade Palette Cards (click / drag / keyboard + drag-out remove dropzone) */}
        <section
          class={`toe-palette${trashHover ? ' is-trash-over' : ''}`}
          aria-label="旅卡片库"
          onDragOver={(e) => {
            if (draggingSlotIdx !== null) {
              e.preventDefault();
              setTrashHover(true);
            }
          }}
          onDragLeave={() => setTrashHover(false)}
          onDrop={(e) => {
            setTrashHover(false);
            const raw = e.dataTransfer?.getData('application/x-meridian-slot');
            if (!raw) return;
            try {
              const data = JSON.parse(raw) as EditorDragPayload;
              if (data.source === 'slot' && typeof data.fromIndex === 'number') {
                removeSlot(data.fromIndex);
              }
            } catch {
              // ignore malformed payload
            }
            setDraggingSlotIdx(null);
          }}
        >
          <div class="toe-col-head">
            <span>旅卡片</span>
            <span class="toe-col-hint">{draggingSlotIdx !== null ? '拖至此处移除' : '点击/拖入'}</span>
          </div>
          <div class="toe-card-list">
            {BRIGADE_TYPE_ORDER.map((bt) => {
              const spec = BRIGADE_TEMPLATES[bt];
              const addCheck = canAddBrigadeToSlots(draftSlots, bt);
              const eqMain = spec.equipment
                .slice(0, 2)
                .map((r) => `${EQUIPMENT_SPECS[r.type].shortZh.slice(0, 2)}${r.amount}`)
                .join('·');
              return (
                <button
                  key={bt}
                  type="button"
                  draggable={addCheck.ok}
                  disabled={!addCheck.ok}
                  class={`toe-brig-card${!addCheck.ok ? ' is-disabled' : ''}`}
                  title={
                    addCheck.ok
                      ? `点击加入空槽或拖拽至草案纸：${spec.noteZh}（补给权重 ×${(BRIGADE_SUPPLY_WEIGHT_PERMILLE[bt] / 1000).toFixed(1)}）`
                      : (addCheck.reasonZh ?? '已达上限')
                  }
                  onClick={() => addBrigadeAt(bt)}
                  onDragStart={(e) => {
                    if (!addCheck.ok) return;
                    const payload: EditorDragPayload = { source: 'palette', type: bt };
                    e.dataTransfer?.setData('application/x-meridian-slot', JSON.stringify(payload));
                    e.dataTransfer?.setData('text/plain', JSON.stringify(payload));
                    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
                  }}
                >
                  <div class="toe-brig-card-top">
                    <ArmyTemplateIcon type={bt} width={22} height={15} />
                    <span class="toe-brig-card-name">{spec.shortZh}旅</span>
                    <span class={`toe-role-stamp ${spec.role}`}>{spec.role === 'frontline' ? '前线' : '支援'}</span>
                  </div>
                  <div class="toe-brig-card-meta mono-num">
                    <span>{(spec.manpower / 1000).toFixed(0)}k人</span>
                    <span>{eqMain}</span>
                  </div>
                  {!addCheck.ok && <div class="toe-brig-card-lock">{addCheck.reasonZh}</div>}
                </button>
              );
            })}
          </div>
        </section>

        {/* Center Column: Unfolded Parchment Draft Sheet */}
        <ArmyEditorDraftSheet
          tag={tag}
          linesByType={linesByType}
          activeTemplate={activeTemplate}
          draftName={draftName}
          draftKind={draftKind}
          draftSlots={draftSlots}
          isDirty={isDirty}
          canSaveCustom={canSaveCustom}
          canSaveAsCopy={canSaveAsCopy}
          saveAsDisabledReason={saveAsDisabledReason}
          canDelete={canDelete}
          deleteDisabledReason={deleteDisabledReason}
          draggingSlotIdx={draggingSlotIdx}
          onNameChange={setDraftName}
          onKindChange={setDraftKind}
          onInsertAt={(bt, idx) => addBrigadeAt(bt, idx)}
          onMoveSlot={moveSlot}
          onRemoveSlot={removeSlot}
          onStartSlotDrag={setDraggingSlotIdx}
          onSave={() => {
            if (!activeTemplate || activeTemplate.builtin) return;
            actions.saveDivisionTemplate({ id: activeTemplate.id, nameZh: draftName.trim(), kind: draftKind, slots: draftSlots });
          }}
          onSaveAsCopy={() => {
            const base = draftName.trim();
            const copyName = activeTemplate && base === activeTemplate.nameZh ? `${base}·改` : base;
            setDraftName(copyName);
            setPendingCopyName(copyName);
            actions.saveDivisionTemplate({ nameZh: copyName, kind: draftKind, slots: draftSlots });
          }}
          onDelete={() => {
            if (!activeTemplate || activeTemplate.builtin) return;
            actions.deleteDivisionTemplate(activeTemplate.id);
          }}
        />

        {/* Right Column: Read-Only Staff Appraisal */}
        <ArmyEditorAppraisal
          tag={tag}
          linesByType={linesByType}
          estimate={estimate}
          availableManpower={availMp}
          stockByType={stockByType}
          trainingTimeModPermille={armySnap.trainingTimeModPermille}
        />
      </div>

      <ArmyEditorLibraryBar
        tag={tag}
        armySnap={armySnap}
        templates={templates}
        activeTemplate={activeTemplate}
        isDirty={isDirty}
        estimateManpower={estimate.manpower}
        availableManpower={availMp}
        deployProvId={activeDeployId}
        targetArmyId={targetArmyId}
        targetDivision={targetDivision}
        ownArmies={ownArmies}
        onSelectTemplate={loadTemplate}
        onChangeDeployProv={setDeployProvId}
        onChangeTargetArmy={setTargetArmyId}
        onTrainTemplate={() => {
          if (!activeTemplate) return;
          actions.queueDivisionTraining(activeTemplate.id, activeDeployId, targetArmyId);
          actions.focusProvince(activeDeployId, false);
          armySubTabSig.value = 'training';
        }}
        onReorganizeTarget={() => {
          if (!activeTemplate || !targetDivision) return;
          actions.reorganizeDivision(targetDivision.id, activeTemplate.id);
          armySubTabSig.value = 'oob';
        }}
        actions={actions}
      />
    </div>
  );
}
