# 作战批 B 简报：一条战线·一根箭头·一个按钮，真正的合围、预警与突围

> 本批**会改动少量 sim 规则**（被围状态、每日损耗、投降/歼灭倒计时、突围修正、战线姿态）。全部用整数/定点，确定性必须保持：同种子同输入逐位一致。原有 81 项测试全部继续通过，并新增测试。
> 机制思路参考同类游戏，名称、界面、配色、图标、美术全部原创；沿用参谋桌 / 纸面蓝图风格与现有字体配色。无纳粹符号，旗帜规则不变。

## 0. 先修作战批 A 两个小问题（先做，单独小提交）
1. **钳形箭头更醒目**：全图缩放（约 0.6–1.0×）下钳形弧形箭头太细。按屏幕像素设最小线宽（建议 ≥5px 主线 + 深色描边 + 更大的箭头头部），随缩放保持可读，近景不过粗。
2. **进攻预估卡不遮部队标记**：`AttackOddsHoverCard` 改为偏移定位——优先放在目标省军牌/光标的右上或左下空位，与军牌、战斗印章的屏幕包围盒做避让（可复用 `FrontlineLabelHelper` 的包围盒逻辑），并保持在视口内。
3. 补拍：`ca_pincer_visual_v2.png`、`ca_attack_odds_hover_v2.png`（不覆盖原图）。

## 1. 现状（main HEAD 见 git log；作战批 A 已完成）
- 已有：亲率直令与 `manualOverride` 金锁、“归队”、路线/天数预览、进攻分档预估、3 行战报卡、实时战斗条、钳形可视化、`attackerOriginProvIds`。
- 战线/箭头：`armyOrderSystem.ts`（`buildFrontlineOrder`、`computeFrontlineAssignments`、`buildOffensiveArrowOrder`）、`arrowExecution.ts`（`executeOffensiveArrowsTick`、`updateBrigadeReadinessTick`）、`frontlineGeometry.ts`、`FrontlineArrowLayer.ts`、`FrontlineLabelHelper.ts`（斜标签）、`OrderModeCapsule.tsx`、`ArmyCardsBar.tsx`。
- 合围：`retreatPocket.ts`（`scanEncircledPockets` 每日扫描与首都/港口断开的己控连通块；`computeEncirclementWipeout`；败退无路即歼灭，缴获 15%）、`PocketLayer.ts`（目前只画虚线环）、`WipeoutBanner.tsx`、`supplyPenalties.ts`。
- 现状痛点：一个集团军可出现多条分段子战线、多色叠线、多个斜标签，与军牌叠在一起难读；口袋只画圈没有压力。

## 2. 战线简化：一条战线、一根箭头、一个按钮
- **每个集团军最多一条战线**：沿该集团军负责的敌我接触边界生成一条连续粗墨带（沿用已有粗墨带 + 锯齿风格），去掉分段子战线、多色叠线和沿线斜标签。不同集团军之间用集团军主色细描边区分即可，不再额外叠色。
- **最多一根箭头**：从战线拖到目标省；再次拖动即替换。箭头只在中段放一个小标签（集团军简称 + 姿态），标签做包围盒避让，不压军牌。
- **一个按钮：推进 / 坚守**（在集团军卡 `ArmyCardsBar` 上切换，状态存 sim，新 GameCommand 如 `SET_ARMY_POSTURE`）。推进 = 现有箭头执行逻辑（非亲率旅按箭头攻击相邻敌省）；坚守 = 不主动进攻，只守线并累积堑壕/筹备。**撤退以后再说，本批不做**。
- **与亲率衔接**：亲率旅（`manualOverride`）不被战线/箭头覆盖；“归队”后回到该集团军战线由托管重新分配。集团军卡显示“托管 N / 亲率 M”。
- 旧存档/旧状态中多段战线迁移为一条（读档时合并），存档版本号递增并补迁移测试。
- 验收：1440×900 截图中，一个集团军只有一条粗带 + 一根箭头 + 一行字，没有叠线和斜标签。

## 3. 真正的被包围状态
- 常量集中放 `src/sim/systems/encirclementDefines.ts`（草案，方便调参）：
  - `ENCIRCLED_ORG_LOSS_PERMILLE_PER_DAY = 30`（每天 −3% 最大组织度，不能自然恢复）
  - `ENCIRCLED_SURRENDER_DAYS = 6`（被围满 6 天：投降/歼灭）
  - `BREAKOUT_ATTACK_BONUS_PERMILLE`（突围攻击加成，草案 +250‰）、`BREAKOUT_FAIL_EXTRA_LOSS_PERMILLE`（突围失败额外损失，草案 +150‰）
  - `ENCIRCLE_WARNING_MAX_GAP = 1`（预警：再占 ≤1 个省即可合围）
- 每日（与现有每日扫描同节拍）用 `scanEncircledPockets` 结果给口袋内旅设置 `encircledDays`（整数）与 `encircled=true`；脱离口袋立即清零。被围旅每天扣组织度并禁止恢复；满 `ENCIRCLED_SURRENDER_DAYS` 天或组织度归零且无路可退 → 投降/覆灭，沿用 `computeEncirclementWipeout`（攻方缴获 15%），并生成歼灭战报卡（3 行：谁被歼灭 / 损失与缴获 / 主因：合围 N 天、断补给、无路可退、钳形方向数）。
- 快照新增只读字段：每个旅 `encircledDays`、每个口袋的旅数与剩余天数，供 UI 使用。

## 4. 即将被包围预警
- 每日计算：对每个己方旅所在的己控连通块，检查敌方再占 ≤ `ENCIRCLE_WARNING_MAX_GAP` 个省即会与首都/港口断开（简化版：对“连通块到首都”的通道找关键省/割点）。
- 对玩家：高亮缺口省（琥珀色脉冲描边）并在电报栏/地图提示“再失 X 省，N 旅将被合围”；对进攻方同理：“再占 X 省即合围 N 旅”。预警计算必须确定性，且性能可控（每日一次，非每 tick；给出最坏情况耗时测试）。
- AI：被预警的 AI 集团军优先撤出或加固缺口（简单规则即可，不扩大范围）。

## 5. 突围指令
- 被围旅（或其所在叠）可下达“突围”：选择一个相邻敌控省进攻，攻击获 `BREAKOUT_ATTACK_BONUS_PERMILLE` 加成；胜则占领并与外部重新连通（下一次扫描脱离口袋）；败则额外损失。UI：被围叠选中时显示“突围”按钮，点后高亮可突围方向（复用 A 的邻省高亮），悬停显示分档预估（复用 A 的预估卡，标注“突围 +25%”）。
- 新 GameCommand（如 `ORDER_BREAKOUT`），在 sim 内校验旅确实被围。

## 6. 包围圈可视化
- `PocketLayer` 升级：口袋区域用斜纹墨线填充 + 朱砂粗虚线外环；中心放一个徽章：“被围 · N 旅 · 剩余 D 天”（倒计时），每日更新；被围军牌加小型“围”角标与组织度下降红条。
- 进攻方视角同一口袋显示“合围中 · N 旅 · D 天”。

## 7. urlHarness（截图用）
- 让 `mockWar` 预设可与 `date=` 组合，截图尽量用真实历史日期（1939-09，德国对波兰，或 `scenario=1939`）；时钟必须真实走到该日期（禁止 tick 0 套效果停在 1936-01-01）。
- 建议新增：`mockWar=GER_POL_POCKET` 配合 `encircleDays=<n>` 推进到被围第 n 天；`demoEncircleWarning=1`；`demoBreakout=1`；`demoEncircleWipeout=1`；`armyPosture=advance|hold`。命名可调，写进 PROGRESS。

## 8. 测试（vitest，新增）
- 被围旅每日 −3%（按常量），不恢复；满 6 天投降/歼灭，缴获 15%；脱离口袋计数清零。
- 预警：构造“差 1 省合围”的图，预警命中缺口省；非缺口不误报；性能上限。
- 突围：加成生效、胜则脱困、败则额外损失；未被围的旅不能下突围令。
- 战线简化：一个集团军只产生一条战线、最多一根箭头；推进/坚守行为差异（坚守不发起进攻）；亲率旅不被覆盖、归队后被重新分配。
- 存档迁移：旧多段战线读档合并为一条。
- 确定性：同种子同输入跑满 1 年逐位一致（含被围与突围路径）。

## 9. 截图（SwiftShader 1440×900，`tools/shot.mjs`，**全部 `cb_` 前缀，不覆盖已有截图**；外加第 0 节两张 `ca_*_v2`）
1. `cb_simplified_front.png`：1939-09 德军对波兰，一条战线 + 一根箭头 + 集团军卡上推进/坚守按钮，无叠线和斜标签。
2. `cb_encircle_warning.png`：缺口省琥珀脉冲高亮 +“再占 1 省即合围 N 旅”提示。
3. `cb_encircled_countdown.png`：口袋斜纹 + 朱砂外环 +“被围 · N 旅 · 剩余 D 天”徽章、军牌“围”角标与组织度红条。
4. `cb_breakout.png`：被围叠选中，“突围”按钮与可突围方向高亮 + 预估卡（含突围加成）。
5. `cb_wipeout_report.png`：合围歼灭后的 3 行歼灭战报卡（+ `WipeoutBanner`）。
截图前关闭所有排队电报与模态，地图不得被遮挡，时钟日期可读，中文标签不重叠；每张自己查看确认。

## 10. 文档
- 新建 `docs/PROGRESS_COMBAT_B.md`（规则与常量表、热键/按钮、urlHarness 新参数、截图说明、已知问题），README 更新作战说明；若新增中文字符，重跑 `tools/build_fonts.py`。

## 11. 不做
撤退姿态、关键时刻决策弹窗、战争压力条、连锁溃退、海空军、其他战斗数值改动。不要运行 deploy.sh。

## Git 提交规则（用户要求，必须遵守）
Neon makes small commits and pushes to main after each test-passing sub-step. Run git status first and add only relevant files. Never commit ref/, logs-local/, .cache/, node_modules/, dist/, or HOI4/AoH3 official images. No force push to main. Don't touch gh-pages; deploy.sh does that.

- 直接在 `main` 上工作（remote `origin` = https://github.com/wu352947-cmd/meridian-1936 ，`gh` 已登录）。
- 每完成一个**测试通过**的子步骤（例如：A 两项修正 → 战线单条化 → 推进/坚守姿态 → 被围状态与倒计时 → 预警 → 突围 → 口袋可视化 → urlHarness 与截图 → 文档），就小提交并推送：
  1. 先 `npm test`（改了前端或类型再 `npm run build`，即 `tsc --noEmit && vite build`），通过才提交；
  2. `git status` 检查，只 `git add` 本子步骤相关文件（不要 `git add -A`；旧的未跟踪 `docs/BATCH1_ROUND3_FIX.md`、`BATCH1_ROUND4_BORDERS.md`、`BATCH2/3/4_BRIEF.md` 永不提交）；
  3. **绝不提交** `ref/`、`logs-local/`、`.cache/`、`node_modules/`、`dist/`，也绝不提交任何钢铁雄心 4 / 文明时代系列官方或玩家截图；
  4. 提交信息用 `feat(combat-b): <子步骤>`（A 修正用 `fix(combat-a): ...`）；
  5. `git push origin main`。
- 不要 force push、amend、rebase 已推送历史。不要推送或改动 `gh-pages`，不要运行 `deploy.sh`。
