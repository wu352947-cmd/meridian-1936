# 沙盘批 S3 进度追踪 — 《子午线 1936：碎裂大陆》

## 状态：已完成（第 0 节战役档密集战斗印章网格聚合、师范本数据与约束、只读估算纯函数、按范本训师与改组命令、存档 v3→v4 迁移、原创 F6“参谋编制桌”与序列/训练页接入、39 文件 152 项全绿及 5 张 `s3_` 验收截图全部完成）

> 本批严格不改战斗数值与公式（旅仍是最小战斗原子），不做国产装备世代（S4）、营级/支援连拼装、AI 自定义范本、海空军与 1939 历史 OOB。不使用编制桌时，同种子 1 年（1,460 tick）状态哈希精确保持 S2 参考值 **`b10d03159ba3678d`**；使用编制桌固定命令序列跑 1 年双跑逐位一致。

## 0. 战役档密集战斗印章聚合小修（仅渲染，零 sim 改动）
- 模块：[battleSealDeclutter.ts](../src/render/battleSealDeclutter.ts)、[CombatBubbleLayer.ts](../src/render/CombatBubbleLayer.ts)、[MapStage.ts](../src/render/MapStage.ts)。
- 常量：`SCREEN_COUNT_THRESHOLD = 24`、`GRID_CELL_PX = 112`、`EXPAND_ZOOM_MIN = 1.80`（L2 战术档自动全部展开）、`HOVER_HOLD_PAD_PX = 48`（悬停防抖保持区）。
- 规则：同屏可见战斗印章 > 24 且未放大至 L2 时，非置顶战斗按 112px 屏幕网格合并为金铜双环 `⚔×N` 聚合印章；**玩家参战、选中战省或选中单位所在战斗始终单独显示**；鼠标悬停聚合印章立即就地展开，点击或放大至 L2 全部展开。

## 1. 师范本规则与常量表（`src/sim/data/divisionTemplateRules.ts`）

| 常量 | 数值 | 说明 |
| :--- | :--- | :--- |
| `MIN_SLOTS` / `MAX_SLOTS` | `1` / `4` | 每师允许 1–4 个旅槽；历史 S1 师（`templateId = null`）保持原有 `maxSlots = 2/1` 语义，范本师由范本槽数决定（上限 4） |
| `MIN_FRONTLINE` | `1` | 至少保留 1 个前线旅（`INF/MTN/MOT/ARM/GAR`） |
| `MAX_SUPPORT` | `2` | 支援旅（`role === 'support'`，如 `ART`）上限 2 个 |
| `MAX_ARM` | `2` | 装甲旅（`ARM`）上限 2 个 |
| `MAX_CUSTOM_PER_NATION` | `12` | 每国自定义范本上限 12 个；5 个内置标准范本不可覆盖或删除，可另存副本 |
| `EXTRA_TRAIN_DAYS_PER_SLOT` | `+5 日/槽` | 整师基础训练天数 = `max(旅 baseTrainDays) + (槽数 - 1) × 5` |
| `REORG_DISBAND_REFUND_PERMILLE` | `500‰` (50%) | 改组解散多余旅时，按当前兵力比例对应的人力与装备退回 50% |
| `REORG_ORG_CAP_PENALTY_PERMILLE` / `REORG_ORG_CAP_PERMILLE` | `−250‰` / `750‰` | 改组待补期间全师组织度上限降至 75%，待缺槽旅全部结训并入后自动恢复 100% |

- **5 类每国内置标准范本**：步兵师 `[INF, ART]`、装甲师 `[ARM, MOT]`、摩托化师 `[MOT, ART]`、山地师 `[MTN]`、骑兵师 `[INF]`（`kind = CAV_DIV`，沿用 S1 骑兵显示规则）。

## 2. 只读估算纯函数（`src/sim/systems/divisionTemplateMath.ts`）
UI 与 Vitest 共用，全整数/千分比定点数，零副作用、不发明新数值：
- **人力**：`Σ BRIGADE_TEMPLATES[t].manpower`。
- **装备**：按 `EquipmentType` 汇总 `Σ req.amount`（UI 对照当前国库库存）。
- **训练天数**：`max(旅 baseTrainDays) + (slots.length - 1) × 5`，接入国家 `training_time` 修正。
- **补给负荷**：直接复用现有 `supplyTypes.ts` 规则——现有补给堆叠机制不按旅模板区分消耗，统一为每旅 `SUPPLY_DEFINES.supplyPerBrigade = 15` 补给点（`Cap_p = max(1, floor(S_p / 15))`），故估算为 `slots.length × 15` 补给点（即 `slots.length` 旅容额），未引入任何新补给数值。
- **攻防分档**：对参照目标（1936 标准步兵师 `[INF, ART]`，平原、无渡河、无要塞、无堑壕、无筹备、满兵力 `1000‰`、满组织 `1000‰`、补给正常、晴朗昼间）直接调用作战 A 同款 `partitionCombatSlots` / `computeUnitCombatBreakdown` / `computeAdvantageScore` 与共享 `mapScoreToOddsBand`（`src/sim/systems/oddsBand.ts`），输出「进攻分档」与「防守分档」（参照师攻本师取反分数），单测已验证与 `evaluateAttackOdds` 同输入逐分一致；仅展示定性五档（大优/优势/均势/劣势/大劣），不显示假精确胜率。

## 3. 新增模拟命令（`GameCommand`，sim 侧严格校验）
- `SAVE_DIVISION_TEMPLATE { id?, nameZh, kind?, slots }`：校验旅槽约束、非空名称、禁止覆盖内置、自拟上限 ≤ 12。
- `DELETE_DIVISION_TEMPLATE { templateId }`：禁止删除内置范本或正被训练队列/改组中师引用的范本；删除已未引用的自拟范本时安全解绑关联师 `templateId = null`。
- `QUEUE_DIVISION_TRAINING { templateId, deployProvId?, armyId? }`：一次预扣全师人力（不足拒绝，莱茵兰非军事区禁部署），装备按现有训练逻辑逐旅分配；结训一次性生成整师与全部旅记录（`divisionId`/`templateId` 准确），满编上限遵守平时（`850‰`）/战时与总动员（`1000‰`）规则。
- `REORGANIZE_DIVISION { divisionId, templateId }`：确定性多集差额计算（优先保留高满编匹配旅）——多余旅解散并精确退回 50% 人力与 50% 装备，缺编旅入训练队列并结训并入该师当前省；改组期间全师组织度上限锁定 `750‰`（−25%）；交战/撤退中、被围中、已在改组中或补员人力不足一律拒绝；保留 `manualOverride` 亲率与归队语义。

## 4. 原创“参谋编制桌”UI 与序列/训练页接入
- **F6 陆军抽屉新增第四页「编制桌」**（展开至 `632px` 宽且下沿抬高避让底部集团军卡，非全屏模态，地图主体完全可见）：
  - 左栏「旅卡片」：6 类旅卡沿用 `ArmyTemplateIcon`，标明人力/主装备/前线或支援；支持拖拽入槽、点击加至空槽与键盘激活，超限时禁用并写明原因；兼作拖出移除区。
  - 中栏「编制草案纸」：原创暖米黄制图纸 + 细墨网格 + 右上朱砂印章（`标准制式`/`参谋草案`），竖排 `壹–肆` 旅槽支持拖拽入槽/槽间重排/拖出移除、点击 `↑/↓/×` 与键盘方向键/`Delete`；顶部可改名、选师类别与 `保存`/`另存副本`/`删除`。
  - 右栏「参谋估算（只读）」：人力、训练天数、补给负荷、木桶机速、装备库存对照、作战 A 同色攻防分档胶囊与实时约束核查。
  - 底栏「范本库与下达」：内置 + 自拟范本快速切换、部署省/集团军选择、`按此范本训练` 与带实时差额提示的 `改组选中师`。
- **序列页（OOB）**：每师显示范本名或「历史编制」、槽位比、一键「编制桌」带入按钮；改组中师高亮显示「改组中 · 待补 N 旅」「组织上限 −25% (75%)」及待补旅虚线标签。
- **训练页**：优先按整师展示范本名、旅槽缩略条、百分比进度与可点击高亮地图部署省的链接，保留并兼容旧单旅训练项与改组补旅项。

## 5. 存档迁移（`SAVE_SCHEMA_VERSION` 3 → 4）
- `SaveMigration.ts` 升级至 `v4`：加载 v1/v2/v3 旧档自动为各国注入 5 个内置范本、全部既有师设置 `templateId = null`、进行中的单旅训练队列完整保留；v4 往返读写完整保存自定义范本、师 `templateId` 与训练/改组队列。

## 6. 测试与验收截图（SwiftShader 1440×900，0 报错）
- **单元测试**：`npm test` **39 个文件 152/152 全绿**（新增 6 文件 14 项：`sandboxS3BattleDeclutter` 2、`sandboxS3Templates` 3、`sandboxS3Estimation` 2、`sandboxS3Training` 2、`sandboxS3Reorg` 2、`sandboxS3MigrationAndDet` 3）；`npm run build` 通过；已重跑 `python3 tools/build_fonts.py`（1,784 字符）。
- **验收截图（均已 `read_file` 逐张自检，时钟真实推进、无电报/模态遮挡、地图主体可见、中文零重叠）**：
  1. `shots/s3_editor_infantry.png`：`1936年02月01日` 德国编制桌打开「步兵师」标准范本，左旅卡、中编制草案纸（`壹` 主力步兵 + `贰` 重炮支援）、右只读估算（1.6万/50日/30点/攻防均势）清晰无遮挡。
  2. `shots/s3_editor_custom.png`：`1936年02月05日` 自拟「装甲战斗群」`[ARM, ARM, MOT, ART]`，展示 `旅槽已满 (4/4)` + `装甲旅已达上限 (2)` 约束提示、装甲战车库存告警（100/存98）与攻防分档升至「大优」。
  3. `shots/s3_train_division.png`：`1936年02月19日` 训练页展示在训整师「装甲战斗群（整师 · 3旅）」（`26% · 剩 52/70日`），地图上部署省「★柏林」高亮。
  4. `shots/s3_reorganize.png`：`1936年02月07日` 序列页展示原历史师「第2步兵师」正在改组为「装甲战斗群（1/3旅）」，明确标注「改组中 · 待补 2 旅」「组织上限 −25% (75%)」及待补装甲/摩步旅剩余天数，地图师牌组织条同步反映 75% 上限。
  5. `shots/s3_stress_battle_declutter.png`：`?stress=late_war&perf=1` `1939年09月01日` L1 战役层（`0.98×`），巴尔干/中欧密集非玩家战斗合并为金环 `⚔×2`/`⚔×3` 聚合印章，德国（玩家）参战印章全部保持独立显示。

## 7. 已知边界与非目标
- 补给负荷沿用现有统一按旅计算规则（15 补给点/旅），未对装甲/步兵区分油耗或补给权重（留待后续后勤深化）。
- 本批不做国产装备世代（S4）、营级/支援连拼装、AI 自定义范本、海空军与 1939 历史 OOB。
