import { getFlagDataUri } from '../../assets/flags/neutralFlags';
import { getCountryInfo } from '../../data/countries1936';
import { formatDateZh } from '../../sim/core/ClockCalendar';
import { simTickSig, simWarPreviewSig, type AppActions } from '../store/simStore';

interface Props {
  actions: AppActions;
}

/**
 * Last Ultimatum / Declare War Cascade Confirmation Modal (Carbon §4.3).
 * Anchored in lower-center so the map clearly displays red-hatched direct target
 * and amber-dashed cascading guarantors/allies simultaneously.
 */
export function DeclareWarPreviewModal({ actions }: Props) {
  const pv = simWarPreviewSig.value;
  if (!pv) return null;

  const attInfo = getCountryInfo(pv.attackerTag);
  const tgtInfo = getCountryInfo(pv.targetTag);
  const totalScore = Math.max(1, pv.attackerPower.score + pv.defenderPower.score);
  const attPct = Math.max(12, Math.min(88, Math.round((pv.attackerPower.score * 100) / totalScore)));
  const defPct = 100 - attPct;
  const crisisJumpPct = Math.round(pv.crisisDeltaPermille / 10);

  return (
    <section class="war-preview-anchor" role="dialog" aria-label="宣战连锁确认窗">
      <div class="war-preview-card">
        <div class="war-preview-head">
          <div>
            <div class="mono-num" style="font-size:10.5px;color:#7A6A55;margin-bottom:2px;">
              ULTIMATUM // {formatDateZh(simTickSig.value)} · 参谋部战争连锁推演
            </div>
            <h2 class="war-preview-title">
              向 {tgtInfo.nameZh} 宣战连锁确认
            </h2>
          </div>
          <span class="war-preview-crisis mono-num">欧洲危机度 +{crisisJumpPct}%</span>
        </div>

        {/* Side-by-side participating camps */}
        <div class="war-compare-grid">
          <div class="war-side-box">
            <div class="war-side-title">
              <span>攻方参战阵列</span>
              <span class="mono-num">{pv.attackerPower.brigades} 旅 · {pv.attackerPower.mil} 军工</span>
            </div>
            <div class="war-tag-list">
              <span class="war-tag-chip">
                <img src={getFlagDataUri(pv.attackerTag)} alt="" width={18} height={12} />
                <strong>{attInfo.shortZh}（发起方）</strong>
              </span>
              {pv.attackerAllies.map((t) => (
                <span class="war-tag-chip" key={t}>
                  <img src={getFlagDataUri(t)} alt="" width={16} height={11} />
                  {getCountryInfo(t).shortZh}（同阵营）
                </span>
              ))}
            </div>
            <div class="mono-num" style="font-size:10.5px;color:#554A3E;">
              民工 {pv.attackerPower.civ} · 可用人力 {(pv.attackerPower.manpowerK / 10).toFixed(1)}万
            </div>
          </div>

          <div class="war-side-box">
            <div class="war-side-title">
              <span>守方与连锁卷入</span>
              <span class="mono-num" style="white-space:nowrap;">{pv.defenderPower.brigades} 旅 · {pv.defenderPower.mil} 军工</span>
            </div>
            <div class="war-tag-list">
              {pv.directEnemies.map((t) => (
                <span class="war-tag-chip is-direct" key={t}>
                  <img src={getFlagDataUri(t)} alt="" width={18} height={12} />
                  <strong>{getCountryInfo(t).shortZh}（直接目标）</strong>
                </span>
              ))}
              {pv.factionAllies.map((t) => (
                <span class="war-tag-chip is-cascade" key={t}>
                  <img src={getFlagDataUri(t)} alt="" width={16} height={11} />
                  {getCountryInfo(t).shortZh}（阵营联防）
                </span>
              ))}
              {pv.guarantors.map((t) => (
                <span class="war-tag-chip is-cascade" key={t}>
                  <img src={getFlagDataUri(t)} alt="" width={16} height={11} />
                  {getCountryInfo(t).shortZh}（独立担保连锁）
                </span>
              ))}
            </div>
            <div class="mono-num" style="font-size:10.5px;color:#554A3E;">
              民工 {pv.defenderPower.civ} · 可用人力 {(pv.defenderPower.manpowerK / 10).toFixed(1)}万
            </div>
          </div>
        </div>

        {/* Force comparison bar */}
        <div class="war-bar-wrap">
          <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;">
            <span class="mono-num" style="color:#2A623F;font-weight:700;">攻方综合军力 {attPct}%</span>
            <span style="color:#695C4C;">双方陆军与军工国力对比</span>
            <span class="mono-num" style="color:#A62C24;font-weight:700;">守方连锁军力 {defPct}%</span>
          </div>
          <div class="war-bar-track" aria-label="双方综合国力对比条">
            <div class="war-bar-att" style={`width:${attPct}%`} />
            <div class="war-bar-def" style={`width:${defPct}%`} />
          </div>
        </div>

        <div class="war-preview-foot">
          <div style="font-size:11px;color:#6A4528;flex:1;">
            {pv.blockedReasonZh
              ? `⚠ ${pv.blockedReasonZh}`
              : pv.hasHistoricalClaim
                ? '✓ 已具备方略历史宣战权，签发后立即生效并同步触发担保连锁。'
                : '✓ 最后通牒筹备期满，确认后正式开战并按规则结算全部担保国履约/背弃。'}
          </div>
          <div style="display:flex;gap:7px;">
            {pv.needsUltimatum && (
              <button
                type="button"
                class="staff-btn"
                onClick={() => actions.diploAction(pv.targetTag, 'start_ultimatum')}
              >
                拟定最后通牒 (50 AP)
              </button>
            )}
            <button
              type="button"
              class="staff-btn"
              onClick={() => actions.openDeclareWarPreview(null)}
            >
              取消
            </button>
            <button
              type="button"
              class="staff-btn active"
              style="background:#B83A2D;border-color:#7F2218;color:#FAF5EC;"
              disabled={!pv.canDeclareNow}
              onClick={() => actions.confirmDeclareWar(pv.targetTag)}
            >
              确认正式宣战
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
