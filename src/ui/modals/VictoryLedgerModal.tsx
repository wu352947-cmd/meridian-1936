import { getFlagDataUri } from '../../assets/flags/neutralFlags';
import { getCountryInfo } from '../../data/countries1936';
import { simVictoryLedgerSig, type AppActions } from '../store/simStore';

interface Props {
  actions: AppActions;
}

/** End-of-decade (1945-12-31) or European Faction Hegemony Commander Rating Ledger (Carbon §4.14). */
export function VictoryLedgerModal({ actions }: Props) {
  const v = simVictoryLedgerSig.value;
  if (!v || v.dismissed) return null;
  const info = getCountryInfo(v.playerTag);

  const bars = [
    { label: '阵营总工业实力', val: `${v.metrics.factionIndustry} 厂`, score: v.scores.industry, max: 30 },
    { label: '欧陆控制 VP 占比', val: `${v.metrics.controlledVpPct}%`, score: v.scores.vp, max: 35 },
    { label: '蓝晒科技领先度', val: `${v.metrics.techCompleted} 项`, score: v.scores.tech, max: 20 },
    { label: '低伤亡战损控制', val: `己方伤亡占比 ${v.metrics.casualtyRatioPct}%`, score: v.scores.casualties, max: 15 },
  ];

  return (
    <div class="victory-backdrop" role="dialog" aria-label="十年历史档案总结册">
      <div class="victory-card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;border-bottom:1.5px solid #B83A2D;padding-bottom:10px;margin-bottom:12px;">
          <div>
            <div class="mono-num" style="font-size:11px;color:#786956;">
              ARCHIVE // {v.dateIso} · {v.factionNameZh}
            </div>
            <h2 style="font-family:'MeridianWenKai',serif;font-size:22px;margin:3px 0 4px;color:#1D1814;">
              {v.titleZh}
            </h2>
            <div style="font-size:12px;color:#544A3F;display:flex;align-items:center;gap:6px;">
              <img src={getFlagDataUri(v.playerTag)} alt="" width={22} height={15} />
              <span>{info.nameZh} · {v.subtitleZh}</span>
            </div>
          </div>
          <div class="victory-seal" aria-label={`统帅评级 ${v.grade}`}>
            <span style="font-size:30px;line-height:1;">{v.grade}</span>
            <span style="font-size:10px;">统帅评级</span>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:7px;margin-bottom:12px;">
          {bars.map((b) => (
            <div key={b.label}>
              <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:2px;">
                <span>{b.label}（{b.val}）</span>
                <strong class="mono-num">{b.score} / {b.max}</strong>
              </div>
              <div style="height:8px;background:#DDD4C3;border:1px solid #B3A286;border-radius:2px;overflow:hidden;">
                <div style={`height:100%;width:${Math.round((b.score * 100) / b.max)}%;background:#3E6C99;`} />
              </div>
            </div>
          ))}
          <div class="mono-num" style="text-align:right;font-size:12.5px;font-weight:700;color:#8E281E;margin-top:2px;">
            综合历史评定总分：{v.totalScore} / 100{v.metrics.liberationBonus > 0 ? `（含复国解放加分 +${v.metrics.liberationBonus}）` : ''}
          </div>
        </div>

        <div style="background:rgba(30,28,26,0.06);border:1px solid rgba(142,116,70,0.38);padding:8px 10px;border-radius:2px;margin-bottom:12px;">
          <div style="font-size:11.5px;font-weight:700;color:#4B4034;margin-bottom:5px;">
            1936–1945 欧陆版图演变时间轴（静态档案摘要 · 延时回放动画留待后续批次）
          </div>
          <div style="display:flex;flex-direction:column;gap:3px;font-size:11.5px;">
            {v.timeline.map((item) => (
              <div key={`${item.dateIso}-${item.titleZh}`} style="display:flex;gap:8px;">
                <span class="mono-num" style="color:#8C2D23;font-weight:600;">{item.dateIso}</span>
                <span>{item.titleZh}</span>
              </div>
            ))}
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="staff-btn" onClick={() => actions.openCountrySelect()}>
            返回 1936 选国档案袋
          </button>
          <button
            type="button"
            class="staff-btn active"
            style="background:#B83A2D;border-color:#7F2218;color:#FAF5EC;"
            onClick={() => actions.dismissVictoryLedger()}
          >
            继续沙盘推演
          </button>
        </div>
      </div>
    </div>
  );
}
