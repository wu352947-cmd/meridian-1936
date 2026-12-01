import { describe, expect, it } from 'vitest';
import { COUNTRIES_1936 } from '../src/data/countries1936';
import { dateStringToTick, TICKS_PER_DAY } from '../src/sim/core/ClockCalendar';
import { SimEngine } from '../src/sim/core/SimEngine';
import { getDirectiveNode } from '../src/sim/data/directives1936';
import { DISPATCH_EVENTS_1936 } from '../src/sim/data/events1936';
import { getSimProvince } from '../src/sim/data/provinces1936';
import { REGISTERED_EFFECT_TYPES, type ConditionExpr } from '../src/sim/schema/directiveEventSchema';

const REQUIRED_EVENT_IDS = [
  'rhineland_remilitarization', 'spanish_civil_war', 'scw_volunteers', 'anti_comintern_pact',
  'anschluss', 'munich_crisis', 'first_vienna_award', 'bohemia_dismemberment', 'memel_ultimatum',
  'british_guarantee_poland', 'pact_of_steel', 'molotov_ribbentrop', 'danzig_ultimatum',
  'poland_partition', 'western_war_entry', 'winter_war', 'moscow_armistice',
  'scandinavian_campaign', 'vichy_armistice', 'free_france', 'britain_alone', 'barbarossa',
  'lend_lease_europe', 'italian_armistice', 'casablanca_conference', 'normandy_second_front',
  'bagration_offensive', 've_day_dispatch',
] as const;

function validateConditionRefs(expr: ConditionExpr, context: string): void {
  if ('completedDirective' in expr) {
    const id = typeof expr.completedDirective === 'string' ? expr.completedDirective : expr.completedDirective.id;
    expect(getDirectiveNode(id), `Invalid directive ${id} in ${context}`).not.toBeNull();
  }
  if ('ownsProvince' in expr) {
    const pid = typeof expr.ownsProvince === 'number' ? expr.ownsProvince : expr.ownsProvince.provId;
    expect(getSimProvince(pid), `Invalid prov ${pid} in ${context}`).not.toBeNull();
  }
  if ('provinceControlledBy' in expr) {
    expect(getSimProvince(expr.provinceControlledBy.provId), `Invalid prov in ${context}`).not.toBeNull();
    expect(COUNTRIES_1936[expr.provinceControlledBy.tag], `Invalid tag in ${context}`).toBeDefined();
  }
  if ('countryExists' in expr) expect(COUNTRIES_1936[expr.countryExists], `Invalid tag in ${context}`).toBeDefined();
  if ('countryNotExists' in expr) expect(COUNTRIES_1936[expr.countryNotExists], `Invalid tag in ${context}`).toBeDefined();
  if ('all' in expr) expr.all.forEach((c) => validateConditionRefs(c, context));
  if ('any' in expr) expr.any.forEach((c) => validateConditionRefs(c, context));
  if ('not' in expr) validateConditionRefs(expr.not, context);
}

describe('Batch 08 28-Chain Urgent Dispatches & Historical Sequences', () => {
  it('1. statically validates all 28 dispatches (exact IDs, valid refs, >=1 option, registered effects, 80-150 char prose)', () => {
    expect(DISPATCH_EVENTS_1936.length).toBe(28);
    const byId = new Map(DISPATCH_EVENTS_1936.map((e) => [e.id, e]));
    expect(byId.size).toBe(28);
    for (const reqId of REQUIRED_EVENT_IDS) {
      expect(byId.has(reqId), `Missing required event ID: ${reqId}`).toBe(true);
    }

    const banned = /卐|卍|swastika|fasces|大屠杀|集中营/i;
    for (const ev of DISPATCH_EVENTS_1936) {
      expect(COUNTRIES_1936[ev.targetTag], `Invalid targetTag ${ev.targetTag} on ${ev.id}`).toBeDefined();
      expect(ev.bodyZh.length, `Body length out of [80,150] on ${ev.id}: ${ev.bodyZh.length}`).toBeGreaterThanOrEqual(80);
      expect(ev.bodyZh.length, `Body length out of [80,150] on ${ev.id}: ${ev.bodyZh.length}`).toBeLessThanOrEqual(150);
      expect(banned.test(ev.bodyZh), `Prohibited token in ${ev.id}`).toBe(false);
      expect(ev.options.length, `No options on ${ev.id}`).toBeGreaterThanOrEqual(1);
      expect(ev.options.length).toBeLessThanOrEqual(3);

      if (ev.trigger.completedDirective) {
        const id = typeof ev.trigger.completedDirective === 'string' ? ev.trigger.completedDirective : ev.trigger.completedDirective.id;
        expect(getDirectiveNode(id), `Invalid trigger directive ${id} on ${ev.id}`).not.toBeNull();
      }
      if (ev.trigger.provinceControlledBy) {
        expect(getSimProvince(ev.trigger.provinceControlledBy.provId), `Invalid trigger prov on ${ev.id}`).not.toBeNull();
      }
      if (ev.trigger.condition) validateConditionRefs(ev.trigger.condition, ev.id);

      for (const opt of ev.options) {
        for (const eff of opt.effects) {
          expect(REGISTERED_EFFECT_TYPES.has(eff.type), `Unregistered effect ${eff.type} on ${ev.id}`).toBe(true);
          if (eff.type === 'TRANSFER_PROVINCES' || eff.type === 'CREATE_COUNTRY') {
            for (const pid of eff.provinceIds) expect(getSimProvince(pid), `Invalid prov ${pid} on ${ev.id}`).not.toBeNull();
          }
          if (eff.type === 'TRIGGER_EVENT') {
            expect(byId.has(eff.eventId), `Invalid chained eventId ${eff.eventId} on ${ev.id}`).toBe(true);
          }
        }
      }
    }
  });

  it('2. runs 1936 historical chain (Rhineland -> SPA split + volunteers -> bloodless Anschluss -> Munich Sudeten -> Bohemia/Memel/Guarantee -> Winter War/Moscow Peace -> Vichy/Free France)', () => {
    const eng = new SimEngine(19360101, 'SWI'); // neutral observer so major AI runs historical chain cleanly
    eng.paused = false;

    // 1. Advance to 1936-03-10 -> GER completed ger_rhineland & rhineland_remilitarization fired
    eng.stepMany(dateStringToTick('1936-03-10')!);
    expect(eng.getDirectiveSystemForTest().hasCompleted('GER', 'ger_rhineland')).toBe(true);
    expect(eng.getEventEngineForTest().hasFired('rhineland_remilitarization')).toBe(true);
    expect(eng.crisisPermille).toBeGreaterThanOrEqual(100);

    // 2. Advance to 1936-08-05 -> Spanish Civil War dynamically splits SPA from SPR + volunteers sent
    eng.stepMany(dateStringToTick('1936-08-05')! - eng.tick);
    expect(eng.getEventEngineForTest().hasFired('spanish_civil_war')).toBe(true);
    expect(eng.getEventEngineForTest().hasFired('scw_volunteers')).toBe(true);
    expect(eng.getPoliticsForTest().countryExists('SPA')).toBe(true);
    expect(eng.getPoliticsForTest().getOwner(580)).toBe('SPA'); // Seville
    expect(eng.getPoliticsForTest().getOwner(599)).toBe('SPA'); // Tangier / Spanish Morocco
    expect(eng.getPoliticsForTest().getOwner(594)).toBe('SPR'); // Madrid stays Republican
    expect(eng.getCombatSystemForTest().areAtWar('SPA', 'SPR')).toBe(true);

    // 3. Advance through 1938-11-10 -> bloodless Anschluss + Munich Sudetenland 3 provinces ceded
    eng.stepMany(dateStringToTick('1938-11-10')! - eng.tick);
    expect(eng.getEventEngineForTest().hasFired('anschluss')).toBe(true);
    expect(eng.getPoliticsForTest().countryExists('AUS')).toBe(false);
    expect(eng.getPoliticsForTest().getOwner(4)).toBe('GER'); // Vienna annexed bloodlessly
    expect(eng.getEventEngineForTest().hasFired('munich_crisis')).toBe(true);
    expect(eng.getPoliticsForTest().getOwner(37)).toBe('GER'); // Pilsen
    expect(eng.getPoliticsForTest().getOwner(44)).toBe('GER'); // Usti
    expect(eng.getPoliticsForTest().getOwner(45)).toBe('GER'); // Pardubice
    expect(eng.getCombatSystemForTest().areAtWar('FRA', 'GER')).toBe(false);

    // 4. Advance through 1939-06-01 -> Bohemia dismemberment, Memel, and British guarantee of Poland (crisis >= 50%)
    eng.stepMany(dateStringToTick('1939-06-01')! - eng.tick);
    expect(eng.getEventEngineForTest().hasFired('bohemia_dismemberment')).toBe(true);
    expect(eng.getEventEngineForTest().hasFired('memel_ultimatum')).toBe(true);
    expect(eng.getPoliticsForTest().getOwner(364)).toBe('GER'); // Memel
    expect(eng.getEventEngineForTest().hasFired('british_guarantee_poland')).toBe(true);
    expect(eng.getPoliticsForTest().hasGuarantee('GBR', 'POL')).toBe(true);

    // 5. Verify Winter War -> 90 days holding Helsinki triggers Moscow Armistice (2 border provs, FIN survives)
    eng.stepMany(dateStringToTick('1939-11-25')! - eng.tick);
    eng.getDirectiveSystemForTest().forceCompleteForTest('SOV', 'sov_karelia_claim', eng.getEffectContextForTest());
    eng.stepMany(100 * TICKS_PER_DAY);
    expect(eng.getEventEngineForTest().hasFired('winter_war')).toBe(true);
    expect(eng.getEventEngineForTest().hasFired('moscow_armistice')).toBe(true);
    expect(eng.getCombatSystemForTest().areAtWar('SOV', 'FIN')).toBe(false);
    expect(eng.getPoliticsForTest().getOwner(71)).toBe('SOV');
    expect(eng.getPoliticsForTest().getOwner(74)).toBe('SOV');
    expect(eng.getPoliticsForTest().getOwner(76)).toBe('FIN'); // Helsinki stays Finnish

    // 6. Verify Vichy Armistice creates VIC puppet & triggers Free France when Paris falls & metro surrender >= 45%
    eng.getEffectContextForTest().declareWar('GER', 'FRA');
    for (const pid of [119, 120, 122, 124, 127, 128, 129, 130, 131, 133, 134, 136, 138]) {
      eng.getCombatSystemForTest().setController(pid, 'GER');
    }
    eng.stepMany(2 * TICKS_PER_DAY);
    expect(eng.getEventEngineForTest().hasFired('vichy_armistice')).toBe(true);
    expect(eng.getPoliticsForTest().countryExists('VIC')).toBe(true);
    expect(eng.getPoliticsForTest().getOverlord('VIC')).toBe('GER');
    expect(eng.getEventEngineForTest().hasFired('free_france')).toBe(true);
  }, 15000);

  it('3. pauses automatically for player decision and launches early 1938 Franco-German war when France refuses Munich', () => {
    const eng = new SimEngine(19360101, 'FRA');
    eng.paused = false;
    eng.applyImmediate({
      tick: 0,
      actorTag: 'FRA',
      type: 'TRIGGER_EVENT_DEBUG',
      payload: { eventId: 'munich_crisis', targetTag: 'FRA' },
    });
    expect(eng.paused).toBe(true);
    const pending = eng.getEventSnapshot().pending;
    expect(pending?.eventId).toBe('munich_crisis');

    // Choose Option 2: refuse Munich -> immediate war between FRA/CZE and GER, Sudetenland stays CZE
    eng.applyImmediate({
      tick: eng.tick,
      actorTag: 'FRA',
      type: 'RESOLVE_EVENT_OPTION',
      payload: { eventId: 'munich_crisis', optionId: 'refuse_munich' },
    });
    expect(eng.getEventSnapshot().pending).toBeNull();
    expect(eng.getCombatSystemForTest().areAtWar('FRA', 'GER')).toBe(true);
    expect(eng.getCombatSystemForTest().areAtWar('CZE', 'GER')).toBe(true);
    expect(eng.getPoliticsForTest().getOwner(37)).toBe('CZE');
    expect(eng.getPoliticsForTest().getOwner(44)).toBe('CZE');
  });
});
