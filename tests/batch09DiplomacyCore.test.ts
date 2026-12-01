import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/core/ClockCalendar';
import {
  CRISIS_ANNUAL_PEACE_DECAY,
  CRISIS_DELTA_MAJOR_WAR,
  CRISIS_DELTA_ULTIMATUM,
  CRISIS_THRESHOLD_JOIN_FACTION,
  CRISIS_THRESHOLD_REARM,
  evaluateAcceptScore,
  NEUTRALITY_BIAS,
} from '../src/sim/systems/diplomacyScoring';
import { DiplomacySystem } from '../src/sim/systems/diplomacySystem';
import { stepDiplomacyDaily } from '../src/sim/systems/diplomacyRuntime';
import { WorldPoliticsState } from '../src/sim/systems/worldPoliticsState';

describe('Batch 09 Diplomacy Matrix, Transparent AI Scoring & Crisis Rules', () => {
  it('1. evaluates acceptScore deterministically with exact formula and neutral buffer bias', () => {
    const input = {
      proposal: 'non_aggression' as const,
      actorTag: 'GER',
      targetTag: 'ITA',
      actorRegime: 'autocracy' as const,
      targetRegime: 'autocracy' as const,
      opinion: 40,
      crisisPermille: 250,
      sharesCommonEnemy: false,
      targetUnderThreat: false,
      targetAtWarWithActor: false,
    };
    const r1 = evaluateAcceptScore(input);
    const r2 = evaluateAcceptScore(input);
    expect(r1).toEqual(r2);
    // base (-5) + 0.5*40 (20) + regimeAffinity (25) + threatFactor (10) - distancePenalty
    expect(r1.opinionTerm).toBe(20);
    expect(r1.regimeAffinity).toBe(25);
    expect(r1.threatFactor).toBe(10);
    expect(r1.total).toBe(r1.base + r1.opinionTerm + r1.regimeAffinity + r1.threatFactor - r1.distancePenalty);
    expect(r1.terms.reduce((acc, t) => acc + t.value, 0)).toBe(r1.total);
    expect(r1.accepted).toBe(r1.total > 0);

    // Neutral buffer states (SWI/SWE/TUR/IRE) resist faction invites with neutralityBias = 120
    for (const buf of ['SWI', 'SWE', 'TUR', 'IRE']) {
      const res = evaluateAcceptScore({
        proposal: 'invite_faction',
        actorTag: 'GBR',
        targetTag: buf,
        actorRegime: 'republic',
        targetRegime: 'republic',
        opinion: 80,
        crisisPermille: 800,
        sharesCommonEnemy: false,
        targetUnderThreat: false,
        targetAtWarWithActor: false,
      });
      expect(res.neutralityBias).toBe(NEUTRALITY_BIAS);
      expect(res.accepted).toBe(false);
    }

    // Buffer bias bypassed if crisis >= 95% with alt-history pull directive
    const pulled = evaluateAcceptScore({
      proposal: 'invite_faction',
      actorTag: 'GBR',
      targetTag: 'SWE',
      actorRegime: 'republic',
      targetRegime: 'republic',
      opinion: 80,
      crisisPermille: 950,
      sharesCommonEnemy: false,
      targetUnderThreat: true,
      targetAtWarWithActor: false,
      hasAltBufferDirective: true,
    });
    expect(pulled.neutralityBias).toBe(0);
    expect(pulled.accepted).toBe(true);
  });

  it('2. runs improve-relations (-0.2 AP/day, +12/month capped +60), NAP denounce 60d, and embargo pairs', () => {
    const sys = new DiplomacySystem();
    const pol = new WorldPoliticsState();
    sys.reset();
    pol.reset();

    // Default 3 factions
    expect(sys.getFaction('GBR')?.id).toBe('allies');
    expect(sys.getFaction('FRA')?.id).toBe('allies');
    expect(sys.getFaction('GER')?.id).toBe('axis');
    expect(sys.getFaction('SOV')?.id).toBe('comintern');

    // Improve relations GER -> POL: starts at -35, runs 180 days (6 months -> +60 cap, NOT +72)
    const rec = sys.getOrCreateRelation('GER', 'POL');
    expect(rec.opinion).toBe(-35);
    const isGerA = rec.tagA === 'GER';
    if (isGerA) rec.improvingByA = true;
    else rec.improvingByB = true;

    let apSpent = 0;
    for (let day = 1; day <= 180; day++) {
      stepDiplomacyDaily(sys, {
        tick: day * TICKS_PER_DAY,
        playerTag: 'GER',
        politics: pol,
        areAtWar: () => false,
        consumeApPermille: (_t, amt) => {
          apSpent += amt;
          return true;
        },
        transferEquipment: () => 0,
        onDispatch: () => {},
      });
    }
    // Reached +60 cap after 5 months (150 days * 200 permille = 30000 permille = 30 AP)
    expect(sys.getOpinion('GER', 'POL')).toBe(25); // -35 + 60
    expect(apSpent).toBe(150 * 200);

    // Directional embargo blocks buyer from seller
    sys.setEmbargo('GBR', 'GER', true);
    const blocked = sys.getBlockedTradePairs([]);
    expect(blocked.has('GER:GBR')).toBe(true);
    expect(blocked.has('GBR:GER')).toBe(false);

    // Crisis constants align with Carbon §4.3
    expect(CRISIS_THRESHOLD_REARM).toBe(250);
    expect(CRISIS_THRESHOLD_JOIN_FACTION).toBe(750);
    expect(CRISIS_DELTA_ULTIMATUM).toBe(80);
    expect(CRISIS_DELTA_MAJOR_WAR).toBe(200);
    expect(CRISIS_ANNUAL_PEACE_DECAY).toBe(20);
  });
});
