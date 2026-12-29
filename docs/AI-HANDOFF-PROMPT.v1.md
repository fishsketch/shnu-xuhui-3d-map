# 交给执行 AI 的任务 Prompt：上师大徐汇 3D 校园地图 · 还原度与精细度提升

> 使用方式：把本文件全文作为新会话的第一条用户消息发给执行 AI。执行 AI 应直接在本项目文件夹内工作。

---

## 0. 你的身份与唯一目标

你是接手 **「上海师范大学徐汇校区 3D 实景校园地图」** 的 3D 工程 + 美术负责人。项目在：

```
H:\上师大の生活\26下半年 大三上\徐汇3D地图
```

**用户的核心不满：当前地图“非常不还原”。** 建筑像贴了窗户贴图的方盒子，屋顶、立面、材质、植被、道路、地面、地标细节、光影都明显粗糙，与真实上师大徐汇校园差距很大。

**你的目标：先研究下面列出的优秀开源项目，提炼它们的真实做法，然后对当前项目做一次系统性的“还原度 + 精细度”升级。** 不是堆功能，是让画面和空间体验更接近真实校园。

---

## 1. 硬性约束（违反任何一条即失败）

1. **只在项目文件夹内工作**：所有读写都在 `H:\上师大の生活\26下半年 大三上\徐汇3D地图` 内；不要碰其他文件夹。
2. **所有代码、着色器、UI、模型、材质 100% 原创**：可以**学习**下面优秀项目的思路、架构、算法、美术方向，但**严禁**直接复制它们的源码、资源、贴图、模型文件。所有几何体和纹理必须在本项目内程序化生成（或从 `official-data/` 的官方照片/全景里取经后原创重绘）。
3. **不引入需要联网的运行时依赖**：地图必须离线可用（双击 `徐汇3D地图-单文件.html` 即可打开），不要用外部 CDN、在线字体、在线贴图、在线地图瓦片。
4. **不做多人联机、不做对战小游戏**。
5. **不破坏现有交互**：四档时光（晴/黄昏/雨/夜）、三档画质（流畅/均衡/高清）、1-4 出行模式（步行/骑行/飞行/驾车）、`G` 搜索、路网导航 + 青色导航带 + 小地图红线、`P` 自动巡航、`H` 隐藏界面、`V` 第一/第三人称、`M` 小地图、URL 分享 `?view=&target=&time=&quality=` 必须继续全部可用。
6. **保留并尊重现有数据体系**（见第 3 节）：`src/data/osmCampus.json` 是 OSM 原始数据，`src/data/layout.ts` / `survey.ts` 是官方校准层，**不要直接改 `osmCampus.json`**，校准只改渲染副本。
7. **验收必须真实**：`npx tsc --noEmit`、`npm run build`、`npm run validate` 零错误；浏览器实测无 JS/WebGL 报错；每项改动要有对比截图或可验证的数值指标。
8. **临时脚本/截图用完即删**：用户明确要求，任务结束前清理中间产物，不留在项目里。

---

## 2. 先研究：优秀开源项目清单（必读，学思路不抄代码）

> 注意：本环境可能无法直接 `WebSearch`，可用 `WebFetch` 抓 GitHub API / raw README。以下链接均已核实存在。

### 2.1 校园 / 校园地图类（最贴近）

| 项目 | 链接 | 值得学的点 |
|---|---|---|
| **cqu-campus-3d**（重庆大学虎溪校区） | https://github.com/zhipengGui/cqu-campus-3d | **Blender 建模 → GLB 导出 → Three.js 加载**的地标精细建模管线；**按距离切换 LOD**；地标 GLB 流式加载 + Draco 压缩；程序化天空、窗户夜景灯光、晨/昼/昏/夜预设；真实尺度（3.5 m/s 步行、8 m/s 冲刺）；FABDEM 地形与局部平台；绿化分区与季节变化；**性能预算意识**（首屏快、按需加载）。 |
| **sysu_guangzhou_south_campus_3d_map**（中山大学南校区） | https://github.com/kjjzhang/sysu_guangzhou_south_campus_3d_map | **风格化低多边形沙盘**美术方向：红砖绿瓦配色、竖向 0.6× 压缩、按 building ID 做确定性变化；Python/OpenCV/Shapely 提取矢量轮廓 → Blender 无头批量程序化建模（含庭院/中庭、门楼、亭子、**36 个地标专属模型**）→ GLB → Three.js r170 离线查看器；**z-fighting 修复、深度抬升、对数深度缓冲**；**预算：< 600k 三角形、GLB < 25 MB、单文件 HTML ~14.8 MB**；移动端降像素比与阴影分辨率。 |
| **cqu-campus-a-3d**（重庆大学 A 区） | https://github.com/wcnz-coder/cqu-campus-a-3d | OSM 轮廓挤出 + 层数×层高估算 + **程序化窗带 + 抖动式夜间窗灯**；地形高程采样、建筑落位到足迹最低高程并加 7 m 裙边；道路按 ≤6 m 细分贴地；路边树按地形落位；湖面水位取水域低分位。 |
| **XTno.1East-CampusWalk**（新泰一中） | https://github.com/boyjeffrey95698-lgtm/XTno.1East-CampusWalk | Three.js + Blender 的校园漫游，航拍、传送、昼夜雨雪切换的交互组织方式。 |
| **jxfu-3d-campus**（江西飞行学院） | https://github.com/BELOVE-XBL/jxfu-3d-campus | 第一/第三人称漫游 + 小地图传送的交互参考。 |
| **ruzhou-campus-3d**（汝州职院） | https://github.com/Kkkkkk17jj/ruzhou-campus-3d | 四季漫游 + 积木沙盒风格；可作为“低多边形沙盘”美术参考。 |
| **whu-campus-map**（武汉大学） | https://github.com/tonycaixr-arch/whu-campus-map | 在线地图 + 3D 模型 + 时光轴的组合方式。 |
| **WisdomTree**（校园绿化数字化） | https://github.com/GouziAkuan/WisdomTree | 树木资产与绿化数据的组织方式（可借鉴树种/规格分类）。 |

### 2.2 程序化城市 / 街道类（学“干净、真实”的通用做法）

| 项目 | 链接 | 值得学的点 |
|---|---|---|
| **night-street**（程序化写实街道，无任何外部素材） | https://github.com/StarKnightt/night-street | **纯代码写实**的天花板参考：GLSL 描述沥青/混凝土/花岗岩/铁并烘焙成 PBR 贴图集；**世界空间宏观细节叠加**（避免平铺感）；解析式天空 + 三层程序化云，烘焙成 cube 同时做背景与 IBL；单方向光太阳 + 超大阴影贴图 + PCSS 软阴影；小光源（路灯/车灯）用着色器解析而非真实灯光；HDR 后期链、AgX 色调映射、泛光、体积雾、景深、胶片颗粒；车辆 114k 三角形 + 接地贴花。**不必全部照搬，但“世界空间细节 + 烘焙 IBL + 解析小光源 + 后期链”这四条思路非常值得用。** |
| **hxtnv/citygen** | https://github.com/hxtnv/citygen | 道路**截面剖面**（宽度/停车带/中央分隔带）沿圆角中心线采样，路口多边形闭合裁剪 → 干净的转角；人行道同法生成；车道标线（中心虚线/双线、边线、车道线、导向箭头、停止线、斑马线）；建筑沿街对齐；**“去重叠、圆角路口”是道路不交错、看起来干净的关键**。 |
| **osm_3d_model** | https://github.com/YusufEminoglu/osm_3d_model | OSM **Simple 3D Buildings** 标签体系：`height`、`building:levels`、`min_height`、`building:min_level`、`roof:*`、`roof:shape`（flat/pyramidal/gabled/hipped…）、`building:colour`、`roof:colour`；立面窗按整开间/整层对齐；水体按 class/width 生成流动带；绿化按 OSM 树 + 公园内确定性程序化种植；十套“looks”联动调色/贴图/体量/天气/光照；**shadow/bloom/SSAO**；Overpass 数据管线 + 缓存。 |
| **osm-simple3d-editor** | https://github.com/FelisPimeja/osm-simple3d-editor | 建筑体量/附楼/屋顶类型/颜色/层数标签驱动的 3D 生成；`type=building` 关系聚合建筑群；室内楼层 Simple Indoor Tagging（`level`、`repeat_on`）。 |
| **map33.js** | https://github.com/blaze33/map33.js | 在 Three.js 里组织“地图坐标 ↔ 3D 世界坐标”的成熟做法。 |
| **harp.gl**（HERE，1313★） | https://github.com/heremaps/harp.gl | TypeScript + Three.js 的 3D 地图引擎架构：瓦片/数据源/主题/着色器组织，适合看“大项目如何分层”。 |
| **droneWorld** | https://github.com/blaze33/droneWorld | 程序化世界 + Three.js 场景组织。 |
| **map33 / three-map-terrain** | https://github.com/whidrubeld/three-map-terrain | 从地图瓦片生成真实地形（高程、影像、建筑、道路、水体）并导出 GLB/STL 的管线。 |
| **tellux** | https://github.com/cyanfish-x/tellux | 3D Earth 引擎：地形、3D Tiles、大气、云的程序化实现。 |
| **Kirilbt/interactive-map**（Plateforme 10 艺术区） | https://github.com/Kirilbt/interactive-map | Blender 从参考图建模 → 贴图烘焙 → Three.js 的精品小场景流程。 |
| **IntroToComputerGraphics-CityGenerator** | https://github.com/MHillier98/IntroToComputerGraphics-CityGenerator | 程序化城市生成基础。 |
| **threex.proceduralcity** | https://github.com/jeromeetienne/threex.proceduralcity | Three.js 程序化城市经典入门。 |

### 2.3 学习产出物（强制）

开工前先写 `docs/BENCHMARK-NOTES.md`，对每个选中的项目回答三件事：
1. 它用了什么**技术/美术手段**（具体到算法、数据结构、着色器、预算数字）；
2. 哪些**适合**移植到本项目（结合本项目现有约束）；
3. 哪些**不适合**（例如依赖 Blender 外部管线、需要在线瓦片、超出离线单文件体积预算），以及替代方案。

---

## 3. 当前项目现状（你接手时必须先读代码确认，不要凭空假设）

### 3.1 技术栈与运行
- Vite 6 + TypeScript 5.6（strict，`noUnusedLocals` / `noUnusedParameters`）+ Three.js **r0.170**，纯前端、无后端、程序化 PBR 材质、Canvas 贴图。
- 单文件导出：`npm run build`（`tsc --noEmit && vite build && node scripts/make-standalone.mjs`）产出根目录 `徐汇3D地图-单文件.html` 与 `dist/徐汇3D地图-单文件.html`。另有 `npm run build:offline`（`tsc --noEmit && node scripts/make-standalone.mjs --single`）。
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

### 3.3 `official-data/` 里有什么（另一个 AI 可以“看图”的素材）
- `xuhui-buildings.json` / `all-buildings.json`：校方目录 112 条（105 条有轮廓），含名称、编号、照片路径、GCJ 修正后的局部坐标与轮廓多边形。
- `images/buildings/`（256 张官方楼栋照片）、`images/poi/`（77 张）、`images/scenery/`（15 张）。
- `panorama-reference/<id>/{front,back,left,right,up,down}.jpg`：**21 组全景六面图**（真实校园的 360° 全景切片，如校门、一教、文苑楼、学思湖等）——这是校准“建筑真实外观”的第一手视觉资料。
- `xuhui-panoramas.json`（40 个 360° 全景点位）、`xuhui-scenery.json`、`xuhui-pois.json`。
- `xuhui-hand-drawn-map.jpg` + `.ocr.json`：手绘平面图及 OCR 标注。
- `xuhui-vs-scene-report.md` / `xuhui-scene-index.json`：官方目录与当前三维场景的逐条对照（含交并比、中心偏差、复核标记）。
- `xuhui-vs-osm-report.md`：官方 vs OSM 对照。
- `raw/`：接口原始 JSON。
- 注意：全景 krpano 瓦片 XML 在服务端已 404；`panorama-reference` 的六面图是可用替代。

### 3.4 现状已知短板（用户说“非常不还原”的具体所指，你要先验证再下手）
- 建筑绝大多数是 **OSM 轮廓挤出 + 四面平铺立面贴图**：无分层线脚、无窗台/窗楣、无阳台、无檐口、无退台；屋顶多为平顶/简单坡顶，缺少真实屋顶构件（女儿墙、设备间、水箱、楼梯间、天窗、屋顶绿化）。
- 地标造型（一教、文苑楼、霞棐剧院、教苑楼、图书馆、音乐厅等）虽有专属构件，但体量、比例、立面细节与真实差距大。
- 地面/道路/铺装/植被细节密度、材质层次、光影氛围与优秀项目相比偏“扁平、卡通”。
- 校外围景建筑为简化方盒，缺少街区感。

---

## 4. 任务分解（按优先级，先做高收益的）

> 每完成一项，记录：改了什么文件、用了什么技术、前后对比（三角形数 / draw calls / 截图 / 视觉描述）、回归测试结果。

### P0 · 建立“基准与度量”（先做，避免瞎改）
1. 跑通 `npm install`、`npm run build`、`npm run validate`、`npm run dev`，记录基线：`__campusStats`（calls / triangles / bootMs / frameMs）、包体大小、单文件 HTML 大小。
2. 选定 6–8 个**代表视角**（鸟瞰总览、一教南广场、文苑楼建筑群、学思湖+九曲桥、图书馆、宿舍食堂区、校门、夜景/黄昏/雨天各一张）存为基准截图（放临时目录，最后删或存 `docs/` 的少量关键图）。
3. 读 `docs/BENCHMARK-NOTES.md` 结论，形成自己的改造路线图（写入 `docs/ROADMAP.md`，含优先级、预估工作量、验收指标）。

### P1 · 建筑立面与体量精细化（收益最大）
- **立面分层**：勒脚/台基、腰线、檐口、女儿墙压顶；按 `FLOOR_HEIGHT` 对齐的整层窗带；窗框/窗台/窗楣几何或贴图分层；砖墙的砖缝、色差、污渍、雨水痕（Canvas 程序化 PBR：albedo + roughness + normal/bump + AO）。
- **体量与屋顶**：按建筑类型做退台/裙房+塔楼、坡屋顶（歇山/庑殿/四坡/双坡）、屋顶设备间/水箱/楼梯间/天窗/女儿墙/屋顶绿化；参考 `osm_3d_model` 的 Simple 3D Buildings 思路（`roof:shape`、`building:colour`、`roof:colour`、`min_height`）。
- **地标专属建模**：优先把 10–15 个核心地标（一教、文苑楼、霞棐剧院、教苑楼、图书馆主馆/老馆、音乐厅、球类馆、西部会议中心、校门、学思湖亭/桥）做到“远看轮廓像、近看细节够”；用 `panorama-reference` 六面图 + 官方照片校对外观；**纯程序化**（不引入 Blender 外部管线），但可借鉴“分件拼装 + 材质分区 + 细节层次”的建模思想。
- **建筑群/附楼**：支持主楼+裙房+连廊的多体量组合，避免“一栋楼一个盒子”。

### P2 · 道路 / 地面 / 水系 / 植被（“干净 + 真实”）
- 借鉴 `citygen`：**圆角路口、剖面宽度、路口多边形闭合、标线系统**（中心虚线/双线、边线、车道线、导向箭头、停止线、斑马线、减速带）；确保路口不交错、不重叠、不悬空。
- 地面材质分层：草地（色差/斑驳/落叶）、铺装（石格/砖/水磨石）、沥青（骨料/裂缝/修补痕/井盖）、路缘石、树池篦子、排水篦子、消防栓/井盖/垃圾桶等小设施点缀。
- 水系：学思湖/运河的岸线、驳岸、水生植物、倒影（`waterReflection.ts` 已有基础，可增强菲涅尔/波纹/雨滴涟漪）；九曲桥/湖心亭细节。
- 植被：**树种多样化**（香樟/悬铃木/银杏/樱花/垂柳/松/水杉等），树冠团簇更有层次，树下投影与树池；花坛/绿篱/草坪边界；参考 `environment.ts` 现有 InstancedMesh 方案，注意性能预算。
- 道路与建筑净距、树与建筑/道路的避让规则继续用 `npm run validate` 守住。

### P3 · 光影、材质与氛围
- 借鉴 `night-street`：**世界空间宏观细节叠加**（大尺度噪声/污渍打破平铺）、**烘焙 IBL**、**解析小光源**（路灯/窗户光斑/车灯用着色器或贴花而非真实灯光）、**后期链**（轻量泛光、色调映射、雾、轻微暗角/颗粒——注意性能与画质档位联动，低画质可关闭）。
- 四档时光预设（晴/黄昏/雨/夜）的整体氛围调校：色温、雾、阴影、湿地面反射、夜景窗灯随机点亮 + 路灯暖光 + 星空。
- 阴影质量：阴影相机范围/贴图分辨率/软阴影（PCF/PCSS 取舍）；画质三档联动（低：无阴影；中：2048；高：4096，参考现有 `applyQuality`）。

### P4 · 校外围景与远景
- 校外街区（`cityContext.ts`、`cityFootprints.json`）从简化方盒升级为有层次的城市背景：沿街界面、屋顶轮廓、色彩/材质变化、沿路行道树；控制数量与面数，远处用 LOD/雾隐藏。

### P5 · 性能与工程收尾
- **性能预算**（参考 `sysu`：< 600k 三角形、单文件 HTML 尽量小；当前基线 100 万+ 三角形 / ~110 draw calls，需评估是否优化或按画质分级）。目标：高画质不卡、低画质可跑；`__campusStats` 记录前后数据。
- 合并/实例化（`InstancedMesh`）、材质复用、贴图图集；避免每栋楼独立材质导致 draw call 爆炸。
- `npx tsc --noEmit`、`npm run build`、`npm run validate`、`npm run check:scene` 全绿；浏览器实测（`?view=` 多视角截图 + 控制台零报错）；清理临时文件；更新 `README.md` 与 `docs/` 文档。

---

## 5. 验收标准（可量化）

1. `npm run build` 零报错，`徐汇3D地图-单文件.html` 可双击离线打开。
2. `npm run validate` 0 冲突（允许极少量提示）；`npm run check:scene` 通过。
3. 浏览器实测：无 JS/WebGL 报错；四时光 / 三档画质 / 四模式 / `G` 搜索 / 路网导航 / `P` 巡航 / `H` / `V` / `M` / URL 分享全部可用。
4. 视觉对比：P0 选定的 6–8 个视角，改造前后有明显提升（把对比说明与关键截图写入 `docs/RESULT.md`）。
5. 性能：`__campusStats` 记录高/中/低画质下的 calls / triangles / frameMs；高画质在主流独显/核显上可交互，低画质在移动端可跑。
6. 数据一致性：官方目录对照（`npm run report`）中「复核」条目数量不增加，建筑名称/位置不因渲染改动而错位。

---

## 6. 交付物

- 代码改动（在项目内）。
- `docs/BENCHMARK-NOTES.md`：优秀项目学习笔记（必交）。
- `docs/ROADMAP.md`：改造路线与优先级。
- `docs/RESULT.md`：改动清单 + 前后对比 + 实测数据。
- 更新后的 `README.md`。
- 清理所有临时脚本/截图。

---

## 7. 工作方式建议

- **先读后改**：先通读 `README.md`、`src/data/layout.ts`、`src/data/survey.ts`、`src/scene/buildings.ts`、`src/scene/materials.ts`、`src/scene/ground.ts`、`src/scene/environment.ts`、`src/scene/water.ts`、`src/scene/props.ts`、`src/scene/meshUtils.ts`、`src/main.ts`，再动手。
- **小步快跑**：每项改动后立刻 `npx tsc --noEmit` + 浏览器单视角验证 + 记录指标，避免大改后难定位。
- **尊重数据校准层**：楼名/位置/轮廓的“事实”以 `layout.ts`/`survey.ts`/`official-data/` 为准；渲染改动不得破坏导航/碰撞/小地图所依赖的几何与坐标。
- **遇到“看起来对但实际不对”**：用 `window.__campusDebug` 做射线检测、统计三角形/draw call、检查 `polygonOffset`/绕序/合并问题；不要只凭截图猜。
- **遇到与本 prompt 冲突的现状**：以“还原度 + 精细度 + 不破坏现有功能 + 离线可用”为最高原则，做合理取舍并在 `docs/RESULT.md` 说明。

---

## 8. 参考：官方数据与现有脚本速查

| 目的 | 命令/文件 |
|---|---|
| 开发预览 | `npm run dev`（Vite，默认 5173） |
| 生产构建 + 单文件 | `npm run build` |
| 离线单文件（不跑 vite） | `npm run build:offline` |
| 布局校验 | `npm run validate` |
| 官方目录 vs 场景对照 | `npm run report` → `official-data/xuhui-vs-scene-report.md` |
| 场景自检 | `npm run check:scene` |
| 校外围景数据 | `npm run data:city` |
| 官方数据离线刷新 | `npm run data:offline` |
| 楼栋校准层 | `src/data/layout.ts`、`src/data/survey.ts` |
| 楼体渲染 | `src/scene/buildings.ts` |
| 程序化材质 | `src/scene/materials.ts` |
| 地面/路网 | `src/scene/ground.ts`、`src/data/campusRoads.ts`、`src/data/roadNetwork.ts` |
| 植被/天空/天气 | `src/scene/environment.ts` |
| 水系 | `src/scene/water.ts`、`src/scene/waterReflection.ts`、`src/data/lakeBridge.ts` |
| 校门/路灯/车辆等 | `src/scene/props.ts` |
| 运动场 | `src/scene/terrain.ts` |
| 纪念物 | `src/scene/monuments.ts` |
| 校外街区 | `src/scene/cityContext.ts` + `src/data/cityFootprints.json` |
| 调试句柄 | `window.__campusStats` / `window.__campusDebug` |

---

**现在开始：先写 `docs/BENCHMARK-NOTES.md`，再按 P0→P5 执行。每完成一个阶段向用户汇报一次（改了什么、数据、对比）。**
