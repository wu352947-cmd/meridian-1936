import type { ActionStatusSnap } from '../../sim/systems/diplomacyTypes';

interface Props {
  action: ActionStatusSnap;
}

/** Zero-blackbox transparent AI acceptance score breakdown card for DiplomacyDrawer. */
export function DiplomacyScoreCard({ action }: Props) {
  const sc = action.scoreBreakdown;
  return (
    <div class="diplo-score-card" role="region" aria-label="外交评分透明拆解">
      <div class="diplo-score-title">
        <span>{action.labelZh}</span>
        {sc ? (
          <span class={`mono-num ${sc.accepted ? 'diplo-score-pos' : 'diplo-score-neg'}`}>
            {sc.accepted ? `接受 (${sc.total > 0 ? `+${sc.total}` : sc.total})` : `拒绝 (${sc.total})`}
          </span>
        ) : (
          <span class="mono-num">{action.apCost > 0 ? `${action.apCost} AP` : '即时生效'}</span>
        )}
      </div>
      {sc ? (
        <>
          {sc.terms.map((t) => (
            <div class="diplo-score-row" key={t.labelZh}>
              <span>{t.labelZh}</span>
              <span class={`mono-num ${t.value > 0 ? 'diplo-score-pos' : t.value < 0 ? 'diplo-score-neg' : ''}`}>
                {t.value > 0 ? `+${t.value}` : t.value}
              </span>
            </div>
          ))}
          <div class="diplo-score-row" style="border-top:1px dashed rgba(168,139,86,0.35);margin-top:3px;padding-top:3px;font-weight:600;">
            <span>总评分（＞0 即接受）</span>
            <span class={`mono-num ${sc.accepted ? 'diplo-score-pos' : 'diplo-score-neg'}`}>
              {sc.total > 0 ? `+${sc.total}` : sc.total}
            </span>
          </div>
        </>
      ) : (
        <div class="diplo-score-row">
          <span>{action.reasonZh ?? '满足条件，点击即可签发该项外交行动'}</span>
        </div>
      )}
      {sc && action.reasonZh && (
        <div style="margin-top:4px;font-size:10.5px;color:#E8A568;">当前状态：{action.reasonZh}</div>
      )}
    </div>
  );
}
