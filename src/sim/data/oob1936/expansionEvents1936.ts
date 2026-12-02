/**
 * Sandbox Batch S1 Historical 1936 Army Expansion Events:
 * - ITA 1936-06-02: "特伦托"摩托化师 (MOT_DIV) formed (Baldelli / CESVAM)
 * - GER 1936-10-01: +12 cadre INF_DIV (25th-36th ID, 400‰ start, 600‰ peacetime cap) -> 36 ID + 3 Pz (Herbst 1936)
 * Pure TypeScript — zero DOM/PIXI dependencies.
 */
import type { DispatchEventDef } from '../../schema/directiveEventSchema';

const GER_AUTUMN_1936_SEEDS = [
  { nameZh: '第25步兵师', provId: 206 }, // 斯图加特 (WK V)
  { nameZh: '第26步兵师', provId: 213 }, // 比勒费尔德 (WK VI)
  { nameZh: '第27步兵师', provId: 195 }, // 奥格斯堡 (WK VII)
  { nameZh: '第28步兵师', provId: 235 }, // 布雷斯劳 (WK VIII)
  { nameZh: '第29步兵师', provId: 241 }, // 埃尔福特 (WK IX)
  { nameZh: '第30步兵师', provId: 244 }, // 基尔/吕贝克 (WK X)
  { nameZh: '第31步兵师', provId: 203 }, // 不伦瑞克 (WK XI)
  { nameZh: '第32步兵师', provId: 221 }, // 克斯林 (WK II)
  { nameZh: '第33步兵师', provId: 207 }, // 曼海姆 (WK XII)
  { nameZh: '第34步兵师', provId: 226 }, // 法兰克福 (WK XII)
  { nameZh: '第35步兵师', provId: 206 }, // 卡尔斯鲁厄/斯图加特 (WK V)
  { nameZh: '第36步兵师', provId: 228 }, // 吉森/凯撒斯劳滕 (WK XII)
] as const;

export const OOB_EXPANSION_EVENTS_1936: readonly DispatchEventDef[] = [
  {
    id: 'ita_trento_motorized_1936',
    code: 'DISPATCH // 1936-06-02-TRN',
    title: '意大利组建“特伦托”摩托化师',
    dateHint: '1936年6月2日',
    locationZh: '特伦托 · 北部陆军司令部',
    targetTag: 'ITA',
    isMajorDecision: false,
    autoExecuteOnFire: true,
    stampZh: '编制令',
    bodyZh: '依据 1934 年巴伊斯特罗基陆军改组规划，罗马陆军部正式在北部阿迪杰河谷组建首支专职摩托化步兵师“特伦托师”。该师编配摩托化步兵旅与随伴重炮旅，可沿阿尔卑斯南麓与波河平原公路网实施快速机动支援，标志着意大利陆军机械化建军迈出实质步伐。',
    trigger: {
      minDate: '1936-06-02',
      condition: { countryExists: 'ITA' },
      fireOnce: true,
    },
    options: [
      {
        id: 'form_trento',
        label: '“特伦托”摩托化师正式成军归建',
        historical: true,
        aiChance: 100,
        effects: [
          {
            type: 'SPAWN_EXPANSION_DIVISIONS',
            targetTag: 'ITA',
            divisions: [
              {
                nameZh: '特伦托摩托化师',
                kind: 'MOT_DIV',
                cadre: 'active',
                fillCapPermille: 850,
                startStrengthPermille: 850,
                provinceId: 316, // 特伦托
                armyNameZh: '第6摩托化预备集团军',
                sourceId: 'ita_trento_1936',
                verified: true,
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'ger_autumn_1936_expansion',
    code: 'DISPATCH // 1936-10-01-OKH',
    title: '1936年秋季国防军扩编：三十六师体制落成',
    dateHint: '1936年10月1日',
    locationZh: '柏林 · 陆军总司令部',
    targetTag: 'GER',
    isMajorDecision: false,
    autoExecuteOnFire: true,
    stampZh: '扩编令',
    bodyZh: '随普遍义务兵役制步入第二征召年度，柏林陆军总司令部于 1936 年秋季正式增编第 25 至第 36 步兵师共 12 个基干师。各新建师以 40% 骨干兵员起编、平时补员上限 60%，使陆军常备总规模由 24 步 3 装跃升至 36 步兵师与 3 装甲师，中欧陆军力量对比随之改写。',
    trigger: {
      minDate: '1936-10-01',
      condition: { countryExists: 'GER' },
      fireOnce: true,
    },
    options: [
      {
        id: 'expand_36_divisions',
        label: '增编第 25–36 步兵师（基干 40% 起，上限 60%）',
        historical: true,
        aiChance: 100,
        effects: [
          {
            type: 'SPAWN_EXPANSION_DIVISIONS',
            targetTag: 'GER',
            divisions: GER_AUTUMN_1936_SEEDS.map((s) => ({
              nameZh: s.nameZh,
              kind: 'INF_DIV' as const,
              cadre: 'cadre' as const,
              fillCapPermille: 600,
              startStrengthPermille: 400,
              provinceId: s.provId,
              armyNameZh: '第5秋季扩编集团军',
              sourceId: 'ger_wiki_1936_autumn',
              verified: true,
            })),
          },
        ],
      },
    ],
  },
];
