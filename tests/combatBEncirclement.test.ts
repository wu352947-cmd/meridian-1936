/**
 * Combat Batch B tests — True Encirclement state (-3%/day org loss, no recovery,
 * 6-day surrender/wipeout with 15% equipment capture, 3-line wipeout card, clear on escape).
 */
import { describe, expect, it } from 'vitest';
import { SimEngine } from '../src/sim/core/SimEngine';
import { BRIGADE_TEMPLATES } from '../src/sim/data/brigadeTemplates';
import { COMBAT_DEFINES } from '../src/sim/data/combatDefines';
import { ArmySystem } from '../src/sim/systems/armySystem';
import { updateBrigadeReadinessTick } from '../src/sim/systems/arrowExecution';
import {
  ENCIRCLED_ORG_LOSS_PERMILLE_PER_DAY,
  ENCIRCLED_SURRENDER_DAYS,
} from '../src/sim/systems/encirclementDefines';
import { scanEncirclementWarnings } from '../src/sim/systems/encirclementWarning';
import type { EquipmentType } from '../src/sim/systems/industryTypes';
import { LandCombatSystem } from '../src/sim/systems/landCombatSystem';
import { applyMockWarPreset } from '../src/sim/systems/mockWarPresets';
import { createEmptyModifiers } from '../src/sim/systems/modifierTypes';

describe('Combat Batch B — True Encirclement Pressure, Countdown & Wipeout', () => {
  it('1. deducts exact -3%/day org with zero natural recovery and forces surrender on day 6 with 15% capture', () => {
    const army = new ArmySystem();
    army.reset();
    const combat = new LandCombatSystem();
    combat.reset();
    applyMockWarPreset('GER_POL_POCKET', army, combat);

    const pk0 = combat.getSnapshot().pockets.find((p) => p.owner === 'POL')!;
    expect(pk0).toBeDefined();
    expect(pk0.brigadeCount).toBe(4);
    expect(pk0.remainingDays).toBe(ENCIRCLED_SURRENDER_DAYS);
    expect(pk0.surroundingTag).toBe('GER');

    const trappedIds = [...pk0.brigadeIds];
    let expectedRifles = 0;
    for (const bid of trappedIds) {
      const b = army.getBrigade(bid)!;
      b.orgPermille = 600;
      b.supplyStatus = 'ok'; // Even if supplyStatus were ok, encircled MUST block org recovery
      const req = BRIGADE_TEMPLATES[b.template].equipment.find((e) => e.type === 'INF_EQ');
      if (req) expectedRifles += Math.floor((req.amount * COMBAT_DEFINES.encirclementCapturePermille) / 1000);
    }
    expect(expectedRifles).toBeGreaterThan(0);

    const captured: Partial<Record<EquipmentType, number>> = {};
    let casualties = 0;
    const adapter = {
      getModifiers: () => createEmptyModifiers(),
      addCasualties: (_tag: string, men: number) => { casualties += men; },
      refundEquipment: (_tag: string, eq: EquipmentType, units: number) => {
        captured[eq] = (captured[eq] ?? 0) + units;
      },
    };

    for (let day = 1; day < ENCIRCLED_SURRENDER_DAYS; day++) {
      // Run 4 readiness ticks per day -> encircled brigades MUST NOT recover any org
      for (let t = 0; t < 4; t++) {
        updateBrigadeReadinessTick(army.getAllBrigades(), (id) => army.getArmy(id), (day - 1) * 4 + t);
      }
      combat.stepDailyEncirclement(day * 4, army, adapter);

      const pk = combat.getSnapshot().pockets.find((p) => p.owner === 'POL')!;
      expect(pk.brigadeCount).toBe(4);
      expect(pk.maxEncircledDays).toBe(day);
      expect(pk.remainingDays).toBe(ENCIRCLED_SURRENDER_DAYS - day);
      for (const bid of trappedIds) {
        const b = army.getBrigade(bid)!;
        expect(b.encircled).toBe(true);
        expect(b.encircledDays).toBe(day);
        expect(b.orgPermille).toBe(600 - day * ENCIRCLED_ORG_LOSS_PERMILLE_PER_DAY);
      }
    }

    // Day 6 -> forced surrender & wipeout with 15% capture + 3-line report card
    combat.stepDailyEncirclement(ENCIRCLED_SURRENDER_DAYS * 4, army, adapter);
    for (const bid of trappedIds) expect(army.getBrigade(bid)).toBeUndefined();
    expect(combat.getSnapshot().pockets.some((p) => p.owner === 'POL')).toBe(false);
    expect(casualties).toBeGreaterThan(0);
    expect(captured.INF_EQ).toBe(expectedRifles);

    const cSnap = combat.getSnapshot();
    expect(cSnap.recentWipeouts[0]?.brigadeCount).toBe(4);
    const card = cSnap.recentResults?.[0];
    expect(card).toBeDefined();
    expect(card!.isWipeout).toBe(true);
    expect(card!.wipeoutBrigades).toBe(4);
    expect(card!.encircledDays).toBe(ENCIRCLED_SURRENDER_DAYS);
    expect(card!.equipmentCaptured?.INF_EQ).toBe(expectedRifles);
    expect(card!.wipeoutReasonsZh).toContain(`合围 ${ENCIRCLED_SURRENDER_DAYS} 天`);
    expect(card!.wipeoutReasonsZh).toContain('无路可退');
  });

  it('2. runs full SimEngine encirclement lifecycle to wipeout and credits 15% loot to GER stockpile', () => {
    const eng = new SimEngine(19390905, 'GER');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'GER',
      seed: 19390905,
      mockWar: 'GER_POL_POCKET',
      paused: true,
    });

    const armySys = eng.getArmySystemForTest();
    const trappedIds = [...eng.getCombatSnapshot().pockets.find((p) => p.owner === 'POL')!.brigadeIds];
    let expectedRifles = 0;
    for (const bid of trappedIds) {
      const b = armySys.getBrigade(bid)!;
      b.orgPermille = 900;
      const req = BRIGADE_TEMPLATES[b.template].equipment.find((e) => e.type === 'INF_EQ');
      if (req) expectedRifles += Math.floor((req.amount * COMBAT_DEFINES.encirclementCapturePermille) / 1000);
    }
    expect(expectedRifles).toBeGreaterThan(0);

    const getGerRifles = () =>
      Math.floor(
        (eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'INF_EQ')?.stockpileFixed ?? 0) / 1000,
      );
    const before = getGerRifles();

    // Day 1 (before 48h starvation starts): exact -30 permille org drop and encircledDays=1
    eng.stepMany(4);
    for (const bid of trappedIds) {
      const bs = eng.getArmySnapshot('GER').brigades.find((x) => x.id === bid)!;
      expect(bs.encircled).toBe(true);
      expect(bs.encircledDays).toBe(1);
      expect(bs.orgPermille).toBe(900 - ENCIRCLED_ORG_LOSS_PERMILLE_PER_DAY);
    }

    // Advance remaining days up to ENCIRCLED_SURRENDER_DAYS -> pocket annihilated
    eng.stepMany((ENCIRCLED_SURRENDER_DAYS - 1) * 4);
    for (const bid of trappedIds) expect(armySys.getBrigade(bid)).toBeUndefined();
    expect(getGerRifles() - before).toBeGreaterThanOrEqual(expectedRifles);
    expect(eng.getCombatSnapshot().recentResults?.[0]?.isWipeout).toBe(true);
  });

  it('3. clears encircled state and encircledDays immediately upon reconnecting to capital', () => {
    const eng = new SimEngine(19390906, 'GER');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'GER',
      seed: 19390906,
      mockWar: 'GER_POL_POCKET',
      paused: true,
    });

    const armySys = eng.getArmySystemForTest();
    const combatSys = eng.getCombatSystemForTest();
    const trappedIds = [...eng.getCombatSnapshot().pockets.find((p) => p.owner === 'POL')!.brigadeIds];

    eng.stepMany(8);
    for (const bid of trappedIds) {
      expect(armySys.getBrigade(bid)!.encircled).toBe(true);
      expect(armySys.getBrigade(bid)!.encircledDays).toBe(2);
    }

    // Reopen Lodz (403) -> connects Greater Poland (389, 390) back to Warsaw (384)
    combatSys.setController(403, 'POL');
    combatSys.scanPockets(armySys);

    for (const bid of trappedIds) {
      const b = armySys.getBrigade(bid)!;
      expect(b.encircled).toBe(false);
      expect(b.encircledDays).toBe(0);
    }
    expect(eng.getCombatSnapshot().pockets.some((p) => p.owner === 'POL')).toBe(false);
  });

  it('4. detects exact 1-province encirclement bottleneck without false positives when 2 paths exist', () => {
    const army = new ArmySystem();
    army.reset();
    const combat = new LandCombatSystem();
    combat.reset();
    applyMockWarPreset('GER_POL_POCKET', army, combat);

    // Open Lodz (403) ONLY -> Greater Poland (389, 390) with 4 POL brigades connects to Warsaw solely via 403!
    combat.setController(403, 'POL');
    combat.scanPockets(army);
    expect(combat.getSnapshot().pockets.some((p) => p.owner === 'POL')).toBe(false);

    const warns = combat.scanWarnings(army);
    const lodzWarn = warns.find((w) => w.victimTag === 'POL' && w.gapProvId === 403);
    expect(lodzWarn).toBeDefined();
    expect(lodzWarn!.attackerTag).toBe('GER');
    expect(lodzWarn!.gapCount).toBe(1);
    expect(lodzWarn!.brigadeCount).toBe(4);
    expect(lodzWarn!.threatenedProvIds).toContain(389);
    expect(lodzWarn!.threatenedProvIds).toContain(390);

    // Also reopen Bydgoszcz (408) -> now 389 connects to Warsaw via BOTH 403 and 408 (neither is a cut vertex)
    combat.setController(408, 'POL');
    const warns2 = combat.scanWarnings(army);
    expect(warns2.some((w) => w.victimTag === 'POL' && (w.gapProvId === 403 || w.gapProvId === 408))).toBe(false);
  });

  it('5. triggers AI gap reinforcement / evacuation response on daily warning scan and stays fast in worst-case Europe war', () => {
    const eng = new SimEngine(19390907, 'GER');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'GER',
      seed: 19390907,
      mockWar: 'GER_POL_POCKET',
      paused: true,
    });
    const armySys = eng.getArmySystemForTest();
    const combatSys = eng.getCombatSystemForTest();
    // Reopen 403 (Lodz) as single 1-prov neck connecting 4 Polish brigades in 389/390 to Warsaw
    combatSys.setController(403, 'POL');
    combatSys.scanPockets(armySys);
    const trappedIds = armySys
      .getAllBrigades()
      .filter((b) => b.owner === 'POL' && (b.provinceId === 389 || b.provinceId === 390))
      .map((b) => b.id);
    expect(trappedIds.length).toBe(4);

    // Step 1 day (4 ticks) -> daily warning scan fires for GER + AI POL responds by pulling brigades toward 403
    eng.stepMany(4);
    const warns = eng.getCombatSnapshot().warnings ?? [];
    expect(warns.some((w) => w.victimTag === 'POL' && w.gapProvId === 403)).toBe(true);
    const responding = trappedIds.filter((id) => {
      const b = armySys.getBrigade(id);
      return b && (b.moveTargetProvId === 403 || b.provinceId === 403);
    });
    expect(responding.length).toBeGreaterThanOrEqual(1);

    // Worst-case performance benchmark: all major & minor European powers simultaneously at war
    const allTags = new Set(armySys.getAllBrigades().map((b) => b.owner));
    const t0 = performance.now();
    let refJson = '';
    for (let i = 0; i < 20; i++) {
      const res = scanEncirclementWarnings(
        armySys.getAllBrigades(),
        combatSys.getController,
        allTags,
        (a, b) => a !== b && allTags.has(a) && allTags.has(b),
      );
      if (i === 0) refJson = JSON.stringify(res);
      else expect(JSON.stringify(res)).toBe(refJson); // Strictly deterministic
    }
    const avgMs = (performance.now() - t0) / 20;
    expect(avgMs).toBeLessThan(15); // Well under 15ms worst-case daily budget
  });
});
