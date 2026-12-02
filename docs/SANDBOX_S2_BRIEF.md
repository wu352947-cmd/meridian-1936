# 沙盘批 S2 简报：多尺度军牌（集团军群/集团军 → 师 → 旅）+ 大军团性能 + 压力测试

> S1 已完成（HEAD e1cffa1，27 文件 119 项测试全绿；开局 567 旅记录，1936 扩编后 581；1 年双跑约 1.65 ms/tick）。本批目标：后期欧洲可能几百个师、上千到两千多个旅记录时，地图仍清楚、Web 确定性模拟仍流畅。
> **不改战斗数值与公式**、不做编制编辑器（S3）、不做国产装备（S4）、不做海空军。作战 A/B 与 S1 行为保持；确定性：整数/定点，同种子同输入逐位一致；所有性能优化**不得改变模拟结果**（优化前后同种子 1 年哈希必须相同，写成测试）。
> 原创 IP：军牌外观沿用参谋桌/纸面卡片风格，不仿 HOI4/AoH 的军牌、图标或界面；无纳粹符号/SS 符文；旗帜规则不变。

## 0. 现状（先读代码）
- `src/render/UnitCounterLayer.ts`：两档语义缩放——`zoom < 1.05` 为 LOD0 集团军徽章（显示“N旅”），否则按省堆叠的 NATO 卡片；`rebuild()` 每次销毁重建全部 `Graphics/Text`；有屏幕空间网格避让与系绳。`counterArt.ts` 画卡片/徽章。
- S1 已有 `DivisionState`、`ArmyGroupState`、整师点选（Alt 单旅）、`CounterHitItem.divisionId`。
- Worker：`src/sim/worker.ts` + `SnapshotCodec.ts`，**固定 32 KB×2** 乒乓缓冲——上千旅时会不够，必须改成可增长或按记录数分配，并测试。
- 相机：连续缩放（`cameraInput.ts`，触控板捏合/双指平移已完成）。
- 现有性能测试：`combatBEncirclement.test.ts`（最坏日 < 15 ms）、`batch07Supply.test.ts`、S1 的扩编双跑。

## 1. 三档语义缩放（玩家可见）
常量集中 `src/render/lodDefines.ts`（可调）：
| 档 | 缩放（建议初值） | 地图上画什么 |
|---|---|---|
| 远景 L0 | `< 0.9` | **集团军群**徽章（若该国有集团军群），否则集团军徽章；显示师数/旅数合计、平均组织/兵力条、补给状态色点、姿态（推进/坚守）。点击 = 选中该集团军群/集团军（显示其集团军卡）。 |
| 战役 L1 | `0.9–1.8` | **师牌**：每师一张卡（兵种以主导旅模板决定，角上小字番号如“2步”）；同省多师叠成一叠显示“×N师”，点击展开扇形；整师点选与路线预览沿用 S1。 |
| 战术 L2 | `> 1.8` | **旅牌**：同一师的旅用细线/同色描边归组；`Alt+点击` 单旅（S1 已有）。 |
- 切档用滞回（±0.05）防抖；切档时 150–200 ms 淡入淡出，不闪烁。
- 战线、箭头、包围圈、战斗印章在三档都可读（L0 时战斗印章合并为每省一个）。
- 选中状态跨档保持（选了师，缩远时高亮其所属集团军徽章）。

## 2. 渲染性能（主线程）
- **不再每帧/每次快照销毁重建**：对象池复用 Container；卡片底图用 `RenderTexture`/纹理图集缓存（按 国家×兵种×关系×选中 组合键缓存），数字/番号用 `BitmapText` 或缓存纹理。
- **视口裁剪**：只为视口（含边距）内的省生成军牌；屏幕避让只在可见集合上做。
- **脏标记**：快照中师/旅位置、兵力、选择、相机档位未变则不重建；相机平移只改容器位移。
- 避让算法保持确定性与 O(n log n) 或网格 O(n)。
- 给出主线程 rebuild 耗时的计时埋点（开发模式 `?perf=1` 显示一个小角标：rebuild ms、可见军牌数、模拟 ms/tick），截图用。

## 3. 模拟性能（Worker，结果必须与优化前逐位一致）
- **按师寻路**：同一师的旅共用一次 A*（同起点同终点）；增加按（起点, 终点, 通行规则版本）的确定性路径缓存，地形/控制权变化时失效。
- **跳过非交战单位**：非移动、非交战、非补给变化的旅跳过 6 小时战斗/移动步进（维护“活跃集合”）；每日系统（补给、堑壕、被围扫描）保持原节拍。
- **批量战斗**：按省 ID 排序遍历战斗（现已如此），把战斗所需旅属性打包为类型化数组批处理，避免每 tick 新建对象/数组；热路径消除 `[...map.values()].sort` 之类的分配（预排序缓存）。
- **快照编码**：`SnapshotCodec` 由固定 32 KB 改为按记录数分配（或分块），Worker 与主线程乒乓归还逻辑同步更新；快照只发可见所需字段，师/集团军聚合在 Worker 侧算好（每个师的省、主导模板、平均组织/兵力）。
- 可选：若 tick 仍超预算，把战斗步进拆成固定顺序的分片在同一 tick 内顺序完成（不能用多线程改变顺序）。

## 4. 压力测试与实测（不得编造数字，只报告实测）
- 新增无头压力场景 `src/sim/systems/stressPresets.ts` + urlHarness `?stress=late_war`：从 1936 开局 fast-forward 到某日期后，**合成**扩军到约 **600 个师 / 约 2,000 个旅记录**、约 **80 场同时战斗**（德苏、德英法多线），明确标注“合成压力场景，非历史 OOB”。
- vitest：
  1. 优化前后同种子 1 年（1,460 tick）状态哈希相同（用保存的优化前参考哈希或开关 `legacyPath` 双跑对比）。
  2. 压力场景 ms/tick 与每日最坏 ms：写入断言上限（以本机实测为准，留 2× 余量），并把实测值打印并写进 PROGRESS。
  3. 快照编码 2,500 旅不溢出、往返一致。
  4. LOD 档位选择、滞回、聚合数值（师数/旅数/平均条）正确；视口裁剪不漏不重。
  5. 按师寻路结果与逐旅寻路一致；路径缓存失效正确。
- Puppeteer（SwiftShader）记录压力场景三档下的主线程 rebuild ms 与可见军牌数；SwiftShader 帧率不代表真机，只作相对比较，PROGRESS 里如实说明。

## 5. 截图（SwiftShader 1440×900，`tools/shot.mjs`，**全部 `s2_` 前缀，不覆盖旧图**；时钟真实走到所写日期；截图前关闭所有电报/模态，地图不被遮挡；中文不重叠；每张自己查看）
1. `s2_lod0_army_groups.png`：1939-09 德国对波兰（`scenario=1939` 或真实推进），远景只见集团军群/集团军徽章，无军牌堆积。
2. `s2_lod1_divisions.png`：同场景战役缩放，师牌与“×N师”叠牌，展开一叠的效果。
3. `s2_lod2_brigades.png`：同场景战术缩放，旅牌按师归组描边，含一个 Alt 单旅选择。
4. `s2_stress_overview.png`：`?stress=late_war` 远景 + `?perf=1` 角标显示实测 rebuild ms / 可见数 / ms/tick（角标不挡地图主体）。
5. `s2_stress_campaign.png`：压力场景战役缩放的东线一段，师牌清楚不重叠。

## 6. 文档
- 新建 `docs/PROGRESS_SANDBOX_S2.md`：LOD 常量表、渲染/模拟优化清单、优化前后哈希一致证明、**实测性能表**（S1 基线 vs S2：开局与压力场景的 ms/tick、每日最坏 ms、rebuild ms、可见军牌数、快照字节数；机器为本盒子 CPU，注明测量方法）、urlHarness 参数、截图说明、已知问题。更新 README（缩放三档说明）、DESIGN 不改。新增中文字符则重跑 `tools/build_fonts.py`。

## 7. 不做
编制编辑器、国产装备、战斗数值、新兵种模板、AI 大改、海空军、1939 剧本历史 OOB。不运行 deploy.sh。

## Git 提交规则（用户要求，必须遵守）
Neon makes small commits and pushes to main after each test-passing sub-step. Run git status first and add only relevant files. Never commit ref/, logs-local/, .cache/, node_modules/, dist/, or HOI4/AoH3 official images. No force push to main. Don't touch gh-pages; deploy.sh does that.
- 直接在 `main` 上工作（`origin` = https://github.com/wu352947-cmd/meridian-1936 ，`gh` 已登录）。
- 每个**测试通过**的子步骤（压力场景与基线测量 → 快照编码扩容 → 按师寻路与路径缓存 → 非交战跳过与批量战斗 → LOD 三档与聚合 → 渲染池化/缓存/裁剪/脏标记 → perf 角标 → 截图 → 文档）小提交并推送：
  1. 先 `npm test`（改前端或类型再 `npm run build`），通过才提交；
  2. `git status`，只 `git add` 相关文件（不要 `git add -A`；旧的未跟踪 `docs/BATCH1_ROUND3_FIX.md`、`BATCH1_ROUND4_BORDERS.md` 等永不提交）；
  3. 绝不提交 `ref/`、`logs-local/`、`.cache/`、`node_modules/`、`dist/` 或任何 HOI4/AoH 图片；
  4. 提交信息 `feat(sandbox-s2): <子步骤>`（纯性能用 `perf(sandbox-s2): ...`）；
  5. `git push origin main`。
- 不要 force push、amend、rebase 已推送历史。不碰 `gh-pages`，不运行 `deploy.sh`。
