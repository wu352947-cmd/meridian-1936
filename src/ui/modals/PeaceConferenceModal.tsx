import { useState } from 'preact/hooks';
import { getFlagDataUri } from '../../assets/flags/neutralFlags';
import { getCountryInfo } from '../../data/countries1936';
import type { PeaceActionType } from '../../sim/systems/peaceConferenceTypes';
import { simPeaceConferenceSig, type AppActions } from '../store/simStore';

interface Props {
  actions: AppActions;
}

const TABS: ReadonlyArray<{ id: PeaceActionType; label: string }> = [
  { id: 'annex_region', label: '① 吞并边疆区' },
  { id: 'puppet_nation', label: '② 变更政体附庸' },
  { id: 'liberate_nation', label: '③ 解放复国' },
  { id: 'war_reparations', label: '④ 五年工业赔款' },
];

export function PeaceConferenceModal({ actions }: Props) {
  const conf = simPeaceConferenceSig.value;
  const [tab, setTab] = useState<PeaceActionType>('annex_region');
  if (!conf) return null;

  const playerPart = conf.winners.find((w) => w.tag === conf.playerTag) ?? conf.winners[0];
  const playerRem = playerPart?.remainingScore ?? 0;

  return (
    <section class="peace-modal-wrap" role="dialog" aria-label="欧洲善后和约大会">
      <div class="peace-modal-card">
        <div class="peace-head">
          <div>
            <h2>{conf.titleZh}</h2>
            <div style="font-size:11px;color:#B9AC96;margin-top:2px;">
              最小割让颗粒度：行政工业区（严守邻接/沿海连通约束，杜绝无港口内陆飞地）
            </div>
          </div>
          <span class="mono-num" style="background:#B83A2D;color:#FAF5EC;padding:4px 10px;border-radius:2px;font-size:12px;font-weight:700;">
            两轮竞价 · 第 {conf.round} / 2 轮
          </span>
        </div>

        {/* Victors Peace Score Standings with transparent 40/40/20 attribution */}
        <div class="peace-victors-bar">
          {conf.winners.map((w) => {
            const ci = getCountryInfo(w.tag);
            return (
              <div key={w.tag} class={`peace-victor-chip${w.tag === conf.playerTag ? ' is-player' : ''}`}>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
                  <span style="display:flex;align-items:center;gap:5px;font-weight:700;">
                    <img src={getFlagDataUri(w.tag)} alt="" width={18} height={12} />
                    {ci.shortZh}
                  </span>
                  <span class="mono-num" style="color:#E7C374;font-weight:700;">
                    余 {w.remainingScore} / {w.initialScore} 点
                  </span>
                </div>
                <div class="mono-num" style="font-size:10px;color:#B7AA95;">
                  贡献 {Math.round(w.sharePermille / 10)}% · 歼敌 {w.brigadesDestroyed}旅(40%) · VP {w.vpCaptured}(40%) · 轰炸护航 {w.bombingEscort}(20%待实装)
                </div>
              </div>
            );
          })}
        </div>

        <div class="peace-tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              class={`peace-tab-btn${tab === t.id ? ' active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div class="peace-columns">
          {/* Left: Region / Nation Bidding List */}
          <div class="peace-list-pane">
            {tab === 'annex_region' &&
              conf.regions.slice(0, 26).map((r) => {
                const disabled = Boolean(r.claimedBy) || !r.contiguousForPlayer || playerRem < r.playerCost;
                return (
                  <div key={r.regionId} class={`peace-row${disabled ? ' is-disabled' : ''}`}>
                    <div>
                      <strong>{r.nameZh}</strong>{' '}
                      <span style="font-size:10.5px;color:#625648;">
                        ({getCountryInfo(r.currentOwner).shortZh} · {r.factories}厂 · VP {r.vp}{r.isCoastal ? ' · 沿海' : ' · 内陆'})
                      </span>
                      {r.isCoreForPlayer && <span class="diplo-pill is-ally" style="margin-left:4px;">核心半价</span>}
                      {r.blockedReasonZh && <div style="font-size:10px;color:#9B3D2C;">{r.blockedReasonZh}</div>}
                    </div>
                    <button
                      type="button"
                      class="staff-btn"
                      disabled={disabled}
                      onClick={() => actions.peaceSubmitDemand('annex_region', { regionId: r.regionId })}
                    >
                      <span class="mono-num">吞并 -{r.playerCost}</span>
                    </button>
                  </div>
                );
              })}

            {tab === 'puppet_nation' &&
              conf.puppetable.map((p) => {
                const disabled = Boolean(p.claimedBy) || playerRem < p.cost;
                return (
                  <div key={p.tag} class={`peace-row${disabled ? ' is-disabled' : ''}`}>
                    <div>
                      <img src={getFlagDataUri(p.tag)} alt="" width={18} height={12} style="vertical-align:middle;margin-right:5px;" />
                      <strong>{getCountryInfo(p.tag).nameZh}</strong>
                      <div style="font-size:10.5px;color:#5D5245;">
                        变更政体并纳为本阵营附庸（上缴 25% 民工与 50% 富余资源）{p.claimedBy ? ` · 归属 ${p.claimedBy}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      class="staff-btn"
                      disabled={disabled}
                      onClick={() => actions.peaceSubmitDemand('puppet_nation', { targetTag: p.tag })}
                    >
                      <span class="mono-num">附庸 -{p.cost}</span>
                    </button>
                  </div>
                );
              })}

            {tab === 'liberate_nation' &&
              (conf.liberatable.length === 0 ? (
                <div style="padding:12px;color:#685C4E;font-size:12px;">当前战败方未吞并可复国的历史主权国。</div>
              ) : (
                conf.liberatable.map((l) => {
                  const disabled = Boolean(l.claimedBy) || playerRem < l.cost;
                  return (
                    <div key={l.tag} class={`peace-row${disabled ? ' is-disabled' : ''}`}>
                      <div>
                        <img src={getFlagDataUri(l.tag)} alt="" width={18} height={12} style="vertical-align:middle;margin-right:5px;" />
                        <strong>解放 {getCountryInfo(l.tag).nameZh}</strong>{' '}
                        <span class="mono-num" style="font-size:10.5px;color:#5C5043;">({l.regionIds.length} 区)</span>
                        <div style="font-size:10.5px;color:#2C6E42;">
                          宪政大国执行解放额外获 +{l.victoryBonusIfRepublic} 胜利分{l.claimedBy ? ` · 已由 ${l.claimedBy} 提议` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        class="staff-btn"
                        disabled={disabled}
                        onClick={() => actions.peaceSubmitDemand('liberate_nation', { targetTag: l.tag })}
                      >
                        <span class="mono-num">解放 -{l.cost}</span>
                      </button>
                    </div>
                  );
                })
              ))}

            {tab === 'war_reparations' &&
              conf.reparations.map((rep) => {
                const disabled = Boolean(rep.claimedBy) || playerRem < rep.cost;
                return (
                  <div key={rep.tag} class={`peace-row${disabled ? ' is-disabled' : ''}`}>
                    <div>
                      <strong>{getCountryInfo(rep.tag).nameZh} 五年工业赔款</strong>
                      <div style="font-size:10.5px;color:#5D5245;">
                        未来 5 年划拨 20% 民用工坊产能（约 +{rep.civTransfer} 民工）{rep.claimedBy ? ` · 已归 ${rep.claimedBy}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      class="staff-btn"
                      disabled={disabled}
                      onClick={() => actions.peaceSubmitDemand('war_reparations', { targetTag: rep.tag })}
                    >
                      <span class="mono-num">赔款 -{rep.cost}</span>
                    </button>
                  </div>
                );
              })}
          </div>

          {/* Right: Submitted Demands & AI Round Log */}
          <div class="peace-ledger-pane">
            <div style="font-weight:700;color:#E7C374;border-bottom:1px solid rgba(168,139,86,0.3);padding-bottom:4px;">
              已登记和约条款 ({conf.demands.length}) · 点数严格守恒
            </div>
            {conf.demands.map((d) => (
              <div key={d.id} style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:3px 0;border-bottom:1px dashed rgba(255,255,255,0.08);">
                <span>
                  <strong style="color:#E7C374;">[{getCountryInfo(d.victorTag).shortZh}]</strong> {d.summaryZh}
                </span>
                <span style="display:flex;align-items:center;gap:5px;">
                  <span class="mono-num" style="color:#C7B89C;">-{d.cost}</span>
                  {d.victorTag === conf.playerTag && d.round === conf.round && (
                    <button
                      type="button"
                      class="staff-btn"
                      style="padding:1px 5px;font-size:10px;"
                      onClick={() => actions.peaceUndoDemand(d.id)}
                    >
                      撤销
                    </button>
                  )}
                </span>
              </div>
            ))}
            {conf.aiLog.length > 0 && (
              <div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(168,139,86,0.3);">
                <div style="font-weight:700;color:#B8A88C;margin-bottom:4px;">盟友 AI 竞价记录（全连通校验）</div>
                {conf.aiLog.slice(-6).map((line, i) => (
                  <div key={i} style="font-size:10.5px;color:#CFC5B4;padding:1.5px 0;">• {line}</div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div class="peace-foot">
          <div class="mono-num" style="font-size:11.5px;color:#D8CBB3;">
            我方剩余发言权：{playerRem} / {playerPart?.initialScore ?? 0} 点（已用 {playerPart?.spentScore ?? 0}）
          </div>
          <div style="display:flex;gap:8px;">
            {conf.round === 1 && (
              <button type="button" class="staff-btn" onClick={() => actions.peaceNextRound()}>
                结束第 1 轮 · 盟友竞价 →
              </button>
            )}
            <button
              type="button"
              class="staff-btn active"
              style="background:#B83A2D;border-color:#842419;color:#FAF5EC;"
              onClick={() => actions.peaceFinalize()}
            >
              签署和约并重绘欧洲国界
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
