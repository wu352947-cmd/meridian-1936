# 开源素材与数据致谢（CREDITS & LICENSES）

《子午线 1936：碎裂大陆》（Meridian 1936: Shattered Continent）坚持使用 100% 开放商用安全许可（Public Domain / CC0 / SIL OFL 1.1 / MIT / ISC）的数据与字体素材，拒绝任何含非商业（NC）或禁止演绎（ND）条款的第三方资源。

全部运行期外部素材均同步登记于 [public/assets/ASSET_LICENSES.json](public/assets/ASSET_LICENSES.json)，并在应用内“关于 / 致谢”面板完整呈现。

---

## 1. 地理与地图数据（Cartographic Data）

| 素材名称 | 用途 | 来源 URL | 作者 | 许可证 |
| :--- | :--- | :--- | :--- | :--- |
| **Natural Earth v5.x (1:10m Cultural & Physical)** | 欧洲海岸线、行政区基底、河流、湖泊及主要城市点（离线重投影为 LAEA 欧洲并重构为 1936 年历史国界） | https://www.naturalearthdata.com/ | Natural Earth Contributors (Tom Patterson, Nathaniel Vaughn Kelso 等) | **Public Domain (CC0 Equivalent)** |
| **Natural Earth 1:50m Shaded Relief & Hypsometric Tints (`GRAY_50M_SR_OB`, `HYP_50M_SR`)** | 欧洲山地立体晕渲与海盆地形底图（融合程序化亚麻纸纹与近岸浅海过渡） | https://www.naturalearthdata.com/downloads/50m-raster-data/ | Natural Earth Contributors | **Public Domain (CC0 Equivalent)** |

---

## 2. 开源字体（Open-Source Fonts）

| 字体名称 | 用途 | 来源 URL | 作者 | 许可证 |
| :--- | :--- | :--- | :--- | :--- |
| **霞鹜文楷屏幕阅读版（LXGW WenKai Screen v1.530）** | 地图弯曲中文国名、主标题与省名展示（已按字符集子集化为 WOFF2） | https://github.com/lxgw/LxgwWenKai-Screen | LXGW（落霞孤鹜）& Fontworks Inc. (Klee One) | **SIL Open Font License 1.1** |
| **思源黑体（Noto Sans CJK SC）** | 界面卡片正文、城市与省份标注（已子集化为 WOFF2） | https://github.com/notofonts/noto-cjk | Google & Adobe | **SIL Open Font License 1.1** |
| **JetBrains Mono** | 坐标、缩放倍数与等宽数值（已子集化为 WOFF2） | https://github.com/JetBrains/JetBrainsMono | JetBrains s.r.o. | **SIL Open Font License 1.1** |
| **Cinzel** | 地图西文衬线与装饰字（已子集化为 WOFF2） | https://github.com/NDISCOVER/Cinzel | Natanael Gama (NDISCOVER) | **SIL Open Font License 1.1** |

字体完整许可说明见 [public/assets/fonts/OFL.txt](public/assets/fonts/OFL.txt)。

---

## 3. 图形、国旗与软件栈（Original Art & Libraries）

- **1936 中性合规几何国旗 SVG、首都版画剪影、陆战印章、后勤气候图标与方略橡胶印章**（[src/assets/flags/neutralFlags.ts](src/assets/flags/neutralFlags.ts)、[src/assets/landmarks/capitalLandmarks.ts](src/assets/landmarks/capitalLandmarks.ts)、[src/assets/icons/combatIcons.ts](src/assets/icons/combatIcons.ts)、[src/assets/icons/logisticsIcons.ts](src/assets/icons/logisticsIcons.ts)、[src/assets/icons/directiveStamps.ts](src/assets/icons/directiveStamps.ts)）：本项目 100% 原创纯几何 SVG 绘制（MIT / CC0）。德意志采用黑白红横三色配中心直臂铁十字（Balkenkreuz），意大利采用三色配萨伏依蓝盾（无束棒），苏联采用简化金星红旗，日本采用日之丸，西班牙国民派采用红-黄-红简旗（无鹰徽），维希行政区（`VIC`）采用三色配中性纹章金盾几何章（Batch 09 精校为完整金盾三色旗）；零领袖肖像，全仓库严禁任何纳粹卐字、SS 符文、束棒或旭日战旗。补给源星标、海港锚标、缺粮油桶警报、季节冰霜/泥渍纹理、外交 4px 边界内发光与宣战警戒斜纹及 20 枚国家方略几何印章全部由自绘矢量与程序化着色器生成。
- **核心开源引擎与工具**：PixiJS v8 (MIT)、Preact & `@preact/signals` (MIT)、Vite (MIT)、Vitest (MIT)、TopoJSON Client (ISC)、Mapshaper (MPL-2.0，仅构建期离线编译使用)、Shapely / PyProj / Pillow / NumPy / SciPy / fontTools（仅离线地图与字体编译期使用）。

---

## 4. 1936 历史陆军编制参考出处（Historical OOB References）

沙盘批 S1 的 1936-01-01 开局师级编制与 1936 年扩编事件仅引用下列公开历史资料及档案综述（完整逐项口径、URL 与 `verified` 核实标记见 [docs/OOB_SOURCES.md](docs/OOB_SOURCES.md)）：

- **GER（德意志国）**：德文维基 *Aufrüstung der Wehrmacht*（Herbst 1935 与 Herbst 1936 编制综述，CC BY-SA 4.0）
- **FRA（法兰西）**：B. H. Liddell Hart, *The Spectator*（1936-12-18，历史报刊文献）
- **GBR（大不列颠）**：UK Parliament Hansard（1936-05-21，英国议会公开记录，Open Parliament Licence）及 British Military History（Regular Army 1930/1937 公开史料整理）
- **SOV（苏维埃联盟）**：俄文维基 1936-01-01 红军步兵师总表（CC BY-SA 4.0）、RKKA.ru（RGVA ф.40442 оп.2а д.121 索引）及《哈桑湖之战》ОКДВА 1937-01-01 编成节选（均标 `verified: false` 待一手档案复核）
- **POL（波兰）**：波兰文维基 *Wojsko Polskie (II RP)*（CC BY-SA 4.0）及 wp39.struktury.net *Wielkie jednostki kawalerii 1930–1936*
- **ITA（意大利）**：Baldelli, Istituto del Nastro Azzurro / CESVAM（1934 巴伊斯特罗基陆军编制及 1936-06-02“特伦托”摩托化师组建史料）

---

## 5. 1936–1945 主要国家制式装备世代名称与服役年份参考出处（Equipment Generations）

沙盘批 S4 的 6 大国（`GER / FRA / GBR / SOV / POL / ITA`）陆军装备历史通称与列装年份仅引用开放历史百科与博物馆公开条目（逐条完整出处 URL 见 [docs/SANDBOX_S4_SOURCES.md](docs/SANDBOX_S4_SOURCES.md)；全部战斗/造价倍率与补给权重为本作原创设计值）：

- **The Tank Museum (Bovington, UK)**：公开馆藏战车档案（Panzer III、Matilda II、Cromwell、T-34 等公开网页条目）
- **Wikipedia（CC BY-SA 4.0）**：各主要参战国 1936–1945 制式步兵火器、野战火炮、军用卡车与装甲战车公开条目（详见 `docs/SANDBOX_S4_SOURCES.md` 逐项列表）
