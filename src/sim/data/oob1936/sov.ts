/**
 * SOV 1936-01-01 Historical OOB:
 * 86 total rifle divisions (25 active + 19 mixed + 42 territorial) minus 13 Far East (7 active + 6 mixed)
 * = 73 European rifle divisions (18 active 850‰ [INF,ART], 13 mixed 600‰ [INF,ART], 42 territorial 350‰ [INF])
 * + 5 mechanized placeholder divisions (PZ_DIV [ARM,MOT], verified:false, retaining old ARM/MOT slots)
 * = 78 map divisions (114 brigades) across 3 Army Groups & 10 Armies (<= 8 divs each).
 * Far East account (OKDVA): 13 INF_DIV + 1 CAV_DIV, recall 60 days, 500‰ max recallable.
 * Sources: ru.wikipedia 1936-01-01 table (RGVA f.40442 op.2a d.121 cross-check -> verified:false);
 * OKDVA 1937-01-01 (13 sd + 1 kd, excluding Transbaikal -> conservative, verified:false).
 */
import type { NationOob1936, OobDivisionSeed } from './types';

const SRC_RIFLE = 'sov_ruwiki_rgva_1936';
const SRC_MECH = 'sov_mech_placeholder';
const SRC_FE = 'sov_okdva_1937';

let seq = 1;
const rifle = (
  cadre: 'active' | 'cadre' | 'territorial',
  armyKey: string,
  provHints: readonly number[],
): OobDivisionSeed => ({
  nameZh: `第${seq++}步兵师`,
  kind: 'INF_DIV',
  cadre,
  mixedWithArtillery: cadre === 'cadre',
  armyKey,
  provHints,
  sourceId: SRC_RIFLE,
  verified: false, // 待档案复核
});

const mech = (ord: number, armyKey: string, provHints: readonly number[]): OobDivisionSeed => ({
  nameZh: `第${ord}机械化师（占位）`,
  kind: 'PZ_DIV',
  cadre: 'active',
  armyKey,
  provHints,
  sourceId: SRC_MECH,
  verified: false,
});

function buildBatch(
  armyKey: string,
  specs: ReadonlyArray<{ cadre: 'active' | 'cadre' | 'territorial'; provs: readonly number[] }>,
): OobDivisionSeed[] {
  return specs.map((s) => rifle(s.cadre, armyKey, s.provs));
}

export const SOV_OOB_1936: NationOob1936 = {
  tag: 'SOV',
  armyGroups: [
    { key: 'ag_nw', nameZh: '西北与白俄罗斯集团军群' },
    { key: 'ag_sw', nameZh: '西南与乌克兰集团军群' },
    { key: 'ag_center', nameZh: '中央与高加索预备集团军群' },
  ],
  armies: [
    { key: 'sov_1', nameZh: '列宁格勒方面军', groupKey: 'ag_nw', colorIndex: 0, commanderId: 'sov_volkov' },
    { key: 'sov_2', nameZh: '白俄罗斯第1集团军', groupKey: 'ag_nw', colorIndex: 1, commanderId: 'sov_orlov' },
    { key: 'sov_3', nameZh: '白俄罗斯第2集团军', groupKey: 'ag_nw', colorIndex: 2, commanderId: null },
    { key: 'sov_4', nameZh: '基辅特别第1集团军', groupKey: 'ag_sw', colorIndex: 3, commanderId: null },
    { key: 'sov_5', nameZh: '基辅特别第2集团军', groupKey: 'ag_sw', colorIndex: 4, commanderId: null },
    { key: 'sov_6', nameZh: '敖德萨—第聂伯集团军', groupKey: 'ag_sw', colorIndex: 5, commanderId: null },
    { key: 'sov_7', nameZh: '哈尔科夫预备集团军', groupKey: 'ag_sw', colorIndex: 0, commanderId: null },
    { key: 'sov_8', nameZh: '莫斯科军区集团军', groupKey: 'ag_center', colorIndex: 1, commanderId: null },
    { key: 'sov_9', nameZh: '伏尔加—乌拉尔集团军', groupKey: 'ag_center', colorIndex: 2, commanderId: null },
    { key: 'sov_10', nameZh: '高加索军区集团军', groupKey: 'ag_center', colorIndex: 3, commanderId: null },
  ],
  divisions: [
    // sov_1 (8): 3 active, 2 mixed, 3 territorial
    ...buildBatch('sov_1', [
      { cadre: 'active', provs: [483] }, { cadre: 'active', provs: [488] }, { cadre: 'active', provs: [483, 489] },
      { cadre: 'cadre', provs: [488] }, { cadre: 'cadre', provs: [489] },
      { cadre: 'territorial', provs: [489] }, { cadre: 'territorial', provs: [483] }, { cadre: 'territorial', provs: [477] },
    ]),
    // sov_2 (8): 4 active, 2 mixed, 2 mech placeholder
    ...buildBatch('sov_2', [
      { cadre: 'active', provs: [524] }, { cadre: 'active', provs: [504] }, { cadre: 'active', provs: [492] }, { cadre: 'active', provs: [512] },
      { cadre: 'cadre', provs: [524] }, { cadre: 'cadre', provs: [492] },
    ]),
    mech(1, 'sov_2', [524]),
    mech(2, 'sov_2', [492]),
    // sov_3 (8): 2 active, 2 mixed, 4 territorial
    ...buildBatch('sov_3', [
      { cadre: 'active', provs: [498] }, { cadre: 'active', provs: [502] },
      { cadre: 'cadre', provs: [498] }, { cadre: 'cadre', provs: [511] },
      { cadre: 'territorial', provs: [502] }, { cadre: 'territorial', provs: [511] }, { cadre: 'territorial', provs: [512] }, { cadre: 'territorial', provs: [477] },
    ]),
    // sov_4 (8): 4 active, 2 mixed, 2 mech placeholder
    ...buildBatch('sov_4', [
      { cadre: 'active', provs: [516] }, { cadre: 'active', provs: [509] }, { cadre: 'active', provs: [533] }, { cadre: 'active', provs: [517] },
      { cadre: 'cadre', provs: [516] }, { cadre: 'cadre', provs: [509] },
    ]),
    mech(3, 'sov_4', [516]),
    mech(4, 'sov_4', [509]),
    // sov_5 (8): 2 active, 2 mixed, 4 territorial
    ...buildBatch('sov_5', [
      { cadre: 'active', provs: [506] }, { cadre: 'active', provs: [532] },
      { cadre: 'cadre', provs: [526] }, { cadre: 'cadre', provs: [513] },
      { cadre: 'territorial', provs: [506] }, { cadre: 'territorial', provs: [532] }, { cadre: 'territorial', provs: [526] }, { cadre: 'territorial', provs: [513] },
    ]),
    // sov_6 (8): 2 active, 1 mixed, 5 territorial
    ...buildBatch('sov_6', [
      { cadre: 'active', provs: [534] }, { cadre: 'active', provs: [529] },
      { cadre: 'cadre', provs: [505] },
      { cadre: 'territorial', provs: [534] }, { cadre: 'territorial', provs: [521] }, { cadre: 'territorial', provs: [519] }, { cadre: 'territorial', provs: [505] }, { cadre: 'territorial', provs: [515] },
    ]),
    // sov_7 (8): 1 active, 1 mixed, 6 territorial
    ...buildBatch('sov_7', [
      { cadre: 'active', provs: [507] },
      { cadre: 'cadre', provs: [518] },
      { cadre: 'territorial', provs: [507] }, { cadre: 'territorial', provs: [514] }, { cadre: 'territorial', provs: [508] }, { cadre: 'territorial', provs: [530] }, { cadre: 'territorial', provs: [520] }, { cadre: 'territorial', provs: [518] },
    ]),
    // sov_8 (8): 1 mech placeholder, 1 mixed, 6 territorial
    mech(5, 'sov_8', [495]),
    ...buildBatch('sov_8', [
      { cadre: 'cadre', provs: [495] },
      { cadre: 'territorial', provs: [495] }, { cadre: 'territorial', provs: [523] }, { cadre: 'territorial', provs: [499] }, { cadre: 'territorial', provs: [510] }, { cadre: 'territorial', provs: [501] }, { cadre: 'territorial', provs: [528] },
    ]),
    // sov_9 (7): 7 territorial
    ...buildBatch('sov_9', [
      { cadre: 'territorial', provs: [478] }, { cadre: 'territorial', provs: [484] }, { cadre: 'territorial', provs: [490] },
      { cadre: 'territorial', provs: [491] }, { cadre: 'territorial', provs: [496] }, { cadre: 'territorial', provs: [503] }, { cadre: 'territorial', provs: [525] },
    ]),
    // sov_10 (7): 7 territorial
    ...buildBatch('sov_10', [
      { cadre: 'territorial', provs: [474] }, { cadre: 'territorial', provs: [479] }, { cadre: 'territorial', provs: [485] },
      { cadre: 'territorial', provs: [547] }, { cadre: 'territorial', provs: [559] }, { cadre: 'territorial', provs: [560] }, { cadre: 'territorial', provs: [536] },
    ]),
  ],
  overseasPools: [
    {
      owner: 'SOV',
      regionZh: '远东特别集团军账户 (OKDVA)',
      divisions: [
        { kind: 'INF_DIV', count: 13 },
        { kind: 'CAV_DIV', count: 1 },
      ],
      manpower: 13 * 16_000 + 10_000,
      recallDays: 60,
      recallMaxPermille: 500,
      sourceId: SRC_FE,
      verified: false, // 保守取 ОКДВА 1937-01-01，不含外贝加尔军区
    },
  ],
};
