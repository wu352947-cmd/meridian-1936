# 作战批 A 进度追踪 — 《子午线 1936：碎裂大陆》

## 状态：已完成（亲率直令、远程虚线路线与 Shift 途经点、叠内选旅/拆分/合并/编组热键、进攻预估分档悬停、3 行战报卡与实时双色战斗条、钳形可视化及第九批两项遗留全部验收通过）

> 严格遵守“只改操作与显示、不改战斗公式与结算顺序”的原则：`combatMath.ts` 零改动，原有 71 项与新增 10 项共 **81 项测试全绿**，同种子同输入确定性测试逐位一致。

## 已完成清单
- [x] 1. **亲率直令、邻省高亮与归队（`combatOrderHelper.ts`、`lutPalette.ts`、`provinceLut.ts`、`MapStage.ts`、`UnitCounterLayer.ts`、`counterArt.ts`、`OrderModeCapsule.tsx`、`main.tsx`）**：
  - 左键点选己方军牌后，片元着色器实时渲染邻省覆盖高亮（绿 = 己控/通行可进，红 = 交战敌省可攻，中立/海洋不亮；同步兼容 `?cb=1` 色盲安全色表）。
  - 选中状态下左键点相邻合法省直接下令（含直接点击敌省军牌发起进攻），右键下令完全保留；点海洋/非法省取消选择，拖拽平移阈值 ~4px 严格区分点击与拖动。
  - 下令旅自动打 `manualOverride` 手操锁，军牌右上显示金色挂锁图标、左上显示行军进度环，底部附“亲率 N天 / 亲率中”胶囊；选中亲率旅时左下胶囊与选中栏均提供“归队”按钮，一键解锁回战线托管。
  - 确认并补测 `updateBrigadeReadinessTick`：停留在战线省的亲率旅照常累积筹备与堑壕，行军途中堑壕清零，归队解锁后已累积加成不丢失。
- [x] 2. **远程虚线路线、精确天数预览与 Shift 途经点（`pathfinding.ts`、`armyMovement.ts`、`armySystem.ts`、`GameCommand.ts`、`SimEngine.ts`、`RoutePreviewLayer.ts`）**：
  - 悬停或首次点击远处目标省显示虚线路线与“约 N 天”预计耗时（与 sim 的陆地 A* 寻路、地形倍率、国家移速及指挥官移速加成完全同源，单测验证预览 tick 数与实际行军到达 tick 数逐跳一致）；二次点击同一目标省确认出击。
  - `Shift+左键` 依次追加途经点并显示每段 `途经k · 约X天` 与总天数 `共约 N 天`（松开 Shift 点击终点或再点末途经点确认，保留 `Shift+拖拽` 框选），新增确定性命令 `MARCH_BRIGADES_VIA` 在 sim 内拼接多段路径。
- [x] 3. **叠内单旅挑选、双击同类型、拆分 / 合并与编组热键（`selectionGroupHelper.ts`、`StackSelectionBar.tsx`、`UnitCounterLayer.ts`、`MapStage.ts`、`AppShell.tsx`）**：
  - 底部展开同省叠内旅清单，支持逐旅勾选；双击己方军牌选中同省同兵种全部旅；保留 `Shift+拖拽` 框选。
  - 快捷键 `S` 或“拆分(S)”按钮将选中叠按旅数对半拆分为两组（同省分立两枚可独立下令的军牌）；支持同省军牌拖拽叠放合并或点击“合并”按钮复用 `ASSIGN_BRIGADE_ARMY` 并入同一集团军，旅数严格守恒。
  - `Ctrl+1…9` 保存编组、`1…9` 调出编组（双击数字键跳转镜头居中）；未绑定的 `1…4` 仍兼容调速，另提供 `Alt+1…4` 与 `[` / `]` 随时调速。选择与编组状态仅存于主线程 UI，不进 sim 快照。
- [x] 4. **进攻预估分档悬停卡（`attackOddsHelper.ts`、`AttackOddsHoverCard.tsx`）**：
  - 选中己方部队并悬停可攻敌省时，只读调用 `computeUnitCombatBreakdown` 与 `computeAdvantageScore` 输出稳定分档（`ODDS_BANDS`：大优 / 优势 / 均势 / 劣势 / 大劣）、2–3 条主要战术因素与预计行军天数，绝不显示假精确胜率或伤亡数字，不修改任何模拟状态。
- [x] 5. **战斗结束 3 行战报卡与进行中实时双色战斗条（`battleSummaryHelper.ts`、`landCombatSystem.ts`、`BattleReportCard.tsx`、`BattleReportDrawer.tsx`、`CombatBubbleLayer.ts`）**：
  - 战斗结束时写入只读结果摘要队列（不改结算与哈希），右上弹出 3 行战报卡（第 1 行胜负与地点、第 2 行双方兵力/组织度损失、第 3 行按乘数偏离绝对值取前三主因，绿有利/红不利；合围歼灭附“钳形夹击 + 断补给 + 无路可退”说明），点击可打开右侧 `BattleReportDrawer` 复查已结束战役的逐项乘数拆解。
  - 交战印章下方集成实时双色组织度战斗条（我方绿 vs 敌方红，支持 `?cb=1` 色盲安全色表），纳入避让碰撞盒，零遮挡军牌与省名。
- [x] 6. **钳形 / 侧翼加宽可视化（`combatTypes.ts`、`combatBattleStep.ts`、`CombatBubbleLayer.ts`）**：
  - 快照提供只读 `attackDirections` 与 `attackerOriginProvIds`；≥2 向进攻时交战印章上方显示“N向夹击 · 宽度 +X/+Y”（与 `getCombatSlotsForBattle` 实际拓宽 `+2/+1` 严格一致），地图渲染原创墨色 + 朱砂弧形钳形箭头。
- [x] 7. **第九批两项遗留修复（`lutPalette.ts`、`provinceLut.ts`、`AppShell.tsx`、`eventEngine.ts`、`SimEngine.ts`）**：
  - 强化 M4 外交透镜同阵营蓝色饱和度与内部填充不透明度（标准 `#2472DA`、色盲安全 `#38B0F2`），大不列颠等岛国在地形阴影下与海洋、本国绿、通行青清晰分辨。
  - `?date=` 与 `SET_DATE` 跨日跳转时，跳过日期之前的历史危机事件按原历史日期归档标记已处理，不在电报流水纸带顶部堆积，也不弹出过期 DISPATCH 模态。

## 作战操作与热键表
| 操作 / 快捷键 | 说明 |
| --- | --- |
| 左键点击己方军牌 / 双击军牌 | 选中该省己方叠（绿/红高亮相邻省） / 选中同省同类型旅 |
| 选中后左键点击目标省（右键保留） | 邻省直接行军/进攻；远处省首点预览虚线与天数、再点确认；点海洋/非法省取消 |
| `Shift + 左键` / `Shift + 拖拽` | 追加行军途经点（松开 Shift 点终点或末途经点确认） / 框选己方部队 |
| `S` / 拖拽同省军牌叠放 | 按旅数对半拆分选中叠 / 将同省两叠合并至同一集团军 |
| `Ctrl + 1…9` / `1…9` / 双击数字 | 保存编组 / 调出编组 / 镜头跳转至编组中心 |
| `Alt + 1…4` / `[` `]` / `Space` | 随时切换 `1×–4×` 倍速（未绑定编组的 `1…4` 亦可调速）/ 暂停继续 |
| `F1–F6` / `Q W E R T Y` | 参谋卷宗抽屉 / 政治·地形·补给·外交·工业·海空地图透镜 |

## urlHarness 新增参数
- `selectBrigades=<id1,id2>` / `selectStackProv=<provId>`：按旅 ID 或驻防省预选己方部队
- `previewMoveTo=<provId>`、`waypoints=<p1,p2>`：展示远程虚线路线、途经点与预计天数
- `hoverAttack=<provId>`：悬停指定敌省展示进攻预估分档卡
- `demoBattleReport=1`：在 `GER_POL` 真实推进至 1936-01-05+ 首场战役结束并弹出 3 行战报卡
- `demoPincer=1`：真实推进至 1936-01-05 构造两向夹击交战（钳形箭头 + 宽度印章 + 实时战斗条）
- `demoSplitGroups=1`：真实推进至 1936-01-05 展示同省拆分两叠与 `#1`/`#2` 编组标
- `mockWar=GER_POL_HOLD` / `hideTicker=1`：战备待命预设 / 折叠电报流水带

## 验收与截图（1440×900 SwiftShader，0 报错）
- `npm test`：**18 个测试文件 81/81 全绿**（原有 71 项全绿 + `tests/combatA.test.ts` 新增 10 项全绿）；`npm run build` 通过；重编字体子集（1,755 字形）。
- 已拍摄并逐张目视复核 6 张 `ca_` 截图（真实推进日期、零弹窗遮挡、无中文标签重叠）：
  - `shots/ca_select_route_preview.png`（1936-01-07：选中 5 旅叠、邻省绿红高亮、波兹南途经点与华沙共约 5 天虚线路线）
  - `shots/ca_attack_odds_hover.png`（1936-01-07：悬停西大波兰“大优”分档卡 + 3 条战术因素 + 预计 2 天抵达）
  - `shots/ca_battle_report_card.png`（1936-01-05：攻克西大波兰 3 行战报卡 + 进行中战斗双色实时组织度条）
  - `shots/ca_pincer_visual.png`（1936-01-05：诺伊马克与奥珀伦两向弧形墨色朱砂钳形箭头 + `2向夹击 · 宽度 +2/+1` 印章 + 实时战斗条）
  - `shots/ca_split_groups.png`（1936-01-05：同省拆分两组军牌与 `#1`/`#2` 编组快捷键栏）
  - `shots/ca_diplomacy_lens_fix.png`（1939-09-05：M4 外交透镜英国蓝清晰可辨 + 跳日期零堆积旧危机电报）

## 已知说明（留待作战批 B）
- 战线简化（单一推进/坚守按钮）、真实“被包围”压力倒计时、合围预警、突围与撤退姿态、海空军均留待后续批次实现。
