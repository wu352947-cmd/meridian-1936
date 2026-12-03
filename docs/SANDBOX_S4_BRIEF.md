# 沙盘批 S4 简报：国产装备世代（7 条通用产线 + 国家名称/世代 + 按装备类型的补给负荷）

> S1（历史 OOB + 司令部树）、S2（三档 LOD + 性能）、S3（参谋编制桌，39 文件 152 项测试，HEAD abc0c99）已完成。本批在**不推翻 7 类通用产线**的前提下，给每条产线加“世代 + 国家显示名”，旅按库存自动跟随最新世代，装备效果只走**现有属性通道**；顺带修 S3 已知问题：补给负荷按旅的装备类型区分。
> 原创 IP：型号名用历史通称（中文常用译名，如“三号战车”“T-34”“玛蒂尔达 II”“25 磅野战炮”），**不使用 Paradox/HOI4/AoH 的名称表、图标、数值表或界面**；所有数值是本作原创的设计倍率，不是史实性能参数的复刻。无纳粹符号/SS 符文（型号图示只用中性剪影或文字，不画国籍徽记）；旗帜规则不变。

## 1. 现状（先读代码）
- `src/sim/systems/industryTypes.ts`：`EquipmentType` 7 类（INF_EQ/ART_EQ/MOT_EQ/ARM_EQ/AIR_TAC/AIR_STR/CONVOY）、`EQUIPMENT_SPECS`、产线 `ProductionLineSnap`（`stockpileFixed`、熟练度）。`industrySystem.ts` 每日把产出加到 `line.stockpileFixed`，训练/补员从库存扣，缴获加回。
- `src/sim/data/brigadeTemplates.ts`：6 类旅（attack/defense/breakthrough/armor/piercing/speedTenth、`equipment` 需求）。
- 科技：`public/data/europe_1936/tech_tree.json` + `techSystem.ts`：陆军节点只给全军平铺修正（如 `light_tank_1936`/`medium_tank_1939`/`heavy_tank_1941`/`mbt_1943` → `armor_attack`/`armor_breakthrough`；`inf_weapons_1..4`；`heavy_artillery_1..3`；`motorized_1..2`；`anti_tank_1..2`）。
- 补给：`supplyTypes.ts` `SUPPLY_DEFINES.supplyPerBrigade = 15`，`Cap_p = max(1, floor(S_p/15))` 按旅数统一计，`truckBonus`、`supply_consumption` 修正已存在。S3 估算 `divisionTemplateMath.ts` 用统一 15/旅。
- 存档 `SAVE_SCHEMA_VERSION = 4`。

## 2. 数据（`src/sim/data/equipmentGenerations.ts` + `public/data/europe_1936/equipment_generations.json`）
- 每类 `EquipmentType` 有 3–5 个**通用世代**（gen 0 = 1936 基线，之后约 1938/1940–41/1942–43/1944），每个世代：`id`、`genIndex`、`year`、`unlockTech`（**复用现有科技节点**解锁，如 ARM_EQ: gen0 开局、gen1 `medium_tank_1939`、gen2 `heavy_tank_1941`、gen3 `mbt_1943`；INF_EQ 对 `inf_weapons_1..4`；ART_EQ 对 `heavy_artillery_1..3`；MOT_EQ 对 `motorized_1..2`；AIR/CONVOY 用年份或现有空海节点）、原创倍率（千分比，见第 3 节）、`unitCostPermille`（新世代略贵，如 +10%–40%）。
- **国家显示名**：GER/FRA/GBR/SOV/POL/ITA 至少覆盖 INF_EQ/ART_EQ/MOT_EQ/ARM_EQ 的每个世代（例如德装甲：一号/二号战车 → 三号战车 → 四号战车长身管 → 豹式；法：R35 / B1 bis → S35 …；苏：T-26/BT-7 → T-34 → T-34-85；英：维克斯 Mk VI → 玛蒂尔达 II → 瓦伦丁/克伦威尔；波：7TP；意：L3/M11/39 → M13/40 → M15/42）。其他国家与 AIR/CONVOY 可用通用名（如“早期单翼战斗机”）。国家世代出现年份须**历史可信**，在 `docs/SANDBOX_S4_SOURCES.md` 逐条给开放来源（维基百科/维基共享以外优先官方或博物馆页面，至少维基百科条目），找不到可靠来源的标“待核”并取保守年份；**不得编造**。
- 某国在某世代无本国型号（如波兰 1941 后）时显示通用名，并允许“无本国世代 → 停留在已有最高世代”的设定（数据字段 `nationalCap`，可选，写明理由）。

## 3. 规则（sim，确定性整数/定点）
- **库存按世代**：产线库存从单值扩为 `stockByGen[genIndex]`（Fixed），总量 = 各世代之和；旧的 `stockpileFixed` 读取保持为总量（兼容现有 UI/测试）。
- **产线**：默认生产该国该类**已解锁最高世代**（用户默认）；可选高级开关 `lockGen`（保持旧世代，UI 放在折叠的“高级”里）。换世代**不清零熟练度**，只按常量小幅回落（如 −10% 绝对值，下限为初始值）。新世代单位造价按 `unitCostPermille`。
- **旅的世代**：每个旅对其每类需求装备记录“世代均值” `eqGenMilli[type]`（genIndex×1000 的加权均值，整数）。训练/补员**优先取库存里最新世代**；每日“换装”步骤：若库存有比旅当前更新的世代，按常量上限（如每旅每日 ≤ 需求量 5%）以新换旧，旧装备退回旧世代库存。交战中/被围/断补给不换装。
- **效果只走现有通道**：旅的 attack/defense/breakthrough/armor/piercing/speed 按其装备世代插值的千分比倍率修正（例如 ARM_EQ gen0 1000‰ → gen3 约 1250–1400‰ 的 attack/breakthrough/armor；INF_EQ 影响 attack/defense；ART_EQ 影响 attack；MOT_EQ 影响 speed），在现有 `combinedModsCache`/旅属性计算点上乘入；**不新增战斗公式**。**gen0 倍率必须 = 1000‰**，使 1936 开局战力不变。为避免与科技平铺修正重复，把对应科技节点的平铺加成**保留但在 PROGRESS 说明**两者叠加的数值范围，或把节点数值下调到合理区间——二选一并写测试，数值必须标明为原创设计值。
- **缴获/战损**：缴获装备进入缴获方同类库存，世代取被缴旅该类世代均值向下取整（不超过缴获方已解锁最高世代+1）；战损按旅的世代均值扣对应世代。
- **按装备类型的补给负荷（修 S3 已知问题）**：在现有堆叠规则上把“每旅 15 点”改为“每旅 15 × 权重”：INF/MTN/GAR 1000‰、ART 1200‰、MOT 1500‰、ARM 2000‰（常量集中、注明为原创设计权重），`Cap_p` 改为按权重和比较；现有 `truckBonus`、`supply_consumption` 修正照常作用。S3 估算与编制桌右栏同步显示新负荷。
- **AI**：自动跟随最新世代即可，不做锁世代。
- 旗标：`RulesConfig.equipmentGenerations`（默认开）与 `supplyWeights`（默认开）。**两者都关闭时**，同种子 1 年哈希必须 = S3 参考哈希（写成测试）。开启时记录新的参考哈希并双跑逐位一致。

## 4. UI（原创，沿用参谋桌/纸面档案风格）
- **工业/产线面板**：每条产线仍是大类，右侧显示“当前世代：<国家名>（年份）”、熟练度、按世代分列库存（如 `三号战车 312 · 二号战车 80`）；锁世代放在折叠高级区。
- **编制桌（S3）**：右栏装备分项按世代显示库存与“将配发世代”；旅槽卡片显示主装备世代名；补给负荷用新权重。
- **装备世代对照**（新）：一张原创“兵器年表”卡（可放在科技或工业抽屉的新子页），横轴 1936–1945，纵列 GER/FRA/GBR/SOV/POL/ITA，显示某一类（默认 ARM_EQ，可切换）各世代的本国名称与年份，当前日期竖线；不是全屏模态。
- 序列页/旅详情：显示旅的装备世代（如 `装甲：三号战车 · 世代 1.6`）。
- 新增中文字符则重跑 `tools/build_fonts.py`。

## 5. 存档迁移
- `SAVE_SCHEMA_VERSION` 4 → 5：旧档每条产线库存全部归入该国 gen0（或该国已解锁最高世代，二选一并说明；推荐 gen0），所有旅 `eqGenMilli = 0`；锁世代关；产线默认跟随。补迁移测试：一个 v4 存档（测试内用 S3 代码路径生成或固定 JSON fixture）能加载、跑 60 天、双跑逐位一致。

## 6. 测试（vitest，新增）
- 世代数据：每国每类世代年份单调、gen0 倍率 = 1000‰、无重复 id、所有 `unlockTech` 存在于科技树。
- 产线：解锁科技后次日产出新世代；锁世代时仍产旧世代；熟练度回落量正确。
- 旅：训练/补员优先新世代；换装上限与交战/被围/断补给禁换；效果倍率插值正确且只经现有属性通道。
- 缴获/战损按世代入出库。
- 补给权重：同省 ARM 旅比 INF 旅占用更多 Cap；估算与 sim 一致。
- 迁移 v4→v5 与旧档加载；旗标全关 = S3 参考哈希；开启双跑逐位一致；S2 性能测试仍通过；现有 152 项全绿。

## 7. 截图（SwiftShader 1440×900，`tools/shot.mjs`，**全部 `s4_` 前缀，不覆盖旧图**；时钟真实显示所写日期——可用 urlHarness 以真实日期起局或推进，日期必须与画面一致；截图前关闭所有电报/模态；地图主体可见；中文不重叠；每张自己查看）
1. `s4_ger_equipment_1936.png`：1936 年初德国工业/产线面板，各产线当前世代国家名与按世代库存。
2. `s4_generation_upgrade_1941.png`：1941 年或之后（如 1941-07）某国（建议苏或德）装甲产线已换到新世代，旅详情/序列显示换装中的世代均值。
3. `s4_nation_comparison.png`：装备世代对照年表（ARM_EQ，6 国），当前日期竖线。
4. `s4_editor_generation.png`：编制桌显示装备世代库存、将配发世代与按类型的新补给负荷。
5. （可选）`s4_supply_weights.png`：同省装甲集中导致补给超载的对比提示。

## 8. 文档
- 新建 `docs/PROGRESS_SANDBOX_S4.md`（世代表、倍率常量表、补给权重表、命令/旗标、迁移、测试、截图说明、已知问题）与 `docs/SANDBOX_S4_SOURCES.md`（每条国家型号年份的出处 URL）；更新 README 与 `CREDITS.md`（如有新出处）。

## 9. 不做
海空军独立型号与空战/海战效果（AIR/CONVOY 本批只有世代名与库存，无战斗效果，留给第 10 批）、出口/租借、型号级逐车数值、新战斗公式、1939 剧本 OOB、AI 自定义范本。不运行 deploy.sh。

## Git 提交规则（用户要求，必须遵守）
Neon makes small commits and pushes to main after each test-passing sub-step. Run git status first and add only relevant files. Never commit ref/, logs-local/, .cache/, node_modules/, dist/, or HOI4/AoH3 official images. No force push to main. Don't touch gh-pages; deploy.sh does that.
- 直接在 `main` 上工作（`origin` = https://github.com/wu352947-cmd/meridian-1936 ，`gh` 已登录）。push 失败（网络）就重试，不要改写历史。
- 每个**测试通过**的子步骤（世代数据与来源 → 按世代库存与产线 → 旅世代与换装/效果 → 缴获战损 → 补给权重 → 存档 v5 与哈希测试 → 产线 UI → 编制桌/序列接入 → 世代对照年表 → 截图 → 文档）小提交并推送：
  1. 先 `npm test`（改前端或类型再 `npm run build`），通过才提交；
  2. `git status`，只 `git add` 相关文件（不要 `git add -A`；未跟踪的 `docs/BATCH1_ROUND3_FIX.md`、`BATCH1_ROUND4_BORDERS.md`、`BATCH2_BRIEF.md`、`BATCH3_BRIEF.md`、`BATCH4_BRIEF.md` 永不提交）；
  3. 绝不提交 `ref/`、`logs-local/`、`.cache/`、`node_modules/`、`dist/` 或任何 HOI4/AoH 图片；
  4. 提交信息 `feat(sandbox-s4): <子步骤>`；
  5. `git push origin main`。
- 不要 force push、amend、rebase 已推送历史。不碰 `gh-pages`，不运行 `deploy.sh`。
