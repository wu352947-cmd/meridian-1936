# 《子午线 1936：碎裂大陆》（Meridian 1936）

基于 **Vite + TypeScript (strict) + PixiJS v8 + Preact (`@preact/signals`) + Web Worker** 构建的 1936 欧洲历史大战略网页工程（当前已完成 **Batch 01–09**、**作战批 A & B**、**沙盘批 S1–S4：历史 OOB、三档 LOD 性能优化、原创“参谋编制桌”与国产装备世代**）。

## 核心特性
- **1936 欧洲参谋部亚麻制图（Batch 01）**：由公有领域 Natural Earth 经 LAEA 欧洲等积投影编译 **676 陆地省 + 62 海区**，GPU LUT 片元着色器 + 4 级语义缩放 LOD + 沿国土主脊贝塞尔弯曲国名 + O(1) 像素拾取。
- **确定性 Web Worker 时钟与双缓冲通信（Batch 02）**：`src/sim/` 纯 TS 零 DOM 依赖，采用千分比定点数 `FixedMath`、`sfc32` 确定性 PRNG、6 小时 Tick 日历（每日 4 跳：晨/午/昏/夜）与 `32 KB × 2` 双缓冲 `Transferable ArrayBuffer` 乒乓快照（不依赖 `SharedArrayBuffer`，原生兼容 GitHub Pages）。
- **《1936 欧洲参谋部国情档案袋》选国流程（Batch 02）**：8 大推荐国卡槽 + 31 国名录 + 背景地图点选全部 31 个 1936 欧洲主权国家开局；原创中性合规 SVG 国旗、首都地标版画剪影与五维综合国力简条（零领袖肖像、零违禁符号）。
- **原创“三锚点参谋桌面”HUD（Batch 02）**：顶栏双翼分体简报笺（中央留白、JetBrains Mono `tabular-nums` 等宽对齐、半圆欧洲危机度表盘与电报流水纸带）、底部居中胡桃木坞站（`F1–F6` 卷宗夹签 + `M1–M6` 地图模式透镜）与单一右侧 380px 上下文抽屉；全覆盖层指针穿透不阻挡地图缩放拖拽。
- **工业建设、7 类军需产线与战略资源自动贸易（Batch 03）**：聚类生成 **143 个行政工业区**（建筑槽、1–5 级基建、钢/油/稀产区）；每日确定性结算 `CIV/MIL/DOC/基建/合成炼油所` 工程队列（消费品守恒）、7 类通用军需产线熟练度爬升（30%→75%，科技最高至 100%）与缺料惩罚、自动资源进口撮合；实装 `[F3 军工与工程调度]` 380px 抽屉、省份卡快建、`M5` 工业资源气泡与地图施工斜纹/进度浮标。
- **人力动员、三槽政务法令与蓝晒工程科技树（Batch 04）**：143 行政区核心/非核心（×12%）适役人力池与每月 `+0.4%` 总人口平滑动员流入；每日 `+2.0` 基础行政点 AP 驱动经济动员（4 级）、兵役征召（4 级）与战略贸易（3 级，联动自动贸易出口配额）三槽法令切换（`100 AP/次`），实装 `[F1 内政与政务法令]` 抽屉；内置 **36 节点**普鲁士蓝晒风格（`#142B42`/`#E6F2FF`）`[F4 蓝晒工程科技图谱]` 中央模态窗，支持 2–4 并行科研槽、跨年超前惩罚（`+100%/年`）与元旦自动重算速率，工业科技完成后实时生效。
- **作战旅训练、改良北约军牌与连续战线/进攻箭头（Batch 05）**：固定 6 类作战旅模板（`INF/MTN/MOT/ARM/ART/GAR`）与战斗宽度槽常量（基础 `4+2`、山/沼 `3+1`、都市 `5+2`、夹击 `+2/+1`）；训练队列联动 Batch 03/04 实扣人力与装备（短缺降编、广泛征兵 `+10%` 耗时）并替换真实在编人力；单层集团军（上限 16 旅）、陆地 A* 地形行军（未交战他国禁入）、拓扑共享弧段连续齿状战线均摊、三次贝塞尔流光进攻箭头与 `manualOverride` 手操锁；纯矢量改良北约硬卡纸军牌（LOD 0 聚合徽牌 ↔ LOD 1–3 双条叠牌 + 屏幕空间排斥避让）、`[F6 集团军编组与战线指挥]` 抽屉及左下指令模式胶囊。
- **6 小时透明陆战结算、溃退合围歼灭与战地简报（Batch 06）**：确定性定点数与 `SeededRng` 驱动省级陆战状态机（槽位与侧翼夹击拓宽、25% 预备队轮换、重炮无前锋掩护防御减半、地形/渡河/要塞/堑壕/攻势筹备/科技/指挥官全透明乘算链、招架 0.10 / 溢出暴击 0.30、装甲 `Arm > Prc` 威慑压制与 60% 人力伤亡 / 40% 装备损毁结算）；溃退寻路、屏幕像素空间无摩尔纹军事占领双色斜纹、无路可退整建制合围全歼与 15% 满编装备缴获守恒、每日被围口袋扫描与进攻箭头真实推进；战线全接触边界加粗双墨线（齿朝敌方）、沿线霞鹜文楷手写弯曲标注、目标省铅笔斜线、军牌敌我卡纸分色与中立国中景隐去、左下集团军卡与 F6 单将领特性指派、原创交叉刺刀交战印章、包围虚线环与右侧 `[省级战地简报]` 抽屉。
- **多源补给网络、季节泥泞严冬与 F5 后勤抽屉（Batch 07）**：每日 00:00 全图 676 省确定性多源 Dijkstra 补给重算（< 0.5 ms，首都 `S=100`、核心都市 `S=85`、Lv 1–5 港口 `S=35+13L`，计入地形/基建倍率/14 天新占领惩罚与卡车摩托化减免）；供养上限 `Cap_p = max(1, ⌊S_p/15⌋)`、缺粮降速降战停回组与断粮 48h（8 Tick）持续损耗；4 气候带确定性东欧泥泞（4 月 / 10 月下半月）、东欧与北欧严冬（12–2 月，`FIN`/`SOV` 抗寒减半、`MTN` 豁免）与 18:00 夜间陆战 `×0.75`，全面接入陆战乘数拆解、行军与集团军 AI；实装 `M3` 实时补给透镜（含 Okabe-Ito `?cb=1` 色盲安全色表、屏幕空间 `S=0` 斜纹与自绘补给源图标）、克制四角冰霜/泥渍叠层、兵牌油桶缺粮标与断粮黑红警示边及 `[F5 后勤补给与季节天气]` 抽屉。
- **国家方略树引擎、EffectRunner 与 28 链加急电报事件（Batch 08）**：纯声明式 `ConditionExpr` + 21 类 `EffectAction` 执行器驱动 6 大国专属方略树（`GER`/`SOV` 24、`GBR`/`FRA` 22、`ITA`/`POL` 20，均含历史/架空互斥 `[!]` 分叉）+ 16 节点通用树 + 4 项常设方略（28/42 天、日耗 0.5 AP、中止退还 50% 天数不退 AP、完成 10 项解锁常设，支持史实 AI 队列与架空加权随机）；内置 28 条 1936–1945 加急电报事件链（覆盖莱茵兰、西班牙内战地图动态分裂 `SPA` 与志愿军、德奥合并、慕尼黑苏台德割让或 1938 提前开战、波希米亚/梅梅尔与英国担保波兰、苏德密约、冬季战争与莫斯科体面停战、维希分治建立 `VIC` 与自由法国），领土变更自动重绘国界与主脊弯曲国名；实装暖象牙电报纸风格 `[F1 国家方略总览]`（声明式 `(col, row)` 网格 + 零穿卡片正交 SVG 连线 + 20 枚原创几何印章 + 常设栏）与顶部下滑 `[参谋部加急电报]` 弹窗（双朱砂横杠、`-8deg` 红圆章与悬停全透明数值后果预览）。
- **外交矩阵、欧洲危机度、宣战连锁预览与两轮制和约大会（Batch 09）**：构建稀疏双边关系矩阵 `[-100, +100]`、三大阵营（协约同盟/中欧钢铁同盟/东方共同体，并支持法国小协约/波兰海间联邦自建阵营）、欧洲危机度阀门（开局 5%、25%/50%/75% 宪政门槛、通牒 +8%、大国宣战 +20%、和平年回落 -2%）与全部 8 项外交行动（派驻使团、互不侵犯及 60 日撕毁公示、军事通行且严禁借道中立国越境攻敌、独立担保履约 +10% 动员/背弃 -20% 凝聚、战略禁运切断贸易、月度租借军需、阵营邀约/入盟、30/60 天最后通牒）；全透明确定性 AI 接受评分拆解（`SWI/SWE/TUR/IRE` 永久中立定力 `+120`）；核心 VP 投降公式 `T_cap = clamp(0.20 - 0.15*(Cohesion-0.50), 0.08, 0.35)`、流亡军管与末位主要大国投降触发行政工业区两轮制善后和约大会（吞并/附庸/解放/五年 20% 民工赔款，严格积分守恒与零内陆飞地连通约束，签字后自动触发 `CurvedLabelLayer.rebuildAffected()` 重绘新版图国名）及 1945 终局 `S/A/B/C` 统帅评级册；实装 `[F2 外交抽屉]`、点击外国领土自动打开外交与 4px 朱砂边界发光、`M4` 外交阵营透镜（含 `?cb=1` 色盲安全色表）、`DeclareWarPreviewModal`（目标红斜纹 + 担保/盟友琥珀虚线）、`PeaceConferenceModal` 与 `VictoryLedgerModal`。
- **作战批 A：亲率直令、路线预览、进攻预估与战报卡（Combat Batch A）**：左键点选己方军牌即高亮邻省（绿=可进、红=可攻），选中后左键直接下令（保留右键），远处目标先显虚线路线与精确预计天数、再点确认；`Shift+左键` 追加多段途经点（确定性 `MARCH_BRIGADES_VIA`）；同省叠内逐旅勾选、双击军牌选同类型、`S` 对半拆分与同省拖放/按钮合并、`Ctrl+1…9` 编组存取与双击跳镜头；亲率旅带金锁与进度环并支持一键“归队”且停留照常积累筹备/堑壕；悬停可攻敌省弹出定性分档评估卡（大优/优势/均势/劣势/大劣 + 2–3 条主因，自动避让军牌与战斗印章）；战斗结束弹出 3 行战报卡（点击可展开战地简报明细）、进行中战斗显示实时双色组织度条，≥2 向进攻呈现全图可见的墨色朱砂弧形钳形箭头与“N向夹击 · 宽度 +X/+Y”印章。
- **作战批 B：单条战线、真正合围、割点预警与突围（Combat Batch B）**：每个集团军严格收敛为 1 条连续深墨粗带战线（主色细描边区分，无多色叠线与沿线斜标签）+ 1 根进攻箭头（中段水平避让小铭牌）+ 集团军卡「推进 / 坚守」单切换按钮与「托管 N / 亲率 M」计数（附 v2 存档迁移）；实装集中常量 `encirclementDefines.ts` 驱动的真实被围状态（每日 −3% 组织度且禁自然恢复、满 6 天或组织度归零无路可退投降/覆灭并缴获 15% 装备、脱离立即清零，生成 3 行歼灭战报卡）；每日 O(V+E) 确定性 Tarjan 割点扫描触发即将合围预警（缺口省琥珀脉冲高亮 + 地图/电报提示 + AI 加固/撤出响应）；被围叠支持 `ORDER_BREAKOUT` 突围指令（攻击 +25%、胜则脱困、败则额外损 15%，复用邻省高亮与含“突围 +25%”预估卡）；升级口袋斜纹墨线填充、朱砂粗虚线外环、攻防双视角倒计时徽章与军牌“围”角标/组织度红条。
- **沙盘批 S1：1936-01-01 历史开局编制与师级司令部树（Sandbox Batch S1）**：引入 `集团军群 → 集团军（≤8 师）→ 师 → 旅` 四级指挥体系（旅仍是战斗原子，战斗公式不变）与 **31 国 567 旅** 1936-01-01 历史开局编制（德 24+3+2 且莱茵兰非军事区零驻军/禁入、法 20+4+1 + 5 师海外账户、英 5+1 + 海外正规人力账户、苏欧 73+5 + 远东 OKDVA 账户、波 30+13、意 31+3+4、其余 25 国两两成师，未核实项均标 `verified:false` 并详见 [docs/OOB_SOURCES.md](docs/OOB_SOURCES.md)）；实装平时满编上限（现役 850‰ / 混合基干 600‰ / 领土 350‰，交战或 `TRIGGER_GENERAL_MOBILIZATION` 总动员解除至 1000‰）、海外/远东 `RECALL_OVERSEAS_DIVISION` 延迟调回、1936-06-02 意大利“特伦托”摩托化师与 1936-10-01 德国秋季 `+12` 基干步兵师扩编事件；地图左键默认选中整师（同师双旅扇出高亮、全师下令与整师归队，`Alt+左键` 单旅微操），F6 陆军抽屉新增「序列」树与海外驻军卡，升级存档迁移至 `SAVE_SCHEMA_VERSION = 3`（v2→v3 自动两两成师且不降满编）。详情见 [docs/PROGRESS_SANDBOX_S1.md](docs/PROGRESS_SANDBOX_S1.md)。
- **沙盘批 S2：三档语义缩放 LOD 与大军团性能优化（Sandbox Batch S2）**：主地图军牌升级为三档连续语义缩放（含 `±0.05` 滞回防抖、180 ms 平滑淡入与跨档选中保持）：**远景 L0 (`< 0.90×`)** 显示集团军群/集团军徽章（师/旅合计、平均组织度/兵力双条、补给色点、姿态 `推/守`，点击选整群/整军，战斗印章每省合并为 1 枚）、**战役 L1 (`0.90–1.80×`)** 显示师牌与番号角标（同省 ≥2 师折叠为 `×N师` 叠牌，点击扇形展开）、**战术 L2 (`> 1.80×`)** 显示旅牌按师连线与同色描边归组（保留 `Alt+左键` 单旅微操）；主线程实装键保留对象池、`RenderTexture` 底图与战斗封蜡 SVG 纹理缓存、视口裁剪、确定性 O(n) 空间网格避让、脏标记与小平移 O(1) 容器位移快路径及 `?perf=1` 性能角标；Worker 侧实装按师共享寻路与确定性路径缓存、跳过非交战静止单位、TypedArray 批量陆战结算与按记录数动态扩容 `SnapshotCodec v4`（支持 2,500+ 旅且优化前后同种子 1 年哈希逐位一致）；内置合成后期压力场景 `?stress=late_war`（约 610 师 / 2,078 旅 / 80 场并发战斗，明确标注非历史 OOB）。实测性能对比与验收详见 [docs/PROGRESS_SANDBOX_S2.md](docs/PROGRESS_SANDBOX_S2.md)。
- **沙盘批 S3：参谋编制桌、按范本训师与改组（Sandbox Batch S3）**：F6 陆军抽屉新增原创「编制桌」页（632px 展开式编制草案纸 + 墨线朱砂章，非全屏模态、保留地图主体，全面支持拖拽、点击与键盘操作），每国预置 5 个不可删标准范本并允许至多 12 个自拟范本（1–4 旅槽、前线 ≥1、支援 ≤2、`ARM` ≤2，前后端双校验）；纯函数只读估算人力、装备库存对照、训练天数、现有统一补给负荷（15 补给点/旅）及复用作战 A 公式的平原攻防定性分档；实装 `QUEUE_DIVISION_TRAINING` 按范本整师训练（前置预扣全师人力、结训生成整师与 N 旅、平时/战时满编上限生效）与 `REORGANIZE_DIVISION` 差额改组（多余旅解散退还 50% 人力与装备、缺旅入队并入、改组期间组织上限 −25%、交战/被围拒绝）；序列页显示范本名/“历史编制”及一键带入编制桌，训练页按师展示进度并兼容单旅训练，存档升级 `SAVE_SCHEMA_VERSION = 4`（v3→v4 迁移且未用编制桌 1 年哈希精确锁定 S2 参考值）；同步小修战役档密集战斗印章网格聚合（`⚔×N`，玩家与选中单位战斗始终单独显示）。详见 [docs/PROGRESS_SANDBOX_S3.md](docs/PROGRESS_SANDBOX_S3.md)。
- **沙盘批 S4：国产装备世代、兵器年表与按旅补给负荷权重（Sandbox Batch S4）**：保持 7 类通用产线不变，新增每类 3–5 世代（`gen0 = 1936` 基线全倍率 `1000‰`，全部解锁复用现有科技节点）与 6 大国陆军历史通称/年份（逐条开放来源见 [docs/SANDBOX_S4_SOURCES.md](docs/SANDBOX_S4_SOURCES.md)）；实装按世代库存 `stockByGen`、产线默认跟随已解锁最高世代（折叠高级区支持 `SET_LINE_LOCK_GEN` 锁世代）、换代熟练度仅回落 −10%（下限 30%）、旅装备世代均值 `eqGenMilli`（训练/补员优先新世代 + 每日 ≤5% 有限换装且交战/被围/断补给禁换，效果仅经现有属性通道乘入、不新增战斗公式）及按世代缴获/战损；修复 S3 统一补给负荷问题，实装按旅装备类型补给权重（`INF/MTN/GAR 1.0×`、`ART 1.2×`、`MOT 1.5×`、`ARM 2.0×`，原创设计值）并同步至编制桌与省份情报卡；存档升级 `SAVE_SCHEMA_VERSION = 5`（v4→v5 迁移），`RulesConfig` 双旗标全关时 1 年哈希精确锁定 S3 参考值 `b10d03159ba3678d`，开启时双跑逐位一致（`b48df86cfb83f5b8`）；F3 工业抽屉新增原创「兵器年表」6 国 1936–1945 对照卡（非全屏模态、当前日期朱砂竖线），同步更新产线、编制桌、序列与集团军界面及子集字体（45 测试文件 170 项全绿）。详见 [docs/PROGRESS_SANDBOX_S4.md](docs/PROGRESS_SANDBOX_S4.md)。
- **开源合规与字体子集**：霞鹜文楷屏幕阅读版、思源黑体、JetBrains Mono、Cinzel（均为 SIL OFL 1.1）按字符集子集化为 WOFF2；全部资产登记于 [CREDITS.md](CREDITS.md) 与 `public/assets/ASSET_LICENSES.json`。

## 快速运行

```bash
# 安装依赖
npm install

# 开发模式（base = /）
npm run dev

# 生产构建（base = /meridian-1936/）与本地预览
npm run build
npx vite preview --port 4173
# 访问 http://localhost:4173/meridian-1936/

# 运行确定性回放、拓扑与合规单元测试
npm test
```

## 陆军微操、快捷键与调试 URL 协议
- **亲率直令与路线**：左键点军牌默认选中**整个师**（双旅扇出高亮、全师统一行军/进攻与归队；`Alt+左键` 选中单旅独立手操）并高亮邻省（绿可进 / 红可攻）→ 左键点邻省直令（右键完全保留）；点远处省预览虚线路线与“约 N 天”，再点同一省确认；`Shift+左键` 追加途经点（松开后点终点或末途经点确认）；点海洋/非法省取消选择；选中亲率师/旅可点“归队”清除手操锁回战线托管。
- **选旅、拆分/合并与编组**：左下展开清单勾选单旅，双击军牌选同省同兵种，`Shift+拖拽` 框选；按 `S` 或点“拆分(S)”按旅数对半拆分为两组；将同省一叠拖到另一叠上或点“合并”并入同一集团军；`Ctrl+1…9` 保存编组、`1…9` 调出编组、双击数字键镜头跳至该组。
- **时间控制（主界面）**：`Space` 暂停 / 继续，`Alt+1…4` 或 `[` / `]` 切换 `1×–4×` 倍速（未绑定编组时 `1–4` 亦可直接调速）
- **参谋卷宗（主界面）**：`F1` 方略 / `F2` 外交 / `F3` 军工 / `F4` 科技 / `F5` 占领补给 / `F6` 集团军
- **地图模式透镜（主界面）**：`Q` 政治（M1） / `W` 地形（M2） / `E` 补给（M3） / `R` 外交（M4） / `T` 工业（M5） / `Y` 海空（M6）
- **视口操作**：左键拖拽平移、鼠标滚轮缩放、触控板双指捏合以光标为中心连续缩放、双指滑动平移；触屏单指拖动、双指捏合缩放；`+` / `-` 按钮缩放、`H` / `Home` 聚焦首都或重置全图、`Esc` 逐层关闭弹窗/抽屉/选省
- **确定性调试 URL**：
  - 选国档案袋：`?autotest=1&screen=country_select&country=GER`
  - 直入主界面设定国家与日期：`?autotest=1&scenario=1936&country=FRA&date=1936-03-15`
  - 展开指定抽屉与暂停：`?autotest=1&scenario=1936&country=GER&date=1936-01-01&paused=1&panel=industry`
  - 工业施工与贸易调试：`?autotest=1&scenario=1936&country=GER&panel=industry&subtab=construction|trade&mapmode=industry&queue=4:MIL,1:CIV&autotrade=1`
  - 法令与蓝晒科技调试：`?autotest=1&scenario=1936&country=GBR&panel=tech&research=machine_tools_1,medium_tank_1939` 或 `?autotest=1&scenario=1936&country=GER&panel=directives&crisis=20&ap=150&mobilization=55&atWar=1&laws=economy:early_mob`
  - 陆军训练与德波战线/箭头演示：`?autotest=1&scenario=1936&country=GER&panel=army&train=INF,ARM,MOT&date=1936-01-12` 或 `?autotest=1&scenario=1936&country=GER&cam=2180,1420,2.5&demoFrontline=GER_POL`
  - 德波陆战结算、合围口袋与战地简报调试：`?autotest=1&scenario=1936&country=GER&mockWar=GER_POL&tick=8&panel=battle` 或 `?autotest=1&scenario=1936&country=GER&mockWar=GER_POL_POCKET&tick=4`
  - 补给透镜、色盲色表、季节叠层与 F5 后勤调试：`?autotest=1&scenario=1936&country=SOV&date=1936-12-15&mapmode=supply`、`?autotest=1&scenario=1936&country=GER&mapmode=supply&cb=1`、`?autotest=1&scenario=1936&country=SOV&date=1936-04-15` 或 `?autotest=1&scenario=1936&country=GER&panel=logistics&motorized=1`
  - 国家方略树与加急电报事件调试：`?autotest=1&scenario=1936&country=GER&panel=directives`、`?autotest=1&scenario=1936&country=FRA&triggerEvent=munich_crisis&hoverOption=1`、`?autotest=1&scenario=1936&country=SPR&demoEvent=spanish_civil_war` 或 `?autotest=1&scenario=1936&country=GER&demoEvent=anschluss,munich_crisis`
  - 外交矩阵、宣战连锁预览、和约大会与终局评级调试：`?autotest=1&scenario=1936&country=GER&mapmode=diplomacy&date=1939-09-01&previewDeclareWar=POL`、`?autotest=1&mockPeaceConference=allies_win`、`?autotest=1&scenario=1936&country=GBR&date=1938-10-01&crisis=45&panel=diplomacy&diploTarget=SWI&hoverDiploAction=invite_faction`、`?autotest=1&scenario=1936&country=FRA&date=1939-09-05&mapmode=diplomacy` 或 `?autotest=1&scenario=1936&country=GBR&mockVictoryLedger=1`
  - 作战批 A（亲率路线预览、进攻预估、3 行战报卡、钳形与拆分编组）调试：`?autotest=1&country=GER&mockWar=GER_POL_HOLD&tick=24&selectStackProv=245&waypoints=388&previewMoveTo=384`、`?autotest=1&country=GER&mockWar=GER_POL_HOLD&tick=24&selectStackProv=245&hoverAttack=390`、`?autotest=1&country=GER&demoBattleReport=1`、`?autotest=1&country=GER&demoPincer=1` 或 `?autotest=1&country=GER&demoSplitGroups=1`
  - 作战批 B（1939-09 单条战线/推进坚守、合围预警、被围倒计时、突围与 6 天歼灭）调试：`?autotest=1&country=GER&date=1939-09-02&mockWar=GER_POL_HOLD&armyPosture=advance,hold&hideTicker=1`、`?autotest=1&country=GER&date=1939-09-01&demoEncircleWarning=1`、`?autotest=1&country=POL&date=1939-09-01&mockWar=GER_POL_POCKET&encircleDays=3`、`?autotest=1&country=POL&date=1939-09-01&demoBreakout=1&encircleDays=3&hoverAttack=403` 或 `?autotest=1&country=GER&date=1939-09-01&demoEncircleWipeout=1`
  - 沙盘批 S1（1936-01-01 历史开局序列、整师选中、海外/远东账户调回与 1936-10 德国扩编）调试：`?autotest=1&scenario=1936&country=GER&panel=army&subtab=oob&hideTicker=1`、`?autotest=1&scenario=1936&country=GER&selectDivision=1&previewMoveTo=216&hideTicker=1`、`?autotest=1&scenario=1936&country=SOV&panel=army&subtab=oob&demoRecall=1&tick=12&hideTicker=1` 或 `?autotest=1&scenario=1936&country=GER&date=1936-10-15&panel=army&subtab=oob&hideTicker=1`
  - 沙盘批 S2（三档语义缩放、L1 叠牌展开、`?perf=1` 性能角标与 `?stress=late_war` 合成压力场景）调试：`?autotest=1&country=GER&date=1939-09-02&mockWar=GER_POL_HOLD&armyPosture=advance,hold&hideTicker=1&cam=1920,1520,0.72`（L0 远景）、`...&cam=1935,1470,1.32&expandStackProv=253`（L1 叠牌扇形展开）、`...&cam=1855,1475,2.18&selectBrigades=1`（L2 旅牌归组与单旅选中）或 `?autotest=1&stress=late_war&country=GER&perf=1&hideTicker=1&cam=1850,1540,0.68`（合成压力场景，非历史 OOB）
  - 沙盘批 S3（参谋编制桌、自拟范本、按范本训师、师改组与 L1 密集战斗印章聚合）调试：`?autotest=1&country=GER&date=1936-02-01&panel=army&armySubtab=editor&hideTicker=1`（步兵标准范本）、`?autotest=1&country=GER&date=1936-02-05&demoToe=custom&panel=army&armySubtab=editor&hideTicker=1`（自拟装甲战斗群）、`?autotest=1&country=GER&date=1936-02-01&demoToe=train&panel=army&armySubtab=training&selectProv=216&hideTicker=1`（按范本训师与柏林高亮）、`?autotest=1&country=GER&date=1936-02-01&demoToe=reorg&panel=army&armySubtab=oob&hideTicker=1`（序列页历史师改组）或 `?autotest=1&stress=late_war&perf=1&hideTicker=1&cam=1820,1860,0.98`（战役档战斗印章聚合）
  - 沙盘批 S4（国产装备世代、1941 换装均值、兵器年表对照卡、编制桌世代估算与按旅补给负荷权重）调试：`?autotest=1&country=GER&date=1936-02-01&panel=industry&subtab=production&hideTicker=1`（德国 1936 产线与分世代库存）、`?autotest=1&country=GER&date=1941-06-19&demoS4=upgrade_1941&panel=army&armySubtab=forces&hideTicker=1`（1941-07 产线升级与装甲旅换装均值）、`?autotest=1&country=GER&date=1941-07-01&panel=industry&subtab=chronicle&chronicleEq=ARM_EQ&hideTicker=1`（6 国兵器年表）、`?autotest=1&country=GER&date=1940-05-01&demoS4=editor_gen&panel=army&armySubtab=editor&hideTicker=1`（编制桌分世代与加权补给负荷）或 `?autotest=1&country=GER&date=1936-03-01&demoS4=supply_weights&mapmode=supply&hideTicker=1`（萨尔兰 3 装甲旅超载 vs 邻省 3 步兵旅）
  - 地图与视角调试：`?autotest=1&mapmode=political|terrain|supply|diplomacy|industry|air_sea&cb=1&cam=x,y,zoom&selectProv=<id>&hoverProv=<id>&selectBattle=<provId>`
- **无头截图（SwiftShader 1440×900）**：
  ```bash
  node tools/shot.mjs --url "http://localhost:4173/meridian-1936/?autotest=1&scenario=1936&country=FRA&date=1936-03-15" --out shots/hud_fra_19360315.png --w 1440 --h 900 --wait 450
  ```
