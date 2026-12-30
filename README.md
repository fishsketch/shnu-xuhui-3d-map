# 上海师范大学徐汇校区 3D 实景校园地图 · SHNU Xuhui 3D Campus Map

[![Three.js](https://img.shields.io/badge/Three.js-0.170-000000?logo=threedotjs)](https://threejs.org/)
[![Blender](https://img.shields.io/badge/Blender-4.2.9%20LTS-F5792A?logo=blender)](https://www.blender.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.0-646CFF?logo=vite)](https://vitejs.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

基于 **Blender 4.2.9 LTS 无头程序化建模 + Three.js WebGL 2 实时渲染** 打造的上海师范大学徐汇校区（桂林路 100 号西部 & 桂林路 81 号东部）1:1 高还原 3D 交互校园地图。全校 **262 栋 3D 建筑**（32 栋 L1/Hero 独立精模 + 102 栋 L2 分区精修楼宇 + 128 栋 L3 周边街区）、2,205 棵有机多瓣树木、127 条对齐路网与 390 条 A* 多模态导航路径全部本地自托管运行，零外部 CDN 依赖。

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
  C --> D["gltf-transform + Meshopt + WebP<br/>115 个多 LOD GLB 41.46 MB + 贴图 0.13 MB"]
  D --> E["Three.js WebGL 2 实时引擎<br/>动态 LOD + 共享材质库 + PMREM 天空烘焙 + A* 导航"]
```

| 层级 | 核心技术栈 | 关键实现与工程亮点 |
|---|---|---|
| **Web 3D 渲染与交互** | Vite 6 · TypeScript 5.6 · Three.js 0.170 (`WebGL 2`) | `AgX` 色调映射、动态 `SkyEnvironmentBaker` PMREM 环境反射、4 时段预设（晴/黄昏/细雨/夜景）、3 档画质联动、零外部 CDN/字体/瓦片请求 |
| **无头 Blender 资产管线** | Blender 4.2.9 LTS (`tools/blender/`) · Python 3.12 · NumPy/PIL | 纯 Python 凹多边形内收扫掠四坡顶（[roof.py](tools/blender/lib/roof.py)）、Cycles UV2 AO 烘焙与校名牌保护（[bake_export.py](tools/blender/lib/bake_export.py)）、`@gltf-transform` + `meshoptimizer` 压缩（[compress-glb.mjs](tools/compress-glb.mjs)） |
| **路网、碰撞与导航** | 127 条道路 · 181 处路口 · A* 多模态寻路 | `crossSection` 线段线性插值正交斑马线、平行四边形贴边路口补片（[ground.ts](src/scene/ground.ts)）、分轴碰撞与滑墙、步行/骑行/飞行/驾车 390 条路线全通 |
| **环境与生态** | `InstancedMesh` 树冠/树干/树影 · 东上澳塘港水系 | 2,205 棵有机多瓣树木 + 54 棵沿河垂柳、桂林路 3D 绿篱与导向箭头、花岗岩驳岸与白石柱栏杆桥 |

---

## 已完成的核心工作（`v1.0.0` 完整版）

1. **全校 262 栋建筑 Blender 3D 化**：
   - **32 栋 L1/Hero 独立精模**：涵盖一教、档案馆、文苑楼、教苑楼群（3 栋）、霞棐剧院、音乐厅、音乐学院、学思湖六角亭、新老图书馆、5 号楼小红楼、西部会议中心、球类馆、综合办公楼、桂林路 100 号正门与 81 号东门，以及新增的 **14 栋重点地标**（二教、五教、六教商学院、数学楼、化学实验楼、体化楼、香樟苑、羽毛球馆、三教、四教文馨楼、紫薇苑食堂、外语南北大楼、文科实验楼）。
   - **102 栋 L2 校内分区建筑（5 个分区 × 3 LOD）+ 128 栋 L3 校外街区（2 个分区 × 2 LOD）**：宿舍楼配备真实 3D 阳台与屋顶构架，教学楼还原真实窗套与红砖立面。
   - **极限资产压缩**：16 套共享 WebP PBR 贴图仅 **0.13 MB**，全校 115 个多 LOD GLB 压缩后总计仅 **41.46 MB**（全资产共 **41.59 MB**）。
2. **全校道路错位与视觉 Bug 修复**：
   - 修复 `crossSection` 离散采样导致的斑马线斜错与黄色边线锯齿，改用精确线性插值与垂线投影。
   - 用严格贴合路缘的 `parallelogramPatchGeometry` 替换正门等十字路口溢出的暗色大圆盘，消除压盖盲道与人行道问题；对齐 `east-ns`、`lab-court`、`garden-loop`、`north-bridge-walk` 4 处断头路端。
   - 修复 Cycles AO 烘焙覆盖 `sign_gate_west` 校名牌贴图的 Bug，恢复正门金色「上海师范大学」匾额；实现凹多边形扫掠四坡顶并修正历史红砖楼泛黄问题。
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
