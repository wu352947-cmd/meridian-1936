/**
 * ITA 1936-01-01 Historical OOB (Baistrocchi 1934 peacetime structure):
 * 31 INF_DIV (mixed/cadre 600‰, verified:false conservative due to East Africa deployments)
 * + 3 Fast Divisions (CAV_DIV, active 850‰) + 4 Alpine Divisions (MTN_DIV, active 850‰)
 * = 38 divisions (69 brigades). "Trento" Motorized Division forms on 1936-06-02 via event.
 * Source: Baldelli, Istituto del Nastro Azzurro / CESVAM (1934 structure).
 */
import type { NationOob1936, OobDivisionSeed } from './types';

const SRC = 'ita_baldelli_1934';

const inf = (ord: number, armyKey: string, provHints: readonly number[]): OobDivisionSeed => ({
  nameZh: `第${ord}步兵师`,
  kind: 'INF_DIV',
  cadre: 'cadre',
  mixedWithArtillery: true,
  armyKey,
  provHints,
  sourceId: SRC,
  verified: false, // conservative 600‰ fill due to early-1936 East Africa deployments
});

const celere = (ord: number, armyKey: string, provHints: readonly number[]): OobDivisionSeed => ({
  nameZh: `第${ord}快速师`,
  kind: 'CAV_DIV',
  cadre: 'active',
  armyKey,
  provHints,
  sourceId: SRC,
  verified: true,
});

const alpine = (ord: number, armyKey: string, provHints: readonly number[]): OobDivisionSeed => ({
  nameZh: `第${ord}阿尔卑斯山地师`,
  kind: 'MTN_DIV',
  cadre: 'active',
  armyKey,
  provHints,
  sourceId: SRC,
  verified: true,
});

export const ITA_OOB_1936: NationOob1936 = {
  tag: 'ITA',
  armyGroups: [
    { key: 'ag_north', nameZh: '北部集团军群司令部' },
    { key: 'ag_south', nameZh: '中南部与海岛集团军群司令部' },
  ],
  armies: [
    { key: 'ita_1', nameZh: '第1西阿尔卑斯集团军', groupKey: 'ag_north', colorIndex: 0, commanderId: 'ita_ferrari' },
    { key: 'ita_2', nameZh: '第2东阿尔卑斯集团军', groupKey: 'ag_north', colorIndex: 1, commanderId: null },
    { key: 'ita_3', nameZh: '第3波河机动集团军', groupKey: 'ag_north', colorIndex: 2, commanderId: null },
    { key: 'ita_4', nameZh: '第4中部防卫集团军', groupKey: 'ag_south', colorIndex: 3, commanderId: null },
    { key: 'ita_5', nameZh: '第5南部与海岛集团军', groupKey: 'ag_south', colorIndex: 4, commanderId: null },
  ],
  divisions: [
    // Army 1 (8 <= 8): Piedmont, Liguria & Lombardy
    inf(1, 'ita_1', [310]),
    inf(2, 'ita_1', [312]),
    inf(3, 'ita_1', [326]),
    inf(4, 'ita_1', [333]),
    inf(5, 'ita_1', [310, 333]),
    alpine(1, 'ita_1', [312, 310]),
    alpine(2, 'ita_1', [320, 333]),
    celere(1, 'ita_1', [333, 310]),

    // Army 2 (8 <= 8): Trentino, Veneto & Friuli
    inf(6, 'ita_2', [320]),
    inf(7, 'ita_2', [329]),
    inf(8, 'ita_2', [332]),
    inf(9, 'ita_2', [321]),
    inf(10, 'ita_2', [309]),
    alpine(3, 'ita_2', [316, 309]),
    alpine(4, 'ita_2', [321, 332]),
    celere(2, 'ita_2', [329, 332]),

    // Army 3 (8 <= 8): Emilia-Romagna & Tuscany
    inf(11, 'ita_3', [324]),
    inf(12, 'ita_3', [327]),
    inf(13, 'ita_3', [328]),
    inf(14, 'ita_3', [325]),
    inf(15, 'ita_3', [324, 325]),
    inf(16, 'ita_3', [327, 326]),
    inf(17, 'ita_3', [328, 324]),
    celere(3, 'ita_3', [324, 328]),

    // Army 4 (7 <= 8): Central Italy & Rome
    inf(18, 'ita_4', [317]),
    inf(19, 'ita_4', [317]),
    inf(20, 'ita_4', [315]),
    inf(21, 'ita_4', [322]),
    inf(22, 'ita_4', [318]),
    inf(23, 'ita_4', [330]),
    inf(24, 'ita_4', [317, 315]),

    // Army 5 (7 <= 8): Southern Italy, Sicily & Sardinia
    inf(25, 'ita_5', [311]),
    inf(26, 'ita_5', [319]),
    inf(27, 'ita_5', [323]),
    inf(28, 'ita_5', [331]),
    inf(29, 'ita_5', [348]),
    inf(30, 'ita_5', [349]),
    inf(31, 'ita_5', [351]),
  ],
  overseasPools: [],
};
