/**
 * Deterministic Batch 06 LandCombatSystem: War States, Province Control/Occupation,
 * 6-Hour Battle State Machine, Retreat, Encirclement Wipeout & Daily Pocket Scanning.
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import { clampInt, FIXED_SCALE } from '../core/FixedMath';
import type { SeededRng } from '../core/SeededRng';
import { BRIGADE_TEMPLATES } from '../data/brigadeTemplates';
import { COMBAT_DEFINES } from '../data/combatDefines';
import { getEquipmentGenList, getMaxGenIndex } from '../data/equipmentGenerations';
import { getSimProvince, SIM_PROVINCES } from '../data/provinces1936';
import { assignBrigadePath } from './armyMovement';
import type { ArmySystem } from './armySystem';
import type { BrigadeState } from './armyTypes';
import { executeOffensiveArrowsTick, updateBrigadeReadinessTick } from './arrowExecution';
import { buildWipeoutReasons, extractTopBattleFactors } from './battleSummaryHelper';
import { materializeBattleSnap, resolveBattleTick, type ActiveBattleState } from './combatBattleStep';
import type {
  BattleResultSummary,
  CombatSystemSnapshot,
  EncircledPocketSnap,
  EncirclementWarningSnap,
  WipeoutEvent,
} from './combatTypes';
import {
  BREAKOUT_FAIL_EXTRA_LOSS_PERMILLE,
  ENCIRCLED_ORG_LOSS_PERMILLE_PER_DAY,
  ENCIRCLED_SURRENDER_DAYS,
} from './encirclementDefines';
import { scanEncirclementWarnings } from './encirclementWarning';
import type { EquipmentType } from './industryTypes';
import type { NationModifiers } from './modifierTypes';
import { computeEncirclementWipeout, findRetreatProvince, scanEncircledPockets } from './retreatPocket';
import type { BrigadeSupplyEffect } from './supplyTypes';

export interface CombatTickAdapter {
  getModifiers: (tag: string) => Readonly<NationModifiers>;
  addCasualties: (tag: string, men: number) => void;
  refundEquipment: (tag: string, eqType: EquipmentType, units: number, genIndex?: number) => void;
  getMaxUnlockedGen?: (tag: string, eqType: EquipmentType) => number;
  onDispatch?: (kind: 'info' | 'alert', textZh: string, focusTag?: string) => void;
  getSupplyEffect?: (b: BrigadeState) => BrigadeSupplyEffect;
  onControllerChanged?: (provId: number, newController: string, tick: number) => void;
  onBrigadesWipedOut?: (victorTag: string, victimTag: string, count: number) => void;
  equipmentGenerationsEnabled?: boolean;
}

function warKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export class LandCombatSystem {
  private wars = new Set<string>();
  private controllers = new Map<number, string>();
  private ownerLookup: ((provId: number) => string) | null = null;
  private onTraversalRulesChanged: (() => void) | null = null;
  private fortOverrides = new Map<number, number>();
  private battles = new Map<number, ActiveBattleState>();
  private sortedBattleProvIds: number[] = [];
  private battleOrderDirty = false;
  private pockets: EncircledPocketSnap[] = [];
  private warnings: EncirclementWarningSnap[] = [];
  private notifiedWarningKeys = new Set<string>();
  private recentWipeouts: WipeoutEvent[] = [];
  private recentBattleResults: BattleResultSummary[] = [];
  private battleCasualties = new Map<number, { atkMen: number; defMen: number }>();
  private destroyedEq = new Map<string, Partial<Record<EquipmentType, number>>>();
  private destroyedEqByGen = new Map<string, Partial<Record<EquipmentType, number[]>>>();
  private nextBattleId = 1;
  private nextWipeoutId = 1;
  private nextResultId = 1;
  private lastArmyRef: ArmySystem | null = null;
  private lastModsLookup: ((tag: string) => Readonly<NationModifiers>) | null = null;
  private lastSupplyLookup: ((b: BrigadeState) => BrigadeSupplyEffect) | undefined = undefined;
  private lastEqGenEnabled = true;

  reset(): void {
    this.wars.clear();
    this.controllers.clear();
    this.fortOverrides.clear();
    this.battles.clear();
    this.sortedBattleProvIds.length = 0;
    this.battleOrderDirty = false;
    this.pockets = [];
    this.warnings = [];
    this.notifiedWarningKeys.clear();
    this.recentWipeouts = [];
    this.recentBattleResults = [];
    this.battleCasualties.clear();
    this.destroyedEq.clear();
    this.destroyedEqByGen.clear();
    this.nextBattleId = 1;
    this.nextWipeoutId = 1;
    this.nextResultId = 1;
  }

  setOwnerLookup(fn: (provId: number) => string): void {
    this.ownerLookup = fn;
  }

  setTraversalRulesListener(fn: () => void): void {
    this.onTraversalRulesChanged = fn;
  }

  declareWar(tagA: string, tagB: string): void {
    if (!tagA || !tagB || tagA === tagB) return;
    const k = warKey(tagA, tagB);
    if (!this.wars.has(k)) {
      this.wars.add(k);
      this.onTraversalRulesChanged?.();
    }
  }

  whitePeace(tagA: string, tagB: string, army?: ArmySystem): void {
    if (!tagA || !tagB || tagA === tagB) return;
    this.wars.delete(warKey(tagA, tagB));
    // End active battles between tagA and tagB and restore non-ceded occupations
    for (const [pid, b] of [...this.battles.entries()]) {
      const match =
        (b.attackerTag === tagA && b.defenderTag === tagB) ||
        (b.attackerTag === tagB && b.defenderTag === tagA);
      if (match) {
        if (army) {
          for (const br of army.getAllBrigades()) {
            if (br.inCombatBattleId === b.id) br.inCombatBattleId = null;
          }
        }
        this.battles.delete(pid);
        this.battleOrderDirty = true;
      }
    }
    for (const [pid, ctrl] of [...this.controllers.entries()]) {
      const owner = this.getOwnerOf(pid);
      if ((ctrl === tagA && owner === tagB) || (ctrl === tagB && owner === tagA)) {
        this.controllers.delete(pid);
      }
    }
    this.onTraversalRulesChanged?.();
  }

  private getOwnerOf(provId: number): string {
    return this.ownerLookup ? this.ownerLookup(provId) : (getSimProvince(provId)?.owner ?? '');
  }

  areAtWar = (tagA: string, tagB: string): boolean => {
    if (!tagA || !tagB || tagA === tagB) return false;
    return this.wars.has(warKey(tagA, tagB));
  };

  getHostileTagsFor(tag: string): Set<string> {
    const out = new Set<string>();
    for (const k of this.wars) {
      const [a, b] = k.split(':') as [string, string];
      if (a === tag) out.add(b);
      else if (b === tag) out.add(a);
    }
    return out;
  }

  getAtWarTags(): Set<string> {
    const out = new Set<string>();
    for (const k of this.wars) {
      const [a, b] = k.split(':') as [string, string];
      if (a) out.add(a);
      if (b) out.add(b);
    }
    return out;
  }

  getController = (provId: number): string => {
    return this.controllers.get(provId) ?? this.getOwnerOf(provId);
  };

  setController(provId: number, newController: string): void {
    const owner = this.getOwnerOf(provId);
    if (!owner) return;
    const prev = this.getController(provId);
    if (owner === newController) this.controllers.delete(provId);
    else this.controllers.set(provId, newController);
    if (prev !== newController) this.onTraversalRulesChanged?.();
  }

  clearControllerOverride(provId: number): void {
    if (this.controllers.delete(provId)) this.onTraversalRulesChanged?.();
  }

  setFortLevelOverride(provId: number, level: number): void {
    this.fortOverrides.set(provId, Math.max(0, Math.min(5, Math.trunc(level))));
  }

  /** Start or join a province attack; returns 'occupy_empty' if no defenders hold targetProvId. */
  startOrJoinAttack(
    brigade: BrigadeState,
    targetProvId: number,
    tick: number,
    army: ArmySystem,
  ): 'started' | 'occupy_empty' | 'invalid' {
    const cur = getSimProvince(brigade.provinceId);
    const tgt = getSimProvince(targetProvId);
    if (!cur || !tgt || !cur.neighbors.includes(targetProvId)) return 'invalid';
    const defTag = this.getController(targetProvId);
    if (!this.areAtWar(brigade.owner, defTag)) return 'invalid';

    const defenders = army
      .getBrigadesInProvince(targetProvId)
      .filter((b) => b.provinceId === targetProvId && b.owner === defTag && !b.retreating && b.orgPermille > 0);
    if (defenders.length === 0 && !this.battles.has(targetProvId)) return 'occupy_empty';

    let battle = this.battles.get(targetProvId);
    if (!battle) {
      battle = {
        id: this.nextBattleId++,
        provinceId: targetProvId,
        attackerTag: brigade.owner,
        defenderTag: defTag,
        startTick: tick,
        fortLevelOverride: this.fortOverrides.get(targetProvId),
        attackerFromProv: new Map(),
        breakoutAttackerIds: new Set(),
        attackerFront: [],
        attackerSupport: [],
        attackerReserves: [],
        defenderFront: [],
        defenderSupport: [],
        defenderReserves: [],
        lastSnap: null,
      };
      this.battles.set(targetProvId, battle);
      this.battleOrderDirty = true;
    }
    if (battle.attackerTag !== brigade.owner) return 'invalid';

    battle.attackerFromProv.set(brigade.id, brigade.provinceId);
    brigade.inCombatBattleId = battle.id;
    brigade.entrenchPermille = 0;
    return 'started';
  }

  /**
   * Execute a Breakout attack for encircled brigades toward an adjacent enemy-controlled province
   * (Combat Batch B §5). Strictly validates each brigade is currently encircled.
   */
  orderBreakout(
    owner: string,
    brigadeIds: readonly number[],
    targetProvId: number,
    tick: number,
    army: ArmySystem,
    adapter: CombatTickAdapter,
  ): number {
    const tgt = getSimProvince(targetProvId);
    if (!tgt) return 0;
    const defTag = this.getController(targetProvId);
    if (!this.areAtWar(owner, defTag)) return 0;

    const eligible = brigadeIds
      .map((id) => army.getBrigade(id))
      .filter((b): b is BrigadeState => {
        if (!b || b.owner !== owner || !b.encircled || b.retreating || b.orgPermille <= 0) return false;
        const cur = getSimProvince(b.provinceId);
        return Boolean(cur && cur.neighbors.includes(targetProvId));
      })
      .sort((a, b) => a.id - b.id);
    if (eligible.length === 0) return 0;

    let launched = 0;
    const hostile = this.getHostileTagsFor(owner);
    const baseSpeedMod = adapter.getModifiers(owner).army_speed;

    for (const b of eligible) {
      b.manualOverride = true;
      const res = this.startOrJoinAttack(b, targetProvId, tick, army);
      if (res === 'started') {
        const battle = this.battles.get(targetProvId);
        if (battle) {
          if (!battle.breakoutAttackerIds) battle.breakoutAttackerIds = new Set();
          battle.breakoutAttackerIds.add(b.id);
        }
        launched += 1;
      } else if (res === 'occupy_empty') {
        const spd = army.getArmySpeedMod(b.owner, b.armyId, baseSpeedMod);
        if (assignBrigadePath(b, targetProvId, spd, true, hostile, this.getController, undefined, undefined, army.pathCache)) {
          launched += 1;
        }
      }
    }
    if (launched > 0) {
      adapter.onDispatch?.(
        'info',
        `突围作战打响！${launched} 支被围旅向 ${tgt.nameZh} 发起突围攻势（攻击 +25%）`,
        owner,
      );
    }
    return launched;
  }

  private getSortedBattleProvIds(): readonly number[] {
    if (this.battleOrderDirty) {
      this.sortedBattleProvIds.length = 0;
      for (const pid of this.battles.keys()) this.sortedBattleProvIds.push(pid);
      this.sortedBattleProvIds.sort((a, b) => a - b);
      this.battleOrderDirty = false;
    }
    return this.sortedBattleProvIds;
  }

  /** Advance readiness, offensive arrow attacks, and all active province battles by 1 tick. */
  stepTick(tick: number, rng: SeededRng, army: ArmySystem, adapter: CombatTickAdapter): boolean {
    let changed = false;
    const activeTracker = army.activeTracker;
    const reorgIds = army.getReorganizingDivisionIds();
    const activeReadiness = activeTracker.collectReadiness(army.getAllBrigades(), army.getAllArmies(), reorgIds);
    if (activeReadiness.length > 0) {
      updateBrigadeReadinessTick(
        activeReadiness,
        (id) => army.getArmy(id),
        tick,
        activeTracker.entrenchCapByArmy,
        activeTracker.frontSetByArmy,
        reorgIds,
      );
    }

    if (this.wars.size === 0 && this.battles.size === 0) return changed;

    this.lastArmyRef = army;
    this.lastModsLookup = adapter.getModifiers;
    this.lastSupplyLookup = adapter.getSupplyEffect;
    this.lastEqGenEnabled = adapter.equipmentGenerationsEnabled !== false;
    army.beginSpatialIndex();
    try {
      if (this.wars.size > 0) {
        executeOffensiveArrowsTick(army.getAllArmies(), (id) => army.getBrigade(id), {
          getController: this.getController,
          areAtWar: this.areAtWar,
          tick,
          rng,
          onInitiateAttack: (b, targetPid) => {
            const res = this.startOrJoinAttack(b, targetPid, tick, army);
            if (res === 'occupy_empty') {
              const spd = army.getArmySpeedMod(b.owner, b.armyId, adapter.getModifiers(b.owner).army_speed);
              assignBrigadePath(b, targetPid, spd, false, this.getHostileTagsFor(b.owner), this.getController, undefined, undefined, army.pathCache);
            }
            if (res !== 'invalid') changed = true;
          },
        });
      }

      if (this.battles.size === 0) return changed;

      const activeProvIds = new Set<number>(this.battles.keys());
      const provSnapshot = this.getSortedBattleProvIds().slice();
      const getBrig = (id: number) => army.getBrigade(id);
      const getAllBrigs = () => army.getAllBrigades();
      const getInProv = (pid: number) => army.getBrigadesInProvince(pid);
      const getArmy = (id: number) => army.getArmy(id);

      for (let i = 0; i < provSnapshot.length; i++) {
        const provId = provSnapshot[i]!;
        const battle = this.battles.get(provId);
        if (!battle) continue;
        const casRec = this.battleCasualties.get(battle.id) ?? { atkMen: 0, defMen: 0 };
        this.battleCasualties.set(battle.id, casRec);
        const outcome = resolveBattleTick(battle, tick, rng, {
          getBrigade: getBrig,
          getAllBrigades: getAllBrigs,
          getBrigadesInProvince: getInProv,
          getArmy,
          getModifiers: adapter.getModifiers,
          addCasualties: (tag, men) => {
            if (tag === battle.attackerTag) casRec.atkMen += men;
            else if (tag === battle.defenderTag) casRec.defMen += men;
            adapter.addCasualties(tag, men);
          },
          getSupplyEffect: adapter.getSupplyEffect,
          equipmentGenerationsEnabled: adapter.equipmentGenerationsEnabled,
          recordEquipmentLoss: (tag, eq, u, eqGenMilli) => {
            this.recordEquipmentLossInternal(tag, eq, u, adapter.equipmentGenerationsEnabled !== false ? (eqGenMilli ?? 0) : 0);
          },
        });
        changed = true;
        if (outcome !== 'ongoing') {
          this.finishBattle(battle, outcome, tick, army, activeProvIds, adapter);
          army.refreshSpatialIndex();
        }
      }
      return changed;
    } finally {
      army.endSpatialIndex();
    }
  }

  private finishBattle(
    battle: ActiveBattleState,
    outcome: 'attacker_won' | 'defender_won',
    tick: number,
    army: ArmySystem,
    activeProvIds: Set<number>,
    adapter: CombatTickAdapter,
  ): void {
    this.battles.delete(battle.provinceId);
    this.battleOrderDirty = true;
    activeProvIds.delete(battle.provinceId);

    const attackers = [...battle.attackerFromProv.keys()]
      .map((id) => army.getBrigade(id))
      .filter((b): b is BrigadeState => b !== undefined);
    const defenders = army
      .getBrigadesInProvince(battle.provinceId)
      .filter((b) => b.provinceId === battle.provinceId && b.owner === battle.defenderTag);

    for (const a of attackers) if (a.inCombatBattleId === battle.id) a.inCombatBattleId = null;
    for (const d of defenders) if (d.inCombatBattleId === battle.id) d.inCombatBattleId = null;

    const casRec = this.battleCasualties.get(battle.id) ?? { atkMen: 0, defMen: 0 };
    this.battleCasualties.delete(battle.id);
    const provName = getSimProvince(battle.provinceId)?.nameZh ?? `#${battle.provinceId}`;
    const atkOrgEndAvgPct =
      attackers.length > 0
        ? Math.round(attackers.reduce((s, a) => s + a.orgPermille, 0) / (attackers.length * 10))
        : 0;
    const defOrgEndAvgPct =
      defenders.length > 0
        ? Math.round(defenders.reduce((s, d) => s + d.orgPermille, 0) / (defenders.length * 10))
        : 0;
    const defHadZeroSupply = defenders.some((d) => d.supplyStatus === 'starving' || d.supplyValue === 0);
    const maxDefEncircledDays = defenders.reduce((m, d) => Math.max(m, d.encircledDays), 0);

    const recordSummary = (
      isWipeout: boolean,
      wipeoutBrigades: number,
      extraDefMenLost: number,
      equipmentCaptured?: Partial<Record<EquipmentType, number>>,
    ) => {
      const snap =
        battle.lastSnap ??
        materializeBattleSnap(battle, {
          getBrigade: (id) => army.getBrigade(id),
          getArmy: (id) => army.getArmy(id),
          getModifiers: adapter.getModifiers,
          getSupplyEffect: adapter.getSupplyEffect,
          equipmentGenerationsEnabled: adapter.equipmentGenerationsEnabled,
        });
      const summary: BattleResultSummary = {
        id: this.nextResultId++,
        tick,
        provinceId: battle.provinceId,
        provinceNameZh: provName,
        attackerTag: battle.attackerTag,
        defenderTag: battle.defenderTag,
        victorTag: outcome === 'attacker_won' ? battle.attackerTag : battle.defenderTag,
        attackerWon: outcome === 'attacker_won',
        isWipeout,
        wipeoutBrigades,
        attackDirections: snap?.attackDirections ?? Math.max(1, new Set(battle.attackerFromProv.values()).size),
        attackerManpowerLost: casRec.atkMen,
        defenderManpowerLost: casRec.defMen + extraDefMenLost,
        attackerOrgEndAvgPct: atkOrgEndAvgPct,
        defenderOrgEndAvgPct: isWipeout ? 0 : defOrgEndAvgPct,
        topFactors: extractTopBattleFactors(snap, battle.attackerTag),
        wipeoutReasonsZh: isWipeout ? buildWipeoutReasons(snap, defHadZeroSupply, maxDefEncircledDays) : [],
        ...(equipmentCaptured ? { equipmentCaptured } : {}),
        ...(isWipeout && maxDefEncircledDays > 0 ? { encircledDays: maxDefEncircledDays } : {}),
        finalBattleSnap: snap,
      };
      this.recentBattleResults.unshift(summary);
      if (this.recentBattleResults.length > 8) this.recentBattleResults.length = 8;
    };

    if (outcome === 'defender_won') {
      let breakoutFailedCount = 0;
      for (const a of attackers) {
        a.path = [];
        a.moveTargetProvId = null;
        if (battle.breakoutAttackerIds?.has(a.id)) {
          breakoutFailedCount += 1;
          const prevStr = a.strengthPermille;
          a.strengthPermille = Math.max(50, a.strengthPermille - BREAKOUT_FAIL_EXTRA_LOSS_PERMILLE);
          a.orgPermille = Math.max(0, a.orgPermille - BREAKOUT_FAIL_EXTRA_LOSS_PERMILLE);
          const extraStrLoss = prevStr - a.strengthPermille;
          if (extraStrLoss > 0) {
            const tmpl = BRIGADE_TEMPLATES[a.template];
            const extraMen = Math.floor(
              (tmpl.manpower * extraStrLoss * COMBAT_DEFINES.strLossManpowerSharePermille) / 1_000_000,
            );
            if (extraMen > 0) {
              casRec.atkMen += extraMen;
              adapter.addCasualties(a.owner, extraMen);
            }
            for (const req of tmpl.equipment) {
              const eqLost = Math.floor(
                (req.amount * extraStrLoss * COMBAT_DEFINES.strLossEquipmentSharePermille) / 1_000_000,
              );
              if (eqLost > 0) {
                const gm = adapter.equipmentGenerationsEnabled !== false ? (a.eqGenMilli?.[req.type] ?? 0) : 0;
                this.recordEquipmentLossInternal(a.owner, req.type, eqLost, gm);
              }
            }
          }
        }
      }
      if (breakoutFailedCount > 0) {
        adapter.onDispatch?.(
          'alert',
          `突围受挫！${provName} 方向突围失利，${breakoutFailedCount} 旅蒙受额外 15% 损失`,
          battle.attackerTag,
        );
      }
      recordSummary(false, 0, 0);
      return;
    }

    // Attacker won: retreat defenders or wipe out if encircled
    const retreatTarget = findRetreatProvince(battle.provinceId, battle.defenderTag, this.getController, activeProvIds);

    if (retreatTarget !== null) {
      const spdMod = adapter.getModifiers(battle.defenderTag).army_speed;
      for (const d of defenders) {
        d.orgPermille = Math.max(50, d.orgPermille);
        d.entrenchPermille = 0;
        d.planPermille = 0;
        d.manualOverride = false;
        const ok = assignBrigadePath(d, retreatTarget, spdMod, false, undefined, this.getController, undefined, undefined, army.pathCache);
        if (ok) d.retreating = true;
        else d.provinceId = retreatTarget;
      }
      recordSummary(false, 0, 0);
    } else if (defenders.length > 0) {
      const loot = computeEncirclementWipeout(defenders);
      adapter.addCasualties(battle.defenderTag, loot.manpowerLost);
      this.creditCapturedLoot(battle.attackerTag, loot.equipmentCapturedByGen, adapter);
      for (const d of defenders) army.removeBrigade(d.id);
      const ev: WipeoutEvent = {
        id: this.nextWipeoutId++,
        tick,
        provinceId: battle.provinceId,
        provinceNameZh: provName,
        victimTag: battle.defenderTag,
        victorTag: battle.attackerTag,
        brigadeCount: defenders.length,
        manpowerLost: loot.manpowerLost,
        equipmentCaptured: loot.equipmentCaptured,
      };
      this.recentWipeouts.unshift(ev);
      if (this.recentWipeouts.length > 8) this.recentWipeouts.length = 8;
      adapter.onBrigadesWipedOut?.(battle.attackerTag, battle.defenderTag, defenders.length);
      adapter.onDispatch?.('alert', `合围歼灭！在${provName}全歼敌军 ${defenders.length} 旅并缴获 15% 装备`, battle.attackerTag);
      recordSummary(true, defenders.length, loot.manpowerLost, loot.equipmentCaptured);
    } else {
      recordSummary(false, 0, 0);
    }

    // Advance vanguard attackers into conquered province & flip controller
    this.setController(battle.provinceId, battle.attackerTag);
    adapter.onControllerChanged?.(battle.provinceId, battle.attackerTag, tick);
    const vanguards = attackers.filter((a) => a.orgPermille > 0);
    const moveList = vanguards.slice(0, Math.max(1, Math.min(4, vanguards.length)));
    for (const a of moveList) {
      a.provinceId = battle.provinceId;
      a.path = a.path.filter((pid) => pid !== battle.provinceId);
      if (a.path.length === 0) {
        a.moveTargetProvId = null;
        a.manualOverride = false;
      }
      a.moveProgressFixed = 0;
      a.moveEdgeCostFixed = 0;
    }
    army.refreshFrontlines(this.getController);
    this.scanPockets(army);
  }

  scanPockets(army: ArmySystem): void {
    const warTags = this.getAtWarTags();
    if (warTags.size === 0) {
      this.pockets = [];
      for (const b of army.getAllBrigades()) {
        if (b.encircled || b.encircledDays > 0) {
          b.encircled = false;
          b.encircledDays = 0;
        }
      }
      return;
    }
    this.pockets = scanEncircledPockets(army.getAllBrigades(), this.getController, warTags, this.areAtWar);
    const trappedIds = new Set<number>();
    for (const pk of this.pockets) {
      for (const bid of pk.brigadeIds) trappedIds.add(bid);
    }
    for (const b of army.getAllBrigades()) {
      if (trappedIds.has(b.id)) {
        b.encircled = true;
      } else if (b.encircled || b.encircledDays > 0) {
        // Leaving a pocket clears encirclement state and countdown immediately
        b.encircled = false;
        b.encircledDays = 0;
      }
    }
  }

  /**
   * Daily encirclement pressure tick (Combat Batch B):
   * - Encircled brigades lose ENCIRCLED_ORG_LOSS_PERMILLE_PER_DAY (-3%/day) and increment encircledDays.
   * - Brigades reaching ENCIRCLED_SURRENDER_DAYS (6 days) or 0 org with no retreat surrender/wipe out
   *   via computeEncirclementWipeout (15% equipment capture) and emit a 3-line wipeout report card.
   */
  stepDailyEncirclement(tick: number, army: ArmySystem, adapter: CombatTickAdapter): boolean {
    this.scanPockets(army);
    if (this.pockets.length === 0) return false;

    const activeProvIds = new Set<number>(this.battles.keys());
    let anyWipeout = false;

    for (const pocket of this.pockets) {
      const brigs = pocket.brigadeIds
        .map((id) => army.getBrigade(id))
        .filter((b): b is BrigadeState => b !== undefined)
        .sort((a, b) => a.id - b.id);
      if (brigs.length === 0) continue;

      for (const b of brigs) {
        b.encircled = true;
        b.encircledDays += 1;
        b.orgPermille = Math.max(0, b.orgPermille - ENCIRCLED_ORG_LOSS_PERMILLE_PER_DAY);
      }

      const doomed = brigs.filter(
        (b) =>
          b.encircledDays >= ENCIRCLED_SURRENDER_DAYS ||
          (b.orgPermille <= 0 &&
            findRetreatProvince(b.provinceId, b.owner, this.getController, activeProvIds) === null),
      );
      if (doomed.length === 0) continue;

      anyWipeout = true;
      const victorTag =
        pocket.surroundingTag || [...this.getHostileTagsFor(pocket.owner)].sort()[0] || '';
      const loot = computeEncirclementWipeout(doomed);
      adapter.addCasualties(pocket.owner, loot.manpowerLost);
      if (victorTag) {
        this.creditCapturedLoot(victorTag, loot.equipmentCapturedByGen, adapter);
      }

      const maxDays = doomed.reduce((m, d) => Math.max(m, d.encircledDays), 0);
      const hadZeroSupply = doomed.some((d) => d.supplyStatus === 'starving' || d.supplyValue === 0);
      const mainProvId = doomed[0]!.provinceId;
      const provName = getSimProvince(mainProvId)?.nameZh ?? `#${mainProvId}`;

      // Count distinct enemy border provinces surrounding the pocket for pincer direction context
      const besiegerProvs = new Set<number>();
      for (const pid of pocket.provinceIds) {
        const p = getSimProvince(pid);
        if (!p) continue;
        for (const nid of p.neighbors) {
          if (this.areAtWar(pocket.owner, this.getController(nid))) besiegerProvs.add(nid);
        }
      }
      const pincerDirs = Math.min(4, Math.max(2, besiegerProvs.size));

      for (const d of doomed) {
        if (d.inCombatBattleId !== null) {
          const bt = this.battles.get(d.provinceId);
          if (bt && bt.id === d.inCombatBattleId) {
            bt.defenderFront = bt.defenderFront.filter((id) => id !== d.id);
            bt.defenderSupport = bt.defenderSupport.filter((id) => id !== d.id);
            bt.defenderReserves = bt.defenderReserves.filter((id) => id !== d.id);
          }
          d.inCombatBattleId = null;
        }
        army.removeBrigade(d.id);
      }

      // Flip now-unoccupied pocket provinces to besieging victor
      if (victorTag) {
        for (const pid of pocket.provinceIds) {
          const remaining = army
            .getAllBrigades()
            .some((b) => b.provinceId === pid && b.owner === pocket.owner);
          if (!remaining) {
            const bt = this.battles.get(pid);
            if (bt) {
              for (const aid of bt.attackerFromProv.keys()) {
                const ab = army.getBrigade(aid);
                if (ab && ab.inCombatBattleId === bt.id) ab.inCombatBattleId = null;
              }
              this.battles.delete(pid);
              this.battleOrderDirty = true;
            }
            this.setController(pid, victorTag);
            adapter.onControllerChanged?.(pid, victorTag, tick);
          }
        }
      }

      const ev: WipeoutEvent = {
        id: this.nextWipeoutId++,
        tick,
        provinceId: mainProvId,
        provinceNameZh: provName,
        victimTag: pocket.owner,
        victorTag,
        brigadeCount: doomed.length,
        manpowerLost: loot.manpowerLost,
        equipmentCaptured: loot.equipmentCaptured,
      };
      this.recentWipeouts.unshift(ev);
      if (this.recentWipeouts.length > 8) this.recentWipeouts.length = 8;

      const reasons: string[] = [];
      if (maxDays > 0) reasons.push(`合围 ${maxDays} 天`);
      if (hadZeroSupply) reasons.push('断补给');
      reasons.push('无路可退');
      if (pincerDirs >= 2) reasons.push(`${pincerDirs}向合围`);

      const summary: BattleResultSummary = {
        id: this.nextResultId++,
        tick,
        provinceId: mainProvId,
        provinceNameZh: provName,
        attackerTag: victorTag,
        defenderTag: pocket.owner,
        victorTag,
        attackerWon: true,
        isWipeout: true,
        wipeoutBrigades: doomed.length,
        attackDirections: pincerDirs,
        attackerManpowerLost: 0,
        defenderManpowerLost: loot.manpowerLost,
        attackerOrgEndAvgPct: 100,
        defenderOrgEndAvgPct: 0,
        topFactors: [],
        wipeoutReasonsZh: reasons,
        equipmentCaptured: { ...loot.equipmentCaptured },
        encircledDays: maxDays,
        finalBattleSnap: null,
      };
      this.recentBattleResults.unshift(summary);
      if (this.recentBattleResults.length > 8) this.recentBattleResults.length = 8;

      if (victorTag) {
        adapter.onBrigadesWipedOut?.(victorTag, pocket.owner, doomed.length);
        adapter.onDispatch?.(
          'alert',
          `合围歼灭！${provName}口袋敌军 ${doomed.length} 旅被围 ${maxDays} 天后覆灭，缴获 15% 装备`,
          victorTag,
        );
      }
    }

    if (anyWipeout) army.refreshFrontlines(this.getController);
    // Re-scan so remaining pockets reflect updated maxEncircledDays & remainingDays
    this.scanPockets(army);
    return true;
  }

  /** Daily scan for impending encirclement bottlenecks (<= ENCIRCLE_WARNING_MAX_GAP captures). */
  scanWarnings(
    army: ArmySystem,
    playerTag?: string,
    onDispatch?: CombatTickAdapter['onDispatch'],
  ): EncirclementWarningSnap[] {
    const warTags = this.getAtWarTags();
    if (warTags.size === 0) {
      this.warnings = [];
      this.notifiedWarningKeys.clear();
      return this.warnings;
    }
    this.warnings = scanEncirclementWarnings(army.getAllBrigades(), this.getController, warTags, this.areAtWar);
    const activeKeys = new Set<string>();
    for (const w of this.warnings) {
      const k = `${w.victimTag}:${w.gapProvId}:${w.brigadeCount}`;
      activeKeys.add(k);
      if (playerTag && onDispatch && !this.notifiedWarningKeys.has(k)) {
        if (w.victimTag === playerTag) {
          onDispatch(
            'alert',
            `合围预警：再失 ${w.gapProvNameZh}（${w.gapCount} 省），${w.brigadeCount} 旅将被合围！`,
            playerTag,
          );
        } else if (w.attackerTag === playerTag) {
          onDispatch(
            'info',
            `合围战机：再占 ${w.gapProvNameZh}（${w.gapCount} 省）即合围敌军 ${w.brigadeCount} 旅`,
            playerTag,
          );
        }
      }
    }
    this.notifiedWarningKeys = activeKeys;
    return this.warnings;
  }

  private recordEquipmentLossInternal(tag: string, eq: EquipmentType, units: number, eqGenMilli: number): void {
    if (units <= 0) return;
    const rec = this.destroyedEq.get(tag) ?? {};
    rec[eq] = (rec[eq] ?? 0) + units;
    this.destroyedEq.set(tag, rec);

    const len = getEquipmentGenList(eq).length;
    const maxMilli = (len - 1) * FIXED_SCALE;
    const clamped = clampInt(Math.trunc(eqGenMilli), 0, maxMilli);
    const lo = Math.floor(clamped / FIXED_SCALE);
    const frac = clamped - lo * FIXED_SCALE;
    const byTag = this.destroyedEqByGen.get(tag) ?? {};
    const arr = byTag[eq] ?? new Array<number>(len).fill(0);
    if (frac === 0 || lo >= len - 1) {
      arr[lo] = (arr[lo] ?? 0) + units;
    } else {
      const hiUnits = Math.floor((units * frac + (FIXED_SCALE >> 1)) / FIXED_SCALE);
      const loUnits = units - hiUnits;
      arr[lo] = (arr[lo] ?? 0) + loUnits;
      arr[lo + 1] = (arr[lo + 1] ?? 0) + hiUnits;
    }
    byTag[eq] = arr;
    this.destroyedEqByGen.set(tag, byTag);
  }

  private creditCapturedLoot(
    victorTag: string,
    batches: readonly { eqType: EquipmentType; units: number; rawGenIndex: number }[],
    adapter: CombatTickAdapter,
  ): void {
    const useEqGen = adapter.equipmentGenerationsEnabled !== false;
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i]!;
      if (batch.units <= 0) continue;
      if (!useEqGen) {
        adapter.refundEquipment(victorTag, batch.eqType, batch.units, 0);
        continue;
      }
      const maxSpec = getMaxGenIndex(batch.eqType);
      const maxUnlocked = adapter.getMaxUnlockedGen ? adapter.getMaxUnlockedGen(victorTag, batch.eqType) : maxSpec;
      const cappedGen = clampInt(batch.rawGenIndex, 0, Math.min(maxSpec, maxUnlocked + 1));
      adapter.refundEquipment(victorTag, batch.eqType, batch.units, cappedGen);
    }
  }

  getDestroyedEquipment(tag: string): Partial<Record<EquipmentType, number>> {
    return { ...(this.destroyedEq.get(tag) ?? {}) };
  }

  getDestroyedEquipmentByGen(tag: string): Partial<Record<EquipmentType, number[]>> {
    const src = this.destroyedEqByGen.get(tag);
    if (!src) return {};
    const out: Partial<Record<EquipmentType, number[]>> = {};
    for (const [k, arr] of Object.entries(src)) {
      if (arr) out[k as EquipmentType] = arr.slice();
    }
    return out;
  }

  getActiveBattles(): ActiveBattleState[] {
    return this.getSortedBattleProvIds()
      .map((pid) => this.battles.get(pid))
      .filter((b): b is ActiveBattleState => b !== undefined);
  }

  getSnapshot(): CombatSystemSnapshot {
    const wars: Array<[string, string]> = [...this.wars].sort().map((k) => k.split(':') as [string, string]);
    const occupiedProvinces = [...this.controllers.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([provId, controller]) => ({
        provId,
        coreOwner: this.getOwnerOf(provId),
        controller,
      }));
    const snapCtx =
      this.lastArmyRef && this.lastModsLookup
        ? {
            getBrigade: (id: number) => this.lastArmyRef!.getBrigade(id),
            getArmy: (id: number) => this.lastArmyRef!.getArmy(id),
            getModifiers: this.lastModsLookup,
            getSupplyEffect: this.lastSupplyLookup,
            equipmentGenerationsEnabled: this.lastEqGenEnabled,
          }
        : null;
    const battles = this.getSortedBattleProvIds()
      .map((pid) => this.battles.get(pid))
      .filter((b): b is ActiveBattleState => b !== undefined)
      .map((b) => b.lastSnap ?? (snapCtx ? materializeBattleSnap(b, snapCtx) : null))
      .filter((s): s is NonNullable<typeof s> => s !== null);
    return {
      wars,
      occupiedProvinces,
      battles,
      pockets: this.pockets.map((p) => ({ ...p, provinceIds: p.provinceIds.slice(), brigadeIds: p.brigadeIds.slice() })),
      warnings: this.warnings.map((w) => ({
        ...w,
        threatenedProvIds: w.threatenedProvIds.slice(),
        threatenedBrigadeIds: w.threatenedBrigadeIds.slice(),
      })),
      recentWipeouts: this.recentWipeouts.map((w) => ({ ...w, equipmentCaptured: { ...w.equipmentCaptured } })),
      recentResults: this.recentBattleResults.map((r) => ({
        ...r,
        topFactors: r.topFactors.map((f) => ({ ...f })),
        wipeoutReasonsZh: r.wipeoutReasonsZh.slice(),
        ...(r.equipmentCaptured ? { equipmentCaptured: { ...r.equipmentCaptured } } : {}),
      })),
    };
  }

  mixHash(mix: (v: number) => void): void {
    mix(this.wars.size + (this.controllers.size << 8) + (this.battles.size << 16));
    for (const [pid, ctrl] of [...this.controllers.entries()].sort((a, b) => a[0] - b[0])) {
      mix(pid ^ (ctrl.charCodeAt(0) << 12) ^ (ctrl.charCodeAt(1) << 20));
    }
    for (const pid of this.getSortedBattleProvIds()) {
      const b = this.battles.get(pid)!;
      mix(b.id + (b.provinceId << 10) + (b.attackerFromProv.size << 22));
      if (b.lastSnap) {
        mix((b.lastSnap.advantageScore + 128) + (b.lastSnap.durationTicks << 10));
      } else if (b.lastResolvedTick !== undefined) {
        mix(((b.lastAdvantageScore ?? 0) + 128) + ((b.lastDurationTicks ?? 1) << 10));
      }
    }
    mix(this.pockets.length + (this.recentWipeouts.length << 12) + (this.warnings.length << 20));
    for (const pk of this.pockets) {
      mix(pk.id + (pk.brigadeCount << 8) + (pk.maxEncircledDays << 18));
    }
    for (const w of this.warnings) {
      mix(w.gapProvId + (w.brigadeCount << 12));
    }
  }
}

export { SIM_PROVINCES };
