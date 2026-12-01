# 作战批 A 简报：亲率直令（点选下令）、路线预览、进攻预估与战报卡

> 本批**只改操作和显示，不改战斗公式**。`combatMath` / `combatBattleStep` / `landCombatSystem` 的数值与结算顺序保持不变；同种子同输入的确定性测试必须逐位一致。
> 设计依据：内部调研结论（下文已摘录要点）。机制思路可参考同类游戏，但名称、界面、配色、图标、美术全部原创；沿用本项目参谋桌 / 纸面蓝图风格、LXGW 文楷 / Noto Sans SC、现有配色。无纳粹符号，旗帜规则不变。

## 0. 先看现状
- main 当前 HEAD `2d6c636`（第九批已完成，71 项测试全绿）。在现有系统上继续，不要重写第 5–9 批。
- 已有可复用：旅级单位与 `manualOverride` 手操锁（`armyMovement.ts`、`arrowExecution.ts`）、陆地 A*（`pathfinding.ts` 的 `findLandPath`）、`marchBrigades` / `assignBrigadePath`、快照里的 `etaTicks`、`selectedBrigadeIdsSig`（`simStore.ts`）、`AssignBrigadeArmy` 命令、`computeAdvantageScore` / `computeUnitCombatBreakdown`（`combatMath.ts`）、多方向夹击拓宽（+2/+1）、`BattleReportDrawer.tsx`、`CombatBubbleLayer.ts`、`WipeoutBanner.tsx`、`FrontlineArrowLayer.ts`、`OrderModeCapsule.tsx`、`main.tsx` 的 `onRightClickProvince` / `onOrderClickProvince`、`MapStage.ts` 指针处理。
- 现状痛点：入口藏在“模式 + 右键”；点军牌选整叠；没有路线 / 天数 / 胜负预览；战果要开抽屉才懂。

## 1. 点选下令（P0）
1. **左键点军牌** = 选中该省己方叠（现有行为保留）；选中后**高亮相邻省**：绿 = 可进（己控/友方可通行），红 = 可攻（交战敌省），灰/无 = 不可（未交战他国、海洋等）。高亮为渲染层覆盖，不改 sim。
2. **选中状态下左键点目标省** = 下令（等价于现有右键行军/进攻）。**右键下令完全保留**。点空白海洋/非法省 = 取消选择；拖拽仍平移地图（区分点击与拖拽，移动阈值约 4px）。
3. 点相邻省直接下令；点**远处省**先显示**虚线路线 + 预计天数**（“约 N 天”，由路径各段耗时按 6h tick 汇总，与 sim 的 A* 和地形倍率一致——在主线程调用同一份纯 TS 寻路，或加 Worker 查询；结果必须与实际行军一致），**再点同一省确认**；也可悬停即显示预览。
4. **Shift+左键** 追加途经点（多段路线依次拼接，显示每段与总天数）；松开 Shift 后点终点或再点最后途经点确认。若现有命令不支持多段，新增一个 GameCommand（如 `MarchBrigadesVia`）在 sim 里拼接路径，需确定性。
5. 下令后的旅沿用 `manualOverride`（自动打手操锁），军牌上显示小金色锁点“亲率中”和行军进度环 + 剩余天数。
6. **归队**：选中亲率旅时，显示“归队”按钮（军牌旁或底部选中条），清除手操锁、回到所属集团军战线托管（可复用 F6 解锁逻辑）。
7. **亲率旅仍积累准备/堑壕**：确认 `updateBrigadeReadinessTick` 对停留在战线省份的亲率旅照常累积；行军途中堑壕清零维持现状。补测试证明“亲率停留 ≥N 天后筹备/堑壕 > 0，归队后不丢失”。

## 2. 选择、拆分 / 合并、编组（P0）
- 同省叠内可按旅挑选（叠展开列表里勾选单旅），双击军牌 = 选同省同类型旅。保留 Shift+拖拽框选。
- **拆分**：快捷键 `S` 或按钮，把选中叠按旅数对半拆成两组（两组都可独立下令）；**合并**：把一叠拖到同省另一叠上，或按钮“合并”，并入同一集团军（复用 `AssignBrigadeArmy`）。
- **编组热键**：`Ctrl+1…9` 保存当前选择，`1…9` 调出选择，双击数字键 = 镜头跳到该组。注意与现有快捷键（F1–F6、M1–M4、空格、1–4 速度等）冲突时，速度键改用其它方案或编组只用 Ctrl 存 / 数字取并在 F1 帮助/提示里写明；不得破坏现有热键测试。
- 选择状态只在主线程 UI，不进 sim 快照（不影响确定性）。

## 3. 进攻预估悬停（P0）
- 选中部队并悬停一个**可攻**敌省时，显示小卡片：**分档评估**（大优 / 优势 / 均势 / 劣势 / 大劣），以及 2–3 条主要因素（如“河流防守 −20%”“装甲突击 +25%”“补给不足”“夹击 +宽度”），预计路程天数。**不显示假精确的胜率或伤亡数字**。
- 分档来自 `computeAdvantageScore` 等现有纯函数（只读调用，不改公式）；把分值阈值写成常量（`ODDS_BANDS`），补单测：同一输入映射到稳定档位。

## 4. 战报卡与实时战斗条（P0）
- **战斗结束** 时在地图右侧/战斗印章附近弹出一张**3 行战报卡**：第 1 行胜负与地点（“我军攻克 / 未能攻克 某省”），第 2 行双方损失（兵力/组织度），第 3 行**主因**（取乘数绝对值最大的三项，绿 = 有利、红 = 不利）。卡片几秒后自动收起，可点开到现有 `BattleReportDrawer` 查明细。歼灭时 `WipeoutBanner` 之后也给一张战报卡（写明“钳形 + 断补给 + 无路可退”等）。
- 需要的话在 sim 战斗结束时把**只读的**结果摘要写入快照/事件队列（不改结算），保持确定性。
- **进行中战斗**：交战省上显示实时双色战斗条（我方组织度 vs 对方组织度，随 tick 更新），与现有交战印章合并排版，不遮挡省名与军牌。

## 5. 钳形 / 侧翼加宽可视化（P1，本批做）
- 战斗快照补只读字段 `attackDirections`（来自不同相邻省的进攻方数）。当 ≥2 向时，战斗印章显示“N 向夹击 · 宽度 +X”（X 与 `combatMath` 实际拓宽一致），并在地图上从各进攻来源省画一对/多支弧形**钳形箭头**指向目标省（原创样式，墨色 + 朱砂，非 HOI4 样式）。

## 6. 第九批遗留（顺手、范围仅此两项）
1. M4 外交透镜里“同阵营”（如英国）的蓝色太淡，在地形阴影下看不清：提高饱和度/不透明度，保证与本国绿、通行青可区分（色盲安全不退化）。
2. `?date=` 跳日期时，跳过日期之前的历史危机电报会以跳到的日期堆积在电报栏：跳日期时把这些事件标为已处理/按原日期入档，不在 ticker 顶部堆积，也不弹 DISPATCH。补一项测试。

## 7. urlHarness（截图用，可扩展）
建议新增（命名可调整，写进 PROGRESS）：`selectBrigades=`/沿用 `selectArmy=`、`previewMoveTo=<provId>`、`waypoints=a,b`、`hoverAttack=<provId>`、`demoBattleReport=1`（在 mockWar 场景跑到首场战斗结束并显示战报卡）、`demoPincer=1`（构造两向夹击）。截图时钟必须是真实走到的日期（不得 tick 0 套效果停在 1936-01-01）。

## 8. 测试（vitest，新增，原有全部保持通过）
- 寻路预览天数 == 实际行军到达 tick 数（同一路径）。
- Shift 途经点路径拼接正确且确定性。
- 进攻预估分档映射稳定；预估函数不改变 sim 状态。
- 拆分/合并后旅数守恒、集团军归属正确；编组存取。
- 亲率旅停留累积筹备/堑壕，归队后清手操锁且加成不丢。
- 战报卡摘要“三主因”取值正确；`attackDirections` 与实际拓宽一致。
- 确定性回归：现有同种子逐位一致测试继续通过。
- 跳日期不堆积旧危机电报。

## 9. 截图（SwiftShader 1440×900，`tools/shot.mjs`，**全部 `ca_` 前缀，不覆盖已有截图**）
1. `ca_select_route_preview.png`：选中一叠，邻省绿/红高亮，远处目标的虚线路线 + “约 N 天”，含一个 Shift 途经点。
2. `ca_attack_odds_hover.png`：悬停可攻敌省，分档评估卡（如“优势”+ 三条因素）。
3. `ca_battle_report_card.png`：战斗结束的 3 行战报卡。
4. `ca_pincer_visual.png`：两向夹击的钳形箭头 + “2 向夹击 · 宽度 +X”印章 + 实时战斗条。
5. （可选）`ca_split_groups.png`：拆分后两组与编组号；`ca_diplomacy_lens_fix.png`：英国蓝色修正后的 M4。
截图前清空/关闭所有排队电报与弹窗（截图里不得有任何模态遮挡地图），时钟可读，中文标签不重叠。每张自己用图像查看确认。

## 10. 文档
- 新建 `docs/PROGRESS_COMBAT_A.md`（做了什么、热键表、urlHarness 新参数、截图说明、已知问题），README 增加操作说明一节。若新增中文字符，重跑 `tools/build_fonts.py`。

## 11. 不做（留给作战批 B 或以后）
战线简化（一条战线/一根箭头/推进-坚守按钮）、真正“被包围”压力与倒计时、合围预警、突围、撤退姿态、任何战斗数值改动、海空军。不要运行 deploy.sh。

## Git 提交规则（用户要求，必须遵守）
Neon makes small commits and pushes to main after each test-passing sub-step. Run git status first and add only relevant files. Never commit ref/, logs-local/, .cache/, node_modules/, dist/, or HOI4/AoH3 official images. No force push to main. Don't touch gh-pages; deploy.sh does that.

- 直接在 `main` 上工作（remote `origin` = https://github.com/wu352947-cmd/meridian-1936 ，`gh` 已登录）。
- 每完成一个**测试通过**的子步骤（例如：邻省高亮与左键下令 → 路线/天数预览与途经点 → 拆分/合并/编组 → 进攻预估 → 战报卡与战斗条 → 钳形可视化 → 第九批遗留 → urlHarness 与截图 → 文档），就小提交并推送：
  1. 先 `npm test`（改了前端或类型再 `npm run build`，即 `tsc --noEmit && vite build`），通过才提交；
  2. `git status` 检查，只 `git add` 本子步骤相关文件（不要 `git add -A`；旧的未跟踪 `docs/BATCH1_ROUND3_FIX.md`、`BATCH1_ROUND4_BORDERS.md`、`BATCH2/3/4_BRIEF.md` 永不提交）；
  3. **绝不提交** `ref/`、`logs-local/`、`.cache/`、`node_modules/`、`dist/`，也绝不提交任何钢铁雄心 4 / 文明时代系列官方或玩家截图；
  4. 提交信息用 `feat(combat-a): <子步骤>` 风格；
  5. `git push origin main`。
- 不要 force push、amend、rebase 已推送历史。不要推送或改动 `gh-pages`，不要运行 `deploy.sh`。
