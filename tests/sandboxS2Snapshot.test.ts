import { describe, expect, it } from 'vitest';
import { SimEngine } from '../src/sim/core/SimEngine';
import {
  calcSnapshotBytes,
  decodeSnapshot,
  encodeSnapshot,
  encodeSnapshotDynamic,
  SNAPSHOT_MIN_BYTES,
  type ArmyAggregateRecord,
  type ArmyGroupAggregateRecord,
  type CompactBrigadeRecord,
  type DivisionAggregateRecord,
  type WorldSnapshot,
} from '../src/sim/core/SnapshotCodec';
import { BRIGADE_TYPE_ORDER } from '../src/sim/data/brigadeTemplates';
import { PLAYABLE_TAG_LIST } from '../src/sim/data/nations1936';

describe('Sandbox Batch S2 — Dynamic SnapshotCodec & Worker Aggregates', () => {
  it('1. encodes & decodes 2,500 brigades + 650 divisions + 100 armies + 20 army groups without overflow', () => {
    const baseEng = new SimEngine(19360101, 'GER');
    const baseSnap = baseEng.getSnapshot();
    const tags = baseEng.getTagOrder();
    const supOrder = ['ok', 'low', 'starving'] as const;

    const brigadeRecords: CompactBrigadeRecord[] = [];
    for (let i = 0; i < 2500; i++) {
      brigadeRecords.push({
        id: i + 1,
        owner: tags[i % tags.length]!,
        provinceId: (i % 670) + 1,
        divisionId: i < 2400 ? Math.floor(i / 4) + 1 : null,
        armyId: i < 2450 ? (i % 100) + 1 : null,
        template: BRIGADE_TYPE_ORDER[i % BRIGADE_TYPE_ORDER.length]!,
        orgPermille: (i * 37) % 1001,
        strengthPermille: 200 + ((i * 53) % 801),
        supplyStatus: supOrder[i % 3]!,
        manualOverride: i % 5 === 0,
        retreating: i % 19 === 0,
        encircled: i % 23 === 0,
        inCombat: i % 7 === 0,
        moveProgressPermille: i % 4 === 0 ? (i * 11) % 1000 : 0,
        etaTicks: i % 4 === 0 ? (i % 24) + 1 : 0,
        movingToProvId: i % 4 === 0 ? ((i + 3) % 670) + 1 : null,
        moveTargetProvId: i % 4 === 0 ? ((i + 9) % 670) + 1 : null,
      });
    }

    const divisionAggs: DivisionAggregateRecord[] = [];
    for (let i = 0; i < 650; i++) {
      divisionAggs.push({
        id: i + 1,
        owner: tags[i % tags.length]!,
        armyId: (i % 100) + 1,
        provinceId: (i % 670) + 1,
        leadTemplate: BRIGADE_TYPE_ORDER[i % BRIGADE_TYPE_ORDER.length]!,
        brigadeCount: 4,
        avgOrgPermille: 500 + (i % 500),
        avgStrengthPermille: 600 + (i % 400),
        supplyStatus: supOrder[i % 3]!,
        manualOverride: i % 6 === 0,
        inCombat: i % 4 === 0,
        encircled: i % 17 === 0,
        marchEtaDays: i % 3 === 0 ? (i % 9) + 1 : 0,
        marchProgressPermille: i % 3 === 0 ? (i * 29) % 1000 : 0,
      });
    }

    const armyAggs: ArmyAggregateRecord[] = [];
    for (let i = 0; i < 100; i++) {
      armyAggs.push({
        id: i + 1,
        owner: tags[i % tags.length]!,
        armyGroupId: i < 80 ? (i % 20) + 1 : null,
        medoidProvId: (i * 5) % 670 + 1,
        divisionCount: 6,
        brigadeCount: 24,
        avgOrgPermille: 700 + (i % 300),
        avgStrengthPermille: 750 + (i % 250),
        supplyStatus: supOrder[i % 3]!,
        posture: i % 2 === 0 ? 'advance' : 'hold',
        inCombat: i % 3 === 0,
        encircled: i % 11 === 0,
        hasManualOverride: i % 5 === 0,
        colorRgb24: (0x336699 + i * 1023) & 0xffffff,
      });
    }

    const armyGroupAggs: ArmyGroupAggregateRecord[] = [];
    for (let i = 0; i < 20; i++) {
      armyGroupAggs.push({
        id: i + 1,
        owner: tags[i % tags.length]!,
        medoidProvId: (i * 19) % 670 + 1,
        armyCount: 4,
        divisionCount: 24,
        brigadeCount: 96,
        avgOrgPermille: 820,
        avgStrengthPermille: 880,
        supplyStatus: supOrder[i % 3]!,
        posture: i % 2 === 0 ? 'advance' : 'hold',
        inCombat: true,
        encircled: false,
        hasManualOverride: i % 3 === 0,
        colorRgb24: 0xc84b31,
      });
    }

    const bigSnap: WorldSnapshot = {
      ...baseSnap,
      brigadeRecords,
      divisionAggs,
      armyAggs,
      armyGroupAggs,
    };

    const needed = calcSnapshotBytes(bigSnap);
    expect(needed).toBeGreaterThan(SNAPSHOT_MIN_BYTES);
    // Fixed 32 KB buffer MUST reject oversized snapshot cleanly
    expect(() => encodeSnapshot(bigSnap, new ArrayBuffer(SNAPSHOT_MIN_BYTES))).toThrow();

    // Dynamic allocation grows buffer and round-trips every single record losslessly
    const buf = encodeSnapshotDynamic(bigSnap, new ArrayBuffer(SNAPSHOT_MIN_BYTES));
    expect(buf.byteLength).toBe(needed);
    const decoded = decodeSnapshot(buf, tags);

    expect(decoded.brigadeRecords?.length).toBe(2500);
    expect(decoded.divisionAggs?.length).toBe(650);
    expect(decoded.armyAggs?.length).toBe(100);
    expect(decoded.armyGroupAggs?.length).toBe(20);
    expect(decoded.brigadeRecords).toEqual(brigadeRecords);
    expect(decoded.divisionAggs).toEqual(divisionAggs);
    expect(decoded.armyAggs).toEqual(armyAggs);
    expect(decoded.armyGroupAggs).toEqual(armyGroupAggs);

    // Reusing an already-sufficient buffer returns the exact same ArrayBuffer reference
    const reused = encodeSnapshotDynamic(bigSnap, buf);
    expect(reused).toBe(buf);
  });

  it('2. matches Worker-side division/army/group aggregates with live stress scenario state', () => {
    const eng = new SimEngine(19360101, 'GER');
    eng.resetScenario({
      scenarioId: '1936',
      countryTag: 'GER',
      seed: 19360101,
      startDate: '1936-03-01',
      stressPreset: 'late_war',
      paused: true,
    });
    const snap = eng.getSnapshot();
    const bytes = calcSnapshotBytes(snap);
    expect(bytes).toBeGreaterThan(SNAPSHOT_MIN_BYTES);
    const buf = encodeSnapshotDynamic(snap);
    const dec = decodeSnapshot(buf, eng.getTagOrder());

    const armySnap = eng.getArmySnapshot('GER');
    expect(dec.brigadeRecords?.length).toBe(armySnap.brigades.length);
    expect(dec.divisionAggs?.length).toBe(armySnap.divisions.length);
    expect(dec.armyAggs!.length).toBeGreaterThan(40);
    expect(dec.armyGroupAggs!.length).toBeGreaterThanOrEqual(10);

    // Cross-check division aggregate numbers against brigade records
    const gerDiv0 = armySnap.divisions.find((d) => d.owner === 'GER')!;
    const agg0 = dec.divisionAggs!.find((d) => d.id === gerDiv0.id)!;
    expect(agg0.brigadeCount).toBe(gerDiv0.brigadeIds.length);
    expect(agg0.provinceId).toBe(gerDiv0.provinceId);
    expect(agg0.avgOrgPermille).toBe(gerDiv0.avgOrgPermille);
    expect(agg0.avgStrengthPermille).toBe(gerDiv0.avgStrengthPermille);
    expect(agg0.leadTemplate).toBe(gerDiv0.leadTemplate);

    // Opening 1936 snapshot still fits inside 32 KB for backwards compatibility
    const openEng = new SimEngine(19360101, 'GER');
    const openBytes = calcSnapshotBytes(openEng.getSnapshot());
    expect(openBytes).toBe(SNAPSHOT_MIN_BYTES);
    const openBuf = new ArrayBuffer(SNAPSHOT_MIN_BYTES);
    encodeSnapshot(openEng.getSnapshot(), openBuf);
    expect(decodeSnapshot(openBuf, PLAYABLE_TAG_LIST).brigadeRecords?.length).toBe(567);

    console.info(`[S2-snapshot] opening=${openBytes}B, stress(${armySnap.brigades.length} brigs)=${bytes}B`);
  }, 30_000);
});
