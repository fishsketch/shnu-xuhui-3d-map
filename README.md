# 上海师范大学徐汇校区 3D 实景校园地图 · SHNU Xuhui 3D Campus Map

[![Three.js](https://img.shields.io/badge/Three.js-0.170-000000?logo=threedotjs)](https://threejs.org/)
[![Blender](https://img.shields.io/badge/Blender-4.2.9%20LTS-F5792A?logo=blender)](https://www.blender.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.0-646CFF?logo=vite)](https://vitejs.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

基于 **Blender 4.2.9 LTS 和 Three.js WebGL 2** 的上海师范大学徐汇校区交互地图，覆盖桂林路 100 号与 81 号。当前场景含 **131 个校内楼体、128 个校外围景轮廓、129 个可搜索目的地和 129 条道路（178 处路口，0 冲突）**，并按 20 处街景全景校准 **2,891 棵行道树与景观树 + 52 棵垂柳**。建筑与道路根据本地校图、实景全景、卫星图及 OSM 数据建模，尺寸与位置含估绘。

**街景对照**　[v2.0 全校道路与行道树](docs/v2.0-roads-trees/compare.html) · [v1.6 七大地标与微景观](docs/v1.6-heroes/compare.html) · [v1.5 香樟苑、音乐厅、六教/二教与友好园](docs/v1.5-xiangzhang/compare.html) · [v1.4 正门、图书馆、教苑楼](docs/v1.4-streets/compare.html) · [v1.3 文苑楼和学思湖](docs/v1.3-east/compare.html)

![全校鸟瞰](docs/final/web-01-overview-day.png)

---

## 视觉成果展示（Visual Showcase）

| 视角 / 时段 | 渲染效果 | 视角 / 时段 | 渲染效果 |
|---|---|---|---|
| **桂林路 100 号正门（实景修复 + 对齐路口）** | ![正门](docs/final/web-02-gate-west.png) | **Blender Cycles 正门校名牌渲染** | ![Cycles正门](docs/final/blender-gate-west.png) |
| **中轴两校门与六教/数学楼片区** | ![中轴](docs/final/web-03-gate-east-central.png) | **东部学思湖与三教/外语楼/紫薇苑** | ![东部](docs/final/web-04-east-lake-halls.png) |
| **西部二教/化学实验楼/体化楼** | ![西部核心](docs/final/web-06-west-core.png) | **西部新老图/香樟苑/学生公寓群** | ![西部生活](docs/final/web-07-west-lib-living.png) |
| **黄昏光照预设 (`sunset`)** | ![黄昏](docs/final/web-09-sunset.png) | **夜景与路灯/窗灯预设 (`night`)** | ![夜景](docs/final/web-11-night.png) |

---

## 技术架构与工程管线（Tech Stack & Architecture）

```mermaid
flowchart LR
  A["OSM + 官方 2.5D 地图数据<br/>buildings.master.geojson / ground-2d.geojson"] --> B["Python NumPy/PIL<br/>无缝 PBR 贴图 & 牌匾生成"]
  A --> C["Blender 4.2.9 LTS 无头 bpy<br/>32 L1 精模 + L2/L3 分区 + 凹多边形坡顶 + Cycles AO"]
  B --> C
  C --> D["gltf-transform + Meshopt + WebP<br/>45 组 / 133 个多 LOD GLB (40.51 MB)"]
  D --> E["Three.js WebGL 2 实时引擎<br/>动态 LOD + 共享材质库 + PMREM 天空烘焙 + A* 导航"]
```

| 层级 | 核心技术栈 | 关键实现与工程亮点 |
|---|---|---|
| **Web 3D 渲染与交互** | Vite 6 · TypeScript 5.6 · Three.js 0.170 (`WebGL 2`) | `AgX` 色调映射、动态 `SkyEnvironmentBaker` PMREM 环境反射、4 时段预设（晴/黄昏/细雨/夜景）、3 档画质联动、零外部 CDN/字体/瓦片请求、**5.57 MB 离线单文件 HTML** |
| **无头 Blender 资产管线** | Blender 4.2.9 LTS (`tools/blender/`) · Python 3.12 · NumPy/PIL | 纯 Python 凹多边形内收扫掠四坡顶（[roof.py](tools/blender/lib/roof.py)）、Cycles UV2 AO 烘焙与校名牌保护（[bake_export.py](tools/blender/lib/bake_export.py)）、`porticos.json` 共享门廊几何/碰撞参数、`@gltf-transform` + `meshoptimizer` 压缩（[compress-glb.mjs](tools/compress-glb.mjs)） |
| **路网、碰撞与导航** | 129 条道路 · 178 处路口 · A* 多模态寻路 | `crossSection` 线段线性插值正交斑马线、黄色虚线校内主干道、多路复合曲线倒角补片（[ground.ts](src/scene/ground.ts)）、13 项重点门厅精确对齐断言、步行/骑行/飞行/驾车 **390 条路线全通** |
| **环境与生态** | `InstancedMesh` 树冠/树干/树池/车辆 · 东上澳塘港/学思湖/中日友好园 | **2,891 棵街景校准树木 + 52 棵沿河垂柳**、齐平花岗岩树池石框、alpha 镂空园林植被、校内停放车辆与 4 处标志性景观岛、九曲桥与亲水木平台 |

---

## 已完成的核心工作（`v1.0.0` → `v2.0`）

- **`v2.0` 全校道路与行道树街景校准**（[10 处走廊对照](docs/v2.0-roads-trees/compare.html) · [报告](docs/v2.0-roads-trees/README.md)）：
  - 对照 20 处 360° 街景全景与 `63510`，新增体化楼南侧法桐步道 `tihua-approach` 与 4 处庭院广场（`plaza-liujiao`、`plaza-admin-court`、`plaza-bowen`、`plaza-wujiao`），将校内 `main` 道路中线改为黄色虚线（零白黄重影）。
  - 重构 `environment.ts` 贴路缘种植 + 齐平花岗岩树池石框（`pitCurbMesh`），校准 22 条道路树种/株距（悬铃木、香樟、银杏、樱花），补齐 8 条支路 `vergeStreet` 绿带行道树，保留文苑大草坪等 6 处开敞禁种区并强制零树干压路面（**2,891 棵树木 + 52 棵垂柳**）；补建综合办公楼大圆形万寿菊/苏铁花坛环岛、桂林路正门东侧河滨花坛岛、六教南庭院 4 座环纹海枣树池与博文楼前 4 座木条纹盆景花箱。
- **`v1.6` 七大地标街景精修与庭院微景观**（[对照页](docs/v1.6-heroes/compare.html) · [报告](docs/v1.6-heroes/README.md)）：
  - 使用 Blender 4.2.9 LTS + Cycles UV2 AO 烘焙与新增专用 PBR/牌匾贴图，几何选边重建 **五教/旅游学院**（灰米水刷石 + 深红褐悬挑门头 + 木坡道）、**体化楼**（修正为 3F 红砖明黄肚板四坡顶 + 花岗岩左右柱墩门厅）、**三教**（米白平顶 + 砂岩四柱门廊 + 红陶框玻璃门）、**四教/文馨楼**（红陶砖 + 横条木百叶 + 转角玻璃楼梯塔）、**紫薇苑食堂**（奶油瓷砖女儿墙/宽壁柱 + 4 组屋顶不锈钢风帽），升级 **综合办公楼**（西侧两层八角切面深色玻璃中庭 + 7 级踏步 + 玻璃雨篷 + 赤陶腰线）与 **球类馆**（南立面五开间黑花岗岩柱墩、暖木格栅玻璃双开门、3×2 高窗与清晰「球类馆」匾额）。
  - 统一 `assets-src/landmarks/porticos.json` 共享门廊参数并新增 7 项入口对齐断言；补齐 **11 辆**校内静态停放车辆（`InstancedMesh` + OBB 碰撞）、五教花台与车位标线、四教 `P 文馨路停车场` 牌与花槽、紫薇苑西侧绿灰钢丝围栏；核实 `boiler-house` 与 `waibinlou` 重合面积已为 `0.00 m²`。
- **`v1.5` 香樟苑、音乐厅、六教/二教与友好园/二教圆形花坛**（[对照页](docs/v1.5-xiangzhang/compare.html) · [报告](docs/v1.5-xiangzhang/README.md)）：
  - 修复香樟苑约 55 m 入口错位、白瓷小砖圆角鼓楼与东广场报刊亭/黄伞布局；修复音乐厅精模 OBB 朝向反相；升级六教商学院与二教数理学院；补建 **二教门前圆形橘陶小砖雪松环岛花坛**（含木支撑架、alpha 镂空红檵木/雪松与两侧弧端粉花花带）及 **教师雕像背后的中日友好园小园林与腰形小湖**（降低前景绿篱完整露出「厚德 博学 求是 笃行」金铭，新增红柱紫藤花架凉亭、石灯笼、水杉/樱花/红枫、太湖石、荷叶荷花与亲水木平台）。
- **`v1.2` 内部路网纠偏与 `v1.3–v1.4` 东/西区核心精修**（[v1.4](docs/v1.4-streets/compare.html) · [v1.3](docs/v1.3-east/compare.html)）：
  - 按校方手绘导览图与卫星图重排东区/西北/西南内部道路（`0` 冲突），完成文苑楼、教苑楼、学思湖、九曲桥、陶行知像、正门及新图书馆专项精修。

1. **全校 259 栋 Master GeoJSON 建筑（45 组 / 133 个 GLB，共 40.51 MB）**：
   - **32 栋 L1/Hero 独立精模**：涵盖一教、档案馆、文苑楼、教苑楼群（3 栋）、霞棐剧院、音乐厅、音乐学院、学思湖六角亭、新老图书馆、5 号楼小红楼、西部会议中心、球类馆、综合办公楼、桂林路 100 号正门与 81 号东门，以及新增的 **14 栋重点地标**（二教、五教、六教商学院、数学楼、化学实验楼、体化楼、香樟苑、羽毛球馆、三教、四教文馨楼、紫薇苑食堂、外语南北大楼、文科实验楼）。
   - **102 栋 L2 校内分区建筑（5 个分区 × 3 LOD）+ 128 栋 L3 校外街区（2 个分区 × 2 LOD）**：宿舍楼配备真实 3D 阳台与屋顶构架，教学楼还原真实窗套与红砖立面。
   - **极限资产压缩**：16 套共享 WebP PBR 贴图仅 **0.13 MB**，全校 115 个多 LOD GLB 压缩后总计仅 **41.46 MB**（全资产共 **41.59 MB**）。
2. **全校道路错位与微尺度细节修复（含卫星图/实景校对）**：
   - **多路复合路口曲线倒角与全向斑马线**：新增 `compositeJunctionGeometry` 精确计算相邻路缘交点与二次贝塞尔倒角，彻底替换正门、冠生园路三岔口、钦州南路四向复合路口、东门三岔口与学思湖路口溢出的圆形补片；按 Google/Esri 卫星图补齐冠生园路东向、钦州南路四向及校内高频过街斑马线，并把体化楼南侧突兀黑沥青 `w-mid` 改回院内步道。
   - **6 座次级与学生生活区校门 Blender 精模 + 全校入口/屋顶/生活细节**：新增学人路西门（西部学生生活区大门）、钦州南路南门、东北小门、北桥门、南桥门、师大新村家属门（含砖石柱灯、铁艺门扉、瓷砖门卫室与弧形蓝顶雨篷）；修复三教（暖红坡顶+采光天窗+北向正门柱廊，远离学思湖）与香樟苑东广场（红底门面+「香樟苑」牌匾+黄色遮阳伞餐饮区+报刊亭）；全校 102 栋 L2 楼宇自动朝向最近校道加装门厅雨篷，东区宿舍全换卫星图同款红瓦坡顶，西区宿舍屋顶增设太阳能热水器阵列，并补充学思湖迎客石碑/双球园灯、弧形蓝顶自行车棚、桂林路公交站台与校内导览图牌。
   - 修复 `crossSection` 离散采样导致的斑马线斜错与黄色边线锯齿，对齐 `east-ns`、`lab-court`、`garden-loop`、`north-bridge-walk` 4 处断头路端；修复 Cycles AO 烘焙覆盖 `sign_gate_west` 校名牌贴图问题。
3. **P0 基线 vs `v1.0.0` 实测对比**：

| 指标 | P0 基线（旧单文件） | `v1.0.0` 完整版 |
|---|---|---|
| Blender 建模建筑 | 0 栋（代码方盒子） | **262 栋（32 L1 + 102 L2 + 128 L3）** |
| 全校鸟瞰性能 | `mid`: 241 calls / 1,115,022 tris / 6 ms | `low`: 356 calls / 939,596 tris (2 ms) · `mid`: 356 calls / 1,204,196 tris (3 ms) · `high`: 379 calls / 2,277,342 tris (3 ms) |
| 布局与回归校验 | 127 道路 / 0 冲突 | 127 道路 / 181 路口 / 0 冲突 / 390 条导航全通 / 11 视角 **0 JS/WebGL 报错** |

---

## 当前缺陷分析与后续改进方向（Known Limitations & Roadmap）

本版本已达到桌面端全校完整导览的交付标准，但在渲染预算、微尺度几何与移动端体验上仍存在以下客观局限，也是后续 `v1.1+` 迭代的核心方向：

1. **渲染预算与 Draw Call 瓶颈**：`low`（939k tris / 356 calls）与 `mid`（1.20M tris / 356 calls）虽在桌面端单帧仅 `2-3 ms`，但距移动端/核显严苛预算（`mid <= 60 万`、`low <= 25 万`、`calls <= 150`）仍有差距，主因是 2,205 棵树冠顶点数较高与 L2 分区块 LOD 切换距离偏宽。后续可收紧 LOD 阈值、细分视锥剔除子块、对同类宿舍改用 GPU Instancing。
2. **微尺度细节与地形高差缺口**：建筑轮廓与层高源自 OSM + 官方 2.5D 图 + 256 张实拍照片合成（非倾斜摄影测绘）；102 栋 L2 建筑缺少首层商铺门脸、室外连廊、自行车棚、密集外挂空调与精细看台座椅，场地也采用统一 `y = 0` 平面。[xuhui-vs-scene-report.md](official-data/xuhui-vs-scene-report.md) 中仍有 24 条次要附楼/退台待核对项。后续将逐步补齐微高差、桥坡与高频生活区细节。
3. **光照 AO 与后期管线局限**：为将共享资产控制在 42 MB 内，L2/L3 分区块未烘焙单栋独立 Cycles UV2 AO 贴图，体块转折阴影相比 L1 略平；实时渲染尚未引入屏幕空间环境光遮蔽（`N8AO`/`GTAO`）、近景软阴影（`PCSS`）与夜景窗灯选择性辉光（Bloom）。后续可在 `mid`/`high` 档接入轻量后期链。
4. **复杂城市多路交汇与动态生态**：3 条及以上城市主干道复合路口仍沿用质心圆形补片，局部锐角街角精度有限；目前校园内车辆、行人与水波交互仍以静态要素为主。后续计划改用多边形倒角路口与轻量动态校车/行人实例化。
5. **首屏传输、移动端交互与室内导览**：`mid`/`high` 首次加载需拉取十余 MB GLB，移动端尚未适配双指手势与虚拟摇杆漫游，且导航止步于楼栋室外入口。后续将推进视距分级流式加载、KTX2 超压缩与离线 Service Worker 缓存（目标首屏 `< 5 MB`），并探索触控 UI 与楼内楼层导览。
6. **开源自动化部署与社区纠错**：目前尚未配置 GitHub Actions 自动构建部署在线预览（GitHub Pages / Cloudflare Pages）及师生纠错 Issue 模板，后续将随 `v1.1` 一并补齐。

---

## 快速开始与常用命令（Quick Start）

```bash
# 1. 安装依赖并启动开发服务器
npm install
npm run dev

# 2. 类型检查与生产构建（输出到 dist/）
npm run build

# 3. 布局冲突、场景回归与官方数据核对
npm run validate
npm run check:scene
npm run report

# 4. （可选）从 Blender 4.2.9 LTS 重建并压缩全校资产
python -X utf8 tools/blender/build_all.py --batch final-release
npm run assets:p3c
```

### 核心快捷键
- **鸟瞰 / 漫游**：左键旋转、右键平移、滚轮缩放；按 `G` 打开地标直达搜索；按 `M` 开合小地图；按 `P` 沿 A* 路线自动巡航；`1-4` 切换步行/骑行/飞行/驾车；`V` 切换一/三人称；`H` 隐藏 UI、`F` 全屏。

---

## 相关文档与开源协议（Docs & License）

- 完整版验收报告：[docs/RESULT.md](docs/RESULT.md)
- 项目路线图与阶段记录：[docs/ROADMAP.md](docs/ROADMAP.md)
- 多 Agent 协作与接口契约：[docs/COLLAB-STATUS.md](docs/COLLAB-STATUS.md)
- 视觉规范与色板：[docs/ART-BIBLE.md](docs/ART-BIBLE.md) · [art/palette.json](art/palette.json)

**开源协议**：本项目源代码、Blender 程序化建模脚本及原创生成纹理/模型采用 **[MIT License](LICENSE)** 开源；底图矢量轮廓依据 OpenStreetMap 贡献者数据（**ODbL 1.0**），校方参考信息仅用于校园导览还原。
