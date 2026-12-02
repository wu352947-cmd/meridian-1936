# 作战批 B 进度追踪 — 《子午线 1936：碎裂大陆》

## 状态：已完成（作战批 A 两项修正、战线单条化与推进/坚守单按钮、存档迁移、真实被包围压力与 6 天歼灭、即将合围预警与 AI 响应、突围指令、口袋斜纹与倒计时可视化全部验收通过）

> 全部新增模拟规则采用整数/千分比定点数与严格排序确定性实现；原有 81 项与新增 16 项共 **97 项测试全绿**（含同种子 1 年 `1,460` ticks 含被围+突围逐位一致确定性测试）；无撤退姿态及简报“不做”项。

## 已完成清单
- [x] **0. 作战批 A 两项小修正（独立提交 `4be730d`）**：
  - **钳形箭头全图加粗**：`CombatBubbleLayer.drawPincerArrows` 改按屏幕像素设最小线宽（全图 0.6–1.0× 主线 ≥6.2px + 深墨描边 ≥10.6px + 放大矛头），近景上限平滑钳制不过粗；补拍 `shots/ca_pincer_visual_v2.png`（0.92× 洲际缩放清晰醒目）。
  - **进攻预估卡避让部队军牌**：`FrontlineLabelHelper.findAvoidedHoverCardPos` + `MapStage` 屏幕包围盒信号（`mapOverlayBoxesSig`）驱动 `AttackOddsHoverCard` 优先停靠右上/左下空位，避开所有部队军牌、战斗印章与左下选叠栏并保持在视口内；补拍 `shots/ca_attack_odds_hover_v2.png`。
- [x] **1. 战线简化：一条战线、一根箭头、一个按钮 + 旧存档迁移**：
  - 每个集团军最多 **1 条连续深墨粗带战线**（`extractSingleFrontlineChain` + `FrontlineArrowLayer` 弧段去重），仅用集团军主色细描边区分不同集团军，彻底去掉分段子战线、多色叠线与沿线弯曲斜标签。
  - 每个集团军最多 **1 根进攻箭头**（再次拖动即替换），中段水平小铭牌 `集团军简称 · 推进/坚守` 经包围盒避让绝不压军牌。
  - 新增 `SET_ARMY_POSTURE` 命令（`'advance' | 'hold'`，**不做撤退**）：推进沿箭头自动进攻，坚守不主动进攻仅守线累积堑壕与筹备；`ArmyCardsBar` 提供单切换按钮并实时显示 **`托管 N / 亲率 M`**；点击“归队”立即解锁 `manualOverride` 并重新分配回集团军战线。
  - 存档版本递增（`SAVE_SCHEMA_VERSION = 2`、`SNAPSHOT_VERSION = 3`），`SaveMigration.migrateArmySaveState` 将旧版多段 `frontlines[]` / 多根 `arrows[]` 合并迁移为单条战线与单根箭头。
- [x] **2. 真正的被包围状态（`src/sim/systems/encirclementDefines.ts`）**：
  - 每日与口袋扫描同节拍执行 `stepDailyEncirclement`：口袋内旅 `encircled=true`、`encircledDays += 1`、每日扣组织度并禁止自然恢复；脱离口袋立即清零。
  - 满 6 天或组织度归零且无路可退 → 投降/覆灭，沿用 `computeEncirclementWipeout`（100% 剩余人力损失、攻方缴获 15% 全模板装备），弹出 3 行歼灭战报卡（谁被歼灭 / 损失与缴获 / 主因：合围 N 天、断补给、无路可退、合围方向数）与顶部 `WipeoutBanner`。
  - 快照新增只读字段：旅 `encircled` / `encircledDays`，口袋 `surroundingTag` / `brigadeCount` / `maxEncircledDays` / `remainingDays`。
- [x] **3. 即将被包围预警与 AI 响应（`encirclementWarning.ts`）**：
  - 每日一次 O(V+E) 确定性 Tarjan 割点扫描（含海港连通豁免与子集去重），定位敌方再占 ≤1 省即断连首都的咽喉省。
  - 缺口省以琥珀色脉冲描边高亮并在地图/电报提示防守方“再失 1 省（X），N 旅将被合围”或进攻方“再占 1 省（X）即合围 N 旅”；非玩家 AI 集团军自动调动受威胁突出部旅加固缺口或撤出。
- [x] **4. 突围指令（`ORDER_BREAKOUT`）**：
  - sim 内严格校验旅处于 `encircled=true` 方可执行；突围进攻获 `+25%` 攻击加成，胜则占领敌省并于重连后立即脱困清零，败则蒙受 `+15%` 额外兵力/组织度损失。
  - 选中被围叠时 `StackSelectionBar` 显示“突围”按钮，点击高亮可突围相邻敌省，悬停分档预估卡标注 `突围 +25%`。
- [x] **5. 包围圈可视化升级（`PocketLayer.ts`、`counterArt.ts`、`UnitCounterLayer.ts`）**：
  - 口袋内部填充斜纹墨线 + 淡朱砂压迫底色、外围加粗朱砂虚线环；中心避让徽章按攻防视角分别显示“被围 · N 旅 · 剩余 D 天”与“合围中 · N 旅 · D 天”；被围军牌左上角加红底金边“围”角标、组织度条转为警示红条。

## 核心规则与常量表（`src/sim/systems/encirclementDefines.ts`）
| 常量 | 数值 | 含义 |
| --- | --- | --- |
| `ENCIRCLED_ORG_LOSS_PERMILLE_PER_DAY` | `30`（−3%/天） | 被围旅每日组织度衰减，且禁止自然恢复 |
| `ENCIRCLED_SURRENDER_DAYS` | `6`（天） | 连续被围满 6 天（或组织度归零无路可退）投降/歼灭 |
| `BREAKOUT_ATTACK_BONUS_PERMILLE` | `250`（+25%） | 被围旅执行 `ORDER_BREAKOUT` 时的攻击乘数加成 |
| `BREAKOUT_FAIL_EXTRA_LOSS_PERMILLE` | `150`（+15%） | 突围失利时进攻旅蒙受的额外兵力与组织度损失 |
| `ENCIRCLE_WARNING_MAX_GAP` | `1`（省） | 即将被包围预警触发的最大缺口省数（割点咽喉） |

## 按钮与操作说明
| 控件 / 操作 | 说明 |
| --- | --- |
| 集团军卡「推进 / 坚守」按钮 | 切换该集团军 `SET_ARMY_POSTURE`（推进沿箭头攻击 / 坚守只守线攒堑壕与筹备） |
| 集团军卡「托管 N / 亲率 M」 | 实时统计该集团军由战线托管与玩家亲率直令的旅数；点「归队」即刻回归托管 |
| 被围叠选栏「突围」按钮 | 仅选中被围旅时出现；点后红亮相邻可突围敌省，悬停显 `突围 +25%` 预估，左键确认突围 |

## urlHarness 新增参数（支持 `date=` 与 `mockWar=` 真实组合推进）
- `date=1939-09-01&mockWar=GER_POL_HOLD|GER_POL_POCKET`：时钟先真实推演至 1939-09 再部署德波态势，归档历史危机电报并关闭排队模态
- `armyPosture=advance|hold`（支持逗号分隔多军，如 `advance,hold`）：设定玩家集团军推进/坚守姿态
- `encircleDays=<n>`：配合 `GER_POL_POCKET` 真实推进 `n` 天至被围第 `n` 天
- `demoEncircleWarning=1`：真实推进 1 天构造仅差 1 省（罗兹 403）合围波兰大波兰 4 旅的琥珀预警局面
- `demoBreakout=1`：波兰视角真实推进至被围第 3 天，自动选中被围叠、激活突围方向高亮并悬停罗兹预估卡
- `demoEncircleWipeout=1`：真实推进至满 6 天合围投降歼灭，展示 3 行歼灭战报卡与顶部 `WipeoutBanner`

## 验收与截图（1440×900 SwiftShader，0 报错）
- `npm test`：**21 个测试文件 97/97 全绿**；`npm run build` 通过；重编字体子集（1,757 字形）。
- 已拍摄并逐张目视复核 2 张 A 修正图 + 5 张 `cb_` 图（全真实推进日期，零遮挡无重叠）：
  - `shots/ca_pincer_visual_v2.png`（0.92× 全图缩放下加粗墨色朱砂钳形箭头与双色战斗条）
  - `shots/ca_attack_odds_hover_v2.png`（偏移避让定位的进攻预估卡，零遮挡军牌与选叠栏）
  - `shots/cb_simplified_front.png`（1939-09-02：德波双军各自单条粗墨战线 + 单箭头 + 中段水平铭牌 + 推进/坚守单按钮）
  - `shots/cb_encircle_warning.png`（1939-09-02：罗兹缺口省琥珀脉冲高亮 + `再占 1 省（罗兹）即合围 4 旅` + 托管/亲率计数）
  - `shots/cb_encircled_countdown.png`（1939-09-04：大波兰口袋斜纹墨线 + 朱砂粗虚线环 + `被围 · 4 旅 · 剩余 3 天` + 军牌“围”角标与红条）
  - `shots/cb_breakout.png`（1939-09-04：被围叠选中、“选突围方向…”按钮、四邻敌省红高亮 + 悬停罗兹 `突围 +25%` 预估卡）
  - `shots/cb_wipeout_report.png`（1939-09-07：满 6 天合围歼灭 3 行战报卡 + 顶部 `合围歼灭 ×4 旅 · 缴获装备 64 件` 印章）

## 已知问题与后续批次预留
- 本批按简报明确未实现撤退姿态、关键时刻决策弹窗、战争压力条、连锁溃退与海空军，留待后续批次规划。
- 在极端高密度省份交界处（如连续多场战斗重叠时），中段箭头铭牌可能向外推至避让空位以保证绝不遮挡部队军牌。
