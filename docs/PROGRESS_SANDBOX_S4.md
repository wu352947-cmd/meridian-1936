# 沙盘批 S4 进度追踪 — 《子午线 1936：碎裂大陆》

## 状态：已完成（7 类产线装备世代数据与开放来源核查、按世代库存/产线跟随/锁世代、旅世代均值与每日有限换装、缴获战损按世代、按旅类型补给负荷权重、存档 v4→v5 迁移与双旗标哈希锁定、产线/编制桌/序列/集团军/省份卡 UI 与原创“兵器年表”对照卡、45 文件 170 项测试全绿及 5 张 `s4_` 验收截图全部完成）

> 原创 IP：全部型号仅采用历史通称中文译名，不使用 Paradox/HOI4/AoH 名称表、数值表、图标或界面；全部战斗/造价倍率与补给负荷权重均为本作原创设计值；严禁纳粹符号、SS 符文与武器图示国籍徽记；旗帜规则不变。作战批 A/B 与 S1–S3 行为保持兼容。

## 1. 装备世代目录与原创倍率常量（`public/data/europe_1936/equipment_generations.json`）

7 类通用 `EquipmentType` 产线保持不变，每类设 3–5 个通用世代；`gen0` 恒为 1936 基线（全属性倍率 `= 1000‰`，`unitCostPermille = 1000`），保障 1936 开局战力零漂移。解锁节点全部复用现有 `tech_tree.json` ID（不增删科技树）。

| 装备大类 | 世代数 | 解锁科技链（`gen0 → max`） | 最高世代造价 | 原创最高世代属性倍率（千分比，1000=1.00×） | 保留现有科技树平铺加成后的满换装叠加区间 |
| :--- | :---: | :--- | :---: | :--- | :--- |
| `INF_EQ` | 5 (G0–G4) | 开局 → `inf_weapons_1..4` | `1350‰` | 攻 `1260` / 防 `1200` / 突 `1200` / 穿 `1300` | 步兵科技累计攻 `+45%`/防 `+36%` → 满换装综合约 `1.83×` 攻 / `1.63×` 防 |
| `ART_EQ` | 4 (G0–G3) | 开局 → `heavy_artillery_1..3` | `1350‰` | 攻 `1280` / 防 `1120` / 突 `1220` / 穿 `1250` | 炮兵科技累计攻 `+37%` → 满换装综合约 `1.75×` 攻 |
| `MOT_EQ` | 3 (G0–G2) | 开局 → `motorized_1..2` | `1300‰` | 速 `1160` / 突 `1120` / 防 `1080` / 攻 `1030` | 摩托科技累计速 `+18%` / 补给 `-14%` → 满换装综合机速约 `1.37×` |
| `ARM_EQ` | 4 (G0–G3) | 开局 → `medium_tank_1939` → `heavy_tank_1941` → `mbt_1943` | `1400‰` | 攻/突 `1360` / 甲/穿 `1380` / 防 `1240` / 速 `1080` | 装甲科技累计攻 `+63%`/突 `+67%` → 1943 满换装综合约 `2.22×` 攻 / `2.27×` 突 |
| `AIR_TAC` | 3 (G0–G2) | 开局 → `fighter_2` → `fighter_3` | `1300‰` | 全 `1000‰`（仅世代名、造价与分世代库存） | 空战效果留待第 10 批 |
| `AIR_STR` | 3 (G0–G2) | 开局 → `tac_bomber_1` → `tac_bomber_2` | `1350‰` | 全 `1000‰`（仅世代名、造价与分世代库存） | 空战效果留待第 10 批 |
| `CONVOY` | 3 (G0–G2) | 开局 → `naval_fire_control` → `amphibious_craft` | `1200‰` | 全 `1000‰`（仅世代名、造价与分世代库存） | 海战效果留待第 10 批 |

- **国家显示名与历史出处**：`GER / FRA / GBR / SOV / POL / ITA` 覆盖全部 4 类陆军装备（`INF_EQ / ART_EQ / MOT_EQ / ARM_EQ`）的历史通称与服役年份，逐条开放来源 URL（Wikipedia / The Tank Museum 等）登记于 [SANDBOX_S4_SOURCES.md](SANDBOX_S4_SOURCES.md)。无本国后续型号的世代（如波兰 1941 后、法国 1941 后）自动回退通用制式名；`equipmentGenerations.ts` 支持可选 `nationalCap` 字段。
- **科技树策略说明**：本批选择保留 `tech_tree.json` 原有平铺加成数值不变，理由有二：① `RulesConfig` 双旗标关闭时可精确逐位复现 S3 1 年参考哈希；② 新世代不仅需先研发科技，还须以 `+8%–40%` 造价重新生产并受每日 ≤5% 换装速度限制，实战中代差爬升平滑可控。

## 2. 确定性模拟规则、命令与旗标

- **按世代库存与产线（`industryGenHelper.ts` / `industrySystem.ts`）**：
  - 每条产线维护 `stockByGen: number[]`（Fixed ×1000），恒满足 `Σ stockByGen === stockpileFixed`。
  - 默认自动跟随本国该类已解锁最高世代（解锁科技次日即产出新世代）；`SET_LINE_LOCK_GEN { eqType, lockGen }` 允许在折叠高级区锁定旧世代（`null` 恢复跟随，AI 不锁世代）。
  - 切换世代不清零熟练度，仅固定回落 `MASTERY_GEN_SWITCH_DROP_MICRO = 100_000`（−10% 绝对值），下限为初始熟练度 `30%`。
- **旅世代、换装与属性通道（`equipmentRetrofit.ts` / `combatMath.ts` / `armyMovement.ts`）**：
  - 每旅按需求装备记录整数世代均值 `eqGenMilli[type]`（`genIndex × 1000`）。训练与补员优先扣最新世代库存；取消训练按原扣世代精确退库。
  - 每日有限换装上限 `DAILY_RETROFIT_CAP_PERMILLE = 50`（每旅每日至多换装需求量 5%），以新换旧并把旧装备按精确线性守恒退回旧世代库存；交战中、撤退中、被围或补给不足（`supplyStatus !== 'ok'`）禁止换装。
  - 装备世代倍率仅经现有 `computeUnitCombatBreakdown` / 旅属性与行军速度通道乘入，**不新增战斗公式**。
- **缴获与战损按世代（`landCombatSystem.ts` / `retreatPocket.ts`）**：
  - 合围全歼 15% 缴获装备进入胜方同类库存，世代取 `min(floor(被缴旅 eqGenMilli / 1000), 胜方已解锁最高世代 + 1)`。
  - 陆战损毁按旅当前 `eqGenMilli` 在相邻两世代间比例分摊记账。
- **按旅类型补给负荷权重（`supplyTypes.ts` / `supplyPenalties.ts` / `divisionTemplateMath.ts`，修 S3 已知问题）**：

| 旅类型 | 权重（`BRIGADE_SUPPLY_WEIGHT_PERMILLE`，原创设计值） | 单旅补给负荷（基准 15 点/标旅） |
| :--- | :---: | :---: |
| `INF` / `MTN` / `GAR` | `1000‰` (`1.0×`) | `15.0` 点 |
| `ART` | `1200‰` (`1.2×`) | `18.0` 点 |
| `MOT` | `1500‰` (`1.5×`) | `22.5` 点 |
| `ARM` | `2000‰` (`2.0×`) | `30.0` 点 |

  - 同省供养上限 `Cap_p = max(1, floor(S_p / 15))` 改为与省内加权负荷和比较，现有 `truckBonus` 与 `supply_consumption` 修正照常生效；S3 估算纯函数 `estimateDivisionTemplate` 与编制桌右栏完全同步。
- **规则旗标（`src/sim/core/RulesConfig.ts`）**：
  - `RulesConfig.equipmentGenerations`（默认 `true`）与 `RulesConfig.supplyWeights`（默认 `true`）。

## 3. 存档迁移（`SAVE_SCHEMA_VERSION` 4 → 5）与哈希锁定

- **`SaveMigration.ts` v4 → v5**：加载旧档时，每条产线原 `stockpileFixed` 全部归入 `stockByGen[0]`（gen0 基线），`lockGen = null`（自动跟随已解锁最高世代），所有既有旅 `eqGenMilli = {}`（视为 gen0）；v5 完整往返保存 `stockByGen`、`activeGen`、`lockGen` 与每旅 `eqGenMilli`。
- **确定性参考哈希（seed `19360101`、`GER`、1 年 `1,460` tick → `1936-12-31`）**：
  - **双旗标关闭**（`LEGACY_S3_RULES_CONFIG`）：**`b10d03159ba3678d`**（与 S1/S2/S3 参考哈希逐位一致，已写入 `tests/sandboxS4MigrationAndDet.test.ts`）。
  - **双旗标开启**（`DEFAULT_RULES_CONFIG`，S4 默认）：**`b48df86cfb83f5b8`**（双跑逐位一致并锁定）。
  - **S2 `late_war` 压力性能**：S4 默认开启下仍满足 S2 性能预算（~`9.5 ms/tick`、`worstDaily ~43 ms`）。

## 4. UI 交付与验收截图（SwiftShader 1440×900，0 报错）

- **F3 工业抽屉**：产线卡新增当前世代国家名/年份、造价倍率、按世代分列库存与折叠 `<details>` 高级锁世代开关；新增第 4 子页 **「兵器年表」**（`656px` 宽暖米黄卷宗对照卡，非全屏模态、保留欧洲地图主体，横轴 `1936–1945` + 当前日期朱砂竖线，纵列 `GER/FRA/GBR/SOV/POL/ITA`，支持 7 类装备切换、默认 `ARM_EQ`）。
- **F6 陆军抽屉与省份卡**：顶部横幅显示主力产线现役世代；编制桌草案纸旅槽标明主装备世代名与补给权重、右栏展示分世代库存/「将配发世代」与加权补给负荷；序列与集团军页展示旅主装备世代均值与「换装中」标识；省份卡实时显示加权补给负荷与超载红警。
- **字体与测试**：已更新 `tools/build_fonts.py` 纳入 `equipment_generations.json` 并重建 WOFF2 子集字体（1,793 字符）；`npm test` **45 文件 170/170 全绿**（新增 6 个 S4 测试文件 18 项：`sandboxS4GenerationsData`、`sandboxS4ProductionLines`、`sandboxS4BrigadeGenAndRetrofit`、`sandboxS4CaptureAndLoss`、`sandboxS4SupplyWeights`、`sandboxS4MigrationAndDet`）；`npm run build` 通过。
- **5 张 `s4_` 验收截图（全部经 `read_file` 逐张自检，时钟日期真实、零电报/模态遮挡、地图主体可见、中文零重叠）**：
  1. `shots/s4_ger_equipment_1936.png`（`1936年02月01日`）：德国 F3 产线面板，展示 `Kar 98k 步枪`、`10.5 厘米 leFH 18 榴弹炮`、`克虏伯 Protze 越野车`、`二号战车` 当前世代、熟练度、分世代库存与折叠高级锁世代。
  2. `shots/s4_generation_upgrade_1941.png`（`1941年07月01日`）：德国装甲产线已升至 `四号战车长身管 (1942)`，第2西里西亚集团军「第27装甲旅」展示换装中的 `装甲：三号战车 · 世代 1.6 [换装中]` 及步/炮旅同步换装状态。
  3. `shots/s4_nation_comparison.png`（`1941年07月01日`）：原创「兵器年表」对照卡（`ARM_EQ`，6 国横跨 `1936–1945`），`1941.07` 朱砂日期竖线居中贯通，国产型号与通用后备分区清晰无重叠。
  4. `shots/s4_editor_generation.png`（`1940年05月01日`）：F6 参谋编制桌打开德国「装甲师」，旅槽显示 `主装备：三号战车 (1939)` 与 `补×2.0 / 补×1.5`，右栏同步显示加权补给负荷 `52.5 点 (占 3.5 标旅容额)`、分世代库存及 `将配发：三号战车 G1`。
  5. `shots/s4_supply_weights.png`（`1936年03月01日`）：补给透镜下萨尔兰省集中 3 个装甲旅触发加权超载（`S=72 · 负荷 6.0/4标旅 超载`），相邻同补给等级省份 3 个步兵旅（`3.0` 标旅）仍保持正常绿标。

## 5. 已知边界与非目标
- 海空军（`AIR_TAC / AIR_STR / CONVOY`）本批仅具备世代名称、造价与按世代库存，不接入空战/海战战斗效果（留待第 10 批）。
- 本批不做装备出口/租借按世代分拨、不做型号级逐车独立参数表、不新增战斗公式、不做 1939 剧本历史 OOB、不做 AI 自定义范本。
