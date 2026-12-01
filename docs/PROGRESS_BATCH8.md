# Batch 08 进度追踪 — 《子午线 1936：碎裂大陆》

## 状态：已完成（Batch 08 声明式 EffectRunner、6 大国专属 + 通用方略树与 4 项常设方略、28 链加急电报事件、DirectiveTreeModal 正交连线与 DispatchEventModal 验收通过）

## 已完成清单
- [x] 1. **声明式条件/效果引擎与动态领土状态（`directiveEventSchema.ts`、`effectRunner.ts`、`effectFormatter.ts`、`worldPoliticsState.ts`、`simEffectBridge.ts`、`dynamicNations1936.ts`）**：
  - 实现纯声明式 `ConditionExpr`（`minDate`/`maxDate`、`completedDirective`、`ownsProvince`/`ownsRegion`、`provinceControlledBy`、`crisisAtLeast`、`atWar`、`hasLaw`、`countryExists`/`countryNotExists`、`warDaysAtLeast`、`surrenderedAtLeast` 及 `all`/`any`/`not` 组合）与 `EffectAction`（21 类注册原子效果，覆盖修正、建筑、科研加成、AP/凝聚/动员/危机、装备/人力、额外科研槽、割地含核心更新、建国 `SPA`/`VIC`、吞并、附庸、宣战/白和、互不侵犯、独立担保、志愿军远征旅、筑垒与事件链触发）。
  - 领土大规模变更后自动触发 `BorderMeshBuilder.rebuildDynamicBorders()` 与 `CurvedLabelLayer.rebuildAffected()`（按最大连通领土块重拟合主脊贝塞尔曲线，不改原拟合算法），同步重算国界与弯曲国名；新增 `VIC` 中性几何三色金盾简旗（无任何法西斯符号）并沿用 `GBR` 三字码与 `SPA` 红-黄-红简旗。
- [x] 2. **国家方略树引擎与 7 棵方略树 + 4 项常设方略（`directiveSystem.ts`、`directiveAi.ts`、`directives1936.ts`、`public/data/europe_1936/directives/*.json`）**：
  - 数据严格按 §4.4 / §12.2 拆国存储并采用声明式 `(col, row)` 坐标：`GER`（24）、`GBR`（22）、`FRA`（22）、`SOV`（24）、`ITA`（20）、`POL`（20）6 国专属树（均含经济重整 + 三军改革 + 地缘外交与战争及 1 组历史/架空互斥 `[!]` 分叉）、`GENERIC`（16）通用树与 `standing.json`（4 项常设方略：军工超负荷运转 `+10%`、战伤工程抢修 `+50%`、海空护航建造 `+15%`、绥靖抚慰占领区 `抵抗每日 -0.3%` 并标注「后续批次生效」）。
  - 严格落实单国同时仅签批 1 项方略、28/42 天周期、每日消耗 `0.5 AP`、中途中止退还 50% 已走天数留存但不返还 AP、完成 ≥10 节点解锁常设方略；AI 支持默认史实队列与关闭后按 `aiWeight.alt` 加权随机分叉。
- [x] 3. **28 链加急电报事件与 Worker 接入（`eventEngine.ts`、`events1936.ts`、`public/data/europe_1936/events.json`、`SimEngine.ts`、`worker.ts`、`SimClient.ts`、`simStore.ts`）**：
  - 完整编写恰好 **28** 条独立历史与动态电报（每条含发报编号、日期地点、80–150 字严肃中文战情简述、1–3 个策略选项与全透明数值后果），覆盖莱茵兰、西班牙内战分裂 `SPA` + 1500 步枪与 1 旅志愿军电报、不流血德奥合并、慕尼黑苏台德 3 山地要塞省割让或法国拒约引爆 1938 提前开战、波希米亚肢解与梅梅尔、危机破 50% 英国自动解锁波兰担保、莫洛托夫—里宾特洛甫密约与东波兰移交、苏芬冬季战争及 90 天守住赫尔辛基体面《莫斯科停战协定》、巴黎陷落维希分治建立中立傀儡 `VIC` 与自由法国抵抗等完整 1936–1945 骨架。
  - 需抉择电报对玩家自动暂停时间并弹出顶部电报纸；AI 同 Tick 按 `aiChance` 与国力比即时决断不阻塞模拟，普通战讯同步写入右上电报流水纸带。
- [x] 4. **原创电报纸 UI、正交连线与 F1/URL 调试扩展（`DirectiveTreeModal.tsx`、`DirectiveStandingBar.tsx`、`directiveOrthogonalLayout.ts`、`DispatchEventModal.tsx`、`GovernanceDrawer.tsx`、`directiveStamps.ts`、`urlHarness.ts`）**：
  - `DirectiveTreeModal`（`F1` / `?panel=directives` 打开）：暖象牙电报纸 `#F4EFE6`、炭褐暗金档案框 `#1E1C1A`/`#A88B56`、朱砂印红 `#B83A2D`、20 枚原创几何橡胶印章、霞鹜文楷标题与声明式 `(col, row)` 正交折线 SVG 连线（专走留白通道，单测断言 7 棵树零穿卡片文字），德国 24 节点全貌 + `[!]` 互斥标 + 常设方略栏与检视底栏在 1440×900 一屏完整可读。
  - `DispatchEventModal`（`?triggerEvent=munich_crisis` 直弹）：双道朱砂横杠、`DISPATCH // 1938-09-29-MUC` 等宽编号、右上角 `-8deg` 朱砂圆章与悬停全透明数值后果预览。
  - 移除 `GovernanceDrawer` 占位语，改为显示当前方略进度、可签批摘要与一键打开全屏方略树入口（模态顶栏亦可一键切回三槽政务法令）。
- [x] 5. **自动化测试、字体子集、合规登记与 SwiftShader 1440×900 视觉验收（0 报错）**：
  - `npm test`：**12 个测试文件 56/56 全绿**（原有 50 项全绿 + 新增 `tests/batch08Directives.test.ts` 与 `tests/batch08Events.test.ts` 6 项专项测试，涵盖 7 棵树静态校验、互斥对称与无死锁、正交连线零穿卡片、方略单槽/28-42 天/0.5 AP/50% 中止退还、28 事件静态引用校验、1936 史实全链模拟与法国拒约慕尼黑 1938 提前开战）。
  - 扩展并重跑 `tools/build_fonts.py` 重建 1,723 字形 WOFF2 子集；新自绘方略印章与 `VIC` 简旗已登记至 `public/assets/ASSET_LICENSES.json` 与 `CREDITS.md`。
  - 拍摄 4 张 `b8_` 前缀 SwiftShader 1440×900 截图并逐张目视复核零报错、零穿线、零重叠：`shots/b8_ger_directive_tree.png`、`shots/b8_fra_munich_dispatch.png`、`shots/b8_spa_civil_war_split.png`、`shots/b8_anschluss_or_sudeten.png`。

## 已知不足（留待后续批次补全）
- 完整外交矩阵评分、宣战连锁参战地图染色预览与战后两轮制和约大会留待 Batch 09 实施（本批仅实装事件/方略所需的最小外交效果桩）。
- 占领区抵抗度衰减（「绥靖抚慰占领区」常设方略已写入状态并在 UI 标注「后续批次生效」）与海空军实装留待 Batch 10。
- 完整三态动态声景留待 Batch 12（本批电报弹窗仅保留极短可选程序化打字机微音）。
