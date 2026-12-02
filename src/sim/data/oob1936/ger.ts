/**
 * GER 1936-01-01 Historical OOB (Autumn 1935 structure, closest to 1936-01-01):
 * 24 INF_DIV + 3 PZ_DIV + 2 CAV_DIV = 29 divisions (56 brigades), all active (850‰).
 * Source: de.wikipedia "Aufrüstung der Wehrmacht" (Herbst 1935: ~400k, 24 ID + 3 Pz + 2 Kav).
 * Zero units placed inside RHINELAND_DMZ_PROVINCE_IDS; organized by Wehrkreise I-XIII.
 */
import type { NationOob1936, OobDivisionSeed } from './types';

const SRC = 'ger_wiki_1935_autumn';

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

export const GER_OOB_1936: NationOob1936 = {
  tag: 'GER',
  armyGroups: [
    { key: 'ag_east', nameZh: '第1东方集团军群司令部' },
    { key: 'ag_west_south', nameZh: '第2中南集团军群司令部' },
  ],
  armies: [
    { key: 'ger_1', nameZh: '第1东方集团军', groupKey: 'ag_east', colorIndex: 0, commanderId: 'ger_brenner' },
    { key: 'ger_2', nameZh: '第2西里西亚集团军', groupKey: 'ag_east', colorIndex: 1, commanderId: 'ger_keller' },
    { key: 'ger_3', nameZh: '第3北海—中部集团军', groupKey: 'ag_west_south', colorIndex: 2, commanderId: 'ger_vogel' },
    { key: 'ger_4', nameZh: '第4南部—巴伐利亚集团军', groupKey: 'ag_west_south', colorIndex: 3, commanderId: null },
  ],
  divisions: [
    // Army 1 (7 divs <= 8): Pomerania/Brandenburg (WK II/III) + East Prussia (WK I)
    div('第2步兵师', 'INF_DIV', 'ger_1', [220, 222]),   // WK II 斯德丁
    div('第12步兵师', 'INF_DIV', 'ger_1', [224, 223]),  // WK II 什未林/梅克伦堡
    div('第3步兵师', 'INF_DIV', 'ger_1', [245, 217]),   // WK III 奥得河畔/诺伊马克
    div('第1步兵师', 'INF_DIV', 'ger_1', [249, 250]),   // WK I 柯尼斯堡
    div('第11步兵师', 'INF_DIV', 'ger_1', [250, 251]),  // WK I 阿伦施泰因
    div('第21步兵师', 'INF_DIV', 'ger_1', [251, 253]),  // WK I 埃尔宾
    div('第1骑兵师', 'CAV_DIV', 'ger_1', [252, 249]),   // WK I 东普鲁士吕克

    // Army 2 (8 divs <= 8): Wehrkreis III/IV (Saxony) + VIII (Silesia) + 3rd Pz + 2nd Cav
    div('第23步兵师', 'INF_DIV', 'ger_2', [216, 218]),  // WK III 波茨坦/柏林
    div('第4步兵师', 'INF_DIV', 'ger_2', [239, 238]),   // WK IV 德累斯顿
    div('第14步兵师', 'INF_DIV', 'ger_2', [240, 230]),  // WK IV 莱比锡
    div('第24步兵师', 'INF_DIV', 'ger_2', [238, 239]),  // WK IV 东萨克森/开姆尼茨
    div('第8步兵师', 'INF_DIV', 'ger_2', [247, 235]),   // WK VIII 奥珀伦
    div('第18步兵师', 'INF_DIV', 'ger_2', [236, 246]),  // WK VIII 下西里西亚/利格尼茨
    div('第2骑兵师', 'CAV_DIV', 'ger_2', [235, 236]),   // WK VIII 布雷斯劳
    div('第3装甲师', 'PZ_DIV', 'ger_2', [216, 217]),    // WK III 柏林

    // Army 3 (7 divs <= 8): Wehrkreis VI (Westphalia outside DMZ) + IX/X/XI (North/Central)
    div('第6步兵师', 'INF_DIV', 'ger_3', [213, 214]),   // WK VI 比勒费尔德
    div('第16步兵师', 'INF_DIV', 'ger_3', [214, 202]),  // WK VI 威斯特法伦/多特蒙德
    div('第9步兵师', 'INF_DIV', 'ger_3', [228, 227]),   // WK IX 吉森/卡塞尔
    div('第13步兵师', 'INF_DIV', 'ger_3', [229, 203]),  // WK XI 马格德堡
    div('第19步兵师', 'INF_DIV', 'ger_3', [200, 201]),  // WK XI 汉诺威
    div('第20步兵师', 'INF_DIV', 'ger_3', [243, 244]),  // WK X 汉堡
    div('第22步兵师', 'INF_DIV', 'ger_3', [199, 205]),  // WK X 不来梅

    // Army 4 (7 divs <= 8): Wehrkreis V (Württemberg) + VII (Bavaria) + 1st & 2nd Pz
    div('第5步兵师', 'INF_DIV', 'ger_4', [210, 206]),   // WK V 乌尔姆
    div('第15步兵师', 'INF_DIV', 'ger_4', [227, 191]),  // WK IX 卡塞尔/法兰克福东侧
    div('第7步兵师', 'INF_DIV', 'ger_4', [197, 195]),   // WK VII 慕尼黑
    div('第10步兵师', 'INF_DIV', 'ger_4', [196, 198]),  // WK VII 雷根斯堡
    div('第17步兵师', 'INF_DIV', 'ger_4', [190, 193]),  // WK VII/XIII 纽伦堡
    div('第1装甲师', 'PZ_DIV', 'ger_4', [241, 242]),    // WK IX 魏玛/埃尔福特
    div('第2装甲师', 'PZ_DIV', 'ger_4', [191, 190]),    // WK IX 维尔茨堡
  ],
  overseasPools: [],
};
