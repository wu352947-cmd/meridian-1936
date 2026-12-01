import { useEffect, useState } from 'preact/hooks';
import { getFlagDataUri } from '../../assets/flags/neutralFlags';
import { getCountryInfo } from '../../data/countries1936';
import { formatEffectPreviewZh } from '../../sim/systems/effectFormatter';
import {
  autotestModeSig,
  hoverOptionIdxSig,
  simEventsSig,
  type AppActions,
} from '../store/simStore';

interface Props {
  actions: AppActions;
}

function playTypewriterTick(): void {
  if (autotestModeSig.value) return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(640, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(140, ctx.currentTime + 0.032);
    gain.gain.setValueAtTime(0.035, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0008, ctx.currentTime + 0.035);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.04);
    setTimeout(() => { void ctx.close(); }, 90);
  } catch {
    // Silent fallback in headless / autoplay-blocked environments
  }
}

export function DispatchEventModal({ actions }: Props) {
  const evState = simEventsSig.value;
  const ev = evState?.pending ?? null;
  const forcedHover = hoverOptionIdxSig.value;
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    if (ev) {
      setHoveredIdx(forcedHover);
      playTypewriterTick();
    }
  }, [ev?.eventId, forcedHover]);

  if (!ev) return null;

  const info = getCountryInfo(ev.targetTag);
  const activeIdx =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < ev.options.length
      ? hoveredIdx
      : forcedHover !== null && forcedHover >= 0 && forcedHover < ev.options.length
        ? forcedHover
        : null;
  const previewOpt = activeIdx !== null ? ev.options[activeIdx]! : null;

  return (
    <div class="dsp-backdrop" role="dialog" aria-modal="true" aria-label={`参谋部加急电报：${ev.title}`}>
      <article class="dsp-paper">
        <div class="dsp-top-bars" aria-hidden="true">
          <div class="dsp-bar-thick" />
          <div class="dsp-bar-thin" />
        </div>

        <div class="dsp-rubber-stamp" aria-hidden="true">
          <div class="dsp-stamp-ring">
            <span>{ev.stampZh}</span>
            <em class="mono-num">M36 · HQ</em>
          </div>
        </div>

        <header class="dsp-head">
          <div class="dsp-code-row mono-num">
            <span class="dsp-code">{ev.code}</span>
            <span class="dsp-meta-sep">·</span>
            <span>{ev.dateHint}</span>
            <span class="dsp-meta-sep">·</span>
            <span>{ev.locationZh}</span>
          </div>
          <div class="dsp-title-row">
            <img class="dsp-flag" src={getFlagDataUri(ev.targetTag)} alt={info.nameZh} width={34} height={22} />
            <h2>{ev.title}</h2>
          </div>
        </header>

        <div class="dsp-divider" />

        <p class="dsp-body">{ev.bodyZh}</p>

        <div class="dsp-options" role="group" aria-label="参谋抉择方案">
          {ev.options.map((opt, idx) => {
            const isHovered = activeIdx === idx;
            return (
              <button
                key={opt.id}
                type="button"
                class={`dsp-option-btn${isHovered ? ' is-hovered' : ''}${opt.historical ? ' is-historical' : ''}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(forcedHover)}
                onFocus={() => setHoveredIdx(idx)}
                onClick={() => actions.resolveEventOption(ev.eventId, opt.id)}
              >
                <span class="dsp-opt-index mono-num">{String.fromCharCode(65 + idx)}.</span>
                <span class="dsp-opt-label">{opt.label}</span>
                <span class="dsp-opt-cue">{isHovered ? '已预览后果 ▾' : '悬停查看后果'}</span>
              </button>
            );
          })}
        </div>

        <section
          class={`dsp-preview-box${previewOpt ? ' is-active' : ''}`}
          aria-live="polite"
          aria-label="选项数值后果预览"
        >
          {previewOpt ? (
            <>
              <div class="dsp-preview-head">
                <strong>方案后果明细（全透明公开）：</strong>
                <span>{previewOpt.label}</span>
              </div>
              <ul class="dsp-preview-list">
                {previewOpt.effects.map((eff, i) => {
                  const pv = formatEffectPreviewZh(eff, ev.targetTag);
                  return (
                    <li key={`${previewOpt.id}-${i}`} class={`dsp-eff tone-${pv.tone}`}>
                      <span class="dsp-eff-dot">▪</span>
                      <span>{pv.text}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <div class="dsp-preview-idle">将鼠标移至上方任意策略选项，即可逐项查阅全部数值变动与欧洲危机度影响。</div>
          )}
        </section>

        {evState && evState.pendingCount > 1 && (
          <footer class="dsp-foot mono-num">另有 {evState.pendingCount - 1} 份加急电报待签批（时间已自动暂停）</footer>
        )}
      </article>
    </div>
  );
}
