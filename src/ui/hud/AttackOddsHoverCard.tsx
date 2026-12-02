/**
 * Hover appraisal slip shown when hovering an attackable hostile province with own brigades selected.
 * Displays qualitative band (大优/优势/均势/劣势/大劣), top 2-3 factors, and estimated march days.
 */
import { getCountryInfo } from '../../data/countries1936';
import { findAvoidedHoverCardPos, type ScreenBox } from '../../render/FrontlineLabelHelper';
import { getSimProvince } from '../../sim/data/provinces1936';
import { evaluateAttackOdds } from '../attackOddsHelper';
import { buildOrderAccessContext, buildRoutePreview } from '../combatOrderHelper';
import { cameraSig, hoveredProvSig, mapOverlayBoxesSig } from '../mapStore';
import {
  breakoutTargetingSig,
  hoverAttackProvIdSig,
  selectedBrigadeIdsSig,
  simArmySig,
  simCombatSig,
  simDiplomacySig,
  simPlayerTagSig,
  simTickSig,
} from '../store/simStore';

export function AttackOddsHoverCard() {
  const selIds = selectedBrigadeIdsSig.value;
  const armySnap = simArmySig.value;
  if (!armySnap || selIds.length === 0) return null;

  const forcedProvId = hoverAttackProvIdSig.value;
  const hov = hoveredProvSig.value;
  const targetProvId = forcedProvId ?? (hov && !hov.isSea ? hov.id : null);
  if (targetProvId === null) return null;

  const pTag = simPlayerTagSig.value;
  const selSet = new Set(selIds);
  const selectedBrigs = armySnap.brigades.filter((b) => b.owner === pTag && selSet.has(b.id));
  if (selectedBrigs.length === 0) return null;

  const ctx = buildOrderAccessContext(pTag, simCombatSig.value, simDiplomacySig.value);
  const ctrl = ctx.getController(targetProvId);
  if (!ctx.hostileTags.has(ctrl)) return null;

  const preview = buildRoutePreview(
    selectedBrigs,
    armySnap.armies,
    pTag,
    armySnap.playerArmySpeedModPermille,
    [targetProvId],
    ctx,
    false,
  );
  if (!preview) return null;

  const approachProvId =
    preview.fullPathProvIds.length >= 2 ? preview.fullPathProvIds[preview.fullPathProvIds.length - 2] : undefined;

  const isBreakoutMode = breakoutTargetingSig.value && selectedBrigs.some((b) => b.encircled);

  const est = evaluateAttackOdds({
    selectedBrigades: selectedBrigs,
    allBrigades: armySnap.brigades,
    armies: armySnap.armies,
    targetProvId,
    playerTag: pTag,
    ctx,
    simTick: simTickSig.value,
    etaDays: preview.totalDays,
    approachProvId,
    isBreakout: isBreakoutMode,
  });
  if (!est) return null;

  const targetProv = getSimProvince(targetProvId);
  const cam = cameraSig.value;
  const avoidState = mapOverlayBoxesSig.value;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const sx = targetProv ? vw * 0.5 + (targetProv.cx - cam.x) * cam.zoom : vw * 0.5;
  const sy = targetProv ? vh * 0.5 + (targetProv.cy - cam.y) * cam.zoom : vh * 0.5;

  const provCounters = avoidState.countersByProv.get(targetProvId);
  let anchorBox: ScreenBox;
  if (provCounters && provCounters.length > 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const c of provCounters) {
      minX = Math.min(minX, c.sx - c.w * 0.5);
      maxX = Math.max(maxX, c.sx + c.w * 0.5);
      minY = Math.min(minY, c.sy - c.h * 0.5);
      maxY = Math.max(maxY, c.sy + c.h * 0.5);
    }
    anchorBox = [minX, minY, maxX, maxY];
  } else if (forcedProvId === null && avoidState.pointer) {
    const { x, y } = avoidState.pointer;
    anchorBox = [x - 14, y - 14, x + 14, y + 14];
  } else {
    anchorBox = [sx - 22, sy - 16, sx + 22, sy + 16];
  }

  const cardW = 248;
  const cardH = Math.max(120, 74 + est.factors.length * 22);
  const stackBarAvoid: ScreenBox = [12, Math.max(0, vh - 270), 366, vh - 110];
  const { left, top } = findAvoidedHoverCardPos({
    anchorBox,
    cardW,
    cardH,
    vw,
    vh,
    avoidCounters: avoidState.counters,
    avoidSeals: avoidState.seals,
    avoidExtra: [stackBarAvoid],
  });

  const defName = getCountryInfo(est.defenderTag).nameZh;

  return (
    <aside
      class="odds-hover-card"
      style={`left:${Math.round(left)}px;top:${Math.round(top)}px;`}
      role="status"
      aria-label="进攻形势预估"
    >
      <div class="odds-head">
        <div class="odds-title-wrap">
          <span class="odds-prov-name">
            {est.isBreakout ? `突围 ${est.targetNameZh}` : `进攻 ${est.targetNameZh}`}
            {est.isBreakout && <span class="odds-breakout-tag">突围 +25%</span>}
          </span>
          <span class="odds-def-meta">
            {defName}守军 {est.defenderCount} 旅 · 约 {est.etaDays} 天抵达
          </span>
        </div>
        <span class={`odds-band-pill is-${est.band.tone}`}>{est.band.labelZh}</span>
      </div>
      <ul class="odds-factor-list">
        {est.factors.map((f) => (
          <li key={f.labelZh} class={`odds-factor is-${f.tone}`}>
            <span class="odds-dot" aria-hidden="true" />
            <span>{f.labelZh}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
