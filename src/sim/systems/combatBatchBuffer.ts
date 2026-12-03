/**
 * TypedArray Batch Combat Evaluator & Fire-Exchange Workspace (Sandbox Batch S2).
 * Computes exact fixed-point attack/guard/armor stats directly into reusable typed arrays
 * with zero per-unit breakdown/factor object allocations on hot 6-hour combat ticks.
 * Arithmetic and RNG draw order are bit-for-bit identical to combatMath.ts.
 */
import { clampInt, FIXED_SCALE, mulFixed } from '../core/FixedMath';
import type { SeededRng } from '../core/SeededRng';
import { BRIGADE_TEMPLATES, type BrigadeType, type LandTerrainType } from '../data/brigadeTemplates';
import {
  COMBAT_DEFINES,
  getRiverAttackMultPermille,
  getTerrainAttackMultPermille,
  getTerrainDefenseMultPermille,
  type RiverCrossingKind,
} from '../data/combatDefines';
import { getCommanderCombatBonusPermille } from '../data/commanders1936';
import { computeBrigadeEquipmentMultipliers, NEUTRAL_EQUIP_MULTS } from '../data/equipmentGenerations';
import type { BrigadeState } from './armyTypes';
import type { EquipmentType } from './industryTypes';
import type { NationModifiers } from './modifierTypes';
import { WEATHER_DEFINES } from './weatherSystem';

let cap = 128;
let slotBrigIds = new Int32Array(cap);
let slotEffAtk = new Int32Array(cap);
let slotGuardRem = new Int32Array(cap);
let slotMaxOrg = new Int32Array(cap);
let slotArmorAdv = new Uint8Array(cap);
let slotOrgDmg = new Int32Array(cap);
let slotStrDmg = new Int32Array(cap);

function ensureCapacity(n: number): void {
  if (n <= cap) return;
  while (cap < n) cap *= 2;
  slotBrigIds = new Int32Array(cap);
  slotEffAtk = new Int32Array(cap);
  slotGuardRem = new Int32Array(cap);
  slotMaxOrg = new Int32Array(cap);
  slotArmorAdv = new Uint8Array(cap);
  slotOrgDmg = new Int32Array(cap);
  slotStrDmg = new Int32Array(cap);
}

export interface FastCombatStatInput {
  template: BrigadeType;
  strengthPermille: number;
  entrenchPermille: number;
  planPermille: number;
  isAttacking: boolean;
  terrain: LandTerrainType;
  river: RiverCrossingKind;
  fortLevel: number;
  hasAttackerArtillery: boolean;
  hasFrontlineCover: boolean;
  enemyMaxPiercing: number;
  commanderId: string | null;
  nationMods: Readonly<NationModifiers>;
  supplyMultPermille: number;
  weatherMultPermille: number;
  isNight: boolean;
  breakoutBonusPermille: number;
  eqGenMilli?: Readonly<Partial<Record<EquipmentType, number>>>;
}

/** Pure-integer combat stat evaluation — bit-identical to computeUnitCombatBreakdown, zero heap allocs. */
function packUnitFastStats(idx: number, bid: number, inp: FastCombatStatInput): void {
  const tmpl = BRIGADE_TEMPLATES[inp.template];
  const eqMults = inp.eqGenMilli ? computeBrigadeEquipmentMultipliers(inp.template, inp.eqGenMilli) : NEUTRAL_EQUIP_MULTS;
  const baseAtkFixed = mulFixed(tmpl.attack * FIXED_SCALE, eqMults.attackMult);
  const guardMult = inp.isAttacking ? eqMults.breakthroughMult : eqMults.defenseMult;
  const baseGuardFixed = mulFixed((inp.isAttacking ? tmpl.breakthrough : tmpl.defense) * FIXED_SCALE, guardMult);
  const effArmor = eqMults.armorMult === FIXED_SCALE ? tmpl.armor : Math.floor((tmpl.armor * eqMults.armorMult + 500) / FIXED_SCALE);

  const strMult = clampInt(inp.strengthPermille, COMBAT_DEFINES.minStrengthMultPermille, FIXED_SCALE);
  const terrainMult = inp.isAttacking
    ? getTerrainAttackMultPermille(inp.template, inp.terrain)
    : getTerrainDefenseMultPermille(inp.template, inp.terrain);
  const riverMult = inp.isAttacking ? getRiverAttackMultPermille(inp.template, inp.river) : FIXED_SCALE;

  const effFort = inp.isAttacking
    ? Math.max(0, Math.min(COMBAT_DEFINES.fortMaxLevel, inp.fortLevel) - (inp.hasAttackerArtillery ? COMBAT_DEFINES.artFortReductionLevels : 0))
    : 0;
  const fortMult = inp.isAttacking
    ? clampInt(FIXED_SCALE - effFort * COMBAT_DEFINES.fortPenaltyPerLevelPermille, 200, FIXED_SCALE)
    : FIXED_SCALE;

  const planOrEntrenchMult = inp.isAttacking
    ? FIXED_SCALE + clampInt(inp.planPermille, 0, COMBAT_DEFINES.planMaxCapPermille)
    : FIXED_SCALE + clampInt(inp.entrenchPermille, 0, COMBAT_DEFINES.entrenchTechCapPermille);

  const m = inp.nationMods;
  const techAtk = inp.template === 'ARM' ? m.armor_attack : inp.template === 'ART' ? m.artillery_attack : m.infantry_attack;
  const techGuard =
    inp.template === 'ARM' ? (inp.isAttacking ? m.armor_breakthrough : 0)
    : inp.template === 'ART' ? 0
    : (inp.isAttacking ? 0 : m.infantry_defense);
  const cmdBonus = getCommanderCombatBonusPermille(inp.commanderId, inp.template, inp.terrain, inp.isAttacking);
  const docAtkMult = clampInt(FIXED_SCALE + techAtk + cmdBonus, 500, 2500);
  const docGuardMult = clampInt(FIXED_SCALE + techGuard + (inp.isAttacking ? 0 : cmdBonus), 500, 2500);
  const exposedGuardMult = tmpl.role === 'support' && !inp.hasFrontlineCover ? COMBAT_DEFINES.exposedArtDefMult : FIXED_SCALE;
  const supplyMult = clampInt(inp.supplyMultPermille, 200, FIXED_SCALE);
  const weatherMult = clampInt(inp.weatherMultPermille, 200, FIXED_SCALE);
  const nightMult = inp.isNight ? WEATHER_DEFINES.nightLandAttackMultPermille : FIXED_SCALE;

  // Exact sequential fixed-point multiplication chain matching computeUnitCombatBreakdown
  let effAtkFixed = mulFixed(baseAtkFixed, strMult);
  effAtkFixed = mulFixed(effAtkFixed, terrainMult);
  effAtkFixed = mulFixed(effAtkFixed, riverMult);
  effAtkFixed = mulFixed(effAtkFixed, fortMult);
  effAtkFixed = mulFixed(effAtkFixed, planOrEntrenchMult);
  effAtkFixed = mulFixed(effAtkFixed, docAtkMult);
  effAtkFixed = mulFixed(effAtkFixed, supplyMult);
  effAtkFixed = mulFixed(effAtkFixed, weatherMult);
  effAtkFixed = mulFixed(effAtkFixed, FIXED_SCALE); // air (disabled = 1000)
  effAtkFixed = mulFixed(effAtkFixed, nightMult);
  if (inp.isAttacking && inp.breakoutBonusPermille > 0) {
    effAtkFixed = mulFixed(effAtkFixed, FIXED_SCALE + inp.breakoutBonusPermille);
  }

  let effGuardFixed = mulFixed(baseGuardFixed, strMult);
  effGuardFixed = mulFixed(effGuardFixed, inp.isAttacking ? FIXED_SCALE : terrainMult);
  effGuardFixed = mulFixed(effGuardFixed, planOrEntrenchMult);
  effGuardFixed = mulFixed(effGuardFixed, docGuardMult);
  effGuardFixed = mulFixed(effGuardFixed, exposedGuardMult);
  effGuardFixed = mulFixed(effGuardFixed, supplyMult);

  slotBrigIds[idx] = bid;
  slotEffAtk[idx] = effAtkFixed;
  slotGuardRem[idx] = effGuardFixed;
  slotMaxOrg[idx] = tmpl.maxOrg;
  slotArmorAdv[idx] = effArmor > 0 && effArmor > inp.enemyMaxPiercing ? 1 : 0;
  slotOrgDmg[idx] = 0;
  slotStrDmg[idx] = 0;
}

export interface BatchCombatTickResult {
  totalSlots: number;
  brigIds: Int32Array;
  orgDmg: Int32Array;
  strDmg: Int32Array;
  atkPow: number;
  defPow: number;
}

export function runBatchedCombatTick(
  atkFront: readonly number[],
  atkSupport: readonly number[],
  defFront: readonly number[],
  defSupport: readonly number[],
  getInput: (bid: number, isAttacking: boolean) => FastCombatStatInput,
  rng: SeededRng,
): BatchCombatTickResult {
  const atkFrontLen = atkFront.length;
  const atkSupLen = atkSupport.length;
  const atkTotal = atkFrontLen + atkSupLen;
  const defFrontLen = defFront.length;
  const defSupLen = defSupport.length;
  const defTotal = defFrontLen + defSupLen;
  const total = atkTotal + defTotal;

  ensureCapacity(total);

  let atkPow = 0;
  let defPow = 0;
  let cursor = 0;
  for (let i = 0; i < atkFrontLen; i++) {
    const id = atkFront[i]!;
    packUnitFastStats(cursor, id, getInput(id, true));
    atkPow += slotEffAtk[cursor]!;
    cursor += 1;
  }
  for (let i = 0; i < atkSupLen; i++) {
    const id = atkSupport[i]!;
    packUnitFastStats(cursor, id, getInput(id, true));
    atkPow += slotEffAtk[cursor]!;
    cursor += 1;
  }
  const defOffset = cursor;
  for (let i = 0; i < defFrontLen; i++) {
    const id = defFront[i]!;
    packUnitFastStats(cursor, id, getInput(id, false));
    defPow += slotEffAtk[cursor]! + (slotGuardRem[cursor]! >> 2);
    cursor += 1;
  }
  for (let i = 0; i < defSupLen; i++) {
    const id = defSupport[i]!;
    packUnitFastStats(cursor, id, getInput(id, false));
    defPow += slotEffAtk[cursor]! + (slotGuardRem[cursor]! >> 2);
    cursor += 1;
  }

  const parryMult = COMBAT_DEFINES.parryHitPermille;
  const critMult = COMBAT_DEFINES.critHitPermille;
  const orgMult = COMBAT_DEFINES.orgDmgPerHitPermille;
  const strMult = COMBAT_DEFINES.strDmgPerHitPermille;
  const armDealt = COMBAT_DEFINES.armorOrgDealtMult;
  const armTaken = COMBAT_DEFINES.armorOrgTakenMult;

  const fireRange = (shootStart: number, shootLen: number, tgtStart: number, tgtLen: number): void => {
    if (tgtLen <= 0) return;
    const shootEnd = shootStart + shootLen;
    for (let s = shootStart; s < shootEnd; s++) {
      const effAtk = slotEffAtk[s]!;
      const t = tgtStart + rng.nextInt(0, tgtLen - 1);
      if (effAtk <= 0) continue;
      const remG = slotGuardRem[t]!;
      const guard = remG > 0 ? remG : 0;
      const parried = effAtk < guard ? effAtk : guard;
      const overflow = effAtk > guard ? effAtk - guard : 0;
      const effHitsFixed = mulFixed(parried, parryMult) + mulFixed(overflow, critMult);

      let orgDmgFixed = mulFixed(effHitsFixed, orgMult);
      if (slotArmorAdv[s] === 1) orgDmgFixed = mulFixed(orgDmgFixed, armDealt);
      if (slotArmorAdv[t] === 1) orgDmgFixed = mulFixed(orgDmgFixed, armTaken);

      const safeOrg = slotMaxOrg[t]! > 1 ? slotMaxOrg[t]! : 1;
      const oLoss = Math.max(1, Math.floor((orgDmgFixed + (safeOrg >> 1)) / safeOrg));
      const strDmgFixed = mulFixed(effHitsFixed, strMult);
      const sLoss = Math.max(1, Math.floor((strDmgFixed * 10 + 500) / 1000));

      const nextG = remG - effAtk;
      slotGuardRem[t] = nextG > 0 ? nextG : 0;
      slotOrgDmg[t] = (slotOrgDmg[t]! + oLoss) | 0;
      slotStrDmg[t] = (slotStrDmg[t]! + sLoss) | 0;
    }
  };

  fireRange(0, atkTotal, defFrontLen > 0 ? defOffset : defOffset + defFrontLen, defFrontLen > 0 ? defFrontLen : defSupLen);
  fireRange(defOffset, defTotal, atkFrontLen > 0 ? 0 : atkFrontLen, atkFrontLen > 0 ? atkFrontLen : atkSupLen);

  return { totalSlots: total, brigIds: slotBrigIds, orgDmg: slotOrgDmg, strDmg: slotStrDmg, atkPow, defPow };
}

export type { BrigadeState };
