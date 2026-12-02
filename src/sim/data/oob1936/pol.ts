/**
 * POL 1936-01-01 Historical OOB:
 * 30 INF_DIV (active, 850‰) + 13 CAV_BDE (1930-1936 structure: 3 bdes in 2 cav divs + 10 indep bdes)
 * = 43 division-level units (73 brigades), organized by historical military districts (OK I-X).
 * Sources: pl.wikipedia (1921-1939 30 infantry divisions); wp39.struktury.net (Wielkie jednostki kawalerii 1930-1936).
 */
import type { NationOob1936, OobDivisionSeed } from './types';

const SRC_INF = 'pol_wiki_inf_1936';
const SRC_CAV = 'pol_wp39_cav_1930_1936';

const inf = (ord: number, armyKey: string, provHints: readonly number[]): OobDivisionSeed => ({
  nameZh: `第${ord}步兵师`,
  kind: 'INF_DIV',
  cadre: 'active',
  armyKey,
  provHints,
  sourceId: SRC_INF,
  verified: true,
});

const cav = (ord: number, armyKey: string, provHints: readonly number[]): OobDivisionSeed => ({
  nameZh: `第${ord}骑兵旅`,
  kind: 'CAV_BDE',
  cadre: 'active',
  armyKey,
  provHints,
  sourceId: SRC_CAV,
  verified: true,
});

export const POL_OOB_1936: NationOob1936 = {
  tag: 'POL',
  armyGroups: [
    { key: 'ag_west', nameZh: '西部防卫集团军群司令部' },
    { key: 'ag_east', nameZh: '东部与预备集团军群司令部' },
  ],
  armies: [
    { key: 'pol_1', nameZh: '波莫瑞—波兹南集团军', groupKey: 'ag_west', colorIndex: 0, commanderId: 'pol_kowalski' },
    { key: 'pol_2', nameZh: '罗兹—克拉科夫集团军', groupKey: 'ag_west', colorIndex: 1, commanderId: 'pol_nowak' },
    { key: 'pol_3', nameZh: '华沙—莫德林集团军', groupKey: 'ag_west', colorIndex: 2, commanderId: null },
    { key: 'pol_4', nameZh: '维尔诺—格罗德诺集团军', groupKey: 'ag_east', colorIndex: 3, commanderId: null },
    { key: 'pol_5', nameZh: '卢布林—布列斯特集团军', groupKey: 'ag_east', colorIndex: 4, commanderId: null },
    { key: 'pol_6', nameZh: '利沃夫—喀尔巴阡集团军', groupKey: 'ag_east', colorIndex: 5, commanderId: null },
  ],
  divisions: [
    // Army 1 (7 <= 8): Pomerania & Greater Poland (OK VII/VIII)
    inf(4, 'pol_1', [407]),
    inf(14, 'pol_1', [388]),
    inf(15, 'pol_1', [408]),
    inf(16, 'pol_1', [417, 407]),
    inf(17, 'pol_1', [389, 390]),
    cav(1, 'pol_1', [388, 390]),
    cav(2, 'pol_1', [408, 417]),

    // Army 2 (7 <= 8): Lodz, Silesia & Krakow (OK IV/V)
    inf(6, 'pol_2', [409]),
    inf(7, 'pol_2', [404, 415]),
    inf(10, 'pol_2', [403]),
    inf(21, 'pol_2', [410, 409]),
    inf(23, 'pol_2', [415]),
    cav(3, 'pol_2', [404, 403]),
    cav(4, 'pol_2', [409, 416]),

    // Army 3 (8 <= 8): Warsaw, Modlin & Mazovia (OK I)
    inf(8, 'pol_3', [383, 384]),
    inf(18, 'pol_3', [397, 383]),
    inf(25, 'pol_3', [389, 403]),
    inf(26, 'pol_3', [382, 384]),
    inf(28, 'pol_3', [384]),
    inf(2, 'pol_3', [416, 384]),
    cav(5, 'pol_3', [384, 382]),
    cav(6, 'pol_3', [397, 398]),

    // Army 4 (7 <= 8): Wilno & Grodno (OK III)
    inf(1, 'pol_4', [418]),
    inf(19, 'pol_4', [418, 391]),
    inf(20, 'pol_4', [386, 412]),
    inf(29, 'pol_4', [392]),
    inf(9, 'pol_4', [398, 385]),
    cav(7, 'pol_4', [418, 411]),
    cav(8, 'pol_4', [392, 397]),

    // Army 5 (7 <= 8): Lublin, Brest & Volhynia (OK II/IX)
    inf(3, 'pol_5', [394]),
    inf(13, 'pol_5', [399]),
    inf(27, 'pol_5', [402, 401]),
    inf(30, 'pol_5', [385, 387]),
    inf(22, 'pol_5', [405, 394]),
    cav(9, 'pol_5', [385, 387]),
    cav(10, 'pol_5', [399, 400]),

    // Army 6 (7 <= 8): Lwow & Carpathian district (OK VI/X)
    inf(5, 'pol_6', [395]),
    inf(11, 'pol_6', [414, 396]),
    inf(12, 'pol_6', [413]),
    inf(24, 'pol_6', [406, 405]),
    cav(11, 'pol_6', [395, 413]),
    cav(12, 'pol_6', [405, 406]),
    cav(13, 'pol_6', [396, 414]),
  ],
  overseasPools: [],
};
