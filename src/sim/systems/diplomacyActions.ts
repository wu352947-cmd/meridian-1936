/**
 * 8 Diplomatic Actions evaluation & execution (Carbon §4.3).
 * Both UI button states/Tooltips and simulation command execution call these exact functions — zero divergence.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { TICKS_PER_DAY } from '../core/ClockCalendar';
import { FIXED_SCALE } from '../core/FixedMath';
import type { SimNationSnapshot } from '../core/SnapshotCodec';
import {
  CRISIS_DELTA_ULTIMATUM,
  CRISIS_THRESHOLD_JOIN_FACTION,
  CRISIS_THRESHOLD_REARM,
  evaluateAcceptScore,
  type ScoredDiploProposal,
} from './diplomacyScoring';
import type { DiplomacySystem } from './diplomacySystem';
import type {
  AcceptScoreBreakdown,
  ActionStatusSnap,
  DiplomacyActionKind,
  LendLeaseEqType,
} from './diplomacyTypes';
import type { WorldPoliticsState } from './worldPoliticsState';

export interface DiploActionHost {
  tick: number;
  playerTag: string;
  crisisPermille: number;
  nations: readonly SimNationSnapshot[];
  politics: WorldPoliticsState;
  areAtWar: (a: string, b: string) => boolean;
  getHostileTagsFor: (tag: string) => Set<string>;
  hasCompletedDirective: (tag: string, id: string) => boolean;
  spendAp: (tag: string, apAmount: number) => boolean;
  addCrisis: (deltaPermille: number) => void;
  addCohesion: (tag: string, deltaPermille: number) => void;
  addReadiness: (tag: string, deltaPermille: number) => void;
  onDispatch: (kind: 'info' | 'alert', textZh: string, focusTag?: string) => void;
}

function sharesEnemy(a: string, b: string, host: DiploActionHost): boolean {
  const foesA = host.getHostileTagsFor(a);
  if (foesA.size === 0) return false;
  const foesB = host.getHostileTagsFor(b);
  for (const f of foesA) if (foesB.has(f)) return true;
  return false;
}

export function evalProposalScore(
  sys: DiplomacySystem,
  proposal: ScoredDiploProposal,
  actorTag: string,
  targetTag: string,
  host: DiploActionHost,
): AcceptScoreBreakdown | null {
  const actor = host.nations.find((n) => n.tag === actorTag);
  const target = host.nations.find((n) => n.tag === targetTag);
  if (!actor || !target) return null;
  const targetUnderThreat =
    sys.ultimatums.some((u) => u.targetTag === targetTag) || host.getHostileTagsFor(targetTag).size > 0;
  const hasAltBuffer =
    host.hasCompletedDirective(actorTag, 'ger_weltpolitik') ||
    host.hasCompletedDirective(actorTag, 'fra_little_entente_east') ||
    host.hasCompletedDirective(actorTag, 'pol_intermarium');
  return evaluateAcceptScore({
    proposal,
    actorTag,
    targetTag,
    actorRegime: actor.regime,
    targetRegime: target.regime,
    opinion: sys.getOpinion(actorTag, targetTag),
    crisisPermille: host.crisisPermille,
    sharesCommonEnemy: sharesEnemy(actorTag, targetTag, host),
    targetUnderThreat,
    targetAtWarWithActor: host.areAtWar(actorTag, targetTag),
    hasAltBufferDirective: hasAltBuffer,
  });
}

export function buildActionsStatus(
  sys: DiplomacySystem,
  actorTag: string,
  targetTag: string,
  host: DiploActionHost,
): ActionStatusSnap[] {
  const actor = host.nations.find((n) => n.tag === actorTag);
  const target = host.nations.find((n) => n.tag === targetTag);
  if (!actor || !target || actorTag === targetTag) return [];

  const ap = Math.floor(actor.apPermille / FIXED_SCALE);
  const atWar = host.areAtWar(actorTag, targetTag);
  const exists = host.politics.countryExists(targetTag);
  const rec = sys.relations.get(actorTag < targetTag ? `${actorTag}:${targetTag}` : `${targetTag}:${actorTag}`);
  const isActorA = actorTag < targetTag;
  const improving = rec ? (isActorA ? rec.improvingByA : rec.improvingByB) : false;
  const impBonus = rec ? (isActorA ? rec.improveBonusA : rec.improveBonusB) : 0;
  const hasNap = host.politics.hasNonAggression(actorTag, targetTag);
  const napDenouncing = rec?.napDenounceReadyTick !== null && rec?.napDenounceReadyTick !== undefined;
  const hasAccess = sys.hasMilAccess(actorTag, targetTag);
  const guaranteed = host.politics.hasGuarantee(actorTag, targetTag);
  const embargoed = sys.isEmbargoed(actorTag, targetTag);
  const hasLl = sys.lendLeases.some((l) => l.senderTag === actorTag && l.recipientTag === targetTag);
  const actorFac = sys.getFaction(actorTag);
  const targetFac = sys.getFaction(targetTag);
  const sameFac = actorFac !== null && targetFac !== null && actorFac.id === targetFac.id;
  const commonFoe = sharesEnemy(actorTag, targetTag, host);
  const op = sys.getOpinion(actorTag, targetTag);
  const activeUlt = sys.ultimatums.find((u) => u.attackerTag === actorTag && u.targetTag === targetTag);

  const out: ActionStatusSnap[] = [];
  // 1. Improve Relations
  out.push(
    improving
      ? { kind: 'stop_improve_relations', labelZh: '撤回外交使团', apCost: 0, enabled: true, active: true, reasonZh: null, scoreBreakdown: null }
      : {
          kind: 'improve_relations',
          labelZh: '派驻使团改善关系',
          apCost: 0,
          enabled: exists && !atWar && impBonus < 60 && ap >= 1,
          reasonZh: !exists ? '目标国已不复存在' : atWar ? '交战中无法改善' : impBonus >= 60 ? '已达使团改善上限 (+60)' : ap < 1 ? '行政点 AP 不足' : null,
          scoreBreakdown: null,
        },
  );
  // 2. Non-Aggression Pact / Denounce
  if (hasNap) {
    const canDenounce = !napDenouncing && host.crisisPermille > 600;
    out.push({
      kind: 'denounce_nap',
      labelZh: napDenouncing ? '互不侵犯撕毁公示中' : '提前 60 日撕毁互不侵犯',
      apCost: 0,
      enabled: canDenounce,
      active: napDenouncing,
      reasonZh: napDenouncing ? '已进入 60 日撕毁公示期' : host.crisisPermille <= 600 ? '需欧洲危机度 > 60%' : null,
      scoreBreakdown: null,
    });
  } else {
    const sc = evalProposalScore(sys, 'non_aggression', actorTag, targetTag, host);
    out.push({
      kind: 'non_aggression',
      labelZh: '缔结互不侵犯条约',
      apCost: 25,
      enabled: exists && !atWar && ap >= 25 && Boolean(sc?.accepted),
      reasonZh: !exists ? '目标国不存在' : atWar ? '交战国不可签约' : ap < 25 ? '需 25 AP' : sc && !sc.accepted ? `对方拒绝 (评分 ${sc.total})` : null,
      scoreBreakdown: sc,
    });
  }
  // 3. Military Access
  const accSc = evalProposalScore(sys, 'military_access', actorTag, targetTag, host);
  out.push({
    kind: 'military_access',
    labelZh: hasAccess ? '已获军事通行权' : '请求军事通行权',
    apCost: 15,
    enabled: exists && !atWar && !hasAccess && ap >= 15 && Boolean(accSc?.accepted),
    active: hasAccess,
    reasonZh: hasAccess ? '已具备借道权限（禁从借道国直接攻敌）' : atWar ? '交战中' : ap < 15 ? '需 15 AP' : accSc && !accSc.accepted ? `对方拒绝 (评分 ${accSc.total})` : null,
    scoreBreakdown: hasAccess ? null : accSc,
  });
  // 4. Independent Guarantee
  const isRepMajor = actor.regime === 'republic' && actor.isMajor;
  const guarOk = exists && !atWar && !guaranteed && !sameFac && isRepMajor && host.crisisPermille >= CRISIS_THRESHOLD_REARM && ap >= 40;
  out.push({
    kind: 'guarantee',
    labelZh: guaranteed ? '已签发独立担保' : '签发独立担保',
    apCost: 40,
    enabled: guarOk,
    active: guaranteed,
    reasonZh: guaranteed ? '正在担保该国独立' : !isRepMajor ? '仅议会宪政大国可签发独立担保' : host.crisisPermille < CRISIS_THRESHOLD_REARM ? '需欧洲危机度 ≥ 25%' : sameFac ? '同阵营盟友已自动联防' : atWar ? '交战中不可担保' : ap < 40 ? '需 40 AP' : null,
    scoreBreakdown: null,
  });
  // 5. Strategic Embargo
  out.push(
    embargoed
      ? { kind: 'lift_embargo', labelZh: '解除战略物资禁运', apCost: 0, enabled: true, active: true, reasonZh: null, scoreBreakdown: null }
      : {
          kind: 'embargo',
          labelZh: '战略物资禁运',
          apCost: 30,
          enabled: exists && !sameFac && op <= -40 && ap >= 30,
          reasonZh: sameFac ? '不可禁运同阵营盟友' : op > -40 ? `需双边关系 ≤ -40（当前 ${op}）` : ap < 30 ? '需 30 AP' : null,
          scoreBreakdown: null,
        },
  );
  // 6. Lend-Lease
  const llAllowed = exists && !atWar && host.getHostileTagsFor(targetTag).size > 0 && (sameFac || commonFoe);
  out.push(
    hasLl
      ? { kind: 'stop_lend_lease', labelZh: '中止租借军需援助', apCost: 0, enabled: true, active: true, reasonZh: null, scoreBreakdown: null }
      : {
          kind: 'lend_lease',
          labelZh: '启动租借军需援助',
          apCost: 0,
          enabled: llAllowed,
          reasonZh: llAllowed ? null : '需目标国处于战时且与我同阵营或对抗共同敌人',
          scoreBreakdown: null,
        },
  );
  // 7. Faction Invite / Join
  if (actorFac && !targetFac) {
    const fSc = evalProposalScore(sys, 'invite_faction', actorTag, targetTag, host);
    out.push({
      kind: 'invite_faction',
      labelZh: `邀约加入「${actorFac.nameZh}」`,
      apCost: 0,
      enabled: exists && !atWar && Boolean(fSc?.accepted),
      reasonZh: atWar ? '交战中' : fSc && !fSc.accepted ? `对方拒绝入盟 (评分 ${fSc.total})` : null,
      scoreBreakdown: fSc,
    });
  } else if (!actorFac && targetFac) {
    const repGate = actor.regime === 'republic' && host.crisisPermille < CRISIS_THRESHOLD_JOIN_FACTION && !commonFoe;
    const fSc = evalProposalScore(sys, 'join_faction', actorTag, targetFac.leaderTag, host);
    out.push({
      kind: 'join_faction',
      labelZh: `申请加入「${targetFac.nameZh}」`,
      apCost: 0,
      enabled: exists && !atWar && !repGate && Boolean(fSc?.accepted),
      reasonZh: repGate ? '宪政国家主动入盟需欧洲危机度 ≥ 75%' : atWar ? '交战中' : fSc && !fSc.accepted ? `盟主拒绝 (评分 ${fSc.total})` : null,
      scoreBreakdown: fSc,
    });
  } else {
    out.push({
      kind: 'invite_faction',
      labelZh: sameFac ? '同属一军事阵营' : '阵营外交互动',
      apCost: 0,
      enabled: false,
      active: sameFac,
      reasonZh: sameFac ? `双方同属「${actorFac?.nameZh}」` : '对方已隶属其他军事阵营',
      scoreBreakdown: null,
    });
  }
  // 8. Start Ultimatum
  const prepDays = actor.regime === 'autocracy' ? 30 : 60;
  const ultBlocked = !exists || atWar || sameFac || hasNap || Boolean(activeUlt) || ap < 50;
  out.push({
    kind: 'start_ultimatum',
    labelZh: activeUlt
      ? host.tick >= activeUlt.readyTick
        ? '通牒期满 · 可立即宣战'
        : `通牒筹备中（余 ${Math.max(1, Math.ceil((activeUlt.readyTick - host.tick) / TICKS_PER_DAY))} 天）`
      : `拟定最后通牒（${prepDays} 天）`,
    apCost: 50,
    enabled: !ultBlocked,
    active: Boolean(activeUlt),
    reasonZh: atWar ? '双方已处于交战状态' : sameFac ? '不可对同阵营盟友下通牒' : hasNap ? '受互不侵犯条约约束，须先提前 60 日撕毁' : activeUlt ? '通牒已发出' : ap < 50 ? '需 50 AP' : null,
    scoreBreakdown: null,
  });
  return out;
}

export function executeDiploAction(
  sys: DiplomacySystem,
  actorTag: string,
  targetTag: string,
  kind: DiplomacyActionKind,
  host: DiploActionHost,
  lendLeaseEq: LendLeaseEqType = 'INF_EQ',
): boolean {
  const status = buildActionsStatus(sys, actorTag, targetTag, host).find((s) => s.kind === kind);
  if (!status || !status.enabled) return false;
  if (status.apCost > 0 && !host.spendAp(actorTag, status.apCost)) return false;

  const rec = sys.getOrCreateRelation(actorTag, targetTag);
  const isActorA = rec.tagA === actorTag;
  const actor = host.nations.find((n) => n.tag === actorTag)!;

  switch (kind) {
    case 'improve_relations':
      if (isActorA) rec.improvingByA = true;
      else rec.improvingByB = true;
      host.onDispatch('info', `已向 ${targetTag} 派驻外交使团改善关系（每日 -0.2 AP，每月 +12）`, targetTag);
      break;
    case 'stop_improve_relations':
      if (isActorA) rec.improvingByA = false;
      else rec.improvingByB = false;
      break;
    case 'non_aggression':
      host.politics.signNonAggression(actorTag, targetTag, host.tick + 365 * TICKS_PER_DAY);
      sys.addOpinion(actorTag, targetTag, 15);
      host.onDispatch('info', `${actorTag} 与 ${targetTag} 签署 12 个月互不侵犯条约`, targetTag);
      break;
    case 'denounce_nap':
      rec.napDenouncedBy = actorTag;
      rec.napDenounceReadyTick = host.tick + 60 * TICKS_PER_DAY;
      host.addCohesion(actorTag, -150); // -15% cohesion penalty
      sys.addOpinion(actorTag, targetTag, -35);
      host.onDispatch('alert', `${actorTag} 公告提前 60 日撕毁对 ${targetTag} 互不侵犯条约（凝聚度 -15%）`, targetTag);
      break;
    case 'military_access':
      sys.setMilAccess(targetTag, actorTag, true);
      host.onDispatch('info', `${targetTag} 批准向 ${actorTag} 开放军事通行权`, targetTag);
      break;
    case 'guarantee':
      host.politics.setGuarantee(actorTag, targetTag);
      sys.addOpinion(actorTag, targetTag, 25);
      host.onDispatch('info', `${actorTag} 正式签发对 ${targetTag} 的独立担保宣言`, targetTag);
      break;
    case 'embargo':
      sys.setEmbargo(actorTag, targetTag, true);
      sys.addOpinion(actorTag, targetTag, -20);
      host.onDispatch('info', `${actorTag} 对 ${targetTag} 实施战略物资禁运，切断钢/油采购`, targetTag);
      break;
    case 'lift_embargo':
      sys.setEmbargo(actorTag, targetTag, false);
      break;
    case 'lend_lease': {
      const amt = lendLeaseEq === 'INF_EQ' ? 500 : lendLeaseEq === 'MOT_EQ' ? 60 : 25;
      sys.lendLeases.push({
        senderTag: actorTag,
        recipientTag: targetTag,
        eqType: lendLeaseEq,
        monthlyAmount: amt,
        lastDeliveryTick: host.tick,
      });
      sys.addOpinion(actorTag, targetTag, 15);
      host.onDispatch('info', `${actorTag} 启动对 ${targetTag} 的月度租借军需援助（每月 ${amt} 件）`, targetTag);
      break;
    }
    case 'stop_lend_lease':
      sys.lendLeases = sys.lendLeases.filter((l) => !(l.senderTag === actorTag && l.recipientTag === targetTag));
      break;
    case 'invite_faction': {
      const f = sys.getFaction(actorTag);
      if (f) {
        sys.joinFaction(targetTag, f.id);
        host.onDispatch('alert', `${targetTag} 接受邀约加入「${f.nameZh}」`, targetTag);
      }
      break;
    }
    case 'join_faction': {
      const tf = sys.getFaction(targetTag);
      if (tf) {
        sys.joinFaction(actorTag, tf.id);
        host.onDispatch('alert', `${actorTag} 正式加入「${tf.nameZh}」`, actorTag);
      }
      break;
    }
    case 'start_ultimatum': {
      const days = actor.regime === 'autocracy' ? 30 : 60;
      sys.ultimatums.push({
        id: sys.nextUltimatumId++,
        attackerTag: actorTag,
        targetTag,
        startTick: host.tick,
        readyTick: host.tick + days * TICKS_PER_DAY,
        daysTotal: days,
      });
      host.addCrisis(CRISIS_DELTA_ULTIMATUM);
      sys.addOpinion(actorTag, targetTag, -40);
      const guars = host.politics.getGuarantorsOf(targetTag);
      const warnSuffix = guars.length > 0 ? `（担保国 ${guars.join('/')} 已收到战争预警）` : '';
      host.onDispatch('alert', `${actorTag} 向 ${targetTag} 拟定最后通牒（${days} 天筹备，危机度 +8%）${warnSuffix}`, targetTag);
      break;
    }
  }
  sys.revision += 1;
  return true;
}
