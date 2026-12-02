/**
 * GBR 1936-01-01 Historical OOB:
 * Home map: Regular Army 1st-5th Infantry Divisions + 1st Cavalry Brigade (Aldershot) = 6 units (11 brigades).
 * Overseas Regular Army account: manpower = 191,000 - map full-strength manpower (90,000) = 101,000;
 * 1 recallable INF_DIV (45 days). Territorial Army (TA) is not placed on map (documented in Known Issues).
 * Sources: Hansard 1936-05-21 (191,000 Regulars); britishmilitaryhistory.co.uk (1st-5th Divs & 1st Cav Bde).
 */
import type { NationOob1936 } from './types';

const SRC = 'gbr_hansard_bmh_1936';

/** Full-strength manpower of 5 INF_DIV (5 * 16,000) + 1 CAV_BDE (10,000) = 90,000. */
export const GBR_REGULAR_TOTAL_MANPOWER = 191_000;
export const GBR_HOME_FULL_STRENGTH_MANPOWER = 5 * (10_000 + 6_000) + 10_000;
export const GBR_OVERSEAS_MANPOWER = GBR_REGULAR_TOTAL_MANPOWER - GBR_HOME_FULL_STRENGTH_MANPOWER;

export const GBR_OOB_1936: NationOob1936 = {
  tag: 'GBR',
  armyGroups: [{ key: 'ag_home', nameZh: '英国本土陆军司令部' }],
  armies: [
    { key: 'gbr_1', nameZh: '英国本土野战集团军', groupKey: 'ag_home', colorIndex: 0, commanderId: 'gbr_hartley' },
  ],
  divisions: [
    { nameZh: '第1步兵师', kind: 'INF_DIV', cadre: 'active', armyKey: 'gbr_1', provHints: [174, 175], sourceId: SRC, verified: true },
    { nameZh: '第2步兵师', kind: 'INF_DIV', cadre: 'active', armyKey: 'gbr_1', provHints: [175, 174], sourceId: SRC, verified: true },
    { nameZh: '第3步兵师', kind: 'INF_DIV', cadre: 'active', armyKey: 'gbr_1', provHints: [176, 166], sourceId: SRC, verified: true },
    { nameZh: '第4步兵师', kind: 'INF_DIV', cadre: 'active', armyKey: 'gbr_1', provHints: [171, 175], sourceId: SRC, verified: true },
    { nameZh: '第5步兵师', kind: 'INF_DIV', cadre: 'active', armyKey: 'gbr_1', provHints: [177, 169], sourceId: SRC, verified: true },
    { nameZh: '第1骑兵旅', kind: 'CAV_BDE', cadre: 'active', armyKey: 'gbr_1', provHints: [174, 175], sourceId: SRC, verified: true },
  ],
  overseasPools: [
    {
      owner: 'GBR',
      regionZh: '大英帝国海外正规军账户',
      divisions: [{ kind: 'INF_DIV', count: 1 }],
      manpower: GBR_OVERSEAS_MANPOWER,
      recallDays: 45,
      recallMaxPermille: 1000, // 1 recallable division out of the overseas regular garrison pool
      sourceId: SRC,
      verified: true,
    },
  ],
};
