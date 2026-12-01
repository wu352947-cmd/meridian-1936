/**
 * Hover appraisal slip shown when hovering an attackable hostile province with own brigades selected.
 * Displays qualitative band (大优/优势/均势/劣势/大劣), top 2-3 factors, and estimated march days.
 */
import { getCountryInfo } from '../../data/countries1936';
import { getSimProvince } from '../../sim/data/provinces1936';
import { evaluateAttackOdds } from '../attackOddsHelper';
import { buildOrderAccessContext, buildRoutePreview } from '../combatOrderHelper';
import { cameraSig, hoveredProvSig } from '../mapStore';
import {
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
  });
  if (!est) return null;

  const targetProv = getSimProvince(targetProvId);
  const cam = cameraSig.value;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const sx = targetProv ? vw * 0.5 + (targetProv.cx - cam.x) * cam.zoom : vw * 0.5;
  const sy = targetProv ? vh * 0.5 + (targetProv.cy - cam.y) * cam.zoom : vh * 0.5;
  const left = Math.max(18, Math.min(vw - 268, sx + 34));
  const top = Math.max(66, Math.min(vh - 196, sy - 58));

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
          <span class="odds-prov-name">进攻 {est.targetNameZh}</span>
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
