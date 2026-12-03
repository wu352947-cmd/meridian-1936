/**
 * Single-battle 6-hour tick resolution engine (Carbon §4.9.2–4.9.4).
 * Deterministic slot maintenance, 25% reserve swap, simultaneous fire, parry/crit & armor suppression.
 */
import { tickToDate } from '../core/ClockCalendar';
import { FIXED_SCALE } from '../core/FixedMath';
import type { SeededRng } from '../core/SeededRng';
import { BRIGADE_TEMPLATES, getCombatSlotsForBattle } from '../data/brigadeTemplates';
import { COMBAT_DEFINES, getProvinceFortLevel } from '../data/combatDefines';
import { computeBrigadeEquipmentMultipliers } from '../data/equipmentGenerations';
import { getSimProvince } from '../data/provinces1936';
import { getRiverCrossing, worstRiverCrossing } from '../data/riverCrossings1936';
import type { ArmyState, BrigadeState } from './armyTypes';
import {
  computeAdvantageScore,
  computeUnitCombatBreakdown,
  partitionCombatSlots,
} from './combatMath';
import { runBatchedCombatTick, type FastCombatStatInput } from './combatBatchBuffer';
import type { BattleSlotUnitSnap, CombatUnitBreakdown, ProvinceBattleSnap } from './combatTypes';
import { BREAKOUT_ATTACK_BONUS_PERMILLE } from './encirclementDefines';
import type { EquipmentType } from './industryTypes';
import type { NationModifiers } from './modifierTypes';
import type { BrigadeSupplyEffect } from './supplyTypes';
import { getProvinceSeasonCondition, getWeatherCombatEffect } from './weatherSystem';

export interface ActiveBattleState {
  id: number;
  provinceId: number;
  attackerTag: string;
  defenderTag: string;
  startTick: number;
  fortLevelOverride?: number;
  attackerFromProv: Map<number, number>;
  /** Attacking brigade IDs executing an encircled Breakout order (+25% attack, +15% fail loss). */
  breakoutAttackerIds?: Set<number>;
  attackerFront: number[];
  attackerSupport: number[];
  attackerReserves: number[];
  defenderFront: number[];
  defenderSupport: number[];
  defenderReserves: number[];
  lastSnap: ProvinceBattleSnap | null;
  /** Lightweight per-tick summary fields so full ProvinceBattleSnap builds lazily on UI/finish. */
  lastResolvedTick?: number;
  lastAdvantageScore?: number;
  lastDurationTicks?: number;
  lastAttackDirections?: number;
  lastOriginProvIds?: number[];
}

export interface BattleStepContext {
  getBrigade: (id: number) => BrigadeState | undefined;
  getAllBrigades: () => readonly BrigadeState[];
  getBrigadesInProvince?: (provId: number) => readonly BrigadeState[];
  getArmy: (id: number) => ArmyState | undefined;
  getModifiers: (tag: string) => Readonly<NationModifiers>;
  addCasualties: (tag: string, men: number) => void;
  recordEquipmentLoss: (tag: string, eqType: EquipmentType, units: number, eqGenMilli?: number) => void;
  getSupplyEffect?: (b: BrigadeState) => BrigadeSupplyEffect;
  equipmentGenerationsEnabled?: boolean;
}

function getEffectivePiercing(
  b: BrigadeState,
  mods: Readonly<NationModifiers>,
  equipmentGenerationsEnabled = true,
): number {
  const tmplPrc = BRIGADE_TEMPLATES[b.template].piercing;
  const prcMult =
    equipmentGenerationsEnabled && b.eqGenMilli
      ? computeBrigadeEquipmentMultipliers(b.template, b.eqGenMilli).piercingMult
      : FIXED_SCALE;
  const base = prcMult === FIXED_SCALE ? tmplPrc : Math.floor((tmplPrc * prcMult + 500) / FIXED_SCALE);
  return Math.floor((base * (FIXED_SCALE + mods.anti_tank_piercing)) / FIXED_SCALE);
}

function refreshSideSlots(
  existingFront: number[],
  existingSupport: number[],
  allValidIds: readonly number[],
  getBrig: (id: number) => BrigadeState | undefined,
  maxFront: number,
  maxSupport: number,
  rng: SeededRng,
): { front: number[]; support: number[]; reserves: number[] } {
  const validSet = new Set(allValidIds);
  const front = existingFront.filter((id) => validSet.has(id) && (getBrig(id)?.orgPermille ?? 0) > 0);
  const support = existingSupport.filter((id) => validSet.has(id) && (getBrig(id)?.orgPermille ?? 0) > 0);
  const assigned = new Set([...front, ...support]);
  const pool = allValidIds.filter((id) => !assigned.has(id) && (getBrig(id)?.orgPermille ?? 0) > 0).sort((a, b) => a - b);

  // Fill empty frontline/support slots first
  const rest: number[] = [];
  for (const id of pool) {
    const role = BRIGADE_TEMPLATES[getBrig(id)!.template].role;
    if (role === 'support' && support.length < maxSupport) support.push(id);
    else if (role === 'frontline' && front.length < maxFront) front.push(id);
    else rest.push(id);
  }

  // 25% reserve rotation for exhausted frontline brigades (<15% Org)
  const frontReserves = rest.filter((id) => BRIGADE_TEMPLATES[getBrig(id)!.template].role === 'frontline');
  for (let i = 0; i < front.length && frontReserves.length > 0; i++) {
    const cur = getBrig(front[i]!);
    if (!cur || cur.orgPermille >= COMBAT_DEFINES.lowOrgRotateThresholdPermille) continue;
    if (rng.nextPermille() < COMBAT_DEFINES.baseReserveRotatePermille) {
      const replacement = frontReserves.shift()!;
      const oldId = front[i]!;
      front[i] = replacement;
      const idx = rest.indexOf(replacement);
      if (idx >= 0) rest.splice(idx, 1);
      rest.push(oldId);
    }
  }
  return { front, support, reserves: rest.sort((a, b) => a - b) };
}

export type BattleOutcome = 'ongoing' | 'attacker_won' | 'defender_won';

/** Advance one province battle by 1 deterministic 6-hour tick. */
export function resolveBattleTick(
  battle: ActiveBattleState,
  tick: number,
  rng: SeededRng,
  ctx: BattleStepContext,
): BattleOutcome {
  const prov = getSimProvince(battle.provinceId);
  if (!prov) return 'defender_won';

  // Prune invalid attackers & collect current defenders in province
  const validAtkIds: number[] = [];
  for (const [bid, fromPid] of [...battle.attackerFromProv.entries()]) {
    const b = ctx.getBrigade(bid);
    if (!b || b.owner !== battle.attackerTag || b.retreating || b.orgPermille <= 0 || !prov.neighbors.includes(fromPid)) {
      battle.attackerFromProv.delete(bid);
      if (b && b.inCombatBattleId === battle.id) b.inCombatBattleId = null;
    } else {
      b.inCombatBattleId = battle.id;
      validAtkIds.push(bid);
    }
  }

  const validDefIds: number[] = [];
  const defCandidates = ctx.getBrigadesInProvince
    ? ctx.getBrigadesInProvince(battle.provinceId)
    : ctx.getAllBrigades();
  for (let i = 0; i < defCandidates.length; i++) {
    const b = defCandidates[i]!;
    if (b.provinceId === battle.provinceId && b.owner === battle.defenderTag && !b.retreating && b.orgPermille > 0) {
      b.inCombatBattleId = battle.id;
      validDefIds.push(b.id);
    }
  }
  if (validAtkIds.length === 0) return 'defender_won';
  if (validDefIds.length === 0) return 'attacker_won';

  const originProvs = new Set<number>(validAtkIds.map((id) => battle.attackerFromProv.get(id)!));
  const attackDirections = Math.max(1, originProvs.size);
  const slotCap = getCombatSlotsForBattle(prov.terrain, attackDirections);

  // Initial or refreshed slots
  if (battle.attackerFront.length === 0 && battle.attackerSupport.length === 0) {
    const p = partitionCombatSlots(validAtkIds, (id) => BRIGADE_TEMPLATES[ctx.getBrigade(id)!.template].role, slotCap.frontline, slotCap.support);
    battle.attackerFront = p.frontline;
    battle.attackerSupport = p.support;
    battle.attackerReserves = p.reserves;
  } else {
    const s = refreshSideSlots(battle.attackerFront, battle.attackerSupport, validAtkIds, ctx.getBrigade, slotCap.frontline, slotCap.support, rng);
    battle.attackerFront = s.front;
    battle.attackerSupport = s.support;
    battle.attackerReserves = s.reserves;
  }

  if (battle.defenderFront.length === 0 && battle.defenderSupport.length === 0) {
    const p = partitionCombatSlots(validDefIds, (id) => BRIGADE_TEMPLATES[ctx.getBrigade(id)!.template].role, slotCap.frontline, slotCap.support);
    battle.defenderFront = p.frontline;
    battle.defenderSupport = p.support;
    battle.defenderReserves = p.reserves;
  } else {
    const s = refreshSideSlots(battle.defenderFront, battle.defenderSupport, validDefIds, ctx.getBrigade, slotCap.frontline, slotCap.support, rng);
    battle.defenderFront = s.front;
    battle.defenderSupport = s.support;
    battle.defenderReserves = s.reserves;
  }

  const atkActive = [...battle.attackerFront, ...battle.attackerSupport];
  const defActive = [...battle.defenderFront, ...battle.defenderSupport];
  const atkMods = ctx.getModifiers(battle.attackerTag);
  const defMods = ctx.getModifiers(battle.defenderTag);
  const fortLevel = battle.fortLevelOverride ?? getProvinceFortLevel(battle.provinceId);
  const hasAtkArt = battle.attackerSupport.some((id) => ctx.getBrigade(id)?.template === 'ART');

  const useEqGen = ctx.equipmentGenerationsEnabled !== false;
  const atkMaxPrc = Math.max(0, ...atkActive.map((id) => getEffectivePiercing(ctx.getBrigade(id)!, atkMods, useEqGen)));
  const defMaxPrc = Math.max(0, ...defActive.map((id) => getEffectivePiercing(ctx.getBrigade(id)!, defMods, useEqGen)));

  const isNight = tickToDate(tick).isNight;
  const statScratch: FastCombatStatInput = {
    template: 'INF', strengthPermille: 1000, entrenchPermille: 0, planPermille: 0,
    isAttacking: true, terrain: prov.terrain, river: 'none', fortLevel,
    hasAttackerArtillery: hasAtkArt, hasFrontlineCover: true, enemyMaxPiercing: 0,
    commanderId: null, nationMods: atkMods, supplyMultPermille: FIXED_SCALE,
    weatherMultPermille: FIXED_SCALE, isNight, breakoutBonusPermille: 0,
  };

  const batchRes = runBatchedCombatTick(
    battle.attackerFront,
    battle.attackerSupport,
    battle.defenderFront,
    battle.defenderSupport,
    (bid, isAttacking) => {
      const b = ctx.getBrigade(bid)!;
      const fromPid = isAttacking ? (battle.attackerFromProv.get(bid) ?? b.provinceId) : battle.provinceId;
      const army = b.armyId !== null ? ctx.getArmy(b.armyId) : undefined;
      const sup = ctx.getSupplyEffect?.(b);
      const wfx = getWeatherCombatEffect(battle.provinceId, b.owner, b.template, isAttacking, tick);
      statScratch.template = b.template;
      statScratch.strengthPermille = b.strengthPermille;
      statScratch.entrenchPermille = b.entrenchPermille;
      statScratch.planPermille = b.planPermille;
      statScratch.isAttacking = isAttacking;
      statScratch.river = isAttacking ? getRiverCrossing(fromPid, battle.provinceId) : 'none';
      statScratch.hasFrontlineCover = isAttacking ? battle.attackerFront.length > 0 : battle.defenderFront.length > 0;
      statScratch.enemyMaxPiercing = isAttacking ? defMaxPrc : atkMaxPrc;
      statScratch.commanderId = army?.commanderId ?? null;
      statScratch.nationMods = isAttacking ? atkMods : defMods;
      statScratch.supplyMultPermille = sup ? sup.combatMultPermille : FIXED_SCALE;
      statScratch.weatherMultPermille = wfx.attackMultPermille;
      statScratch.breakoutBonusPermille =
        isAttacking && battle.breakoutAttackerIds?.has(bid) ? BREAKOUT_ATTACK_BONUS_PERMILLE : 0;
      statScratch.eqGenMilli = useEqGen ? b.eqGenMilli : undefined;
      return statScratch;
    },
    rng,
  );

  // Apply accumulated damage & convert 60% strength loss -> casualties, 40% -> equipment destroyed
  for (let i = 0; i < batchRes.totalSlots; i++) {
    const id = batchRes.brigIds[i]!;
    const b = ctx.getBrigade(id)!;
    const oLoss = batchRes.orgDmg[i]!;
    const sLoss = batchRes.strDmg[i]!;
    if (oLoss > 0) b.orgPermille = Math.max(0, b.orgPermille - oLoss);
    if (sLoss > 0) {
      const prevStr = b.strengthPermille;
      b.strengthPermille = Math.max(50, b.strengthPermille - sLoss);
      const actualLoss = prevStr - b.strengthPermille;
      if (actualLoss > 0) {
        const tmpl = BRIGADE_TEMPLATES[b.template];
        const menLost = Math.floor((tmpl.manpower * actualLoss * COMBAT_DEFINES.strLossManpowerSharePermille) / 1_000_000);
        if (menLost > 0) ctx.addCasualties(b.owner, menLost);
        for (const req of tmpl.equipment) {
          const eqLost = Math.floor((req.amount * actualLoss * COMBAT_DEFINES.strLossEquipmentSharePermille) / 1_000_000);
          if (eqLost > 0) {
            ctx.recordEquipmentLoss(b.owner, req.type, eqLost, useEqGen ? (b.eqGenMilli?.[req.type] ?? 0) : 0);
          }
        }
      }
    }
  }

  let atkOrg = 0;
  for (let i = 0; i < atkActive.length; i++) atkOrg += ctx.getBrigade(atkActive[i]!)?.orgPermille ?? 0;
  let defOrg = 0;
  for (let i = 0; i < defActive.length; i++) defOrg += ctx.getBrigade(defActive[i]!)?.orgPermille ?? 0;

  battle.lastResolvedTick = tick;
  battle.lastDurationTicks = Math.max(1, tick - battle.startTick);
  battle.lastAdvantageScore = computeAdvantageScore(batchRes.atkPow, atkOrg, batchRes.defPow, defOrg);
  battle.lastAttackDirections = attackDirections;
  battle.lastOriginProvIds = [...originProvs].sort((a, b) => a - b);
  battle.lastSnap = null; // Materialized lazily by materializeBattleSnap() on finish or snapshot read

  // Check collapse conditions (§4.9.5)
  const defFrontAlive = battle.defenderFront.some((id) => (ctx.getBrigade(id)?.orgPermille ?? 0) > 0);
  const defResAlive = battle.defenderReserves.some((id) => (ctx.getBrigade(id)?.orgPermille ?? 0) > 0);
  const defSupAlive = battle.defenderSupport.some((id) => (ctx.getBrigade(id)?.orgPermille ?? 0) > 0);
  if (!defFrontAlive && !defResAlive && (battle.defenderFront.length > 0 || !defSupAlive)) return 'attacker_won';

  const atkAlive = [...atkActive, ...battle.attackerReserves].some((id) => (ctx.getBrigade(id)?.orgPermille ?? 0) > 0);
  if (!atkAlive) return 'defender_won';

  return 'ongoing';
}

/** Lazily materialize full UI/report ProvinceBattleSnap (only when battle ends or snapshot is requested). */
export function materializeBattleSnap(
  battle: ActiveBattleState,
  ctx: Pick<BattleStepContext, 'getBrigade' | 'getArmy' | 'getModifiers' | 'getSupplyEffect' | 'equipmentGenerationsEnabled'>,
): ProvinceBattleSnap | null {
  if (battle.lastSnap) return battle.lastSnap;
  const tick = battle.lastResolvedTick;
  if (tick === undefined) return null;
  const prov = getSimProvince(battle.provinceId);
  if (!prov) return null;

  const atkActive = [...battle.attackerFront, ...battle.attackerSupport];
  const defActive = [...battle.defenderFront, ...battle.defenderSupport];
  const atkMods = ctx.getModifiers(battle.attackerTag);
  const defMods = ctx.getModifiers(battle.defenderTag);
  const fortLevel = battle.fortLevelOverride ?? getProvinceFortLevel(battle.provinceId);
  const hasAtkArt = battle.attackerSupport.some((id) => ctx.getBrigade(id)?.template === 'ART');
  const useEqGen = ctx.equipmentGenerationsEnabled !== false;
  const atkMaxPrc = Math.max(0, ...atkActive.map((id) => {
    const b = ctx.getBrigade(id);
    return b ? getEffectivePiercing(b, atkMods, useEqGen) : 0;
  }));
  const defMaxPrc = Math.max(0, ...defActive.map((id) => {
    const b = ctx.getBrigade(id);
    return b ? getEffectivePiercing(b, defMods, useEqGen) : 0;
  }));
  const isNight = tickToDate(tick).isNight;
  const originProvIds = battle.lastOriginProvIds ?? [];
  const attackDirections = battle.lastAttackDirections ?? Math.max(1, originProvIds.length);
  const slotCap = getCombatSlotsForBattle(prov.terrain, attackDirections);

  const toSlotSnap = (id: number, isAtk: boolean): BattleSlotUnitSnap | null => {
    const b = ctx.getBrigade(id);
    if (!b) return null;
    const fromPid = isAtk ? (battle.attackerFromProv.get(id) ?? b.provinceId) : battle.provinceId;
    const army = b.armyId !== null ? ctx.getArmy(b.armyId) : undefined;
    const sup = ctx.getSupplyEffect?.(b);
    const wfx = getWeatherCombatEffect(battle.provinceId, b.owner, b.template, isAtk, tick);
    const breakdown: CombatUnitBreakdown = computeUnitCombatBreakdown({
      brigadeId: b.id, nameZh: b.nameZh, template: b.template,
      strengthPermille: b.strengthPermille, entrenchPermille: b.entrenchPermille, planPermille: b.planPermille,
      isAttacking: isAtk, terrain: prov.terrain,
      river: isAtk ? getRiverCrossing(fromPid, battle.provinceId) : 'none',
      fortLevel, hasAttackerArtillery: hasAtkArt,
      hasFrontlineCover: isAtk ? battle.attackerFront.length > 0 : battle.defenderFront.length > 0,
      enemyMaxPiercing: isAtk ? defMaxPrc : atkMaxPrc,
      commanderId: army?.commanderId ?? null, nationMods: isAtk ? atkMods : defMods,
      supply: sup
        ? { multPermille: sup.combatMultPermille, supplyValue: sup.supplyValue, status: sup.status, noteZh: sup.noteZh }
        : { multPermille: FIXED_SCALE, supplyValue: b.supplyValue, status: b.supplyStatus, noteZh: `S=${b.supplyValue} 正常` },
      weather: { multPermille: wfx.attackMultPermille, labelZh: wfx.labelZh, noteZh: wfx.noteZh },
      isNight,
      breakoutBonusPermille: isAtk && battle.breakoutAttackerIds?.has(id) ? BREAKOUT_ATTACK_BONUS_PERMILLE : undefined,
      eqGenMilli: useEqGen ? b.eqGenMilli : undefined,
    });
    return {
      brigadeId: b.id, owner: b.owner, nameZh: b.nameZh, template: b.template,
      role: BRIGADE_TEMPLATES[b.template].role, orgPermille: b.orgPermille, strengthPermille: b.strengthPermille,
      entrenchPermille: b.entrenchPermille, planPermille: b.planPermille, fromProvId: fromPid, breakdown,
    };
  };

  const mapSlots = (ids: readonly number[], isAtk: boolean) =>
    ids.map((id) => toSlotSnap(id, isAtk)).filter((x): x is BattleSlotUnitSnap => x !== null);

  const rivers = originProvIds.map((fp) => getRiverCrossing(fp, battle.provinceId));
  const defEntAvg = defActive.length > 0
    ? Math.round(defActive.reduce((s, id) => s + (ctx.getBrigade(id)?.entrenchPermille ?? 0), 0) / defActive.length)
    : 0;
  const atkPlanAvg = atkActive.length > 0
    ? Math.round(atkActive.reduce((s, id) => s + (ctx.getBrigade(id)?.planPermille ?? 0), 0) / atkActive.length)
    : 0;
  const provSeason = getProvinceSeasonCondition(battle.provinceId, tick);
  const seasonNoteZh = provSeason === 'winter' ? '严冬' : provSeason === 'mud' ? '泥泞' : '晴朗';

  battle.lastSnap = {
    id: battle.id, provinceId: battle.provinceId, provinceNameZh: prov.nameZh, terrain: prov.terrain,
    river: worstRiverCrossing(rivers), fortLevel, attackerTag: battle.attackerTag, defenderTag: battle.defenderTag,
    startTick: battle.startTick, durationTicks: battle.lastDurationTicks ?? Math.max(1, tick - battle.startTick),
    attackDirections, attackerOriginProvIds: originProvIds.slice(),
    maxFrontline: slotCap.frontline, maxSupport: slotCap.support,
    advantageScore: battle.lastAdvantageScore ?? 0,
    attackerFront: mapSlots(battle.attackerFront, true),
    attackerSupport: mapSlots(battle.attackerSupport, true),
    attackerReserves: mapSlots(battle.attackerReserves, true),
    defenderFront: mapSlots(battle.defenderFront, false),
    defenderSupport: mapSlots(battle.defenderSupport, false),
    defenderReserves: mapSlots(battle.defenderReserves, false),
    defenderEntrenchAvgPermille: defEntAvg, attackerPlanAvgPermille: atkPlanAvg,
    isNight, seasonNoteZh,
  };
  return battle.lastSnap;
}
