/**
 * Compact bottom-left stack selection & control-group bar (Combat Batch A).
 * Allows per-brigade toggling inside a province stack, Split (S), Merge, Return-to-Front, and Ctrl+1..9 groups.
 */
import { BRIGADE_TEMPLATES } from '../../sim/data/brigadeTemplates';
import { getSimProvince } from '../../sim/data/provinces1936';
import { getSharedDivisionId } from '../selectionGroupHelper';
import {
  breakoutTargetingSig,
  controlGroupsSig,
  selectedBrigadeIdsSig,
  simArmySig,
  simPlayerTagSig,
  type AppActions,
} from '../store/simStore';

interface Props {
  actions: AppActions;
}

export function StackSelectionBar({ actions }: Props) {
  const armySnap = simArmySig.value;
  const selIds = selectedBrigadeIdsSig.value;
  const playerTag = simPlayerTagSig.value;
  const groups = controlGroupsSig.value;
  if (!armySnap) return null;

  const boundSlots = Object.keys(groups)
    .map(Number)
    .filter((s) => (groups[s]?.length ?? 0) > 0)
    .sort((a, b) => a - b);

  if (selIds.length === 0 && boundSlots.length === 0) return null;

  const selSet = new Set(selIds);
  const ownBrigades = armySnap.brigades.filter((b) => b.owner === playerTag);
  const selectedBrigs = ownBrigades.filter((b) => selSet.has(b.id));
  const provIds = Array.from(new Set(selectedBrigs.map((b) => b.provinceId)));
  const singleProvId = provIds.length === 1 ? provIds[0]! : null;
  const sharedDivId = getSharedDivisionId(selIds, ownBrigades, playerTag);
  const sharedDiv = sharedDivId !== null ? armySnap.divisions.find((d) => d.id === sharedDivId) : null;
  const provBrigades =
    sharedDiv
      ? ownBrigades.filter((b) => b.divisionId === sharedDiv.id).sort((a, b) => a.id - b.id)
      : singleProvId !== null
        ? ownBrigades.filter((b) => b.provinceId === singleProvId).sort((a, b) => a.id - b.id)
        : selectedBrigs.sort((a, b) => a.id - b.id);

  const armyColorById = new Map(armySnap.armies.map((a) => [a.id, a.color]));
  const distinctStacksInProv = new Set(provBrigades.map((b) => b.armyId ?? -1)).size;
  const distinctSelectedStacks = new Set(selectedBrigs.map((b) => b.armyId ?? -1)).size;
  const canMerge = distinctSelectedStacks >= 2 || (singleProvId !== null && distinctStacksInProv >= 2);
  const lockedIds = selectedBrigs.filter((b) => b.manualOverride).map((b) => b.id);
  const encircledSelected = selectedBrigs.filter((b) => b.encircled);
  const breakoutActive = breakoutTargetingSig.value && encircledSelected.length > 0;
  const provLabel = singleProvId !== null ? (getSimProvince(singleProvId)?.nameZh ?? `#${singleProvId}`) : '多省编队';
  const titleText = sharedDiv
    ? `${sharedDiv.nameZh} · ${provLabel} · ${selectedBrigs.length}/${sharedDiv.brigadeIds.length}旅`
    : singleProvId !== null
      ? `${provLabel} · 已选 ${selectedBrigs.length}/${provBrigades.length} 旅`
      : `多省编队 · 已选 ${selectedBrigs.length} 旅`;

  const toggleOne = (id: number) => {
    const next = selSet.has(id) ? selIds.filter((x) => x !== id) : [...selIds, id];
    const first = ownBrigades.find((b) => next.includes(b.id));
    actions.selectBrigades(next, first?.armyId ?? null);
  };

  return (
    <div class="stack-sel-dock" role="region" aria-label="部队选中与编组">
      {boundSlots.length > 0 && (
        <div class="ctrl-group-strip" aria-label="部队编组快捷键">
          {boundSlots.map((slot) => {
            const cnt = groups[slot]?.length ?? 0;
            return (
              <button
                key={slot}
                type="button"
                class="ctrl-group-chip mono-num"
                onClick={() => actions.recallControlGroup(slot, false)}
                onDblClick={() => actions.recallControlGroup(slot, true)}
                title={`编组 ${slot}（${cnt}旅）· 单击选中 / 双击跳镜头 / Ctrl+${slot} 覆盖`}
              >
                <span class="cg-num">{slot}</span>
                <span>{cnt}旅</span>
              </button>
            );
          })}
        </div>
      )}

      {selectedBrigs.length > 0 && (
        <div class="stack-sel-card">
          <div class="stack-sel-head">
            <span class="stack-sel-title">{titleText}</span>
            <div class="stack-sel-actions">
              <button
                type="button"
                class="staff-btn stack-act-btn"
                disabled={selectedBrigs.length < 2}
                onClick={() => actions.splitSelectedBrigades()}
                title="按旅数对半拆分为两组 (快捷键 S)"
              >
                拆分(S)
              </button>
              <button
                type="button"
                class="staff-btn stack-act-btn"
                disabled={!canMerge}
                onClick={() => {
                  const idsToMerge =
                    distinctSelectedStacks >= 2 ? selectedBrigs.map((b) => b.id) : provBrigades.map((b) => b.id);
                  actions.mergeSelectedBrigades(idsToMerge);
                }}
                title="将同省或已选分队并入同一集团军"
              >
                合并
              </button>
              {encircledSelected.length > 0 && (
                <button
                  type="button"
                  class={`staff-btn stack-act-btn is-breakout${breakoutActive ? ' is-active' : ''}`}
                  onClick={() => actions.toggleBreakoutTargeting(!breakoutActive)}
                  title="选择相邻敌控省发起突围（攻击 +25%，失败额外损失 15%）"
                >
                  {breakoutActive ? '选突围方向…' : '突围'}
                </button>
              )}
              {lockedIds.length > 0 && (
                <button
                  type="button"
                  class="staff-btn stack-act-btn is-gold"
                  onClick={() => {
                    if (sharedDiv && selectedBrigs.length === sharedDiv.brigadeIds.length) {
                      actions.unlockDivisionManualOverride(sharedDiv.id);
                    } else {
                      actions.returnBrigadesToFrontline(lockedIds);
                    }
                  }}
                  title="清除亲率手操锁，全师/分队回归集团军托管（Alt+点击地图可选单旅）"
                >
                  归队
                </button>
              )}
              <button
                type="button"
                class="staff-btn stack-act-btn"
                onClick={() => actions.selectBrigades([], null)}
                title="取消选择"
              >
                ×
              </button>
            </div>
          </div>

          <div class="stack-brig-list">
            {provBrigades.map((b) => {
              const checked = selSet.has(b.id);
              const tmpl = BRIGADE_TEMPLATES[b.template];
              const aCol = b.armyId !== null ? (armyColorById.get(b.armyId) ?? '#8A7148') : '#C8A35A';
              return (
                <label key={b.id} class={`stack-brig-item${checked ? ' is-checked' : ''}`}>
                  <input type="checkbox" checked={checked} onChange={() => toggleOne(b.id)} />
                  <span class="stack-army-dot" style={`background:${aCol}`} />
                  <span class="stack-tmpl-tag">{b.displayLabelZh ?? tmpl.shortZh}</span>
                  <span class="stack-brig-name">{b.nameZh}</span>
                  {b.encircled && (
                    <span class="stack-enc-tag" title={`已被包围 ${b.encircledDays} 天`}>
                      被围{b.encircledDays}天
                    </span>
                  )}
                  {b.manualOverride && <span class="stack-lock-tag">亲率</span>}
                  <span class="stack-org-mini mono-num">组{Math.round(b.orgPermille / 10)}%</span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
