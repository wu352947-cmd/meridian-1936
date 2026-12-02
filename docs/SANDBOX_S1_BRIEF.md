# 沙盘批 S1 简报：1936-01-01 历史开局编制 + 集团军群—集团军—师司令部树

> 总方案见用户批准的《全真沙盘大军团方案》（S1→S4 连续做）。本批**只做数据与指挥层级**：不改战斗公式、不做编制编辑器（S3）、不做多尺度军牌/LOD（S2）、不做国产装备（S4）。
> 用户已拍板的默认：严格 1936-01-01 开局；日常机动单位 = 师；司令部 = 集团军群 → 集团军 → 师（默认不设军）；海外/远东 = 账户 + 调回延迟；S1–S4 先于 Carbon 第 10–12 批。
> 原创 IP：番号用中文历史通称（如“第 1 步兵师”），不用 HOI4/AoH 名称、界面、数值表或资产；无纳粹符号/SS 符文；旗帜规则不变。确定性：整数/定点，同种子同输入逐位一致。

## 0. 现状（先读代码再动手）
- 原子单位 = 旅（`brigadeTemplates.ts`：INF/MTN/MOT/ARM/ART/GAR，满编 10k/10k/10k/8k/6k/6k）。层级只有 旅 → 集团军（`MAX_ARMY_BRIGADES = 16`）。无师、无集团军群。
- 开局：`openingArmies1936.ts`（`MAJOR_MIX` + 边境/VP 评分撒旅），`nations1936Core.ts`/`nations1936Minors.ts` 的 `brigades`。31 国共 382 旅。
- 存档迁移：`src/sim/core/SaveMigration.ts`（`SAVE_SCHEMA_VERSION`、`migrateArmySaveState`）；`armySystem.ts` 读写。
- 作战 A/B（亲率 `manualOverride`、归队、战线/箭头/推进坚守、被围/突围）必须保持行为不变；现有 105 项测试全绿。

## 1. 新数据模型（sim）
- `DivisionState { id, owner, nameZh, kind, brigadeIds[], armyId|null, fillCapPermille, cadre:'active'|'cadre'|'territorial', sourceId, verified:boolean }`。`kind`：`INF_DIV`/`PZ_DIV`/`MOT_DIV`/`CAV_DIV`/`MTN_DIV`/`CAV_BDE`（独立骑兵旅也是一个“师级机动单位”）。
- `BrigadeState` 加 `divisionId:number|null`。旅仍是战斗原子，战斗公式不动。
- 默认槽位（旅模板组合，常量集中在 `src/sim/data/divisionKinds.ts`）：
  - `INF_DIV` 现役/混合 = [INF, ART]；领土/基干步兵师 = [INF]（减少记录数，炮兵待动员）。
  - `PZ_DIV` = [ARM, MOT]；`MOT_DIV` = [MOT, ART]；`MTN_DIV` = [MTN]。
  - `CAV_DIV`/`CAV_BDE` = [INF]，显示名“骑兵”（S1 不加骑兵模板，避免改战斗数值；写入已知问题）。
- 平时满编上限 `fillCapPermille`：现役 850、混合/基干 600、领土 350（游戏取值，写明是设计值非史料）。开局旅 `strengthPermille` = 上限；补员系统不得把旅补过上限，**直到**该国进入战争或触发“总动员”（上限变 1000）。这是补员规则，不是战斗公式。
- `ArmyGroupState { id, owner, nameZh, armyIds[] }`；`ArmyState` 加 `divisionIds[]`（保留 `brigadeIds` 作派生缓存，保证 A/B 代码不坏）。集团军容量改为**最多 8 个师**（常量 `MAX_ARMY_DIVISIONS`），旧 16 旅上限只作兼容。
- 海外账户 `OverseasPool { owner, regionZh, divisions:[{kind, count}], manpower, recallDays, recallMaxPermille }`：不在欧洲地图上，人力不进本土池。新 GameCommand `RECALL_OVERSEAS_DIVISION`：扣账户、`recallDays` 天后在首都或港口生成该师（基干满编率），最多调回 `recallMaxPermille`（默认 500‰）。

## 2. 1936-01-01 开局序列（只用下列有出处的数；未核实的取保守值并在数据里 `verified:false`）
数据放 `src/sim/data/oob1936/`（每国一个 TS/JSON：番号、kind、cadre、驻地省提示、sourceId），出处表写 `docs/OOB_SOURCES.md` 与 `CREDITS.md`。
| 国家 | 地图上（师级单位） | 海外/远东账户 | 出处与标记 |
|---|---|---|---|
| GER | 24 步兵师 + 3 装甲师 + 2 骑兵师（1935 年秋编制，最接近 1936-01-01）；全部现役 850‰ | — | 德文维基 Aufrüstung der Wehrmacht（Herbst 1935：40 万，24 ID + 3 Pz + 2 Kav）；`verified:true`（二手综述，注明待 Müller-Hillebrand 复核） |
| FRA | 20 步兵师 + 5 骑兵师（其中 1 个已机械化 → 用 `PZ_DIV` 槽 [ARM, MOT]）| 5 个殖民地步兵师 + 约 200,000 海外兵力；recall 30 天 | Liddell Hart, The Spectator 1936-12-18 |
| GBR | 正规军第 1–5 步兵师 + 1 个骑兵旅（Aldershot） | 海外正规军：人力 = 191,000 − 本土在图满编人力；不生成师，只作人力账户与 1 个可调回步兵师；recall 45 天 | Hansard 1936-05-21（正规军 191,000）；britishmilitaryhistory.co.uk（第 1–5 正规师 1930/1937 在英本土；Aldershot 第 1 骑兵旅）；本土义勇军(TA)不上图，记为已知问题 |
| SOV | 步兵师 86 − 远东 13 = 73（欧洲）：现役 25、混合 19、领土 42 按比例从 86 中扣远东 13（远东全部算现役/混合）；保留旧机械化 ARM/MOT 记录作占位（`verified:false`） | 远东：13 步兵师 + 1 骑兵师；recall 60 天 | 86 = ru.wikipedia 1936-01-01 表（25+19+42），与 RGVA ф.40442 оп.2а д.121（rkka.ru：1934 年末共 87）一致 → `verified:false` 标“待档案复核”；远东取 ОКДВА 1937-01-01 的 13 сд + 1 кд（《哈桑湖之战》e-reading 节选），不含外贝加尔军区 → 保守 |
| POL | 30 步兵师（现役）+ 13 骑兵旅（1930–1936 编制：2 骑兵师下 3 旅 + 10 独立旅） | — | 波兰维基对 1921–1939 步兵 30 师的概述；wp39.struktury.net “Wielkie jednostki kawalerii 1930–1936” 表 |
| ITA | 31 步兵师 + 3 快速师（`CAV_DIV`）+ 4 阿尔卑斯 `MTN_DIV`（巴伊斯特罗基 1934 年编制）；因 1936 年初大量部队在东非，步兵师按混合 600‰（`verified:false`，保守） | — | Baldelli，Istituto del Nastro Azzurro / CESVAM（1934 年编制：31 步兵师、3 快速师、4 阿尔卑斯高级司令部）；Trento 摩托化师 1936-06-02 组建 → 事件 |
| 其他国 | 旧 `brigades` 两两合成师（奇数的单独成师），`verified:false` 标“沿用旧值” | — | 写进已知问题 |
- 驻地：按军区/历史驻地的省份提示放置（德国按 Wehrkreis I–XIII 所在地区；法国东北为主；波兰按军区）；放不下时回退到现有评分放置。**德国开局在莱茵兰非军事区（如果地图有对应省/标记）不放部队**，`ger_rhineland` 方略完成后才可进驻。
- 集团军群/集团军：每个大国 1–3 个集团军群、按地理分组的集团军（中文原创名，如“第 1 集团军群司令部”），每个集团军 ≤ 8 师。小国 1 个集团军、无集团军群也可。
- **扩编事件**（不是开局就摆）：GER 1936-10-01 新增 12 个步兵师（基干 400‰ 起，平时上限 600‰），到达 36 ID + 3 Pz（Herbst 1936）；ITA 1936-06-02 “特伦托”摩托化师（`MOT_DIV`）。事件进现有事件/电报流，日期须真实走到。
- 记录数预算：S1 后开局旅记录应 ≤ 650（Carbon 现有性能上限）。超出就报告并在 PROGRESS 记录，不要偷偷删历史师；必要时领土师用 1 槽。

## 3. 指挥与 UI（不做 LOD，不做编辑器）
- 地图点军牌 = **选中整个师**（该师所有旅牌高亮）；移动/进攻命令下给全师（各旅同目标）；`Alt+点击` 才选单旅（单旅下令即对该旅 `manualOverride`）。亲率/归队语义对师生效（全师离开托管/回到集团军）。
- 陆军抽屉新增“序列”页：集团军群 → 集团军 → 师 → 旅 的树，显示满编率/上限、番号、驻地、`verified:false` 小标；可把师改隶到另一集团军（`REASSIGN_DIVISION`）。另有“海外驻军”卡：账户师数、人力、调回按钮与倒计时。
- 训练：训练完成的旅若指定了师且有空槽就并入，否则成立“新编第 N 师”（1 旅）。
- 战线/箭头/推进坚守仍按集团军，内部从 `divisionIds` 派生旅表。A/B 行为不变。

## 4. 存档迁移
- `SAVE_SCHEMA_VERSION` +1。旧存档：每个旧集团军内按旅 ID 顺序两两成师（同模板优先），每国生成 1 个集团军群包含全部旧集团军；`fillCapPermille` 设 1000（旧档不降满编）。迁移测试覆盖。

## 5. 测试（vitest，新增）
- 各国开局师数/骑兵旅数/账户内容与 §2 表一致；GER 1936-01-01 为 24+3+2；1936-10-01 后 36 ID + 3 Pz；ITA 1936-06-02 后有 Trento。
- 莱茵兰规则（若可判定）；海外师不在地图上；调回 N 天后出现且不超过上限。
- 平时上限：补员不超过 `fillCapPermille`；宣战/总动员后可补到 1000。
- 选中/命令：师命令让所有旅得到同一目标；Alt 单旅；归队还原。
- 集团军 ≤ 8 师；`REASSIGN_DIVISION` 校验。
- 迁移：旧档读入后旅全部有 `divisionId`，集团军/集团军群一致。
- 确定性：1 年 1,460 tick 跑两次逐位一致；原 105 项继续全绿（因开局兵力变化而必须改断言的旧测试，逐个在 PROGRESS 说明原因）；性能测试在新记录数下仍通过或给出实测数。

## 6. 截图（SwiftShader 1440×900，`tools/shot.mjs`，**全部 `s1_` 前缀，不覆盖旧图**；时钟必须真实走到所写日期；截图前关闭所有电报/模态，地图不被遮挡；中文不重叠；每张自己查看）
1. `s1_map_1936_01_01.png`：1936-01-01 中欧全景，德/法/波/苏边境的历史师级部署密度（时钟可读）。
2. `s1_oob_tree_ger.png`：德国“序列”页树（集团军群→集团军→师→旅，24+3+2），抽屉不盖住地图主体。
3. `s1_division_select.png`：点选一个德国步兵师，两旅同时高亮 + 路线预览。
4. `s1_overseas_accounts.png`：苏联远东账户或法国殖民地账户卡 + 调回倒计时。
5. `s1_ger_expansion_1936_10.png`：时钟走到 1936-10 之后，德国序列显示 36 步兵师 + 3 装甲师。

## 7. 文档
- 新建 `docs/PROGRESS_SANDBOX_S1.md`（数据表、常量、命令、urlHarness 参数、迁移、截图说明、已知问题含所有 `verified:false` 项）、`docs/OOB_SOURCES.md`（每个数字的出处 URL 与口径）；更新 `README.md`、`CREDITS.md`；新增中文字符则重跑 `tools/build_fonts.py`。

## 8. 不做
多尺度聚合军牌/LOD（S2）、编制编辑器（S3）、国产装备世代（S4）、战斗数值或新模板、1939 剧本的历史 OOB 重做（只做迁移式两两成师）、海空军、AI 大改（AI 只需能用新的师/集团军结构正常运作）。不要运行 deploy.sh。

## Git 提交规则（用户要求，必须遵守）
Neon makes small commits and pushes to main after each test-passing sub-step. Run git status first and add only relevant files. Never commit ref/, logs-local/, .cache/, node_modules/, dist/, or HOI4/AoH3 official images. No force push to main. Don't touch gh-pages; deploy.sh does that.
- 直接在 `main` 上工作（`origin` = https://github.com/wu352947-cmd/meridian-1936 ，`gh` 已登录）。
- 每个**测试通过**的子步骤（数据模型 → 开局 OOB 数据 → 海外账户与调回 → 平时上限/总动员 → 扩编事件 → 师选择与命令 → 序列页 UI → 存档迁移 → urlHarness 与截图 → 文档）小提交并推送：
  1. 先 `npm test`（改前端或类型再 `npm run build`），通过才提交；
  2. `git status`，只 `git add` 相关文件（不要 `git add -A`；旧的未跟踪 `docs/BATCH1_ROUND3_FIX.md`、`BATCH1_ROUND4_BORDERS.md`、`BATCH2/3/4_BRIEF.md` 永不提交）；
  3. 绝不提交 `ref/`、`logs-local/`、`.cache/`、`node_modules/`、`dist/` 或任何 HOI4/AoH 图片；
  4. 提交信息 `feat(sandbox-s1): <子步骤>`；
  5. `git push origin main`。
- 不要 force push、amend、rebase 已推送历史。不碰 `gh-pages`，不运行 `deploy.sh`。
