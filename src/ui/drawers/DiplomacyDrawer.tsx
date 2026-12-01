import { useState } from 'preact/hooks';
import { getFlagDataUri } from '../../assets/flags/neutralFlags';
import { getCountryInfo } from '../../data/countries1936';
import { REGIME_META } from '../../sim/data/nations1936';
import type { ActionStatusSnap, LendLeaseEqType } from '../../sim/systems/diplomacyTypes';
import {
  hoverDiploActionSig,
  selectedDiploTargetSig,
  simCrisisSig,
  simDiplomacySig,
  simPlayerTagSig,
  type AppActions,
} from '../store/simStore';
import { DiplomacyScoreCard } from './DiplomacyScoreCard';

interface Props {
  actions: AppActions;
}

const LL_EQ_OPTIONS: ReadonlyArray<{ id: LendLeaseEqType; label: string }> = [
  { id: 'INF_EQ', label: '步枪 500/月' },
  { id: 'MOT_EQ', label: '卡车 60/月' },
  { id: 'ARM_EQ', label: '坦克 25/月' },
];

export function DiplomacyDrawer({ actions }: Props) {
  const diplo = simDiplomacySig.value;
  const playerTag = simPlayerTagSig.value;
  const crisisPct = Math.round(simCrisisSig.value / 10);
  const [hoveredKind, setHoveredKind] = useState<string | null>(null);
  const [llEq, setLlEq] = useState<LendLeaseEqType>('INF_EQ');

  if (!diplo) {
    return <div class="diplo-drawer-body">外交矩阵正在同步中…</div>;
  }

  const existingRels = diplo.relations
    .filter((r) => r.exists)
    .sort((a, b) => Number(b.atWar) - Number(a.atWar) || Number(b.isMajor) - Number(a.isMajor) || a.tag.localeCompare(b.tag));

  const pickedTag =
    selectedDiploTargetSig.value && existingRels.some((r) => r.tag === selectedDiploTargetSig.value)
      ? selectedDiploTargetSig.value
      : (existingRels.find((r) => r.tag === 'POL')?.tag ?? existingRels[0]?.tag ?? null);

  const rel = existingRels.find((r) => r.tag === pickedTag) ?? null;
  const targetInfo = rel ? getCountryInfo(rel.tag) : null;
  const activeHoverKind = hoveredKind ?? hoverDiploActionSig.value;
  const inspectedAction: ActionStatusSnap | null =
    rel
      ? (rel.actions.find((a) => a.kind === activeHoverKind) ??
        rel.actions.find((a) => a.scoreBreakdown !== null) ??
        rel.actions[0] ??
        null)
      : null;

  const crisisAccent = crisisPct >= 75 ? '#C83B32' : crisisPct >= 50 ? '#D66B2C' : crisisPct >= 25 ? '#D49A42' : '#5E9664';

  return (
    <div class="diplo-drawer-body">
      {/* 1. European Crisis Index & Constitutional Thresholds */}
      <div class="diplo-crisis-box">
        <div class="diplo-crisis-head">
          <span>欧洲危机度（全局阀门）</span>
          <strong class="mono-num" style={`color:${crisisAccent}`}>{crisisPct}%</strong>
        </div>
        <div class="diplo-crisis-track">
          <div class="diplo-crisis-fill" style={`width:${Math.min(100, crisisPct)}%;background:${crisisAccent}`} />
        </div>
        <div class="diplo-crisis-ticks">
          <span class={crisisPct >= 25 ? 'is-unlocked' : ''}>25% 整军/担保</span>
          <span class={crisisPct >= 50 ? 'is-unlocked' : ''}>50% 全面担保</span>
          <span class={crisisPct >= 75 ? 'is-unlocked' : ''}>75% 主动入盟</span>
        </div>
      </div>

      {/* Pending Player Guarantee Call-to-Arms */}
      {diplo.pendingGuaranteeCalls.map((call) => (
        <div class="diplo-guarantee-alert" key={call.id}>
          <div style="font-weight:700;font-size:12.5px;margin-bottom:4px;">
            ⚡ 独立担保参战电报：{getCountryInfo(call.victimTag).nameZh} 遭 {getCountryInfo(call.aggressorTag).nameZh} 进攻
          </div>
          <div style="font-size:11px;color:#4B4138;margin-bottom:6px;">
            履行承诺将立即对侵略方宣战并获动员度 +10%；背弃承诺将撤销担保并扣凝聚度 -20%。
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="staff-btn active" onClick={() => actions.respondGuaranteeCall(call.id, true)}>
              履行担保宣战 (+10% 动员)
            </button>
            <button type="button" class="staff-btn" onClick={() => actions.respondGuaranteeCall(call.id, false)}>
              背弃担保 (-20% 凝聚)
            </button>
          </div>
        </div>
      ))}

      {/* 2. Target Country Quick Selector */}
      <div class="diplo-picker-strip" aria-label="外交对象国名录">
        {existingRels.slice(0, 18).map((r) => {
          const ci = getCountryInfo(r.tag);
          return (
            <button
              key={r.tag}
              type="button"
              class={`diplo-chip${r.tag === pickedTag ? ' active' : ''}${r.atWar ? ' is-war' : ''}`}
              onClick={() => actions.selectDiploTarget(r.tag)}
            >
              <img src={getFlagDataUri(r.tag)} alt="" width={16} height={11} />
              <span>{ci.shortZh}</span>
            </button>
          );
        })}
      </div>

      {/* 3. Selected Foreign Country Dossier */}
      {rel && targetInfo && (
        <>
          <div class="diplo-target-card">
            <div class="diplo-target-head">
              <img src={getFlagDataUri(rel.tag)} alt={targetInfo.nameZh} width={42} height={28} style="border:1px solid #332B23;" />
              <div style="flex:1;min-width:0;">
                <div class="diplo-target-name">{targetInfo.nameZh}</div>
                <div class="diplo-target-sub">
                  {REGIME_META[rel.regime].shortZh} · {rel.factionNameZh ?? '独立中立国'}
                  {rel.isMajor ? ' · 主要大国' : ''}
                </div>
              </div>
              <button
                type="button"
                class="staff-btn"
                style="padding:2px 7px;font-size:10.5px;"
                onClick={() => actions.focusCountry(rel.tag, true)}
                title="定位至该国首都"
              >
                定位
              </button>
            </div>
            <div class="diplo-opinion-row">
              <span>双边关系 ({getCountryInfo(playerTag).shortZh} ↔ {targetInfo.shortZh})</span>
              <strong class="mono-num" style={`color:${rel.opinion >= 20 ? '#2C723C' : rel.opinion <= -20 ? '#B83A2D' : '#5A4F42'}`}>
                {rel.opinion > 0 ? `+${rel.opinion}` : rel.opinion}
              </strong>
            </div>
            <div class="diplo-tags-row">
              {rel.atWar && <span class="diplo-pill is-danger">交战中</span>}
              {rel.exiled && <span class="diplo-pill is-amber">流亡抵抗（{rel.occupiedBy} 军管）</span>}
              {rel.overlordTag && <span class="diplo-pill">附庸于 {getCountryInfo(rel.overlordTag).shortZh}</span>}
              {rel.guaranteedByPlayer && <span class="diplo-pill is-amber">我方独立担保</span>}
              {rel.hasNap && <span class="diplo-pill is-ally">互不侵犯条约</span>}
              {rel.hasMilAccessFromTarget && <span class="diplo-pill is-ally">军事通行权</span>}
              {rel.embargoByPlayer && <span class="diplo-pill is-danger">已禁运</span>}
              {rel.neutralBuffer && <span class="diplo-pill">永久中立缓冲 (+120)</span>}
            </div>
          </div>

          {/* 4. 8 Diplomatic Actions + Declare War Cascade Preview */}
          <div class="diplo-actions-grid">
            {rel.actions.map((act) => (
              <button
                key={act.kind}
                type="button"
                class={`diplo-action-btn${act.active ? ' is-active' : ''}${act.kind === 'start_ultimatum' || act.kind === 'embargo' ? ' is-danger' : ''}`}
                disabled={!act.enabled}
                onMouseEnter={() => setHoveredKind(act.kind)}
                onFocus={() => setHoveredKind(act.kind)}
                onClick={() => actions.diploAction(rel.tag, act.kind, act.kind === 'lend_lease' ? llEq : undefined)}
                title={act.reasonZh ?? act.labelZh}
              >
                <span>{act.labelZh}</span>
                <span class="diplo-action-meta mono-num">
                  {act.apCost > 0 && <span>{act.apCost} AP</span>}
                  {act.scoreBreakdown && (
                    <span class={act.scoreBreakdown.accepted ? 'diplo-score-pos' : 'diplo-score-neg'}>
                      {act.scoreBreakdown.total > 0 ? `+${act.scoreBreakdown.total}` : act.scoreBreakdown.total}
                    </span>
                  )}
                  {!act.enabled && !act.scoreBreakdown && act.reasonZh && (
                    <span style="color:#D89862;max-width:128px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                      {act.reasonZh}
                    </span>
                  )}
                </span>
              </button>
            ))}

            {/* Lend-Lease Equipment Selector when available */}
            {rel.actions.some((a) => a.kind === 'lend_lease' && a.enabled) && (
              <div style="display:flex;gap:4px;font-size:10.5px;">
                {LL_EQ_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    class={`diplo-chip${llEq === opt.id ? ' active' : ''}`}
                    onClick={() => setLlEq(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {/* Formal Declare War Cascade Preview Trigger */}
            {!rel.atWar && (
              <button
                type="button"
                class="diplo-action-btn is-danger"
                onClick={() => actions.openDeclareWarPreview(rel.tag)}
              >
                <span>⚔ 预览宣战连锁与正式宣战</span>
                <span class="diplo-action-meta mono-num">
                  {rel.ultimatumReady ? '通牒已就绪' : '查看连锁'}
                </span>
              </button>
            )}
          </div>

          {/* 5. Transparent AI Acceptance Score Tooltip Card */}
          {inspectedAction && <DiplomacyScoreCard action={inspectedAction} />}
        </>
      )}

      {/* 6. Active Factions & Guarantees Roster */}
      <div class="drawer-section" style="margin-top:2px;">
        <h3>三大阵营与独立担保网络</h3>
        <div style="display:flex;flex-direction:column;gap:4px;font-size:11px;">
          {diplo.factions.map((f) => (
            <div key={f.id} style="display:flex;justify-content:space-between;gap:6px;">
              <strong style="color:#E7CFA0;">{f.nameZh}</strong>
              <span style="color:#CCC2B2;text-align:right;">
                {f.members.map((m) => getCountryInfo(m).shortZh).join('、')}
              </span>
            </div>
          ))}
          {diplo.guaranteesAll.length > 0 && (
            <div style="margin-top:4px;padding-top:4px;border-top:1px dashed rgba(168,139,86,0.28);color:#D9AE68;">
              独立担保：{diplo.guaranteesAll.map(([g, t]) => `${getCountryInfo(g).shortZh}→${getCountryInfo(t).shortZh}`).join(' · ')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
