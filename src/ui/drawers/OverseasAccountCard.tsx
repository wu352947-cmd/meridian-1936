/**
 * Sandbox Batch S1: Overseas / Far East Garrison Account Card & Recall Countdown UI.
 * Displays off-map divisions, separate overseas manpower, recall quota, buttons & countdowns.
 */
import { DIVISION_KIND_SPECS } from '../../sim/data/divisionKinds';
import type { ArmySystemSnapshot } from '../../sim/systems/armyTypes';
import type { AppActions } from '../store/simStore';

interface Props {
  armySnap: ArmySystemSnapshot;
  actions: AppActions;
}

function fmtWan(n: number): string {
  return n >= 10_000 ? `${(n / 10_000).toFixed(1)}万` : n.toLocaleString('en-US');
}

export function OverseasAccountCard({ armySnap, actions }: Props) {
  const { overseasPools, overseasRecalls } = armySnap;
  if (overseasPools.length === 0 && overseasRecalls.length === 0) return null;

  return (
    <section class="army-card oob-overseas-card" aria-label="海外与远东驻军账户">
      <div class="army-card-head">
        <h3>海外 / 远东驻军账户</h3>
        <span class="army-card-note">不在欧陆图 · 独立人力</span>
      </div>

      {overseasPools.map((pool) => {
        const totalAvail = pool.divisions.reduce((s, d) => s + d.count, 0);
        const capPct = Math.round(pool.recallMaxPermille / 10);
        return (
          <div class="oob-pool-box" key={pool.regionZh}>
            <div class="oob-pool-head">
              <span class="oob-pool-title">{pool.regionZh}</span>
              {!pool.verified && (
                <span class="oob-unverified-tag" title="史料保守估值 / 待档案复核 (verified:false)">
                  未核
                </span>
              )}
              <span class="oob-pool-days mono-num">调回 {pool.recallDays}日</span>
            </div>

            <div class="oob-pool-stats mono-num">
              <span>在册 {totalAvail} 师</span>
              <span>海外人力 {fmtWan(pool.manpower)}</span>
              <span>
                已调回 {pool.recalledCount}/{pool.maxRecallable}（上限 {capPct}%）
              </span>
            </div>

            <div class="oob-pool-stocks">
              {pool.divisions.map((st) => {
                const spec = DIVISION_KIND_SPECS[st.kind];
                const disabled = st.count <= 0 || pool.remainingRecallable <= 0;
                return (
                  <div class="oob-stock-row" key={st.kind}>
                    <span class="oob-stock-name">
                      {spec.nameZh} <em class="mono-num">×{st.count}</em>
                    </span>
                    <button
                      type="button"
                      class="staff-btn army-mini-btn oob-recall-btn"
                      disabled={disabled}
                      onClick={() =>
                        actions.recallOverseasDivision({
                          regionZh: pool.regionZh,
                          kind: st.kind,
                        })
                      }
                      title={
                        disabled
                          ? '已达调回上限或该兵种无余额'
                          : `调回 1 个${spec.nameZh}（${pool.recallDays}日后以基干 60% 抵本土）`
                      }
                    >
                      调回 1 师
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {overseasRecalls.length > 0 && (
        <div class="oob-recall-list">
          <div class="oob-recall-head">调回在途 ({overseasRecalls.length})</div>
          {overseasRecalls.map((ord) => {
            const spec = DIVISION_KIND_SPECS[ord.kind];
            const elapsed = Math.max(0, ord.totalDays - ord.remainingDays);
            const pct = Math.min(100, Math.round((elapsed * 100) / Math.max(1, ord.totalDays)));
            return (
              <div class="oob-recall-item" key={ord.id}>
                <div class="oob-recall-top">
                  <span>
                    {spec.nameZh} → {ord.deployProvNameZh}
                  </span>
                  <span class="mono-num oob-recall-eta">
                    剩 {ord.remainingDays}/{ord.totalDays}日
                  </span>
                </div>
                <div class="army-prog-track">
                  <div class="army-prog-fill" style={`width:${Math.max(6, pct)}%`} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
