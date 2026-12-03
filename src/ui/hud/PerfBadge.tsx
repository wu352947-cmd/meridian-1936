/**
 * Compact performance telemetry HUD corner badge (?perf=1, Sandbox Batch S2).
 * Renders real measured counter rebuild ms, visible counter count, LOD tier, and sim ms/tick
 * stacked cleanly above the bottom-right zoom dock without obstructing the map or controls.
 */
import {
  perfBadgeEnabledSig,
  renderPerfSig,
  simArmySig,
  simCombatSig,
  simPerfSig,
  stressPresetActiveSig,
} from '../store/simStore';

const LOD_SHORT = ['L0 远景', 'L1 战役', 'L2 战术'] as const;

export function PerfBadge() {
  if (!perfBadgeEnabledSig.value) return null;

  const r = renderPerfSig.value;
  const s = simPerfSig.value;
  const stress = stressPresetActiveSig.value;
  const army = simArmySig.value;
  const combat = simCombatSig.value;

  const rebuildShown = r.rebuildMs > 0 ? r.rebuildMs : r.lastFullRebuildMs;
  const snapKb = s.snapshotBytes > 0 ? (s.snapshotBytes / 1024).toFixed(0) : '0';

  return (
    <aside class="perf-hud-badge" aria-label="性能监控角标">
      <div class="perf-hud-row">
        <span class="perf-pill-lod mono-num">{LOD_SHORT[r.lodTier] ?? `L${r.lodTier}`}</span>
        <span class="perf-metric">
          重建 <strong class="mono-num">{rebuildShown.toFixed(2)}ms</strong>
        </span>
        <span class="perf-sep">·</span>
        <span class="perf-metric">
          可见 <strong class="mono-num">{r.visibleCounters}</strong> 牌
        </span>
        <span class="perf-sep">·</span>
        <span class="perf-metric">
          模拟 <strong class="mono-num">{s.simMsPerTick.toFixed(2)}ms/t</strong>
        </span>
        <span class="perf-sep">·</span>
        <span class="perf-metric">
          快照 <strong class="mono-num">{snapKb}KB</strong>
        </span>
      </div>
      {stress && (
        <div class="perf-hud-stress">
          <span>合成压力场景 · 非历史 OOB</span>
          {army && combat && (
            <span class="mono-num">
              {army.divisions.length}师 / {army.brigades.length}旅 / {combat.battles.length}战
            </span>
          )}
        </div>
      )}
    </aside>
  );
}
