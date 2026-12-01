# Batch 09 进度追踪 — 《子午线 1936：碎裂大陆》

## 状态：已完成（外交矩阵、欧洲危机度、8 项外交行动与透明评分、宣战连锁预览、投降/流亡、两轮制善后和约大会、F2 外交抽屉、M4 外交透镜与终局评级册验收通过）

## 已完成清单
- [x] 1. **外交矩阵、欧洲危机度与透明 AI 接受评分（`diplomacyTypes.ts`、`diplomacyScoring.ts`、`diplomacySystem.ts`、`diplomacyRuntime.ts`、`worldPoliticsState.ts`）**：
  - 在现有 `WorldPoliticsState` / `LandCombatSystem` 上无缝扩展（单源维护战争、担保、互不侵犯与附庸表，不另起平行状态），实现稀疏 `Map<PairKey, RelationRecord>` 双边关系 `[-100, +100]`、三大默认阵营（**协约同盟** `GBR/FRA`、**中欧钢铁同盟** `GER/ITA`、**东方共同体** `SOV`）以及法国小协约 / 波兰海间联邦架空方略自建阵营。
  - 完整落实欧洲危机度（开局 `5%`、领土索取事件加成、通牒 `+8%`、大国宣战 `+20%`、无大国交战和平年元旦自然回落 `-2%`，接入已有右上危机表盘并可一键打开 F2）与 `25% / 50% / 75%` 宪政阀门门槛。
  - 实现 100% 确定性透明评分公式 `acceptScore = base + 0.5*opinion + regimeAffinity + threatFactor - distancePenalty`；中立缓冲国 `SWI / SWE / TUR / IRE` 严格施加 `neutralityBias = +120`（除非直接遭袭或危机 ≥ 95% 且具架空拉拢方略），Tooltip 拆解项与模拟完全同源。
- [x] 2. **8 项外交行动、宣战连锁预览与担保履约/背弃（`diplomacyActions.ts`、`warCascade.ts`、`diplomacySnapshot.ts`、`pathfinding.ts`、`industrySystem.ts`）**：
  - 完整实装：① 派驻使团改善关系（`-0.2 AP/日`、每 30 日 `+12`、上限 `+60`）；② 互不侵犯条约（`25 AP`、12 个月禁战，撕毁需危机 `> 60%`、扣 `15%` 凝聚度并提前 60 日公示）；③ 军事通行权（`15 AP`，寻路与行军状态机双重严禁从借道中立国直接越境进攻敌国）；④ 独立担保（`40 AP`、宪政大国且危机 `≥ 25%`，目标遭攻时履约动员度 `+10%` 并参战、背弃扣凝聚度 `-20%` 并撤销担保）；⑤ 战略物资禁运（`30 AP`、关系 `≤ -40`，实时切断 `resolveDailyTrade` 采购）；⑥ 租借军需援助（战时同阵营/共敌，每 30 日实扣库存划拨步枪/卡车/坦克）；⑦ 阵营邀约 / 申请入盟；⑧ 拟定最后通牒（`50 AP`、普通 60 天 / 军国制 30 天，期间预警目标国与担保国）。
  - 宣战解析目标国本身、其阵营成员与全部独立担保国；玩家须经确认模态落地，AI 担保国在同 Tick 按确定性规则履约或背弃。
- [x] 3. **投降公式、流亡抵抗、两轮制善后和约大会与终局评级册（`capitulationSystem.ts`、`peaceRegionGraph.ts`、`peaceConferenceSystem.ts`、`peaceConferenceFinalize.ts`、`victoryLedger.ts`、`mockPeacePresets.ts`、`simDiplomacyBridge.ts`）**：
  - 实现核心 VP 投降公式 `T_cap = clamp(0.20 - 0.15 * (Cohesion - 0.50), 0.08, 0.35)`（定点千分比 `[80, 350]`），次日 `00:00` 判定投降；若阵营仍有未投降主要大国（`GER/GBR/FRA/SOV/ITA` 或总工厂 `≥ 80` 新晋大国）则转入流亡抵抗、领土暂由占领军军管；最后一位主要大国投降时立即暂停并弹出《欧洲善后和约大会》。
  - 和约发言权点数严格按歼敌旅数 `40%` + 攻占敌 VP `40%` + 战略轰炸/护航 `20%`（海空未实装项计 0 并在 UI 显式标注来源）分配，以行政工业区为最小割让颗粒度执行两轮竞价（① 吞并边疆区/核心半价、② 变更政体附庸、③ 解放复国/宪政大国额外胜利分、④ 五年 20% 民用工坊赔款）。
  - 构建行政区邻接图并强制连通性约束（仅允许相邻或双沿海港连通，严禁造出无港口内陆飞地，积分扣减与撤销严格守恒）；和约签字生效后触发 `BorderMeshBuilder.rebuildDynamicBorders()` 与 `CurvedLabelLayer.rebuildAffected()` 重绘新版图边界与弯曲中文国名。
  - 实现欧洲阵营独霸史诗胜利与 `1945-12-31 24:00`《十年历史档案总结册》（`S / A / B / C` 统帅评级与 1936–1945 静态时间轴摘要）。
- [x] 4. **渲染、UI 与 `urlHarness` 扩展（`lutPalette.ts`、`provinceLut.ts`、`BorderMeshBuilder.ts`、`MapStage.ts`、`DiplomacyDrawer.tsx`、`DiplomacyScoreCard.tsx`、`DeclareWarPreviewModal.tsx`、`PeaceConferenceModal.tsx`、`VictoryLedgerModal.tsx`、`neutralFlags.ts`、`urlHarness.ts`）**：
  - 精校 `VIC` 国旗为标准纹章金盾三色旗（零束棒）并同步更新 `ASSET_LICENSES.json` 与 `CREDITS.md`；重跑 `tools/build_fonts.py` 重编 1,752 字形 WOFF2 子集。
  - 点击外国领土或按 `F2` 自动打开右侧 `DiplomacyDrawer` 并在地图叠加 4px 朱砂柔和边界内发光；`DeclareWarPreviewModal` 同屏呈现双方综合国力对比条、危机度跃升、地图目标红斜纹与连锁担保/盟友琥珀虚线边界（`?previewDeclareWar=POL` 与正式点击走完全一致的 Worker 快照路径，且 `date=1939-09-01` 让时钟真实推进至 1939 年并自动结清快进期历史电报）。
  - 升级 `M4` 外交阵营透镜（本国翠绿、同阵营天蓝、军事通行青色、宣战/目标鲜红、担保/连锁琥珀橙），并提供 `?cb=1` Okabe-Ito 色盲安全第二套配色与图例一键切换。
- [x] 5. **自动化测试与 SwiftShader 1440×900 视觉验收（0 报错）**：
  - `npm test`：**17 个测试文件 71/71 全绿**（原有 56 项全部保持全绿 + 新增 `batch09DiplomacyCore.test.ts`、`batch09WarCascade.test.ts`、`batch09Capitulation.test.ts`、`batch09PeaceConference.test.ts`、`batch09SimIntegration.test.ts` 与 `complianceAndHarness.test.ts` 共 15 项专项用例）。
  - 拍摄并逐张目视复核 5 张 `b9_` 前缀 1440×900 截图（控制台 0 报错、染色不挡国名、对比条与连锁名单清晰、和约零飞地、日期全部自洽）：
    - `shots/b9_declare_war_poland.png`（1939-09-01 德宣波兰，波兰红斜纹 + 英法琥珀虚线连锁 + 对比条）
    - `shots/b9_peace_conference.png`（1945-05-08 盟军胜利两轮竞价面板 + 战后复国/无飞地新国界重绘）
    - `shots/b9_diplomacy_drawer.png`（1938-10-01 F2 外交抽屉、瑞士 4px 朱砂发光、永久中立 -120 全透明评分拆解）
    - `shots/b9_diplomacy_lens.png`（1939-09-05 M4 外交阵营透镜五色同屏分辨：本国/阵营/通行/交战/担保）
    - `shots/b9_victory_ledger.png`（1946-01-01 十年历史档案总结册 `S` 级统帅评级与静态时间轴摘要）

## 已知不足（留待后续批次补全）
- 战略轰炸与海上护航对和约分值的 `20%` 贡献项已在数据结构与 UI 中预留接口并标注来源，当前计为 `0`，待 Batch 10 海空军系统实装后自动接入。
- 占领区深度治安抵抗管理（F5 占位）与 1939 完整剧本、延时回放动态动画留待 Batch 10–12 实现。
