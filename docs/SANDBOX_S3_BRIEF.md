# 沙盘批 S3 简报：参谋编制桌（师范本编辑 + 按范本训师 + 改组）

> S1（历史 OOB + 司令部树）与 S2（三档 LOD + 性能，33 文件 138 项测试，HEAD 48a631d）已完成。本批做**原创**的“参谋编制桌”：从标准范本出发调旅槽，看只读的补给/人力/装备/进攻分档预估，按范本训师，现有师可改组。
> **不改战斗数值与公式**（仍以旅为战斗原子），不做国产装备世代（S4）、海空军、营级拼装。作战 A/B、S1、S2 行为保持；确定性整数/定点；**不使用编制桌时**，同种子 1 年哈希必须与 S2 参考哈希一致（写成测试）。
> 原创 IP：外观是“展开的编制草案纸”（参谋桌/纸面蓝图、墨线、朱砂审批章），**不得**仿 HOI4 师设计器的网格布局、配色、图标或交互；无纳粹符号/SS 符文；旗帜规则不变。

## 0. 先做一个小修（单独小提交，低风险才做）
- S2 压力场景战役档（L1）战斗印章偏密：同屏印章超过阈值（常量，如 24）时，按屏幕网格合并为“⚔×N”聚合印章，悬停/放大后展开；玩家参与或选中单位所在的战斗始终单独显示。只改渲染，不改 sim。补拍 `s3_stress_battle_declutter.png`。若有风险就跳过并在 PROGRESS 记录。

## 1. 现状（先读代码）
- `src/sim/data/divisionKinds.ts`：`DivisionKind`（INF_DIV/PZ_DIV/MOT_DIV/CAV_DIV/MTN_DIV/CAV_BDE）、默认槽、`maxSlots: 2`、平时满编上限。
- `src/sim/data/brigadeTemplates.ts`：6 类旅模板（`role` 前线/支援、`manpower`、`equipment`、`baseTrainDays`、攻防等）。
- 训练：`trainingSystem.ts`、`QUEUE_TRAINING`/`CANCEL_TRAINING`、`ArmyTrainingTab.tsx`；S1 规则：训练完成的旅并入指定师空槽或成立“新编第 N 师”。
- 进攻分档：`src/ui/attackOddsHelper.ts`（`evaluateAttackOdds`、`mapScoreToOddsBand`）与 `combatMath.ts`（`computeUnitCombatBreakdown`、`computeAdvantageScore`、`partitionCombatSlots`）。
- 存档：`SaveMigration.ts` `SAVE_SCHEMA_VERSION = 3`。F6 陆军抽屉：序列 / 集团军 / 训练 三页。

## 2. 数据与规则（sim）
- `DivisionTemplate { id, owner, nameZh, kind, slots: BrigadeType[], builtin: boolean, createdTick }`，每国保存在 sim 状态。内置范本（不可删，可另存副本）：步兵师 [INF, ART]、装甲师 [ARM, MOT]、摩托化师 [MOT, ART]、山地师 [MTN]、骑兵师 [INF（显示骑兵）]。
- 约束（常量集中 `src/sim/data/divisionTemplateRules.ts`，可调）：每师 **1–4 个旅槽**；支援类（`role` 为 support，如 ART）≤ 2；前线类 ≥ 1；`ARM` ≤ 2；每国自定义范本 ≤ 12。超限的操作在 UI 上禁用并说明原因，sim 侧校验拒绝。
- `DivisionState` 加 `templateId: number | null`（S1 历史师为 null，显示“历史编制”）。`maxSlots` 改为由范本决定（上限 4）；现有 `maxSlots: 2` 的语义保持对历史师有效。
- **只读估算**（纯函数 `src/sim/systems/divisionTemplateMath.ts`，UI 与测试共用，确定性）：
  - 人力 = Σ 旅模板 `manpower`；装备 = 按 `EquipmentType` 汇总 Σ `equipment`；训练天数 = max(旅 `baseTrainDays`) + 每多一个槽 +N 天（常量）。
  - 补给负荷 = Σ 旅的现有每日补给需求（从 `supplySystem` 现有按旅/模板的消耗规则取；若现有规则不按模板区分，则用现有统一值 × 旅数，并在 PROGRESS 说明，不要发明新的补给数值）。
  - 进攻分档：对“参照目标”（同国 1936 年标准步兵师 [INF, ART]，平原、无堑壕、满组织、满兵力、无补给惩罚）用现有 `computeUnitCombatBreakdown`/`computeAdvantageScore` + `mapScoreToOddsBand` 计算，显示大优/优/均势/劣/大劣，同时给“防守分档”（参照师进攻本师）。只显示分档，不显示假精确胜率。
- 命令（`GameCommand`，sim 校验）：
  - `SAVE_DIVISION_TEMPLATE` / `DELETE_DIVISION_TEMPLATE`（内置不可删；正在被训练/改组引用的不可删）。
  - `QUEUE_DIVISION_TRAINING { templateId, deployProvId, armyId|null }`：一次扣全师人力（不足不能下单），装备按现有训练逻辑逐旅分配；完成时一次性生成该师和全部旅记录（`divisionId`、`templateId` 正确），满编上限按平时/战时规则。
  - `REORGANIZE_DIVISION { divisionId, templateId }`：差额计算——多出的旅解散（人力与装备按常量比例退回，如 50%），缺少的旅进入训练队列并在完成后并入该师；改组期间全师组织度上限降低（常量，如 −25%）持续到补齐；交战中/被围中不可改组。亲率（`manualOverride`）与归队语义不变。
- AI：继续用内置范本训练（简单规则即可），不设计自定义范本。

## 3. 参谋编制桌 UI（原创）
- F6 陆军抽屉新增第四页“编制桌”（抽屉加宽到约 640px 以内，地图主体仍可见；**不是全屏模态**）。版式：
  - 左栏“旅卡片”：6 类旅卡（原创图标沿用 `ArmyTemplateIcon`），卡上写人力/主要装备/前线或支援。
  - 中间“编制草案纸”：竖排槽位（1–4），可拖拽卡片入槽、槽间拖动排序、拖出移除；**同时支持点击**（点卡片=加到第一个空槽；点槽位 × =移除），键盘可达。顶部是范本名称（可改名）、类别、`另存为`/`保存`/`删除`。
  - 右栏“参谋估算”（只读）：人力、装备分项、训练天数、补给负荷、进攻/防守分档（复用作战 A 的分档颜色与文字），以及约束提示（如“支援槽已满”）。
  - 下方“范本库”：内置 + 自定义范本列表，`按此范本训练`（选部署省与集团军）、`改组选中师`。
- 序列页（S1）上每个师显示范本名或“历史编制”，可从这里一键打开编制桌并带入该师。
- 训练页：训练项按“师”显示（范本名 + 进度），兼容旧的单旅训练项。

## 4. 存档迁移
- `SAVE_SCHEMA_VERSION` 3 → 4：旧档注入内置范本；所有既有师 `templateId = null`；进行中的单旅训练保持原样。补迁移测试。

## 5. 测试（vitest，新增）
- 范本约束：槽数、支援上限、ARM 上限、自定义上限；非法 SAVE/DELETE 被拒。
- 估算：人力/装备/天数/补给为旅模板之和（与手算一致）；分档与 `evaluateAttackOdds` 同输入一致且确定。
- 训练：人力不足不能下单；完成后生成师 + N 旅，`divisionId/templateId` 正确，平时满编上限生效。
- 改组：多余旅解散退回比例正确；缺旅进队列并并入；改组期间组织度上限；交战/被围时拒绝。
- 迁移 v3→v4。
- 确定性：不使用编制桌时 1 年哈希 = S2 参考哈希；使用编制桌（固定命令序列）跑 1 年双跑逐位一致。
- 现有 138 项全绿；S2 性能测试仍通过。

## 6. 截图（SwiftShader 1440×900，`tools/shot.mjs`，**全部 `s3_` 前缀，不覆盖旧图**；时钟真实走到所写日期；截图前关闭所有电报/其他模态；编制桌是抽屉，地图主体可见；中文不重叠；每张自己查看）
1. `s3_editor_infantry.png`：1936 年德国，编制桌打开“步兵师”内置范本，右栏估算与分档。
2. `s3_editor_custom.png`：自定义“装甲战斗群”类范本（如 [ARM, MOT, ART]），显示约束提示与分档变化（拖拽中的半透明卡片可选）。
3. `s3_train_division.png`：训练页一个按范本训练的师（进度与天数），地图上部署省高亮。
4. `s3_reorganize.png`：序列页里一个历史师正在改组（缺槽在队列、组织度上限下降标记）。
5. `s3_stress_battle_declutter.png`（若做了第 0 节）：压力场景战役档聚合战斗印章。

## 7. 文档
- 新建 `docs/PROGRESS_SANDBOX_S3.md`（规则常量表、命令、估算公式说明、UI 操作、迁移、截图说明、已知问题）；更新 README（编制桌说明）。新增中文字符则重跑 `tools/build_fonts.py`。

## 8. 不做
国产装备世代（S4）、新旅模板或战斗数值、营级/支援连拼装、AI 自定义范本、海空军、1939 剧本历史 OOB。不运行 deploy.sh。

## Git 提交规则（用户要求，必须遵守）
Neon makes small commits and pushes to main after each test-passing sub-step. Run git status first and add only relevant files. Never commit ref/, logs-local/, .cache/, node_modules/, dist/, or HOI4/AoH3 official images. No force push to main. Don't touch gh-pages; deploy.sh does that.
- 直接在 `main` 上工作（`origin` = https://github.com/wu352947-cmd/meridian-1936 ，`gh` 已登录）。push 失败（网络）就重试，不要改写历史。
- 每个**测试通过**的子步骤（战斗印章聚合 → 范本数据与约束 → 估算纯函数 → 训师命令 → 改组命令 → 存档 v4 → 编制桌 UI → 序列/训练页接入 → 截图 → 文档）小提交并推送：
  1. 先 `npm test`（改前端或类型再 `npm run build`），通过才提交；
  2. `git status`，只 `git add` 相关文件（不要 `git add -A`；旧的未跟踪 `docs/BATCH1_ROUND3_FIX.md`、`BATCH1_ROUND4_BORDERS.md` 永不提交）；
  3. 绝不提交 `ref/`、`logs-local/`、`.cache/`、`node_modules/`、`dist/` 或任何 HOI4/AoH 图片；
  4. 提交信息 `feat(sandbox-s3): <子步骤>`；
  5. `git push origin main`。
- 不要 force push、amend、rebase 已推送历史。不碰 `gh-pages`，不运行 `deploy.sh`。
