# 沙盘批 S1 进度追踪 — 《子午线 1936：碎裂大陆》

## 状态：已完成（1936-01-01 历史开局编制、集团军群—集团军—师司令部树、海外/远东账户与调回延迟、平时满编上限/总动员、1936 年德意扩编事件、整师默认点选与序列页、v2→v3 存档迁移及 5 张 `s1_` 验收截图全部完成）

> 全部新增逻辑坚持整数/千分比定点数确定性实现，未修改任何战斗公式；原有 105 项 + 新增 14 项共 **27 个测试文件 119/119 全绿**（含 1 年 `1,460` ticks 双跑逐位一致确定性验证）；不含 S2 多尺度军牌/LOD、S3 编制编辑器、S4 国产装备等明确“不做”项。

## 1. 数据模型与核心常量（`src/sim/data/divisionKinds.ts`）
- **四级指挥层级**：`ArmyGroupState`（集团军群）→ `ArmyState`（集团军，新增 `divisionIds[]`，保留 `brigadeIds[]` 派生缓存兼容作战 A/B）→ `DivisionState`（师级机动单位：`INF_DIV` / `PZ_DIV` / `MOT_DIV` / `CAV_DIV` / `MTN_DIV` / `CAV_BDE`）→ `BrigadeState`（战斗原子，新增 `divisionId`）。
- **记录数预算**：31 国开局共 **567 旅**（严格低于 650 旅性能红线；1936 年德意两项扩编事件触发后总计 **581 旅**）。

| 常量 / 字段 | 数值 | 说明 |
| :--- | :--- | :--- |
| `MAX_ARMY_DIVISIONS` | `8`（师/集团军） | 集团军容量上限（旧 16 旅上限仅作兼容保留） |
| `CADRE_FILL_CAP_PERMILLE` | 现役 `850` / 混合与基干 `600` / 领土 `350` | **游戏设计值（非史料）**；开局旅 `strengthPermille` 等于上限，平时补员不得逾越 |
| `WARTIME_FILL_CAP_PERMILLE` | `1000`（100%） | 进入实际交战或触发 `TRIGGER_GENERAL_MOBILIZATION` 后全军解除上限 |
| `DAILY_REINFORCE_STEP_PERMILLE` | `25`（+2.5%/日） | 每日补员步进（从本土可用人力池实扣，不超过有效上限） |
| `RECALL_ARRIVAL_STRENGTH_PERMILLE` | `600`（60%） | 海外/远东师调回抵达首都/港口时的初始基干满编率 |
| 默认旅槽映射 | `INF_DIV` 现/混 `[INF,ART]`、基/领 `[INF]`；`PZ_DIV` `[ARM,MOT]`；`MOT_DIV` `[MOT,ART]`；`MTN_DIV` `[MTN]`；`CAV_DIV`/`CAV_BDE` `[INF]` | 骑兵复用 `INF` 战斗模板并显示“骑兵”，不改战斗公式 |

## 2. 1936-01-01 开局序列与 1936 扩编事件（出处详见 [docs/OOB_SOURCES.md](OOB_SOURCES.md)）
| 国家 | 地图在编（1936-01-01） | 集团军群 / 集团军 | 海外 / 远东账户 | 特殊规则与 1936 扩编事件 |
| :--- | :--- | :--- | :--- | :--- |
| GER | 24 步兵师 + 3 装甲师 + 2 骑兵师（29 师 / 56 旅，全现役 850‰） | 2 群 / 4 军（7/8/7/7 师） | — | 莱茵兰非军事区 9 省零驻军且禁入（完成 `ger_rhineland` 或开战后解除）；**1936-10-01** 事件 `+12` 基干步兵师（400‰起/600‰上限）达 **36 步兵师 + 3 装甲师** |
| FRA | 20 步兵师 + 4 骑兵师 + 1 机械化轻师 `PZ_DIV`（25 师 / 46 旅，现役 850‰） | 2 群 / 4 军 | 殖民地账户：5 步兵师 / 20 万人力 / 30 日 / 上限 500‰ | 东北与马奇诺沿线优先配置 |
| GBR | 第 1–5 正规步兵师 + 1 骑兵旅 `CAV_BDE`（6 单位 / 11 旅，现役 850‰） | 1 群 / 1 军 | 海外正规军：10.1 万人力（191k−90k）/ 1 可调回步兵师 / 45 日 | 本土义勇军（TA）不上图 |
| SOV | 欧洲 73 步兵师（现 18 + 混 13 + 领 42）+ 5 机械化占位师（78 师 / 114 旅） | 3 群 / 10 军（均 ≤8 师） | 远东特别集团军账户（OKDVA）：13 步兵师 + 1 骑兵师 / 21.8 万 / 60 日 / 上限 500‰ | 全军与远东账户标注 `verified:false` |
| POL | 30 步兵师 + 13 骑兵旅（43 单位 / 73 旅，现役 850‰） | 2 群 / 6 军（均 ≤8 师） | — | 按波兰 10 个军区驻地配置 |
| ITA | 31 步兵师（混 600‰，`verified:false`）+ 3 快速师 + 4 阿尔卑斯山地师（38 师 / 69 旅） | 2 群 / 5 军（均 ≤8 师） | — | **1936-06-02** 事件组建“特伦托”摩托化师（`MOT_DIV`） |
| 其余 25 国 | 旧旅两两成师（奇数单旅成师，保留 198 旅，`verified:false`） | 各 1 军（无集团军群） | — | 保持开局总兵力不变 |

## 3. 新增命令、事件效果、存档迁移与 UI
- **新增 / 扩展 `GameCommand`**：`REASSIGN_DIVISION`（改隶并校验 ≤8 师）、`RECALL_OVERSEAS_DIVISION`（扣账户、生成调回倒计时并校验上限）、`TRIGGER_GENERAL_MOBILIZATION`（总动员解除平时上限）、`UNLOCK_MANUAL_OVERRIDE`（新增 `divisionId` 支持整师归队）、`QUEUE_TRAINING`（新增 `divisionId`：有空槽并入指定师，否则新建“新编第 N 师”）。
- **新增 `EffectAction`**：`SPAWN_EXPANSION_DIVISIONS`（驱动 `ita_trento_motorized_1936` 与 `ger_autumn_1936_expansion`；设 `autoExecuteOnFire: true` 以确保实时运行与 `?date=` 快进均稳定生效且不阻塞弹窗）。
- **指挥交互与序列页**：地图左键默认选中整师（同师双旅同步金光扇出、`StackSelectionBar` 显示师名与整师归队，行军/进攻命令下发全师），`Alt+左键` 选中单旅（独立 `manualOverride`）；F6 陆军抽屉新增「序列」页（三签：序列 / 集团军 / 训练），呈现集团军群→集团军→师→旅树、满编/上限、`未核` 角标、改隶下拉、总动员按钮及海外/远东驻军卡与在途进度条；同步修复底部集团军快捷卡在 4+ 集团军长名下的防重叠排版。
- **存档迁移（`SAVE_SCHEMA_VERSION` 2 → 3）**：`src/sim/core/SaveMigration.ts` 升级 `migrateArmySaveState`，旧 v1/v2 存档按集团军内旅 ID 顺序同模板优先两两成师，每国自动生成 1 个集团军群收容旧集团军，旧档师 `fillCapPermille` 统一设为 `1000`（不降满编）。

## 4. 新增 `urlHarness` 参数与 5 张 `s1_` 验收截图（1440×900 SwiftShader，0 报错）
- **新增参数**：`subtab=oob|forces|training`（亦支持 `armySubtab=`）、`selectDivision=<1-based>`、`demoRecall=<count>`（开局触发海外调回，配合 `tick=` 真实推进倒计时）；另优化 `MapStage.setAutotest(true)` 停用空转 ticker 显著提升 SwiftShader 渲染效率。
- **验收截图（均已逐张目视复核，零弹窗遮挡、零重叠、时钟真实推进）**：
  1. `shots/s1_map_1936_01_01.png`（`?autotest=1&scenario=1936&country=GER&hideTicker=1&cam=1780,1570,1.08`）：`1936年01月01日` 中欧全景，莱茵兰空置，德/法/波/捷/低地国家历史师级部署密度清晰。
  2. `shots/s1_oob_tree_ger.png`（`?autotest=1&scenario=1936&country=GER&panel=army&subtab=oob&hideTicker=1&cam=1890,1560,1.15`）：德国 F6「序列」页树（`24 步兵师 · 3 装甲师 · 2 骑兵师`、`29 师 / 56 旅 / 38.9万`、莱茵兰非军事区提示与总动员按钮）。
  3. `shots/s1_division_select.png`（`?autotest=1&scenario=1936&country=GER&selectDivision=1&previewMoveTo=216&hideTicker=1&cam=1755,1485,1.95`）：点选斯德丁 `第2步兵师`，所属 `第1步兵旅` 与 `第2重炮旅` 双牌扇出同时金光高亮 + 至柏林 `约 3 天` 路线预览 + 左下师级选叠栏。
  4. `shots/s1_overseas_accounts.png`（`?autotest=1&scenario=1936&country=SOV&panel=army&subtab=oob&demoRecall=1&tick=12&hideTicker=1&cam=2540,1260,0.92`）：时钟真实走至 `1936年01月04日`，苏联序列页展示 `远东特别集团军账户 (OKDVA)`（`未核` 标、`在册 13 师 / 21.2万 / 已调回 1/7`）与在途调回进度条 `剩 57/60日`。
  5. `shots/s1_ger_expansion_1936_10.png`（`?autotest=1&scenario=1936&country=GER&date=1936-10-15&panel=army&subtab=oob&hideTicker=1&cam=1890,1560,1.15`）：时钟真实步进至 `1936年10月15日`，德国序列显示 `36 步兵师 · 3 装甲师 · 2 骑兵师`（`41 师 / 68 旅 / 46.1万`），6 个集团军均守 ≤8 师上限。

## 5. 测试验收、性能实测与旧断言修改清单
- **测试总览**：`npm test` 全部 **27 个文件 119/119 全绿**（原有 105 项 + 新增 14 项：`sandboxS1Oob` 3、`sandboxS1Mobilization` 3、`sandboxS1Expansion` 3、`sandboxS1Migration` 2、`sandboxS1Selection` 2、`complianceAndHarness` +1）；`npm run build` 通过；重编字体子集（1,771 字形）。
- **性能实测（567→581 旅）**：`sandboxS1Expansion.test.ts` 两轮 1 年（`1,460` ticks × 2，含调回与扩编）实测耗时 `4.85 s`（约 `1.65 ms/tick`），哈希逐位一致；`simDeterminism.test.ts` 双跑 1 年实测 `6.48 s` 通过。
- **修改的旧测试断言（仅 1 处）**：
  - `tests/batch05Army.test.ts` 第 6 项（第 342 行）：原断言按满编 1000‰ 直接累加 `BRIGADE_TEMPLATES[b.template].manpower` 验算德国开局在编人力；因 S1 引入平时满编上限（德国现役 850‰，开局在编人力为 `389,300` 而非 `458,000`），改为按 `Math.floor(BRIGADE_TEMPLATES[b.template].manpower * b.strengthPermille / 1000)` 加权核对。其余 104 项旧测试断言**零修改**通过。

## 6. 已知问题与全部 `verified: false` 清单
- **`verified: false` 项**：
  1. `sov_ruwiki_rgva_1936`（SOV 欧洲 73 步兵师）：基于俄文维基 1936-01-01 表（86 师）与 RGVA 1934 年末数据比对，待 RGVA 一手档案复核。
  2. `sov_okdva_1937`（SOV 远东账户 13 步兵师 + 1 骑兵师）：取 1937-01-01 ОКДВА 编制且不含外贝加尔军区，属保守下限。
  3. `sov_mech_placeholder`（SOV 5 装甲/机械化师）：过渡占位值，待后续专项史料核定。
  4. `ita_baldelli_1934`（ITA 31 步兵师）：因 1936 年初大量部队在东非，本土步兵师保守按混合 600‰ 处理并标未核。
  5. `legacy_minors_paired`（除 6 大国外的 25 个欧洲国家）：沿用旧旅数据两两成师，待后续逐国史料补全。
- **其他已知边界与后续预留**：
  - 英国本土义勇军（Territorial Army）按简报不上图；德国 1935 秋二手综述待 Müller-Hillebrand 专著复核。
  - 骑兵单位（`CAV_DIV`/`CAV_BDE`）在 S1 复用 `INF` 战斗模板不改数值，独立骑兵属性留待后续批次。
  - 多尺度军牌/LOD（S2）、编制编辑器（S3）、国产装备世代（S4）与 1939 剧本历史 OOB 重做未纳入本批。
