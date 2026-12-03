/**
 * Active Brigade Set & Per-Province Spatial Index (Sandbox Batch S2).
 * Filters stationary, non-combat, full-readiness brigades out of 6-hour stepping
 * while preserving bit-exact simulation equivalence. Pure TypeScript, zero DOM/PIXI.
 */
import { COMBAT_DEFINES } from '../data/combatDefines';
import { getCommanderDef } from '../data/commanders1936';
import { DIVISION_TEMPLATE_RULES } from '../data/divisionTemplateRules';
import type { ArmyState, BrigadeState } from './armyTypes';

const MAX_PROV_SLOTS = 1024;
const EMPTY_BRIGADES: readonly BrigadeState[] = [];

export interface ActiveBrigadeStats {
  total: number;
  moving: number;
  readiness: number;
  skippedIdle: number;
}

export class ActiveBrigadeTracker {
  readonly moving: BrigadeState[] = [];
  readonly readiness: BrigadeState[] = [];
  readonly entrenchCapByArmy = new Map<number, number>();
  readonly frontSetByArmy = new Map<number, Set<number>>();
  private readonly byProv: BrigadeState[][] = Array.from({ length: MAX_PROV_SLOTS }, () => []);
  private readonly touchedProvs: number[] = [];
  private provIndexPopulated = false;
  private lastStats: ActiveBrigadeStats = { total: 0, moving: 0, readiness: 0, skippedIdle: 0 };

  getLastStats(): ActiveBrigadeStats {
    return this.lastStats;
  }

  getBrigadesInProvince(provId: number): readonly BrigadeState[] {
    if (!this.provIndexPopulated || provId < 0 || provId >= MAX_PROV_SLOTS) return EMPTY_BRIGADES;
    return this.byProv[provId]!;
  }

  /** Rebuild spatial province index in O(B) (used before combat resolution or after movement). */
  rebuildProvinceIndex(brigades: readonly BrigadeState[]): void {
    for (let i = 0; i < this.touchedProvs.length; i++) {
      this.byProv[this.touchedProvs[i]!]!.length = 0;
    }
    this.touchedProvs.length = 0;
    for (let i = 0; i < brigades.length; i++) {
      const b = brigades[i]!;
      const pid = b.provinceId;
      if (pid < 0 || pid >= MAX_PROV_SLOTS) continue;
      const bucket = this.byProv[pid]!;
      if (bucket.length === 0) this.touchedProvs.push(pid);
      bucket.push(b);
    }
    this.provIndexPopulated = true;
  }

  /** Collect only brigades currently moving (path.length > 0 && not in combat). */
  collectMoving(brigades: readonly BrigadeState[]): readonly BrigadeState[] {
    this.moving.length = 0;
    for (let i = 0; i < brigades.length; i++) {
      const b = brigades[i]!;
      if (b.inCombatBattleId === null && b.path.length > 0) {
        this.moving.push(b);
      }
    }
    return this.moving;
  }

  /**
   * Collect brigades needing 6-hour readiness / org-recovery / entrenchment / planning updates,
   * skipping settled idle brigades in O(1) per brigade with cached per-army caps & front sets.
   */
  collectReadiness(
    brigades: readonly BrigadeState[],
    armies: readonly ArmyState[],
    reorgDivisionIds?: ReadonlySet<number>,
  ): readonly BrigadeState[] {
    this.readiness.length = 0;
    this.entrenchCapByArmy.clear();
    this.frontSetByArmy.clear();

    const baseCap = COMBAT_DEFINES.entrenchBaseCapPermille;
    const planCap = COMBAT_DEFINES.planMaxCapPermille;

    for (let i = 0; i < armies.length; i++) {
      const a = armies[i]!;
      let cap: number = baseCap;
      if (a.commanderId) {
        const cmd = getCommanderDef(a.commanderId);
        if (cmd) {
          for (let t = 0; t < cmd.traits.length; t++) {
            const bonus = cmd.traits[t]!.entrenchCapPermille;
            if (bonus) cap += bonus;
          }
        }
      }
      this.entrenchCapByArmy.set(a.id, cap);
      if (a.frontline && a.frontline.friendlyProvIds.length > 0) {
        this.frontSetByArmy.set(a.id, new Set(a.frontline.friendlyProvIds));
      }
    }

    let skipped = 0;
    for (let i = 0; i < brigades.length; i++) {
      const b = brigades[i]!;
      if (b.inCombatBattleId !== null) {
        if (b.planPermille > 0) this.readiness.push(b);
        else skipped += 1;
        continue;
      }
      if (b.retreating) {
        if (b.entrenchPermille > 0 || b.planPermille > 0) this.readiness.push(b);
        else skipped += 1;
        continue;
      }
      const orgCap =
        reorgDivisionIds && reorgDivisionIds.size > 0 && b.divisionId !== null && reorgDivisionIds.has(b.divisionId)
          ? DIVISION_TEMPLATE_RULES.REORG_ORG_CAP_PERMILLE
          : 1000;
      const needsOrg =
        b.orgPermille > orgCap || (b.orgPermille < orgCap && b.supplyStatus === 'ok' && !b.encircled);
      if (b.path.length > 0) {
        if (needsOrg || b.entrenchPermille > 0) this.readiness.push(b);
        else skipped += 1;
        continue;
      }
      const cap = b.armyId !== null ? (this.entrenchCapByArmy.get(b.armyId) ?? baseCap) : baseCap;
      const needsEntrench = b.entrenchPermille < cap;
      let needsPlan = false;
      if (b.planPermille < planCap && b.armyId !== null) {
        const fSet = this.frontSetByArmy.get(b.armyId);
        if (fSet && fSet.has(b.provinceId)) needsPlan = true;
      }
      if (needsOrg || needsEntrench || needsPlan) {
        this.readiness.push(b);
      } else {
        skipped += 1;
      }
    }

    this.lastStats = {
      total: brigades.length,
      moving: this.moving.length,
      readiness: this.readiness.length,
      skippedIdle: skipped,
    };
    return this.readiness;
  }
}
