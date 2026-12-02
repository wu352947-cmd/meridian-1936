# 1936-01-01 历史开局编制出处表（OOB Sources）

> 本表登记《子午线 1936：碎裂大陆》沙盘批 S1（`src/sim/data/oob1936/`）全部师级开局编制与 1936 年扩编事件的历史依据、口径、日期与核实标记（`verified`）。
> 原则：只采用下列有明确出处的公开历史资料；未完成一手档案复核或受海外驻军/史料缺失影响者均取保守值，并在数据记录与 UI 序列树中显式标注 `verified: false`（`未核`）。

---

## 1. 1936-01-01 开局编制与扩编事件出处总表

| `sourceId` | 国家 | 数据口径与时间基准 | 游戏中采用的数值 | 出处与参考 URL | `verified` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `ger_wiki_1935_autumn` | GER（德意志国） | 1935 年秋季编制（最接近 1936-01-01，按 Wehrkreis I–XIII 军区配置，莱茵兰非军事区零驻军） | 本土 24 步兵师 + 3 装甲师 + 2 骑兵师（合计 29 师 / 56 旅，全现役 850‰，约 38.9 万在编人力） | 德文维基 *Aufrüstung der Wehrmacht*（Herbst 1935：约 40 万人，24 ID + 3 Pz + 2 Kav）<br>https://de.wikipedia.org/wiki/Aufr%C3%BCstung_der_Wehrmacht | `true`（二手综述，注明待 Müller-Hillebrand 复核） |
| `ger_wiki_1936_autumn` | GER（德意志国） | 1936 年秋季扩编事件（`ger_autumn_1936_expansion`，1936-10-01 触发） | 新增 12 个基干步兵师（400‰ 初始满编，平时上限 600‰），总编制达 36 步兵师 + 3 装甲师 + 2 骑兵师 | 德文维基 *Aufrüstung der Wehrmacht*（Herbst 1936：36 ID + 3 Pz）<br>https://de.wikipedia.org/wiki/Aufr%C3%BCstung_der_Wehrmacht | `true`（二手综述） |
| `fra_liddell_hart_1936` | FRA（法兰西） | 1936 年底法国本土与海外常备陆军结构（骑兵师中 1re DLM 已机械化，按 `PZ_DIV` [ARM, MOT] 槽表达） | 本土 20 步兵师 + 4 骑兵师 + 1 机械化轻师（`PZ_DIV`）；海外账户：5 殖民地步兵师 + 200,000 海外兵力（调回 30 日，上限 500‰） | B. H. Liddell Hart, *The Spectator*, 1936-12-18（Archive）<br>https://archive.spectator.co.uk/article/18th-december-1936/ | `true` |
| `gbr_hansard_bmh_1936` | GBR（大不列颠） | 1936 年正规军总兵力（191,000）与英本土常备师/旅（第 1–5 正规步兵师 + Aldershot 第 1 骑兵旅） | 本土 5 步兵师 + 1 独立骑兵旅（`CAV_BDE`）；海外账户：海外正规人力 = `191,000 − 90,000`（101,000）+ 1 个可调回步兵师（调回 45 日，上限 1000‰） | 1) UK Parliament Hansard, 1936-05-21（正规军 191,000）<br>https://api.parliament.uk/historic-hansard/commons/1936/may/21/<br>2) British Military History — Regular Army Divisions 1930/1937 & Aldershot Command<br>https://www.britishmilitaryhistory.co.uk/ | `true`（本土义勇军 TA 不上图，记入已知问题） |
| `sov_ruwiki_rgva_1936` | SOV（苏维埃联盟） | 1936-01-01 红军步兵师总表 86 师（现役 25 + 混合 19 + 领土 42），与 RGVA ф.40442 оп.2а д.121（1934 年末 87 师）一致；按比例扣除远东 13 师 | 欧洲在图 73 步兵师（现役 18 `[INF,ART]` 850‰ + 混合 13 `[INF,ART]` 600‰ + 领土 42 `[INF]` 350‰） | 1) 俄文维基 1936-01-01 红军师级编成表<br>https://ru.wikipedia.org/wiki/%D0%A0%D0%B0%D0%B1%D0%BE%D1%87%D0%B5-%D0%BA%D1%80%D0%B5%D1%81%D1%82%D1%8C%D1%8F%D0%BD%D1%81%D0%BA%D0%B0%D1%8F_%D0%9A%D1%80%D0%B0%D1%81%D0%BD%D0%B0%D1%8F_%D0%B0%D1%80%D0%BC%D0%B8%D1%8F<br>2) RKKA.ru（引用 RGVA ф.40442 оп.2а д.121）<br>https://rkka.ru/ | `false`（待 RGVA 一手档案复核） |
| `sov_mech_placeholder` | SOV（苏维埃联盟） | 机械化军 / 装甲集群过渡占位（保留旧版机械化旅记录合师，避免 S1 提前改战斗数值） | 5 个装甲/机械化师（`PZ_DIV` [ARM, MOT]，现役 850‰） | 过渡占位值，待后续专项史料核定 | `false`（占位值） |
| `sov_okdva_1937` | SOV（苏维埃联盟） | 远东特别集团军（ОКДВА / OKDVA）1937-01-01 编制，不含外贝加尔军区（保守取值） | 远东账户：13 步兵师 + 1 骑兵师、独立海外人力 218,000（调回 60 日，上限 500‰） | 《哈桑湖之战》历史研究节选（e-reading 引用 ОКДВА 1937-01-01 编制：13 сд + 1 кд）<br>https://www.e-reading.club/ | `false`（1937-01-01 基准且不含外贝加尔，保守） |
| `pol_wiki_inf_1936` | POL（波兰） | 1921–1939 波兰陆军常备步兵师编制（按 10 个军区配置） | 30 步兵师（全现役 850‰） | 波兰文维基 *Wojsko Polskie (II RP)* 步兵师编制概述<br>https://pl.wikipedia.org/wiki/Wojsko_Polskie_(II_RP) | `true` |
| `pol_wp39_cav_1930_1936` | POL（波兰） | 1930–1936 波兰骑兵大单位编制（2 骑兵师下辖 3 旅 + 10 个独立骑兵旅 = 13 骑兵旅） | 13 独立骑兵旅（`CAV_BDE`，全现役 850‰） | wp39.struktury.net — *Wielkie jednostki kawalerii 1930–1936*<br>http://wp39.struktury.net/ | `true` |
| `ita_baldelli_1934` | ITA（意大利） | 巴伊斯特罗基（Baistrocchi）1934 年陆军编制；因 1936 年初大量步兵师部署于东非战区，本土步兵师按混合基干 600‰ 保守处理 | 31 步兵师（混合 600‰，`verified: false`）+ 3 快速师（`CAV_DIV`，现役 850‰）+ 4 阿尔卑斯山地师（`MTN_DIV`，现役 850‰） | Baldelli, Istituto del Nastro Azzurro / CESVAM（1934 年编制：31 步兵师、3 快速师、4 阿尔卑斯高级司令部）<br>https://www.istitutodelnastroazzurro.org/ | 步兵师 `false`（受东非抽调保守估 600‰）；快速/山地师 `true` |
| `ita_trento_1936` | ITA（意大利） | 1936-06-02 意大利组建“特伦托”摩托化师历史节点（事件 `ita_trento_motorized_1936`） | 事件触发后于意大利北部生成 1 个 `MOT_DIV`（[MOT, ART]，现役 850‰） | Baldelli / 意大利陆军史料（第 102 “特伦托”摩托化师 1936 年 6 月编成）<br>https://www.istitutodelnastroazzurro.org/ | `true` |
| `legacy_minors_paired` | 其余 25 个欧洲国家 | 沿用 Batch 05 开局旅数据，在各自集团军内两两合成师（奇数旅单独成师） | 25 国合计 198 旅（完整保留原有开局总兵力与驻地） | 沿用项目既有 1936 小国开局数据（`nations1936Minors.ts`） | `false`（沿用旧值，待后续批次逐国考证） |

---

## 2. 游戏设计取值声明（非史料数值）

下列机制参数为**游戏系统设计值**，而非任何历史档案中的实测百分比，已在代码常量文件 `src/sim/data/divisionKinds.ts` 中集中声明：

1. **平时满编上限 `CADRE_FILL_CAP_PERMILLE`**：现役 `850‰`（85%）、混合/基干 `600‰`（60%）、领土 `350‰`（35%）；开局旅 `strengthPermille` 等于所属师上限，平时补员不超过上限，直至进入交战或启动总动员（上限提升至 `1000‰`）。
2. **平时单日补员步进 `DAILY_REINFORCE_STEP_PERMILLE`**：`25‰/日`（2.5%/天，需消耗本土可用人力池）。
3. **集团军师级编制容量 `MAX_ARMY_DIVISIONS`**：每集团军最多编组 **8 个师**（溢出师自动编入新建集团军或保持直属师）。
4. **海外/远东调回上限与到岸满编率**：默认最大调回比例 `500‰`（GBR 仅 1 个可调回正规步兵师，故上限设 `1000‰`）；调回抵达首都/港口时按基干满编 `600‰` 部署。
5. **骑兵临时模板映射**：S1 不改战斗数值也不新增骑兵模板，`CAV_DIV` 与 `CAV_BDE` 均映射为 1 槽 `[INF]` 旅并在界面显示“骑兵”，待后续批次扩展。
