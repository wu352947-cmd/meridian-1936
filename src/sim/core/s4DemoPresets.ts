/**
 * Sandbox Batch S4: Deterministic showcase presets for verified visual inspection
 * (1941 generation upgrade + retrofit, TO&E desk generation preview, weighted supply overload).
 * Pure TypeScript — zero DOM/PIXI dependencies. Invoked only when ?demoS4= is explicitly set.
 */
import { FIXED_SCALE } from './FixedMath';
import { tickToDate } from './ClockCalendar';
import { getSimProvince } from '../data/provinces1936';
import type { ArmySystem } from '../systems/armySystem';
import type { EventEngine } from '../systems/eventEngine';
import type { IndustrySystem } from '../systems/industrySystem';
import { calcSupplyCap } from '../systems/supplyTypes';
import type { TechSystem } from '../systems/techSystem';

export type DemoS4Mode = 'upgrade_1941' | 'editor_gen' | 'supply_weights';

export interface DemoS4Host {
  playerTag: string;
  getTick: () => number;
  getResearchBonus: (tag: string) => number;
  getSupplyByProv: () => Uint8Array;
  getOwner: (provId: number) => string;
  tech: TechSystem;
  industry: IndustrySystem;
  army: ArmySystem;
  events: EventEngine;
  stepDays: (days: number) => void;
  refreshAll: () => void;
}

export function applyS4DemoPreset(mode: DemoS4Mode, host: DemoS4Host): void {
  const tag = host.playerTag;
  const yr = tickToDate(host.getTick()).year;
  const rBonus = host.getResearchBonus(tag);

  if (mode === 'upgrade_1941') {
    const techs = [
      'inf_weapons_1',
      'inf_weapons_2',
      'heavy_artillery_1',
      'heavy_artillery_2',
      'motorized_1',
      'light_tank_1936',
      'medium_tank_1939',
      'heavy_tank_1941',
    ];
    for (const tid of techs) host.tech.completeTechImmediate(tag, tid, yr, rBonus);
    host.industry.syncUnlockedGenerations();
    // Seed realistic multi-gen factory stockpiles (gen2 active production + gen1/gen0 reserves)
    // NOTE: refundEquipmentAtGen(tag, eqType, units, genIndex)
    host.industry.refundEquipmentAtGen(tag, 'ARM_EQ', 180, 2);
    host.industry.refundEquipmentAtGen(tag, 'ARM_EQ', 95, 1);
    host.industry.refundEquipmentAtGen(tag, 'INF_EQ', 720, 2);
    host.industry.refundEquipmentAtGen(tag, 'ART_EQ', 160, 2);
    host.industry.refundEquipmentAtGen(tag, 'MOT_EQ', 210, 1);

    // Prepare ARM brigades at gen1 (1000) so 12 real days of 5%/day retrofit yields gen 1.6 ("换装中")
    const brigs = host.army.getAllBrigades();
    const supply = host.getSupplyByProv();
    const safeProv = brigs.find((b) => b.owner === tag && b.template === 'ARM' && (supply[b.provinceId] ?? 0) >= 60)?.provinceId
      ?? brigs.find((b) => b.owner === tag && (supply[b.provinceId] ?? 0) >= 60)?.provinceId;
    for (const b of brigs) {
      if (b.owner !== tag) continue;
      if (b.template === 'ARM') {
        b.eqGenMilli = { ...b.eqGenMilli, ARM_EQ: 1000, INF_EQ: 1000, MOT_EQ: 1000 };
        b.inCombatBattleId = null;
        b.retreating = false;
        b.encircled = false;
        b.supplyStatus = 'ok';
        if (safeProv && (supply[b.provinceId] ?? 0) < 45) b.provinceId = safeProv;
      } else if (b.template === 'MOT' || b.template === 'ART') {
        b.eqGenMilli = { ...b.eqGenMilli, INF_EQ: 1000, ART_EQ: 1000, MOT_EQ: 0 };
      }
    }
    host.refreshAll();
    // Step 12 real days (48 ticks) so organic daily retrofit advances ARM gen1 -> ~1.6 (60% retrofitted)
    host.stepDays(12);
    host.events.clearPendingModals();
    host.refreshAll();
    return;
  }

  if (mode === 'editor_gen') {
    const techs = [
      'inf_weapons_1',
      'inf_weapons_2',
      'heavy_artillery_1',
      'motorized_1',
      'light_tank_1936',
      'medium_tank_1939',
    ];
    for (const tid of techs) host.tech.completeTechImmediate(tag, tid, yr, rBonus);
    host.industry.syncUnlockedGenerations();
    host.industry.refundEquipmentAtGen(tag, 'ARM_EQ', 165, 1);
    host.industry.refundEquipmentAtGen(tag, 'ARM_EQ', 84, 0);
    host.industry.refundEquipmentAtGen(tag, 'INF_EQ', 620, 2);
    host.industry.refundEquipmentAtGen(tag, 'ART_EQ', 140, 1);
    host.industry.refundEquipmentAtGen(tag, 'MOT_EQ', 180, 1);
    host.events.clearPendingModals();
    host.refreshAll();
    return;
  }

  if (mode === 'supply_weights') {
    const supply = host.getSupplyByProv();
    const brigs = host.army.getAllBrigades().filter((b) => b.owner === tag);
    const arms = brigs.filter((b) => b.template === 'ARM');
    const infs = brigs.filter((b) => b.template === 'INF');
    // Pick a homeland province with Cap 4..5 (S = 60..89) and an adjacent friendly province with Cap 4..6
    let armProvId: number | null = null;
    let infProvId: number | null = null;
    for (let pid = 1; pid < supply.length; pid++) {
      if (host.getOwner(pid) !== tag) continue;
      const cap = calcSupplyCap(supply[pid]!);
      if (cap < 4 || cap > 5) continue;
      const pDef = getSimProvince(pid);
      if (!pDef) continue;
      const adj = pDef.neighbors.find((nid) => {
        if (host.getOwner(nid) !== tag) return false;
        const nCap = calcSupplyCap(supply[nid] ?? 0);
        return nCap >= 4 && nCap <= 6;
      });
      if (adj) {
        armProvId = pid;
        infProvId = adj;
        break;
      }
    }
    if (armProvId !== null && infProvId !== null) {
      // Clear other brigades out of the two comparison provinces to make 3 ARM vs 3 INF crisp
      const fallbackProv = brigs.find((b) => b.provinceId !== armProvId && b.provinceId !== infProvId)?.provinceId ?? armProvId;
      for (const b of brigs) {
        if (b.provinceId === armProvId || b.provinceId === infProvId) {
          b.provinceId = fallbackProv;
        }
      }
      // Place 3 ARM (3 * 2.0 = 6.0 > Cap 4..5 => overloaded!) in armProvId, 3 INF (3 * 1.0 = 3.0 <= Cap => ok!) in infProvId
      for (let i = 0; i < Math.min(3, arms.length); i++) {
        arms[i]!.provinceId = armProvId;
        arms[i]!.path = [];
        arms[i]!.moveTargetProvId = null;
        arms[i]!.moveProgressFixed = 0;
        arms[i]!.supplyStatus = 'ok';
      }
      for (let i = 0; i < Math.min(3, infs.length); i++) {
        infs[i]!.provinceId = infProvId;
        infs[i]!.path = [];
        infs[i]!.moveTargetProvId = null;
        infs[i]!.moveProgressFixed = 0;
        infs[i]!.supplyStatus = 'ok';
      }
    }
    host.events.clearPendingModals();
    host.refreshAll();
  }
}

export const S4_DEMO_FIXED_SCALE = FIXED_SCALE;
