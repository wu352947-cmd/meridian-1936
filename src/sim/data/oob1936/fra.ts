/**
 * FRA 1936-01-01 Historical OOB:
 * Metropolitan map: 20 INF_DIV + 4 CAV_DIV + 1 mechanized cavalry (PZ_DIV [ARM, MOT]) = 25 divisions (46 brigades).
 * Overseas account: 5 colonial INF_DIV + ~200,000 overseas manpower, recall 30 days (500‰ max recallable).
 * Source: B. H. Liddell Hart, The Spectator, 1936-12-18.
 */
import type { NationOob1936, OobDivisionSeed } from './types';

const SRC = 'fra_liddell_hart_1936';

const div = (
  nameZh: string,
  kind: OobDivisionSeed['kind'],
  armyKey: string,
  provHints: readonly number[],
): OobDivisionSeed => ({
  nameZh,
  kind,
  cadre: 'active',
  armyKey,
  provHints,
  sourceId: SRC,
  verified: true,
});

export const FRA_OOB_1936: NationOob1936 = {
  tag: 'FRA',
  armyGroups: [
    { key: 'ag_ne', nameZh: '东北集团军群司令部' },
    { key: 'ag_south', nameZh: '东南与总预备集团军群司令部' },
  ],
  armies: [
    { key: 'fra_1', nameZh: '第1北部集团军', groupKey: 'ag_ne', colorIndex: 0, commanderId: 'fra_delacroix' },
    { key: 'fra_2', nameZh: '第2阿尔萨斯—洛林集团军', groupKey: 'ag_ne', colorIndex: 1, commanderId: 'fra_laurent' },
    { key: 'fra_3', nameZh: '第3阿尔卑斯集团军', groupKey: 'ag_south', colorIndex: 2, commanderId: null },
    { key: 'fra_4', nameZh: '第4腹地总预备集团军', groupKey: 'ag_south', colorIndex: 3, commanderId: null },
  ],
  divisions: [
    // Army 1 (7 divs <= 8): Northern frontier & Paris basin
    div('第1步兵师', 'INF_DIV', 'fra_1', [133]),
    div('第2步兵师', 'INF_DIV', 'fra_1', [133, 124]),
    div('第3步兵师', 'INF_DIV', 'fra_1', [124]),
    div('第4步兵师', 'INF_DIV', 'fra_1', [134]),
    div('第5步兵师', 'INF_DIV', 'fra_1', [136]),
    div('第1轻机械化师', 'PZ_DIV', 'fra_1', [124, 133]), // 1re DLM (mechanized cavalry)
    div('第1骑兵师', 'CAV_DIV', 'fra_1', [133, 134]),

    // Army 2 (8 divs <= 8): Alsace-Lorraine & Champagne
    div('第6步兵师', 'INF_DIV', 'fra_2', [138]),
    div('第7步兵师', 'INF_DIV', 'fra_2', [138]),
    div('第8步兵师', 'INF_DIV', 'fra_2', [122]),
    div('第9步兵师', 'INF_DIV', 'fra_2', [122]),
    div('第10步兵师', 'INF_DIV', 'fra_2', [127]),
    div('第11步兵师', 'INF_DIV', 'fra_2', [124, 138]),
    div('第2骑兵师', 'CAV_DIV', 'fra_2', [138, 127]),
    div('第3骑兵师', 'CAV_DIV', 'fra_2', [122, 127]),

    // Army 3 (5 divs <= 8): Alpine & Mediterranean frontier
    div('第12步兵师', 'INF_DIV', 'fra_3', [123]),
    div('第13步兵师', 'INF_DIV', 'fra_3', [126]),
    div('第14步兵师', 'INF_DIV', 'fra_3', [132]),
    div('第15步兵师', 'INF_DIV', 'fra_3', [137]),
    div('第4骑兵师', 'CAV_DIV', 'fra_3', [123, 126]),

    // Army 4 (5 divs <= 8): Interior & Atlantic reserve
    div('第16步兵师', 'INF_DIV', 'fra_4', [128]),
    div('第17步兵师', 'INF_DIV', 'fra_4', [129]),
    div('第18步兵师', 'INF_DIV', 'fra_4', [130]),
    div('第19步兵师', 'INF_DIV', 'fra_4', [119]),
    div('第20步兵师', 'INF_DIV', 'fra_4', [135]),
  ],
  overseasPools: [
    {
      owner: 'FRA',
      regionZh: '法属北非与海外殖民地驻军',
      divisions: [{ kind: 'INF_DIV', count: 5 }],
      manpower: 200_000,
      recallDays: 30,
      recallMaxPermille: 500,
      sourceId: SRC,
      verified: true,
    },
  ],
};
