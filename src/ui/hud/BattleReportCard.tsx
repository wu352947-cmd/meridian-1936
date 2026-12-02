/**
 * Post-battle 3-line summary toast card (Combat Batch A §4).
 * Line 1: Win/Loss & Province; Line 2: Both sides' manpower & org losses; Line 3: Top 3 decisive factors (green/red).
 * Click opens BattleReportDrawer for full itemized breakdown; auto-hides after 7s outside autotest.
 */
import { useEffect, useState } from 'preact/hooks';
import { getCountryInfo } from '../../data/countries1936';
import { getFactorsForPerspective } from '../../sim/systems/battleSummaryHelper';
import {
  activeDrawerSig,
  autotestModeSig,
  simCombatSig,
  simPlayerTagSig,
  simTickSig,
  type AppActions,
} from '../store/simStore';

interface Props {
  actions: AppActions;
}

function fmtSignedPct(deltaPermille: number): string {
  const pct = Math.round(deltaPermille / 10);
  if (pct > 0) return `+${pct}%`;
  return `−${Math.abs(pct)}%`;
}

export function BattleReportCard({ actions }: Props) {
  const combat = simCombatSig.value;
  const playerTag = simPlayerTagSig.value;
  const tick = simTickSig.value;
  const autotest = autotestModeSig.value;
  const drawer = activeDrawerSig.value;
  const [dismissedId, setDismissedId] = useState<number | null>(null);

  const results = combat?.recentResults ?? [];
  const latest =
    results.find((r) => r.attackerTag === playerTag || r.defenderTag === playerTag) ??
    results[0] ??
    null;

  useEffect(() => {
    if (!latest || autotest) return;
    const t = setTimeout(() => setDismissedId(latest.id), 7000);
    return () => clearTimeout(t);
  }, [latest?.id, autotest]);

  if (!latest || dismissedId === latest.id || drawer !== null) return null;
  if (!autotest && tick - latest.tick > 16) return null;

  const isPlayerAtk = latest.attackerTag === playerTag;
  const playerWon = latest.victorTag === playerTag;
  const victimName = getCountryInfo(latest.defenderTag).nameZh;
  const headline = latest.isWipeout
    ? playerWon
      ? `合围歼灭 · ${victimName} ${latest.wipeoutBrigades} 旅覆灭（${latest.provinceNameZh}）`
      : `${latest.provinceNameZh} 我军 ${latest.wipeoutBrigades} 旅遭合围歼灭`
    : isPlayerAtk
      ? playerWon
        ? `我军攻克 ${latest.provinceNameZh}`
        : `未能攻克 ${latest.provinceNameZh}`
      : playerWon
        ? `我军守住 ${latest.provinceNameZh}`
        : `${latest.provinceNameZh} 防线失守`;

  const ownMen = isPlayerAtk ? latest.attackerManpowerLost : latest.defenderManpowerLost;
  const enemyMen = isPlayerAtk ? latest.defenderManpowerLost : latest.attackerManpowerLost;
  const ownOrg = isPlayerAtk ? latest.attackerOrgEndAvgPct : latest.defenderOrgEndAvgPct;
  const enemyOrg = isPlayerAtk ? latest.defenderOrgEndAvgPct : latest.attackerOrgEndAvgPct;
  const totalCapturedUnits = latest.equipmentCaptured
    ? Object.values(latest.equipmentCaptured).reduce((s, n) => s + (n ?? 0), 0)
    : 0;
  const factors = getFactorsForPerspective(latest, playerTag);

  return (
    <aside
      class={`brc-card${playerWon ? ' is-win' : ' is-loss'}`}
      role="status"
      aria-label="战斗结束战报卡"
      onClick={() => actions.openBattleReport(latest.provinceId)}
      title="点击展开右侧战地简报查看逐项乘数明细"
    >
      {/* Line 1: Outcome & Location */}
      <div class="brc-line1">
        <span class={`brc-verdict-badge${playerWon ? ' is-win' : ' is-loss'}`}>
          {playerWon ? '胜' : '败'}
        </span>
        <strong class="brc-headline">{headline}</strong>
        <button
          type="button"
          class="brc-close-btn"
          onClick={(e) => {
            e.stopPropagation();
            setDismissedId(latest.id);
          }}
          title="关闭战报卡"
        >
          ×
        </button>
      </div>

      {/* Line 2: Both Sides Losses (or Wipeout Loss & 15% Capture) */}
      <div class="brc-line2 mono-num">
        {latest.isWipeout ? (
          <>
            <span>{victimName}损 {latest.defenderManpowerLost.toLocaleString()} 人</span>
            <span class="brc-sep">·</span>
            <span>
              {totalCapturedUnits > 0
                ? `缴获 15% 装备（共 ${totalCapturedUnits.toLocaleString()} 件）`
                : `我方损 ${ownMen.toLocaleString()} 人`}
            </span>
          </>
        ) : (
          <>
            <span>我方损 {ownMen.toLocaleString()} 人（余组 {ownOrg}%）</span>
            <span class="brc-sep">·</span>
            <span>敌方损 {enemyMen.toLocaleString()} 人（余组 {enemyOrg}%）</span>
          </>
        )}
      </div>

      {/* Line 3: Top 3 Decisive Factors (green = favorable, red = unfavorable) */}
      <div class="brc-line3">
        <span class="brc-cause-lbl">主因</span>
        <div class="brc-chips">
          {latest.isWipeout && latest.wipeoutReasonsZh.length > 0 && (
            <span class={`brc-chip ${playerWon ? 'is-pos' : 'is-neg'}`}>
              {latest.wipeoutReasonsZh.join(' + ')}
            </span>
          )}
          {factors.slice(0, latest.isWipeout ? 2 : 3).map((f) => (
            <span key={f.key} class={`brc-chip ${f.favorable ? 'is-pos' : 'is-neg'}`}>
              {f.labelZh} {fmtSignedPct(f.deltaPermille)}
            </span>
          ))}
          {factors.length === 0 && !latest.isWipeout && (
            <span class="brc-chip is-mid">兵力火力对比</span>
          )}
        </div>
        <span class="brc-detail-hint">明细 ›</span>
      </div>
    </aside>
  );
}
