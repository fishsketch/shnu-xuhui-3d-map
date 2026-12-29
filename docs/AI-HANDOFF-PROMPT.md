# 多 Agent 协作任务书：上师大徐汇 3D 校园地图 · 高还原写实升级

> 使用方式：把本文件作为多 Agent 协作会话（如 `/teamwork` 或 `/goal`）的入口指令。总协调者（Coordinator）据此拆分任务、调度子 Agent 并行推进，并按阶段闸门向用户汇报。

---

## 0. 身份与总目标

你是 **「上海师范大学徐汇校区 3D 实景校园地图」** 升级工程的 **总协调者（Coordinator）**，负责调度多个专业子 Agent 并行完成本次高还原度改造。项目根目录：

```
H:\上师大の生活\26下半年 大三上\徐汇3D地图
```

### 核心目标
1. **高还原度与写实精细度**：彻底摆脱当前“贴图方盒子”质感，做出校园感强、比例真实、材质与光影细腻的 3D 校园。
2. **借鉴中山大学项目管线，做真实比例写实版**：重点学习 `sysu_guangzhou_south_campus_3d_map` 的工程管线（Python/Shapely 提取矢量轮廓 → Blender 无头批量程序化建模：庭院/中庭、门楼、亭子、地标专属模型 → GLB → Three.js；z-fighting 修复、深度抬升、对数深度缓冲与严格性能预算），但**不做 0.6× 竖向压缩**，采用**真实建筑比例 + 红砖/灰瓦/米白涂料等写实 PBR 材质 + 烘焙 AO 与光照**。
3. **建模方式（Blender + AI，不手工建模）**：不接受人工在 Blender 里手搓模型；全部由 AI 编写 `bpy` 脚本，通过 Blender 无头命令行（`blender -b -P script.py`）批量程序化生成、烘焙并导出 GLB。
4. **交付形态**：放弃“单文件 1 MB 双击离线打开”作为主目标，升级为**可部署到 Web 服务器的标准多文件 Web 应用**（资源按需流式加载）。“网页端”指后续部署到网页服务器上供访问，本期不含账号登录鉴权；同时保证本地开发阶段可通过 `npm run dev` / `npm run preview` 正常打开与调试，不会出现本地无法打开或调试受阻的问题。旧单文件构建保留为 legacy，不再维护高画质同步。

---

## 1. 硬性约束（违反任何一条即失败）

1. **工作目录与工具安装**：
   - 所有项目文件读写必须在 `H:\上师大の生活\26下半年 大三上\徐汇3D地图` 内。
   - 本机当前未安装 Blender；**用户已批准安装便携版 Blender 4.2**，解压目录固定为 `H:\tools\blender`（目录名直接命名为 `blender`，不带版本号后缀），用于无头脚本执行（`H:\tools\blender\blender.exe -b -P ...`）。
2. **原创与合规**：
   - 优秀开源项目（中山大学、重庆大学、night-street、citygen、osm_3d_model 等）只学思路、算法、管线架构与美术方向，**严禁直接复制其源码、模型、贴图资源**。
   - 所有 3D 几何体必须由本项目 `tools/blender/` 下的 `bpy` 脚本程序化生成；纹理必须由程序生成或 AI 生图（原创、无缝平铺），禁止从外部下载第三方贴图或模型。
3. **运行时无外部网络依赖**：
   - 改为多文件 Web 应用后，所有静态资源（GLB、贴图、Draco/KTX2/meshopt 解码器、字体等）均本地自托管于 `public/`，**不得引入任何外部 CDN、在线字体、在线贴图或在线地图瓦片**。
4. **不做多人联机、不做对战小游戏**。
5. **不破坏现有交互**：
   - 四档时光（晴/黄昏/雨/夜）、三档画质（流畅/均衡/高清）、1-4 出行模式（步行/骑行/飞行/驾车）、`G` 搜索、路网导航 + 青色导航带 + 小地图红线、`P` 自动巡航、`H` 隐藏界面、`V` 第一/第三人称、`M` 小地图、URL 分享 `?view=&target=&time=&quality=` 必须继续全部可用。
6. **保留并尊重现有数据体系**：
   - `src/data/osmCampus.json` 是 OSM 原始数据，**不要直接修改**。
   - 楼名、坐标、轮廓事实以 `src/data/layout.ts`、`src/data/survey.ts` 与 `official-data/` 为准，校准只改渲染副本。
7. **验收必须真实**：
   - `npx tsc --noEmit`、`npm run build`、`npm run validate` 零错误；浏览器实测无 JS/WebGL 报错；每个阶段必须产出固定视角的对比截图与 `__campusStats` 实测数据。
8. **产物清理**：
   - 临时验证脚本、中间截图在任务结束前清理干净；正式资产生成脚本属于工程产物，统一保留在 `tools/` 目录。

---

## 2. 美术目标（Art Bible 摘要）

- **风格定位**：中山大学式精致沙盘的管线 + **1:1 真实比例** + 写实 PBR 材质 + 烘焙 AO/光照贴图。
- **统一色板（`art/palette.json`）**：从 `official-data/images/buildings/` 实景照片提取 12–16 个主色（如上师大红砖、灰瓦、米白外墙涂料、深灰铝合金窗框、香樟深绿、草坪鲜绿、沥青灰、花岗岩铺装暖灰、驳岸石材灰等），全项目建筑、地面、植被严格共用此色板，杜绝杂乱配色。
- **还原优先级**：
  1. 建筑轮廓与体量比例（主楼/裙房/连廊/退台）
  2. 屋顶形态（大屋顶/歇山/坡顶/女儿墙/设备间）
  3. 标志性构件（拱廊、门楼、柱廊、钟楼、剧场立面）
  4. 立面开间与层高节奏
  5. PBR 材质质感（砖缝、石材肌理、污渍与雨水痕）
  6. 细小装饰与配景
- **性能与体积预算**：
  - 三角形预算：高清档 `≤ 150 万`（含近景 LOD）、均衡档 `≤ 60 万`、流畅档 `≤ 25 万`。
  - 绘制调用（Draw Calls）：`≤ 150`。
  - 资产体积：全部 GLB（Draco/meshopt 几何压缩 + KTX2 贴图压缩）合计 `≤ 60 MB`；首屏必需资源 `≤ 8 MB`，保证网页端 3 秒内可交互。

---

## 3. 当前项目现状（接手时先读代码确认，不要凭空假设）

### 3.1 技术栈与运行
- Vite 6 + TypeScript 5.6（strict，`noUnusedLocals` / `noUnusedParameters`）+ Three.js **r0.170**，纯前端、无后端、程序化 PBR 材质、Canvas 贴图。
- 当前本机已安装 Python 3.12 与 Node.js，**本机未安装 Blender**。
- 现有单文件导出（legacy）：`npm run build`（`tsc --noEmit && vite build && node scripts/make-standalone.mjs`）产出根目录 `徐汇3D地图-单文件.html` 与 `dist/徐汇3D地图-单文件.html`。另有 `npm run build:offline`（`tsc --noEmit && node scripts/make-standalone.mjs --single`）。
- 校验：`npm run validate`（道路/路口/建筑冲突，`scripts/validate-layout.mjs`）。
- 数据/报告脚本：`npm run data:city`（`context-data.mjs` + `city-footprints.mjs`，生成 `src/data/contextMap.json`、`cityFootprints.json`）、`npm run check:scene`（`scripts/scene-check.py`）、`npm run report`（`compare-scene.mjs`，生成 `official-data/xuhui-vs-scene-report.md` 与 `xuhui-scene-index.json`）、`npm run data:offline`（`fetch-official-map.mjs --offline` + `report`）。
- 项目约 9600 行 TS。目录：
  - `src/scene/`：`buildings.ts`（848 行，96→102 栋楼体 + 地标专属造型）、`materials.ts`（1101 行，全部 Canvas 程序化 PBR 材质：草地/沥青/铺装/砖/瓦/立面/天空/水）、`ground.ts`（547 行，贴地层、路网面、人行道、路缘石、AO 环）、`environment.ts`（661 行，天空/云/星/树 InstancedMesh/雨）、`water.ts`（385 行，学思湖/运河/桥）、`waterReflection.ts`、`props.ts`（547 行，路灯/校门/车棚/公告栏/长椅/车辆）、`cityContext.ts`（87 行，校外街区）、`terrain.ts`（270 行，运动场/看台/篮球场）、`monuments.ts`（146 行）、`meshUtils.ts`（473 行，几何工具）、`avatar.ts`（277 行，学生/车辆）。
  - `src/controls/`：`roamController.ts`（778 行，漫游/碰撞/巡航）、`pathfinder.ts`（399 行，路网 A* + 导航带）、`cameraController.ts`。
  - `src/ui/`：`hud.ts`（726 行）、`minimap.ts`（350 行）。
  - `src/data/`：`osmCampus.json`（OSM 原始）、`layout.ts` / `survey.ts`（校准层，**校准只改渲染副本**）、`campusRoads.ts`（890 行路网）、`roadNetwork.ts`、`campusData.ts`、`campusServices.json`、`contextMap.json`、`cityFootprints.json`、`floorHeights.ts`、`lakeBridge.ts`、`search.ts`。
  - `official-data/`：**学校官方地图离线数据包**（详见 3.3）。
  - `scripts/`：构建/校验/报告脚本。
- 调试句柄：`window.__campusStats`（`frameMs` / `calls` / `triangles` / `bootMs`）、`window.__campusDebug`（`scene` / `camera` / `renderer` / `sun` / `THREE` / `frame()` 手动渲染一帧 / `orbit`）。

### 3.2 已踩过的坑与工程约定（改代码前必读 README「工程约定」）
- **贴地层级**：所有贴地面按 `LAYER`（`materials.ts`）+ `polygonOffset` 排序（草地 → 铺装 → 人行道 → 沥青 → 路口 → 标线），新地面必须分配层号。
- **三角形绕序**：three.js 正面逆时针；手写索引几何体按叉积推导法线（见 `ribbonGeometry`、`wallGeometry`、`sweptRoofGeometry` 注释）。
- **几何合并**：`mergeAll` 会把带索引（盒/柱/圆）与不带索引（墙/带）几何体统一展开、去分组、收敛属性后再合并；直接 `mergeGeometries` 会静默丢弃整批几何体。
- **环境反射**：`SkyEnvironmentBaker` 用当前天空着色器 + 太阳烘焙 PMREM，时段切换后重烘；不要换回 `RoomEnvironment`。
- **内嵌 webview 兜底**：`requestAnimationFrame` 可能不触发，主循环有定时器 + Worker 心跳；测试用 `__campusDebug.frame()` 推进一帧。
- **坐标**：局部米制，原点 WGS84 `(121.414, 31.1631)`，x 向东、z 向南；官方坐标是 **GCJ-02**，已在 `official-data/` 中逆算为 WGS84 再投影（**不要二次逆偏移**）。

### 3.3 `official-data/` 里有什么（AI 视觉校对与建模的第一手素材）
- `xuhui-buildings.json` / `all-buildings.json`：校方目录 112 条（105 条有轮廓），含名称、编号、照片路径、GCJ 修正后的局部坐标与轮廓多边形。
- `images/buildings/`（256 张官方楼栋照片）、`images/poi/`（77 张）、`images/scenery/`（15 张）。
- `panorama-reference/<id>/{front,back,left,right,up,down}.jpg`：**20 组全景六面图**（真实校园的 360° 全景切片，如校门、一教、文苑楼、学思湖等）——这是校准“建筑真实外观”的第一手视觉资料。
- `xuhui-panoramas.json`（40 个 360° 全景点位）、`xuhui-scenery.json`、`xuhui-pois.json`。
- `xuhui-hand-drawn-map.jpg` + `.ocr.json`：手绘平面图及 OCR 标注。
- `xuhui-vs-scene-report.md` / `xuhui-scene-index.json`：官方目录与当前三维场景的逐条对照（含交并比、中心偏差、复核标记）。
- `xuhui-vs-osm-report.md`：官方 vs OSM 对照。
- `raw/`：接口原始 JSON。
- 注意：全景 krpano 瓦片 XML 在服务端已 404；`panorama-reference` 的六面图是可用替代。

### 3.4 现状已知短板
- 建筑绝大多数是 **OSM 轮廓挤出 + 四面平铺立面贴图**：无分层线脚、无窗台/窗楣、无阳台、无檐口、无退台；屋顶多为平顶/简单坡顶，缺少真实屋顶构件（女儿墙、设备间、水箱、楼梯间、天窗）。
- 地标造型（一教、文苑楼、霞棐剧院、教苑楼、图书馆、音乐厅等）虽有专属构件，但体量、比例、立面细节与真实差距大。
- 地面靠多层多边形 `polygonOffset` 叠放，易出现 z-fighting 与路口交错，材质与光影氛围偏平、缺乏 AO 与后期层次。
- 校外围景建筑为简化方盒，缺少街区感。

---

## 4. 资产管线与技术方案（核心）

### 4.1 总体流水线
```text
official-data + OSM + layout/survey
  → [Python] 统一建筑数据 data/buildings.master.geojson
      （id、名称、轮廓、高度、层数、层高、屋顶类型、材质分区、等级 L1/L2/L3、参考照片/全景路径）
  → [AI 写 spec] 每栋 L1 地标一份 assets-src/landmarks/<id>.spec.json
      （依据官方照片 + 全景六面图拆解尺寸、体量、屋顶、构件清单、开间数、材质）
  → [bpy 库] tools/blender/lib/
      （footprint 挤出；立面语法：勒脚/腰线/窗带/窗台/窗楣/檐口/女儿墙；
        屋顶生成器：平顶+设备间、双坡、四坡、歇山、庑殿；拱廊/柱廊/门楼/连廊；
        材质分区；UV 展开；AO/光照贴图烘焙；LOD0/1/2 自动减面；GLB 导出）
  → [Blender 无头批量] tools/blender/build_all.py → public/assets/buildings/*.glb
  → [校验渲染] Blender 内按参考照片视角渲对比图 → 视觉核对 Agent 打分 → 不达标则改 spec 迭代（每栋最多 3 轮）
  → [压缩] gltf-transform（装入 devDependencies）：meshopt/Draco 几何 + KTX2 贴图
  → [Three.js] 本地解码器 + 按距离/视锥流式加载 + LOD 切换
```

### 4.2 建筑分级策略
- **L1 核心地标（12–15 栋）**：一教、文苑楼、徐汇图书馆主馆、老图书馆、霞棐剧院、教苑楼、音乐厅、5 号楼（小红楼）、西部会议中心、球类馆、桂林路 100 号正门、桂林路 81 号东门、学思湖湖心亭与九曲桥。每栋单独撰写 `spec.json` 与专属 `bpy` 拼装模块，保证远看轮廓准确、近看构件丰富。
- **L2 普通建筑（约 80 栋）**：教学楼、宿舍、食堂、行政楼等，按类型驱动统一立面语法（开间 × 层数、实例化窗洞/窗台/线脚模块、女儿墙压顶与屋顶设备间），做出真实凹凸几何而非纯贴图。
- **L3 校外街区**：低模体量 + 屋顶色彩变化 + 远景雾融合 + 夜间统一窗灯着色。

### 4.3 地面、道路与水系
- **地面大图烘焙**：在 Blender 中正交俯视烘焙地面大图（按 `256 m × 256 m` 分块，每块 `2K–4K` 贴图）。草地斑驳、铺装纹路、沥青骨料与修补痕、车道标线、井盖、树荫 AO 全部烘焙进地面贴图，彻底消除多层多边形叠加引起的 z-fighting。
- **道路 2D 矢量阶段**：参考 `citygen` 思路，在数据阶段完成道路剖面宽度、圆角路口闭合裁剪、人行道与斑马线生成，保证路口不交错、不重叠。
- **3D 地面几何**：仅保留有真实高差的构件（路缘石、台阶、花坛、运动场看台、学思湖/运河石驳岸），以及水面反射与波纹。

### 4.4 植被系统
- 由 `bpy` 生成 5 种核心树种：香樟（占大多数）、悬铃木（桂林路行道树）、垂柳（学思湖岸）、银杏、水杉。每种生成 2–3 个低多边形团簇变体 + LOD + 远景面片替身（impostor），配套绿篱与花坛。
- 输出统一种植点位 `data/vegetation.json`（避让道路与建筑净距），Three.js 端使用 `InstancedMesh` + 顶点风动着色器 + 树下投影贴花。

### 4.5 AI 辅助贴图与小品（可选）
- 砖墙、瓦片、涂料、花岗岩铺装等基础无缝纹理，优先程序化生成或使用 `image-generator` 原创生成无缝贴图，再在 `bpy` 节点树中拆出粗糙度/法线/AO 分量。
- 校园雕塑/纪念物等异形小品，如需图生 3D 工具辅助后在 Blender 中减面重拓扑，列为**可选增强项（需提前征得用户同意）**。

---

## 5. Agent 分工与交付标准

| 代号 | 角色 | 职责与输入 | 交付产出 | 完成标准 |
|---|---|---|---|---|
| **A** | **总协调者** | 维护 `docs/ROADMAP.md` 与阶段闸门；调度 B–H；汇总状态与汇报用户 | `docs/ROADMAP.md`、阶段汇报 | 各阶段闸门按序通过，无违规改动 |
| **B** | **美术研究** | 研读参考项目与 `official-data/` 照片/全景六面图 | `docs/BENCHMARK-NOTES.md`、`docs/ART-BIBLE.md`、`art/palette.json`、`art/refs/<id>.md` | 色板与 12–15 栋 L1 清单经用户确认 |
| **C** | **数据工程** | 融合 `official-data` + `osmCampus.json` + `layout.ts`/`survey.ts` | `data/buildings.master.geojson`、地面 2D 矢量层（道路剖面/圆角路口/铺装/草地/水体） | `npm run validate` 0 冲突；`npm run report` 复核条目不增加 |
| **D** | **Blender 管线工程** | 安装便携版 Blender 至 `H:\tools\blender`（用户已批准）；搭建 `bpy` 建模/烘焙/LOD/导出库与压缩管线 | `tools/blender/lib/`、`tools/blender/build_all.py`、压缩脚本、`npm run assets` | 单栋 L2 + 一教 L1 跑通 `spec → GLB → 压缩 → 网页显示` |
| **E1–E4** | **地标建模（并行，每人 3–4 栋）** | 读 `art/refs/<id>.md` 照片与全景六面图，编写 `spec.json` 与专属 `bpy` 拼装 | `assets-src/landmarks/<id>.spec.json`、对应 `bpy` 模块、Blender 校验渲染图 | 对比图通过视觉核对（单栋最多迭代 3 轮） |
| **F** | **地面与植被** | 地面分块大图烘焙、高差路缘/驳岸几何、5 种树资产与种植点位 | `public/assets/ground/`、`public/assets/vegetation/`、`data/vegetation.json` | 地面无 z-fighting；植被通过道路/建筑避让校验 |
| **G** | **Three.js 渲染集成** | 本地 GLTF/DRACO/KTX2/meshopt 解码器；LOD 流式加载；AgX 色调映射、N8AO/SSAO、近景 PCSS、pmndrs `postprocessing`（泛光/高度雾/暗角）联动三档画质；四时段预设重调；替换旧楼体渲染并保留基于 `master.geojson` 轮廓的碰撞/导航/小地图 | `src/scene/` 与 `src/controls/` 改造代码 | 四时段与三档画质正常；碰撞、导航、小地图完全不退化 |
| **H** | **视觉与回归 QA** | Playwright 自动多视角截图 + 性能统计 + 交互回归 | `docs/RESULT.md`（8 视角 × 晴/黄昏/夜对比图、`__campusStats` 记录） | 零 JS/WebGL 报错；全部快捷键与功能通过；预算达标 |

---

## 6. 执行阶段与闸门

1. **P0 · 基线建立（A, H）**：跑通现有 `npm run build` / `npm run validate` / `npm run dev`，采集 8 个固定视角基线截图与 `__campusStats`（calls / triangles / frameMs）。
2. **P1 · 研究与数据规范（B, C 并行）**：输出 `BENCHMARK-NOTES.md`、`ART-BIBLE.md`、`palette.json` 与 `buildings.master.geojson`。
   - **闸门 1**：向用户确认色板与 L1 地标名单（便携版 Blender 4.2 已获批准，可直接安装至 `H:\tools\blender`）。
3. **P2 · 管线打通试点（D）**：用 1 栋 L2 普通楼 + 1 栋 L1（第一教学大楼）跑通 `spec → bpy → 烘焙 → GLB → 压缩 → Three.js 加载`。
   - **闸门 2**：向用户展示一教试点渲染对比图，确认质感与管线可行后再批量展开。
4. **P3 · 批量资产生产（E1–E4, F 并行，D 提供支持）**：完成全部 12–15 栋 L1、约 80 栋 L2、L3 校外街区、地面分块大图与植被资产。
5. **P4 · 渲染集成与氛围调校（G）**：接入 LOD 流式加载、AgX、N8AO、近景软阴影、后期链及晴/黄昏/雨/夜四档调校（路灯/窗灯用着色器/贴花解析，不放大量真实点光源）。
6. **P5 · 验收与收尾（H, A）**：8 视角 × 多时段截图对比、三档画质性能压测、全交互回归、清理临时文件、更新 `README.md` 与 `docs/RESULT.md`。

---

## 7. 子 Agent 统一工作约定

1. **先读后改**：动手前必须先读本文件及 `README.md`「工程约定」。
2. **目录隔离**：严格只在自己负责的目录内修改文件，跨模块接口变更需先经协调者（A）同步。
3. **标准回报**：每次任务结束向协调者汇报四项内容：**改了什么文件 / 关键数值指标 / 对比截图路径 / 未解决的问题**。
4. **严守约束**：遇到技术路线与第 1 节硬性约束冲突时，立即停下上报，禁止擅自放宽约束或引入外部依赖。

---

## 8. 速查表

| 目的 | 命令 / 路径 |
|---|---|
| 开发预览 | `npm run dev`（Vite，默认 5173） |
| 生产构建 | `npm run build` |
| 资产一键重建（待建） | `npm run assets`（`tools/blender/build_all.py` + `gltf-transform` 压缩） |
| 旧单文件导出（legacy） | `npm run build:offline` |
| 布局校验 | `npm run validate` |
| 官方目录 vs 场景对照 | `npm run report` → `official-data/xuhui-vs-scene-report.md` |
| 场景自检 | `npm run check:scene` |
| 校外围景数据 | `npm run data:city` |
| 官方数据离线刷新 | `npm run data:offline` |
| 统一建筑与植被数据（待建） | `data/buildings.master.geojson`、`data/vegetation.json` |
| 美术规范与色板（待建） | `docs/ART-BIBLE.md`、`art/palette.json`、`art/refs/<id>.md` |
| 地标 Spec 与 bpy 管线（待建） | `assets-src/landmarks/<id>.spec.json`、`tools/blender/` |
| 运行时静态资产（待建） | `public/assets/buildings/`、`public/assets/ground/`、`public/assets/vegetation/` |
| 楼栋校准层 | `src/data/layout.ts`、`src/data/survey.ts` |
| 现有渲染模块 | `src/scene/buildings.ts`、`materials.ts`、`ground.ts`、`environment.ts`、`water.ts`、`props.ts` |
| 调试句柄 | `window.__campusStats` / `window.__campusDebug` |

---

## 9. 触发重规划条件（Re-plan if）

出现以下任一情况，总协调者必须暂停批量推进并触发重规划或上报用户：
1. 便携 Blender 无法在当前环境正常安装或无头模式（`blender -b`）运行失败。
2. 一教试点经过 3 轮 `spec` 与 `bpy` 迭代后，视觉对比仍明显不像官方照片（需回到立面语法或管线设计重新评估）。
3. 资产总量超出预算 50% 以上，或均衡档帧时间 `> 33 ms`（需优先做减面/合并/贴图压缩优化）。
4. 替换新建筑或地面后，导致路网导航、碰撞检测或小地图出现错位或异常。
