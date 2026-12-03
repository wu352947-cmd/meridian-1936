/**
 * Sandbox Batch S1: F6 Army Drawer "序列" (Order of Battle) Tab.
 * Tree view: Army Group -> Army (<= 8 divs) -> Division -> Brigades,
 * with fill/cap display, verified:false badge, division reassignment,
 * peacetime mobilization toggle, and Overseas Account card.
 */
import { useState } from 'preact/hooks';
import { BRIGADE_TEMPLATES } from '../../sim/data/brigadeTemplates';
import { getCommanderDef } from '../../sim/data/commanders1936';
import {
  CADRE_LABEL_ZH,
  DIVISION_KIND_ORDER,
  DIVISION_KIND_SPECS,
  MAX_ARMY_DIVISIONS,
} from '../../sim/data/divisionKinds';
import { getSimProvince } from '../../sim/data/provinces1936';
import type { ArmySnap, ArmySystemSnapshot, BrigadeSnap, DivisionSnap } from '../../sim/systems/armyTypes';
import { selectedBrigadeIdsSig, type AppActions } from '../store/simStore';
import { formatBrigadePrimaryGen, pickDivisionLeadBrigade } from './equipmentGenUiHelper';
import { OverseasAccountCard } from './OverseasAccountCard';

interface Props {
  tag: string;
  armySnap: ArmySystemSnapshot;
  actions: AppActions;
}

export function ArmyOobTab({ tag, armySnap, actions }: Props) {
  const [collapsedGroups, setCollapsedGroups] = useState<Record<number, boolean>>({});
  const [collapsedArmies, setCollapsedArmies] = useState<Record<number, boolean>>({});

  const ownGroups = armySnap.armyGroups.filter((g) => g.owner === tag);
  const ownArmies = armySnap.armies.filter((a) => a.owner === tag);
  const ownDivisions = armySnap.divisions.filter((d) => d.owner === tag);
  const ownBrigades = armySnap.brigades.filter((b) => b.owner === tag);

  const armyById = new Map<number, ArmySnap>(ownArmies.map((a) => [a.id, a]));
  const divById = new Map<number, DivisionSnap>(ownDivisions.map((d) => [d.id, d]));
  const brigById = new Map<number, BrigadeSnap>(ownBrigades.map((b) => [b.id, b]));
  const selSet = new Set(selectedBrigadeIdsSig.value);

  const kindCounts = DIVISION_KIND_ORDER
    .map((k) => ({ kind: k, count: ownDivisions.filter((d) => d.kind === k).length }))
    .filter((x) => x.count > 0);

  const renderDivisionRow = (d: DivisionSnap) => {
    const prov = d.provinceId !== null ? getSimProvince(d.provinceId) : null;
    const strPct = Math.round(d.avgStrengthPermille / 10);
    const capPct = Math.round(d.effectiveFillCapPermille / 10);
    const isSel = d.brigadeIds.length > 0 && d.brigadeIds.some((bid) => selSet.has(bid));
    const kindSpec = DIVISION_KIND_SPECS[d.kind];
    const brigs = d.brigadeIds.map((id) => brigById.get(id)).filter((x): x is BrigadeSnap => Boolean(x));
    const reorgPending = d.reorgPendingBrigades ?? 0;
    const reorgOrders = reorgPending > 0
      ? armySnap.trainingQueue.filter((o) => o.isReorg && o.divisionId === d.id)
      : [];
    const orgCapPct = Math.round((d.orgCapPermille ?? 1000) / 10);
    const leadBrig = pickDivisionLeadBrigade(brigs);
    const leadGen = leadBrig ? formatBrigadePrimaryGen(tag, leadBrig) : null;

    return (
      <div
        key={d.id}
        class={`oob-div-row${isSel ? ' is-selected' : ''}${reorgPending > 0 ? ' is-reorg' : ''}`}
        onClick={() => actions.selectDivision(d.id, false)}
      >
        <div class="oob-div-top">
          <span class={`oob-kind-pill kind-${d.kind.toLowerCase()}`}>{kindSpec.shortZh}</span>
          <span class="oob-div-name">{d.nameZh}</span>
          <span class={`oob-cadre-pill cadre-${d.cadre}`}>{CADRE_LABEL_ZH[d.cadre]}</span>
          {!d.verified && (
            <span class="oob-unverified-tag" title={`待史料复核 (${d.sourceId})`}>
              未核
            </span>
          )}
          <span class="oob-fill-val mono-num" title="当前满编率 / 有效上限">
            {strPct}/{capPct}%
          </span>
        </div>

        <div class="oob-div-tmpl-row">
          <span class={`oob-tmpl-pill${d.templateId !== null ? ' is-linked' : ''}`}>
            {d.templateNameZh ?? '历史编制'}
          </span>
          <span class="oob-slot-count mono-num">
            {d.brigadeIds.length}/{d.maxSlots}旅
          </span>
          <button
            type="button"
            class="oob-edit-btn"
            title="在参谋编制桌打开并带入本师"
            onClick={(e) => {
              e.stopPropagation();
              actions.openTemplateEditorForDivision(d.id);
            }}
          >
            编制桌
          </button>
        </div>

        {reorgPending > 0 && (
          <div class="oob-reorg-banner mono-num">
            <span>改组中 · 待补 {reorgPending} 旅</span>
            <span class="oob-orgcap-badge">组织上限 −25% ({orgCapPct}%)</span>
          </div>
        )}

        <div class="oob-div-meta">
          <span class="oob-div-loc">{prov?.nameZh ?? '待部署'}</span>
          <select
            class="oob-reassign-sel"
            value={d.armyId ?? ''}
            title="改隶至其他集团军（每集团军上限 8 师）"
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              const raw = (e.target as HTMLSelectElement).value;
              actions.reassignDivision(d.id, raw ? Number(raw) : null);
            }}
          >
            <option value="">直属师</option>
            {ownArmies.map((a) => {
              const full = a.id !== d.armyId && a.divisionIds.length >= MAX_ARMY_DIVISIONS;
              return (
                <option key={a.id} value={a.id} disabled={full}>
                  {a.nameZh} ({a.divisionIds.length}/{MAX_ARMY_DIVISIONS})
                </option>
              );
            })}
          </select>
        </div>

        {leadGen && (
          <div
            class={`oob-div-gen mono-num${leadGen.isUpgraded ? ' is-upgraded' : ''}`}
            title={
              leadGen.nextNameZh
                ? `${leadGen.eqTagZh}正由 ${leadGen.displayNameZh} 向 ${leadGen.nextNameZh} 换装中（世代均值 ${leadGen.genValueText}）`
                : `${leadGen.eqTagZh}主装备：${leadGen.displayNameZh}（${leadGen.year}）`
            }
          >
            <span class="oob-div-gen-txt">
              {leadGen.eqTagZh}：{leadGen.displayNameZh} · 世代 {leadGen.genValueText}
            </span>
            {leadGen.isRetrofitting && <span class="oob-retrofit-pill">换装中</span>}
          </div>
        )}

        <div class="oob-brig-strip">
          {brigs.map((b) => {
            const bg = formatBrigadePrimaryGen(tag, b);
            return (
              <button
                key={b.id}
                type="button"
                class={`oob-brig-chip${selSet.has(b.id) ? ' is-selected' : ''}`}
                title={`${bg.eqTagZh}：${bg.displayNameZh} · 世代 ${bg.genValueText}${bg.nextNameZh ? `（向 ${bg.nextNameZh} 换装中）` : ''} · 点击选整师 / Alt+单旅`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.altKey) actions.selectBrigades([b.id], b.armyId);
                  else actions.selectDivision(d.id, false);
                }}
              >
                {b.nameZh} <em class="mono-num">{Math.round(b.strengthPermille / 10)}%</em>
                {bg.isUpgraded && <i class="oob-chip-gen mono-num">G{bg.genValueText}</i>}
              </button>
            );
          })}
          {reorgOrders.map((ord) => (
            <span
              key={`reorg-${ord.id}`}
              class="oob-brig-chip is-reorg-pending mono-num"
              title={`改组缺槽正在训练队列中，剩余 ${ord.remainingDays} 日并入本师`}
            >
              +待补 {BRIGADE_TEMPLATES[ord.template].shortZh}旅 <em>剩{ord.remainingDays}日</em>
            </span>
          ))}
        </div>
      </div>
    );
  };

  const renderArmyNode = (a: ArmySnap) => {
    const isCollapsed = Boolean(collapsedArmies[a.id]);
    const cmd = getCommanderDef(a.commanderId);
    const divs = a.divisionIds.map((id) => divById.get(id)).filter((x): x is DivisionSnap => Boolean(x));
    return (
      <div class="oob-army-node" key={a.id}>
        <div
          class="oob-army-head"
          onClick={() => setCollapsedArmies((prev) => ({ ...prev, [a.id]: !prev[a.id] }))}
        >
          <span class="oob-caret">{isCollapsed ? '▸' : '▾'}</span>
          <span class="army-color-dot" style={`background:${a.color}`} />
          <span class="oob-army-name">{a.nameZh}</span>
          {cmd && <span class="oob-cmd-mini">{cmd.nameZh}</span>}
          <span class="oob-army-cap mono-num">
            {divs.length}/{MAX_ARMY_DIVISIONS}师
          </span>
        </div>
        {!isCollapsed && (
          <div class="oob-div-list">
            {divs.length === 0 ? (
              <div class="army-empty">无下辖师</div>
            ) : (
              divs.map(renderDivisionRow)
            )}
          </div>
        )}
      </div>
    );
  };

  const ungroupedArmies = ownArmies.filter((a) => a.armyGroupId === null);
  const unassignedDivs = ownDivisions.filter((d) => d.armyId === null);

  return (
    <div class="army-tab-body">
      <div class="oob-summary-bar">
        <div class="oob-summary-counts mono-num">
          {kindCounts.map((kc) => (
            <span key={kc.kind} class="oob-sum-pill">
              {kc.count} {DIVISION_KIND_SPECS[kc.kind].nameZh}
            </span>
          ))}
        </div>
        <div class="oob-summary-actions">
          <span class="oob-mob-status">
            {armySnap.generalMobilizationActive ? '总动员/战时：补员上限 100%' : '平时编制上限（现85/基60/领35%）'}
          </span>
          {!armySnap.generalMobilizationActive && (
            <button
              type="button"
              class="staff-btn army-mini-btn oob-mob-btn"
              onClick={() => actions.triggerGeneralMobilization(true)}
              title="发布总动员令：全军平时满编上限解除至 100%"
            >
              启动总动员
            </button>
          )}
        </div>
        {tag === 'GER' && armySnap.rhinelandDemilitarized && (
          <div class="oob-dmz-note">莱茵兰非军事区生效中：完成“莱茵兰重武装进驻”方略后方可进驻</div>
        )}
      </div>

      <OverseasAccountCard armySnap={armySnap} actions={actions} />

      <section class="army-card oob-tree-card" aria-label="陆军作战序列树">
        <div class="army-card-head">
          <h3>
            作战序列 ({ownDivisions.length} 师 / {ownBrigades.length} 旅)
          </h3>
          <span class="army-card-note">点击选整师 · Alt单旅</span>
        </div>

        <div class="oob-tree">
          {ownGroups.map((ag) => {
            const isCollapsed = Boolean(collapsedGroups[ag.id]);
            const childArmies = ag.armyIds
              .map((id) => armyById.get(id))
              .filter((x): x is ArmySnap => Boolean(x));
            const divTotal = childArmies.reduce((s, a) => s + a.divisionIds.length, 0);
            return (
              <div class="oob-group-node" key={ag.id}>
                <div
                  class="oob-group-head"
                  onClick={() => setCollapsedGroups((prev) => ({ ...prev, [ag.id]: !prev[ag.id] }))}
                >
                  <span class="oob-caret">{isCollapsed ? '▸' : '▾'}</span>
                  <span class="oob-group-name">{ag.nameZh}</span>
                  <span class="oob-group-meta mono-num">
                    {childArmies.length}军 · {divTotal}师
                  </span>
                </div>
                {!isCollapsed && <div class="oob-army-list">{childArmies.map(renderArmyNode)}</div>}
              </div>
            );
          })}

          {ungroupedArmies.map(renderArmyNode)}

          {unassignedDivs.length > 0 && (
            <div class="oob-group-node">
              <div class="oob-group-head">
                <span class="oob-group-name">统帅部直属师</span>
                <span class="oob-group-meta mono-num">{unassignedDivs.length}师</span>
              </div>
              <div class="oob-div-list">{unassignedDivs.map(renderDivisionRow)}</div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
