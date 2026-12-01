/**
 * War Declaration Cascade Preview, Formal Execution & Guarantee Honor/Betrayal (Carbon §4.3).
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { TICKS_PER_DAY } from '../core/ClockCalendar';
import {
  computePowerSummary,
  CRISIS_DELTA_MAJOR_WAR,
  CRISIS_DELTA_MINOR_WAR,
} from './diplomacyScoring';
import { recordWarPairInLedger } from './diplomacyRuntime';
import type { DiplomacySystem } from './diplomacySystem';
import type { DeclareWarPreview } from './diplomacyTypes';
import type { DiploActionHost } from './diplomacyActions';

export interface WarCascadeHost extends DiploActionHost {
  openWarPair: (attackerTag: string, defenderTag: string) => void;
  onPauseForPlayer: () => void;
}

/** Directives that grant historical immediate war claims without a manual ultimatum. */
const HISTORICAL_CLAIMS: ReadonlyArray<{ attacker: string; target: string; directiveId: string }> = [
  { attacker: 'GER', target: 'POL', directiveId: 'ger_danzig_ultimatum' },
  { attacker: 'GER', target: 'SOV', directiveId: 'ger_barbarossa_plan' },
  { attacker: 'SOV', target: 'FIN', directiveId: 'sov_karelia_claim' },
  { attacker: 'ITA', target: 'GRE', directiveId: 'ita_mare_nostrum' },
  { attacker: 'ITA', target: 'YUG', directiveId: 'ita_balkan_ambition' },
];

export function hasHistoricalWarClaim(
  attackerTag: string,
  targetTag: string,
  host: DiploActionHost,
): boolean {
  return HISTORICAL_CLAIMS.some(
    (c) => c.attacker === attackerTag && c.target === targetTag && host.hasCompletedDirective(attackerTag, c.directiveId),
  );
}

export function buildDeclareWarPreview(
  sys: DiplomacySystem,
  attackerTag: string,
  targetTag: string,
  host: DiploActionHost,
): DeclareWarPreview {
  const directEnemies = [targetTag];
  const targetFac = sys.getFaction(targetTag);
  const attackerFac = sys.getFaction(attackerTag);

  const factionAllies: string[] = [];
  if (targetFac) {
    for (const m of targetFac.members) {
      if (
        m !== targetTag &&
        m !== attackerTag &&
        host.politics.countryExists(m) &&
        !sys.capitulated.has(m)
      ) {
        factionAllies.push(m);
      }
    }
  }

  // Independent guarantors of target (and target's faction major members not already listed)
  const guarSet = new Set<string>();
  for (const g of host.politics.getGuarantorsOf(targetTag)) {
    if (
      g !== attackerTag &&
      g !== targetTag &&
      !factionAllies.includes(g) &&
      !sys.areSameFaction(g, attackerTag) &&
      host.politics.countryExists(g) &&
      !sys.capitulated.has(g)
    ) {
      guarSet.add(g);
    }
  }
  const guarantors = [...guarSet].sort();

  const attackerAllies: string[] = [];
  if (attackerFac) {
    for (const m of attackerFac.members) {
      if (m !== attackerTag && m !== targetTag && host.politics.countryExists(m) && !sys.capitulated.has(m)) {
        attackerAllies.push(m);
      }
    }
  }

  const attackerN = host.nations.find((n) => n.tag === attackerTag);
  const targetN = host.nations.find((n) => n.tag === targetTag);
  const involvesMajor =
    Boolean(attackerN?.isMajor) ||
    Boolean(targetN?.isMajor) ||
    [...factionAllies, ...guarantors].some((t) => host.nations.find((n) => n.tag === t)?.isMajor);
  const crisisDeltaPermille = involvesMajor ? CRISIS_DELTA_MAJOR_WAR : CRISIS_DELTA_MINOR_WAR;

  const ult = sys.ultimatums.find((u) => u.attackerTag === attackerTag && u.targetTag === targetTag);
  const histClaim = hasHistoricalWarClaim(attackerTag, targetTag, host);
  const ultReady = Boolean(ult && host.tick >= ult.readyTick);
  const ultimatumDaysLeft = ult && host.tick < ult.readyTick
    ? Math.max(1, Math.ceil((ult.readyTick - host.tick) / TICKS_PER_DAY))
    : 0;

  let blockedReasonZh: string | null = null;
  if (attackerTag === targetTag) blockedReasonZh = '不可对本国宣战';
  else if (!host.politics.countryExists(targetTag)) blockedReasonZh = '目标国家已不存在';
  else if (host.areAtWar(attackerTag, targetTag)) blockedReasonZh = '双方已处于交战状态';
  else if (sys.areSameFaction(attackerTag, targetTag)) blockedReasonZh = '不可对同阵营盟友宣战';
  else if (host.politics.hasNonAggression(attackerTag, targetTag)) {
    blockedReasonZh = '受《互不侵犯条约》约束，须先提前 60 日撕毁';
  } else if (!histClaim && !ultReady) {
    blockedReasonZh = ult
      ? `最后通牒尚在公开筹备中（剩余 ${ultimatumDaysLeft} 天）`
      : '须先拟定最后通牒并完成筹备期（或取得方略历史宣战权）';
  }

  const attackerPower = computePowerSummary([attackerTag, ...attackerAllies], host.nations);
  const defenderPower = computePowerSummary([...directEnemies, ...factionAllies, ...guarantors], host.nations);

  return {
    attackerTag,
    targetTag,
    directEnemies,
    factionAllies: factionAllies.sort(),
    guarantors,
    attackerAllies: attackerAllies.sort(),
    crisisDeltaPermille,
    attackerPower,
    defenderPower,
    blockedReasonZh,
    canDeclareNow: blockedReasonZh === null,
    needsUltimatum: !histClaim && !ult,
    ultimatumDaysLeft,
    hasHistoricalClaim: histClaim,
  };
}

/** Deterministic AI rule for honoring vs betraying a guarantee on the same tick. */
export function decideAiGuaranteeHonor(
  sys: DiplomacySystem,
  guarantorTag: string,
  aggressorTag: string,
  host: DiploActionHost,
): boolean {
  const g = host.nations.find((n) => n.tag === guarantorTag);
  if (!g || !host.politics.countryExists(guarantorTag) || sys.capitulated.has(guarantorTag)) return false;
  if (sys.areSameFaction(guarantorTag, aggressorTag)) return false;
  if (host.politics.hasNonAggression(guarantorTag, aggressorTag)) return false;
  // Honor if cohesion >= 25% (even France at 38% honors guarantees historically)
  return g.cohesionPermille >= 250;
}

export function resolveGuaranteeDecision(
  sys: DiplomacySystem,
  guarantorTag: string,
  victimTag: string,
  aggressorTag: string,
  honor: boolean,
  host: WarCascadeHost,
): boolean {
  if (!host.politics.hasGuarantee(guarantorTag, victimTag)) return false;
  sys.pendingGuaranteeCalls = sys.pendingGuaranteeCalls.filter(
    (c) => !(c.guarantorTag === guarantorTag && c.victimTag === victimTag && c.aggressorTag === aggressorTag),
  );
  if (honor) {
    host.addReadiness(guarantorTag, 100); // +10% mobilization readiness
    host.openWarPair(aggressorTag, guarantorTag);
    recordWarPairInLedger(sys, aggressorTag, guarantorTag, host.tick);
    host.onDispatch('alert', `${guarantorTag} 履行对 ${victimTag} 的独立担保，向 ${aggressorTag} 宣战（动员度 +10%）`, guarantorTag);
  } else {
    host.politics.removeGuarantee(guarantorTag, victimTag);
    host.addCohesion(guarantorTag, -200); // -20% cohesion betrayal penalty
    sys.addOpinion(guarantorTag, victimTag, -50);
    host.onDispatch('alert', `${guarantorTag} 背弃对 ${victimTag} 的独立担保承诺（凝聚度 -20%）`, guarantorTag);
  }
  sys.revision += 1;
  return true;
}

export function executeDeclareWarWithCascade(
  sys: DiplomacySystem,
  attackerTag: string,
  targetTag: string,
  host: WarCascadeHost,
  opts?: { bypassClaimCheck?: boolean; forceAiHonor?: Record<string, boolean> },
): { ok: boolean; preview: DeclareWarPreview; defendersEntered: string[]; guarantorsBetrayed: string[] } {
  const preview = buildDeclareWarPreview(sys, attackerTag, targetTag, host);
  if (!preview.canDeclareNow && !opts?.bypassClaimCheck) {
    return { ok: false, preview, defendersEntered: [], guarantorsBetrayed: [] };
  }
  // Remove consumed ultimatum
  sys.ultimatums = sys.ultimatums.filter((u) => !(u.attackerTag === attackerTag && u.targetTag === targetTag));

  // Direct war + crisis jump
  host.openWarPair(attackerTag, targetTag);
  recordWarPairInLedger(sys, attackerTag, targetTag, host.tick);
  host.addCrisis(preview.crisisDeltaPermille);
  sys.addOpinion(attackerTag, targetTag, -100);
  const defendersEntered: string[] = [targetTag];
  const guarantorsBetrayed: string[] = [];

  // Target's faction allies enter defensively
  for (const ally of preview.factionAllies) {
    host.openWarPair(attackerTag, ally);
    recordWarPairInLedger(sys, attackerTag, ally, host.tick);
    defendersEntered.push(ally);
  }

  // Independent guarantors: player gets urgent call; AI resolves in same tick
  for (const g of preview.guarantors) {
    if (g === host.playerTag && opts?.forceAiHonor?.[g] === undefined) {
      sys.pendingGuaranteeCalls.push({
        id: sys.nextCallId++,
        guarantorTag: g,
        victimTag: targetTag,
        aggressorTag: attackerTag,
        tick: host.tick,
      });
      host.onPauseForPlayer();
    } else {
      const honor = opts?.forceAiHonor?.[g] ?? decideAiGuaranteeHonor(sys, g, attackerTag, host);
      resolveGuaranteeDecision(sys, g, targetTag, attackerTag, honor, host);
      if (honor) defendersEntered.push(g);
      else guarantorsBetrayed.push(g);
    }
  }

  host.onDispatch(
    'alert',
    `${attackerTag} 正式向 ${targetTag} 宣战（危机度 +${Math.round(preview.crisisDeltaPermille / 10)}%，卷入方：${defendersEntered.join('、')}）`,
    targetTag,
  );
  sys.revision += 1;
  return { ok: true, preview, defendersEntered, guarantorsBetrayed };
}
