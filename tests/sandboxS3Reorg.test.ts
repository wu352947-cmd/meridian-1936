import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/core/ClockCalendar';
import { SimEngine } from '../src/sim/core/SimEngine';
import { BRIGADE_TEMPLATES } from '../src/sim/data/brigadeTemplates';
import { DIVISION_TEMPLATE_RULES } from '../src/sim/data/divisionTemplateRules';

describe('Sandbox S3 — Division Reorganization (REORGANIZE_DIVISION)', () => {
  it('disbands excess brigades with exact 50% manpower & equipment refund, queues missing brigades, enforces -25% org cap until completion, and preserves manualOverride', () => {
    const eng = new SimEngine(19360101, 'GER');
    const army = eng.getArmySystemForTest();

    // Pick a GER 2-brigade infantry division [INF, ART]
    const div = army.getDivisionsFor('GER').find((d) => {
      if (d.brigadeIds.length !== 2) return false;
      const types = d.brigadeIds.map((id) => army.getBrigade(id)?.template);
      return types.includes('INF') && types.includes('ART');
    })!;
    expect(div).toBeDefined();
    expect(div.templateId).toBeNull();

    // Mark division under player manualOverride before reorganization
    for (const bid of div.brigadeIds) {
      army.getBrigade(bid)!.manualOverride = true;
    }

    // First test pure downsize refund: reorganize [INF, ART] -> [INF] (custom 1-slot infantry)
    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'SAVE_DIVISION_TEMPLATE',
      payload: { nameZh: '轻编步兵师', kind: 'INF_DIV', slots: ['INF'] },
    });
    const lightTmpl = army.getDivisionTemplatesFor('GER').find((t) => t.nameZh === '轻编步兵师')!;
    const artBrig = div.brigadeIds.map((id) => army.getBrigade(id)!).find((b) => b.template === 'ART')!;
    const artStr = artBrig.strengthPermille;
    const expectedDeployedArtMen = Math.floor((BRIGADE_TEMPLATES.ART.manpower * artStr) / 1000);
    const expectedRefundMen = Math.floor((expectedDeployedArtMen * DIVISION_TEMPLATE_RULES.REORG_DISBAND_REFUND_PERMILLE) / 1000);
    const expectedRefundArtEq = Math.floor(
      (Math.floor((45 * artStr) / 1000) * DIVISION_TEMPLATE_RULES.REORG_DISBAND_REFUND_PERMILLE) / 1000,
    );

    const mpBefore = eng.getGovernanceSnapshot('GER').manpower.available;
    const getArtEqUnits = () =>
      Math.floor((eng.getIndustrySnapshot('GER').lines.find((l) => l.type === 'ART_EQ')?.stockpileFixed ?? 0) / 1000);
    const artEqBefore = getArtEqUnits();

    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'REORGANIZE_DIVISION',
      payload: { divisionId: div.id, templateId: lightTmpl.id },
    });

    expect(div.brigadeIds.length).toBe(1);
    expect(div.templateId).toBe(lightTmpl.id);
    expect(eng.getGovernanceSnapshot('GER').manpower.available - mpBefore).toBe(expectedRefundMen);
    expect(getArtEqUnits() - artEqBefore).toBe(expectedRefundArtEq);

    // Now reorganize [INF] -> [INF, ARM, ART] (2 missing brigades enter training queue)
    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'SAVE_DIVISION_TEMPLATE',
      payload: { nameZh: '合成装甲师', kind: 'PZ_DIV', slots: ['INF', 'ARM', 'ART'] },
    });
    const heavyTmpl = army.getDivisionTemplatesFor('GER').find((t) => t.nameZh === '合成装甲师')!;
    eng.applyImmediate({
      tick: 0,
      actorTag: 'GER',
      type: 'REORGANIZE_DIVISION',
      payload: { divisionId: div.id, templateId: heavyTmpl.id },
    });

    const snapReorg = eng.getArmySnapshot('GER');
    const divSnap = snapReorg.divisions.find((d) => d.id === div.id)!;
    expect(divSnap.reorgPendingBrigades).toBe(2);
    expect(divSnap.orgCapPermille).toBe(DIVISION_TEMPLATE_RULES.REORG_ORG_CAP_PERMILLE); // 750‰ (-25%)

    // Existing brigade org clamped immediately to 750‰ and stays capped across ticks
    const keptBrig = army.getBrigade(div.brigadeIds[0]!)!;
    expect(keptBrig.orgPermille).toBe(750);
    expect(keptBrig.manualOverride).toBe(true);

    // Template cannot be deleted while division is reorganizing
    expect(army.deleteDivisionTemplate('GER', heavyTmpl.id).ok).toBe(false);

    // Step 10 days -> org must NOT recover above 750‰ while reorg is still pending
    eng.stepMany(10 * TICKS_PER_DAY);
    expect(keptBrig.orgPermille).toBeLessThanOrEqual(750);
    expect(army.getReorgPendingCount(div.id)).toBe(2);

    // Step remaining days until ARM (60d) & ART (45d) both complete and merge into div
    eng.stepMany(55 * TICKS_PER_DAY);
    expect(army.getReorgPendingCount(div.id)).toBe(0);
    expect(div.brigadeIds.length).toBe(3);

    const joinedBrigs = div.brigadeIds.map((id) => army.getBrigade(id)!);
    expect(joinedBrigs.map((b) => b.template).sort()).toEqual(['ARM', 'ART', 'INF']);
    expect(joinedBrigs.every((b) => b.divisionId === div.id)).toBe(true);
    expect(joinedBrigs.every((b) => b.provinceId === keptBrig.provinceId)).toBe(true);
    // manualOverride preserved on newly joined brigades
    expect(joinedBrigs.every((b) => b.manualOverride)).toBe(true);

    // After reorg completes, org recovers above 750‰ toward 1000‰
    eng.stepMany(12 * TICKS_PER_DAY);
    expect(keptBrig.orgPermille).toBeGreaterThan(750);
  });

  it('rejects REORGANIZE_DIVISION when the division is in combat or encircled', () => {
    const eng = new SimEngine(19360101, 'GER');
    const army = eng.getArmySystemForTest();
    const div = army.getDivisionsFor('GER')[0]!;
    const targetTmpl = army.getDivisionTemplatesFor('GER').find((t) => t.kind === 'PZ_DIV')!;
    const firstBrig = army.getBrigade(div.brigadeIds[0]!)!;

    // 1. In combat -> rejected
    firstBrig.inCombatBattleId = 42;
    const combatRes = army.reorganizeDivision('GER', div.id, targetTmpl.id, 0, {
      getAvailableManpower: () => 500_000,
      consumeEquipment: () => 100,
      refundEquipment: () => {},
    });
    expect(combatRes.ok).toBe(false);
    expect(combatRes.reasonZh).toContain('交战');
    firstBrig.inCombatBattleId = null;

    // 2. Encircled -> rejected
    firstBrig.encircled = true;
    const encRes = army.reorganizeDivision('GER', div.id, targetTmpl.id, 0, {
      getAvailableManpower: () => 500_000,
      consumeEquipment: () => 100,
      refundEquipment: () => {},
    });
    expect(encRes.ok).toBe(false);
    expect(encRes.reasonZh).toContain('被围');
    firstBrig.encircled = false;
  });
});
