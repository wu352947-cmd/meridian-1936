/**
 * Dynamic-sized Binary Ping-Pong Transferable ArrayBuffer Codec (Sandbox Batch S2, v4).
 * Scales cleanly beyond 32 KB for 2,500+ brigades & Worker-side division/army/group aggregates.
 * Pure TypeScript — safe in Web Worker and Node Vitest (zero SharedArrayBuffer).
 */
import type { SimSpeed } from './ClockCalendar';
import { REGIME_BY_CODE, REGIME_CODE } from '../data/nations1936Core';
import {
  AG_AGG_STRIDE,
  align4,
  ARMY_AGG_STRIDE,
  BRIGADE_STRIDE,
  calcSnapshotBytes,
  CODE_TO_SUPPLY,
  CODE_TO_TEMPLATE,
  DIV_AGG_STRIDE,
  HEADER_WORDS,
  MAX_SNAPSHOT_NATIONS,
  MAX_SUPPLY_BYTES,
  NATION_STRIDE,
  SNAPSHOT_MAGIC,
  SNAPSHOT_VERSION,
  SUPPLY_TO_CODE,
  TEMPLATE_TO_CODE,
  type ArmyAggregateRecord,
  type ArmyGroupAggregateRecord,
  type CompactBrigadeRecord,
  type DivisionAggregateRecord,
  type SimNationSnapshot,
  type WorldSnapshot,
} from './SnapshotCodecTypes';

export * from './SnapshotCodecTypes';

const NULL_U16 = 0xffff;

/** Allocate or reuse an ArrayBuffer guaranteed large enough for `snap`, then encode into it. */
export function encodeSnapshotDynamic(snap: WorldSnapshot, existingBuf?: ArrayBuffer | null): ArrayBuffer {
  const needed = calcSnapshotBytes(snap);
  const buf = existingBuf && existingBuf.byteLength >= needed ? existingBuf : new ArrayBuffer(needed);
  encodeSnapshot(snap, buf);
  return buf;
}

export function encodeSnapshot(snap: WorldSnapshot, buf: ArrayBuffer): void {
  const needed = calcSnapshotBytes(snap);
  if (buf.byteLength < needed) {
    throw new Error(`Snapshot buffer too small: ${buf.byteLength} < ${needed}`);
  }
  const view = new Int32Array(buf);
  const nCount = Math.min(snap.nations.length, MAX_SNAPSHOT_NATIONS);
  const tagIdx = new Map<string, number>();
  for (let i = 0; i < nCount; i++) tagIdx.set(snap.nations[i]!.tag, i);
  const playerIdx = tagIdx.get(snap.playerTag) ?? 0;

  const supplyLen = snap.supplyByProv ? Math.min(snap.supplyByProv.length, MAX_SUPPLY_BYTES) : 0;
  const brigs = snap.brigadeRecords ?? [];
  const divs = snap.divisionAggs ?? [];
  const armies = snap.armyAggs ?? [];
  const groups = snap.armyGroupAggs ?? [];

  const supplyOffset = (HEADER_WORDS + nCount * NATION_STRIDE) * 4;
  const brigadeOffset = supplyOffset + align4(supplyLen);
  const divOffset = brigadeOffset + brigs.length * BRIGADE_STRIDE * 4;
  const armyOffset = divOffset + divs.length * DIV_AGG_STRIDE * 4;
  const agOffset = armyOffset + armies.length * ARMY_AGG_STRIDE * 4;

  view[0] = SNAPSHOT_MAGIC;
  view[1] = SNAPSHOT_VERSION;
  view[2] = snap.tick | 0;
  view[3] = snap.speed | 0;
  view[4] = snap.paused ? 1 : 0;
  view[5] = snap.crisisPermille | 0;
  view[6] = playerIdx | 0;
  view[7] = nCount | 0;
  view[8] = snap.rngState[0] | 0;
  view[9] = snap.rngState[1] | 0;
  view[10] = snap.rngState[2] | 0;
  view[11] = snap.rngState[3] | 0;
  view[12] = snap.stateHash | 0;
  view[13] = snap.seqNo | 0;
  view[14] = supplyLen | 0;
  view[15] = supplyOffset | 0;
  view[16] = brigs.length | 0;
  view[17] = brigadeOffset | 0;
  view[18] = divs.length | 0;
  view[19] = divOffset | 0;
  view[20] = armies.length | 0;
  view[21] = armyOffset | 0;
  view[22] = groups.length | 0;
  view[23] = agOffset | 0;

  for (let i = 0; i < nCount; i++) {
    const n = snap.nations[i]!;
    const base = HEADER_WORDS + i * NATION_STRIDE;
    view[base] = n.apPermille | 0;
    view[base + 1] = n.apDailyPermille | 0;
    view[base + 2] = n.cohesionPermille | 0;
    view[base + 3] = n.readinessPermille | 0;
    view[base + 4] = n.manpowerK | 0;
    view[base + 5] = n.civ | 0;
    view[base + 6] = n.mil | 0;
    view[base + 7] = n.doc | 0;
    view[base + 8] = n.steelNet | 0;
    view[base + 9] = n.oilNet | 0;
    view[base + 10] = n.rareNet | 0;
    view[base + 11] = n.brigades | 0;
    view[base + 12] = n.ships | 0;
    view[base + 13] = n.airWings | 0;
    view[base + 14] = (n.researchSlots & 0xff) | ((REGIME_CODE[n.regime] & 0x0f) << 8) | (n.isMajor ? 0x1000 : 0);
    view[base + 15] = 0;
  }

  if (snap.supplyByProv && supplyLen > 0) {
    new Uint8Array(buf, supplyOffset, supplyLen).set(snap.supplyByProv.subarray(0, supplyLen));
  }

  let w = brigadeOffset >> 2;
  for (let i = 0; i < brigs.length; i++, w += BRIGADE_STRIDE) {
    const b = brigs[i]!;
    const oc = (tagIdx.get(b.owner) ?? 0) & 0xff;
    const fl = (b.manualOverride ? 1 : 0) | (b.retreating ? 2 : 0) | (b.encircled ? 4 : 0) | (b.inCombat ? 8 : 0);
    view[w] = b.id | 0;
    view[w + 1] = oc | ((b.provinceId & 0xfff) << 8) | ((TEMPLATE_TO_CODE[b.template] & 0xf) << 20) | ((SUPPLY_TO_CODE[b.supplyStatus] & 3) << 24) | (fl << 26);
    view[w + 2] = b.divisionId ?? -1;
    view[w + 3] = b.armyId ?? -1;
    view[w + 4] = (b.orgPermille & 0xffff) | ((b.strengthPermille & 0xffff) << 16);
    view[w + 5] = (b.moveProgressPermille & 0xffff) | ((b.etaTicks & 0xffff) << 16);
    view[w + 6] = ((b.movingToProvId ?? NULL_U16) & 0xffff) | (((b.moveTargetProvId ?? NULL_U16) & 0xffff) << 16);
  }

  w = divOffset >> 2;
  for (let i = 0; i < divs.length; i++, w += DIV_AGG_STRIDE) {
    const d = divs[i]!;
    const oc = (tagIdx.get(d.owner) ?? 0) & 0xff;
    const fl = (d.manualOverride ? 1 : 0) | (d.inCombat ? 2 : 0) | (d.encircled ? 4 : 0);
    view[w] = d.id | 0;
    view[w + 1] = oc | ((d.provinceId & 0xfff) << 8) | ((TEMPLATE_TO_CODE[d.leadTemplate] & 0xf) << 20) | ((SUPPLY_TO_CODE[d.supplyStatus] & 3) << 24) | (fl << 26);
    view[w + 2] = d.armyId ?? -1;
    view[w + 3] = (d.brigadeCount & 0xffff) | ((d.marchEtaDays & 0xffff) << 16);
    view[w + 4] = (d.avgOrgPermille & 0xffff) | ((d.avgStrengthPermille & 0xffff) << 16);
    view[w + 5] = d.marchProgressPermille | 0;
  }

  w = armyOffset >> 2;
  for (let i = 0; i < armies.length; i++, w += ARMY_AGG_STRIDE) {
    const a = armies[i]!;
    const oc = (tagIdx.get(a.owner) ?? 0) & 0xff;
    const fl = (a.inCombat ? 1 : 0) | (a.encircled ? 2 : 0) | (a.hasManualOverride ? 4 : 0);
    view[w] = a.id | 0;
    view[w + 1] = oc | ((a.medoidProvId & 0xfff) << 8) | ((SUPPLY_TO_CODE[a.supplyStatus] & 3) << 20) | ((a.posture === 'advance' ? 1 : 0) << 22) | (fl << 23);
    view[w + 2] = a.armyGroupId ?? -1;
    view[w + 3] = (a.divisionCount & 0xffff) | ((a.brigadeCount & 0xffff) << 16);
    view[w + 4] = (a.avgOrgPermille & 0xffff) | ((a.avgStrengthPermille & 0xffff) << 16);
    view[w + 5] = a.colorRgb24 & 0xffffff;
  }

  w = agOffset >> 2;
  for (let i = 0; i < groups.length; i++, w += AG_AGG_STRIDE) {
    const g = groups[i]!;
    const oc = (tagIdx.get(g.owner) ?? 0) & 0xff;
    const fl = (g.inCombat ? 1 : 0) | (g.encircled ? 2 : 0) | (g.hasManualOverride ? 4 : 0);
    view[w] = g.id | 0;
    view[w + 1] = oc | ((g.medoidProvId & 0xfff) << 8) | ((SUPPLY_TO_CODE[g.supplyStatus] & 3) << 20) | ((g.posture === 'advance' ? 1 : 0) << 22) | (fl << 23);
    view[w + 2] = g.armyCount | 0;
    view[w + 3] = (g.divisionCount & 0xffff) | ((g.brigadeCount & 0xffff) << 16);
    view[w + 4] = (g.avgOrgPermille & 0xffff) | ((g.avgStrengthPermille & 0xffff) << 16);
    view[w + 5] = g.colorRgb24 & 0xffffff;
  }
}

export function decodeSnapshot(buf: ArrayBuffer, tagOrder: readonly string[]): WorldSnapshot {
  const view = new Int32Array(buf);
  if (view[0] !== SNAPSHOT_MAGIC || view[1] !== SNAPSHOT_VERSION) {
    throw new Error(`Invalid snapshot header: magic=${view[0]} ver=${view[1]}`);
  }
  const tick = view[2] ?? 0;
  const rawSpeed = view[3] ?? 1;
  const speed = (rawSpeed >= 0 && rawSpeed <= 4 ? rawSpeed : 1) as SimSpeed;
  const paused = (view[4] ?? 1) !== 0;
  const crisisPermille = view[5] ?? 50;
  const playerIdx = view[6] ?? 0;
  const nCount = Math.min(view[7] ?? 0, tagOrder.length, MAX_SNAPSHOT_NATIONS);
  const rngState: [number, number, number, number] = [
    (view[8] ?? 0) >>> 0, (view[9] ?? 0) >>> 0, (view[10] ?? 0) >>> 0, (view[11] ?? 0) >>> 0,
  ];
  const stateHash = (view[12] ?? 0) >>> 0;
  const seqNo = view[13] ?? 0;
  const supplyLen = Math.min(Math.max(0, view[14] ?? 0), MAX_SUPPLY_BYTES);
  const supplyOffset = view[15] ?? 0;
  const bCount = Math.max(0, view[16] ?? 0);
  const bOff = (view[17] ?? 0) >> 2;
  const dCount = Math.max(0, view[18] ?? 0);
  const dOff = (view[19] ?? 0) >> 2;
  const aCount = Math.max(0, view[20] ?? 0);
  const aOff = (view[21] ?? 0) >> 2;
  const gCount = Math.max(0, view[22] ?? 0);
  const gOff = (view[23] ?? 0) >> 2;

  const nations: SimNationSnapshot[] = new Array(nCount);
  for (let i = 0; i < nCount; i++) {
    const base = HEADER_WORDS + i * NATION_STRIDE;
    const packed = view[base + 14] ?? 0;
    nations[i] = {
      tag: tagOrder[i] ?? 'GER', apPermille: view[base] ?? 0, apDailyPermille: view[base + 1] ?? 0,
      cohesionPermille: view[base + 2] ?? 500, readinessPermille: view[base + 3] ?? 200,
      manpowerK: view[base + 4] ?? 0, civ: view[base + 5] ?? 0, mil: view[base + 6] ?? 0,
      doc: view[base + 7] ?? 0, steelNet: view[base + 8] ?? 0, oilNet: view[base + 9] ?? 0,
      rareNet: view[base + 10] ?? 0, brigades: view[base + 11] ?? 0, ships: view[base + 12] ?? 0,
      airWings: view[base + 13] ?? 0, researchSlots: packed & 0xff,
      regime: REGIME_BY_CODE[(packed >> 8) & 0x0f] ?? 'neutral', isMajor: (packed & 0x1000) !== 0,
    };
  }

  const supplyByProv = supplyLen > 0 ? new Uint8Array(buf.slice(supplyOffset, supplyOffset + supplyLen)) : undefined;

  let brigadeRecords: CompactBrigadeRecord[] | undefined;
  if (bCount > 0) {
    brigadeRecords = new Array(bCount);
    for (let i = 0, w = bOff; i < bCount; i++, w += BRIGADE_STRIDE) {
      const p1 = view[w + 1]!; const p4 = view[w + 4]!; const p5 = view[w + 5]!; const p6 = view[w + 6]!;
      const fl = (p1 >>> 26) & 0x3f;
      const mTo = p6 & 0xffff; const mTgt = (p6 >>> 16) & 0xffff;
      brigadeRecords[i] = {
        id: view[w]!, owner: tagOrder[p1 & 0xff] ?? 'GER', provinceId: (p1 >>> 8) & 0xfff,
        divisionId: view[w + 2]! < 0 ? null : view[w + 2]!, armyId: view[w + 3]! < 0 ? null : view[w + 3]!,
        template: CODE_TO_TEMPLATE[(p1 >>> 20) & 0xf] ?? 'INF',
        supplyStatus: CODE_TO_SUPPLY[(p1 >>> 24) & 3] ?? 'ok',
        manualOverride: (fl & 1) !== 0, retreating: (fl & 2) !== 0, encircled: (fl & 4) !== 0, inCombat: (fl & 8) !== 0,
        orgPermille: p4 & 0xffff, strengthPermille: (p4 >>> 16) & 0xffff,
        moveProgressPermille: p5 & 0xffff, etaTicks: (p5 >>> 16) & 0xffff,
        movingToProvId: mTo === NULL_U16 ? null : mTo, moveTargetProvId: mTgt === NULL_U16 ? null : mTgt,
      };
    }
  }

  let divisionAggs: DivisionAggregateRecord[] | undefined;
  if (dCount > 0) {
    divisionAggs = new Array(dCount);
    for (let i = 0, w = dOff; i < dCount; i++, w += DIV_AGG_STRIDE) {
      const p1 = view[w + 1]!; const p3 = view[w + 3]!; const p4 = view[w + 4]!;
      const fl = (p1 >>> 26) & 0x3f;
      divisionAggs[i] = {
        id: view[w]!, owner: tagOrder[p1 & 0xff] ?? 'GER', provinceId: (p1 >>> 8) & 0xfff,
        leadTemplate: CODE_TO_TEMPLATE[(p1 >>> 20) & 0xf] ?? 'INF',
        supplyStatus: CODE_TO_SUPPLY[(p1 >>> 24) & 3] ?? 'ok',
        manualOverride: (fl & 1) !== 0, inCombat: (fl & 2) !== 0, encircled: (fl & 4) !== 0,
        armyId: view[w + 2]! < 0 ? null : view[w + 2]!,
        brigadeCount: p3 & 0xffff, marchEtaDays: (p3 >>> 16) & 0xffff,
        avgOrgPermille: p4 & 0xffff, avgStrengthPermille: (p4 >>> 16) & 0xffff,
        marchProgressPermille: view[w + 5]!,
      };
    }
  }

  let armyAggs: ArmyAggregateRecord[] | undefined;
  if (aCount > 0) {
    armyAggs = new Array(aCount);
    for (let i = 0, w = aOff; i < aCount; i++, w += ARMY_AGG_STRIDE) {
      const p1 = view[w + 1]!; const p3 = view[w + 3]!; const p4 = view[w + 4]!;
      const fl = (p1 >>> 23) & 0x1f;
      armyAggs[i] = {
        id: view[w]!, owner: tagOrder[p1 & 0xff] ?? 'GER', medoidProvId: (p1 >>> 8) & 0xfff,
        supplyStatus: CODE_TO_SUPPLY[(p1 >>> 20) & 3] ?? 'ok', posture: ((p1 >>> 22) & 1) === 1 ? 'advance' : 'hold',
        inCombat: (fl & 1) !== 0, encircled: (fl & 2) !== 0, hasManualOverride: (fl & 4) !== 0,
        armyGroupId: view[w + 2]! < 0 ? null : view[w + 2]!,
        divisionCount: p3 & 0xffff, brigadeCount: (p3 >>> 16) & 0xffff,
        avgOrgPermille: p4 & 0xffff, avgStrengthPermille: (p4 >>> 16) & 0xffff,
        colorRgb24: view[w + 5]! & 0xffffff,
      };
    }
  }

  let armyGroupAggs: ArmyGroupAggregateRecord[] | undefined;
  if (gCount > 0) {
    armyGroupAggs = new Array(gCount);
    for (let i = 0, w = gOff; i < gCount; i++, w += AG_AGG_STRIDE) {
      const p1 = view[w + 1]!; const p3 = view[w + 3]!; const p4 = view[w + 4]!;
      const fl = (p1 >>> 23) & 0x1f;
      armyGroupAggs[i] = {
        id: view[w]!, owner: tagOrder[p1 & 0xff] ?? 'GER', medoidProvId: (p1 >>> 8) & 0xfff,
        supplyStatus: CODE_TO_SUPPLY[(p1 >>> 20) & 3] ?? 'ok', posture: ((p1 >>> 22) & 1) === 1 ? 'advance' : 'hold',
        inCombat: (fl & 1) !== 0, encircled: (fl & 2) !== 0, hasManualOverride: (fl & 4) !== 0,
        armyCount: view[w + 2]!, divisionCount: p3 & 0xffff, brigadeCount: (p3 >>> 16) & 0xffff,
        avgOrgPermille: p4 & 0xffff, avgStrengthPermille: (p4 >>> 16) & 0xffff,
        colorRgb24: view[w + 5]! & 0xffffff,
      };
    }
  }

  return {
    tick, speed, paused, crisisPermille, playerTag: tagOrder[playerIdx] ?? 'GER',
    rngState, stateHash, seqNo, nations,
    ...(supplyByProv ? { supplyByProv } : {}),
    ...(brigadeRecords ? { brigadeRecords } : {}),
    ...(divisionAggs ? { divisionAggs } : {}),
    ...(armyAggs ? { armyAggs } : {}),
    ...(armyGroupAggs ? { armyGroupAggs } : {}),
  };
}
