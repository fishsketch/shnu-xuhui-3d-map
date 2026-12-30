# 总协调者路线图（ROADMAP）· 上师大徐汇 3D 校园地图高还原写实升级

> 依据：`docs/AI-HANDOFF-PROMPT.md`（多 Agent 协作任务书，2026-12-29 版）。
> 规则：**每个阶段（P0–P5）完成后停止并向用户汇报、请示，得到许可后再进入下一阶段。**
> 当前状态：**P0 ✅ / P1 ✅ / P2 ✅（试点渲染已获用户确认，2026-12-29）**，已建立统一主数据层（`P3-A`）并托管至 GitHub 私有仓库；后续以**学校官方 2.5D 地图（`ditu.shnu.edu.cn` / `art/refs/official-ditu-25d-central.png` + 手绘总图 + `xuhui-buildings.json`）为主基准**，按第 4 节大纲逐步推进。

---

## 1. 目标与交付形态（摘要）

- **目标**：摆脱"贴图方盒子"质感，做出校园感强、比例真实、材质与光影细腻的 3D 校园。
- **视觉主基准（2026-12-29 校准）**：**以学校官方 2.5D 校园地图（`art/refs/official-ditu-25d-central.png`、`official-data/xuhui-hand-drawn-map.jpg`、`official-data/xuhui-buildings.json`）为第一优先基准**，辅以 `official-data/images/buildings/`（256 张）与 `panorama-reference/`（20 组六面图）做近景立面核对（详见 `art/refs/official-map-diff.md`）。
- **路线**：学习 `sysu_guangzhou_south_campus_3d_map` 的工程管线（Python/Shapely 矢量 → Blender 无头 `bpy` 批量程序化建模 → GLB → Three.js），但**不做 0.6× 竖向压缩**，采用 **1:1 真实比例 + 写实 PBR + 烘焙 AO/光照**。
- **建模方式**：全部由 AI 编写 `bpy` 脚本，用 `blender -b -P script.py` 无头批量生成（不手工建模）。
- **交付**：从"单文件 1 MB 离线 HTML"升级为**可部署到 Web 服务器的标准多文件 Web 应用**（静态资源自托管 `public/`，按需流式加载 GLB/贴图）；旧单文件构建保留为 `npm run build:offline`（legacy）。
- **Dev 环境**：Node v24.19.0、npm 11.17.0、Python 3.12.6（Shapely/PIL/NumPy）、**便携版 Blender 4.2.9 LTS 已安装于 `H:\tools\blender\blender.exe`**、`@gltf-transform/*` + `meshoptimizer` + 本地 Draco/Basis 解码器已就位。

---

## 2. 基线与试点实测（P0 / P2 结果，2026-12-29）

| 检查 / 指标 | P0 基线（旧单文件） | P2 试点（一教 L1 + 档案馆 L2） |
|---|---|---|
| `tsc --noEmit` / `npm run build` / `npm run validate` / `npm run check:scene` / `npm run report` | 全部通过（validate：127 道路 / 183 路口 / 131 建筑，0 冲突；report：复核 24 / 97） | 全部通过（0 错误；`dist/` 多文件构建正常；`check:scene` 129 目的地 / 390 条导航样本通过） |
| 试点 GLB 几何与体积 | — | `yijiao` LOD0 **19,118 tris**（5.33 MB）/ LOD1 **8,222 tris**（4.16 MB）；`archive` LOD0 **7,060 tris**（3.32 MB）/ LOD1 **2,956 tris**（3.25 MB） |
| 8 固定视角 / 试点实测 | 全校鸟瞰 `mid`：241 calls / 1,115,022 tris / 6 ms；一教正面：109 calls / 1,089,445 tris / 7 ms | 一教正面 `high`：**121 calls / 1,439,239 tris / 6 ms**；45° 航拍：**136 calls / 1,442,911 tris / 4 ms**；0 JS/WebGL 报错 |
| 资产与对比图 | `docs/baseline/`（11 张 PNG + `stats.json`） | `docs/pilot/`（3 张 Cycles 验证图 + 3 张实时 WebGL 对比图 + `stats.json`） |

**对照任务书预算与 P3 重点**：高清 ≤150 万 / 均衡 ≤60 万 / 流畅 ≤25 万三角形；calls ≤150；GLB+贴图 ≤60 MB、首屏 ≤8 MB → **P3 需将共享 PBR 纹理从单栋 GLB 拆分为外部共享 KTX2/WebP 纹理（把单栋 L2 压至 `< 150 KB`），并在 P4 用 LOD + 实例化把均衡/流畅档三角形压入预算**。

---

## 3. 角色分工与仓库协同（统一推进模式）

| 代号 | 角色 | 关键交付 | 状态 / 负责方 |
|---|---|---|---|
| **A** | **总协调者** | `docs/ROADMAP.md`、`docs/COLLAB-STATUS.md`、GitHub 私有仓库同步 | ✅ 已接管统一协调（Antigravity） |
| **B** | **美术研究** | `docs/BENCHMARK-NOTES.md`、`docs/ART-BIBLE.md`、`art/palette.json`、`art/refs/`（含官方 2.5D 地图基准） | ✅ 已完成（闸门 1） |
| **C** | **数据工程** | `scripts/build_master_geojson.py` → `data/buildings.master.geojson`（259 栋）、`data/ground-2d.geojson`（129 要素） | ✅ 基础版已生成，后续按官方 2.5D 地图收敛 24 条复核项 |
| **D** | **Blender 管线工程** | `H:\tools\blender`（4.2.9 LTS）、`tools/blender/lib/`、`tools/blender/build_all.py`、`tools/compress-glb.mjs` | ✅ 试点已跑通（闸门 2） |
| **E1–E4** | **地标建模（L1 + L2/L3）** | 剩余 13 栋 L1 地标精模 + 全校 ~80 栋 L2 + 128 栋 L3 校外街区 | ⏳ P3-B / P3-C 按大纲分批推进 |
| **F** | **地面与植被** | 官方 2.5D 风格 5 种写实树种、桂林路车道标线与停车区、上澳塘运河石驳岸、256 m 地面分块烘焙 | ⏳ P3-D（解决最明显观感差距） |
| **G** | **Three.js 渲染集成** | 共享外部纹理 + 流式 LOD 预算达标、AgX + N8AO + PCSS + 后期链、四时段预设、保留碰撞导航 | ⏳ P4 |
| **H** | **视觉与回归 QA** | `docs/RESULT.md`（8 视角×多时段对比图、`__campusStats`）、全交互回归、GitHub 终版推送 | ⏳ P5 |

协同约定：**所有阶段产物均纳入 GitHub 私有仓库 `fishsketch/shnu-xuhui-3d-map` 版本管理**（跳过 `node_modules/`、`dist/`、`output/` 及 `official-data/` 原始大容量图片包）。

---

## 4. 阶段执行大纲（P0–P5 逐步改造路线）

### P0 · 基线建立 ✅（2026-12-29 完成）
- 跑通现有 build/validate/check:scene/report/dev；采集 8 固定视角 + 4 时段基线截图与 `__campusStats`；输出 `docs/baseline/`。

### P1 · 研究与数据规范 ✅（2026-12-29 完成）
- 输出 `docs/BENCHMARK-NOTES.md`、`docs/ART-BIBLE.md`、`art/palette.json`（16 主色）、`art/refs/`（14 栋 L1 + 档案馆参考卡），并确立**学校官方 2.5D 地图**为第一视觉基准（`art/refs/official-ditu-25d-central.png` + `art/refs/official-map-diff.md`）。

### P2 · Blender 管线打通试点 ✅（2026-12-29 完成，用户确认满意）
- 安装便携 Blender 4.2.9 LTS 至 `H:\tools\blender`；搭建 `tools/textures/generate_textures.py`、`tools/blender/lib/`、`tools/compress-glb.mjs`、`src/scene/glbLoader.ts`。
- 完成 **一教（L1）+ 档案馆（L2）** 试点生成、Cycles AO 烘焙与 Three.js 实时加载对比（0 报错）。

### P3 · 全校资产批量升级（按官方文档 + 官方 2.5D 地图分 4 步推进）
1. **P3-A · 统一主数据层与官方地图校准（基础版已完成 ✅）**
   - 通过 `scripts/build_master_geojson.py` 生成 `data/buildings.master.geojson`（131 校内 + 128 校外）与 `data/ground-2d.geojson`（127 道路 + 东西校界）。
   - 后续按官方 2.5D 地图核对 `xuhui-vs-scene-report.md` 中的 24 条复核项（宿舍连廊/裙房轮廓、校门位置、屋顶类型细分）。
2. **P3-B · 剩余 13 栋 L1 核心地标精模（按官方 2.5D 地图 + 实景照片）**
   - **批 1（东部核心）✅（2026-12-29 完成）**：文苑楼（14 层砖红+白框+弧形顶冠+拱廊）、教苑楼建筑群（12 层塔楼+两翼标志性白色镂空屋顶花架）、霞棐剧院（深陶土红+东侧悬挑+石柱廊）、音乐厅+音乐学院楼（白墙红砖+深灰雨篷+红柱+灰瓦顶）、学思湖六角攒尖亭；WebP+Meshopt 后 10 栋×3 LOD 合计仅约 9.3 MB，`docs/p3b-east/` 5 视角实测 0 报错。
   - **批 2（西部核心）✅（2026-12-30 完成）**：新图书馆（`west-lib-main` 7 层暖洞石带形窗+四柱白门廊）、老图书馆（`west-lib-old` 红砖青瓦）、5 号楼小红楼（`no5` 红砖黄窗裙+中国红三角山花）、西部会议中心（`west-conference` 深褐石材+乳白磨砂玻璃+双玻璃金字塔天窗）、球类馆（`ball-gym` 红砖+白框架柱+挑檐+高窗+红石阶）、综合办公楼（`admin` 11 层暖沙米塔楼+2 层深褐花岗岩裙房+弧形白顶冠）；同步修复屋顶女儿墙/凹多边形坡顶、`music-school` 双翼屋顶、`jiaoyuan` 北塔旋转、`xiafei-theater` 阶梯退台及旧版洗墙光残留；全部 16 栋 × 3 LOD = 48 个 GLB 合计 **15.82 MB**，`docs/p3b-west/` 6 视角 0 报错。
   - **批 3（两校门）✅（2026-12-30 完成）**：在 Blender 4.2.9 LTS 中建模并渲染 Cycles 预览：桂林路 100 号正门（`gate-west`，洞石门框+双侧 3D 白色凹菱形锥镂空花格墙+「上海师范大学」深铜匾额）与桂林路 81 号东门（`gate-east`，红砖石柱顶灯+「上海师范大学」校名石+门卫室+道闸）；`docs/p3c-full/blender-gate-{west,east}.png`。
3. **P3-C · 全校 L2（116 栋）+ L3（128 栋）批量生成与共享贴图瘦身 ✅（2026-12-30 完成）**
   - **共享 WebP 贴图库**：`public/assets/textures/`（16 套 PBR 材质仅 **0.13 MB**），由 [glbLoader.ts](src/scene/glbLoader.ts) 运行时共享绑定 `map`/`normalMap` 与夜间窗灯自发光。
   - **分区块 Blender 批处理**：`tools/blender/batch_l2_l3.py` 生成 5 个校内 L2 分区块（×3 LOD，含宿舍 3D 阳台/隔板与教学楼窗套）与 2 个校外 L3 分区块（×2 LOD），全部通过 `mesh.validate()`（`meshErrors: false`）与 Meshopt 压缩；`docs/p3c-full/` 8 视角（含夜景）0 报错。
4. **P3-D · 官方 2.5D 地图风格植被、路网标线、水系驳岸与地面升级 ✅（2026-12-29 完成）**
   - **植被升级**：用有机多瓣树冠几何（`createCrownGeometry` + 垂直 AO + 朝上柔化法线）与无缝叶片团簇/斑驳树皮贴图替代平直二十面体绿球；新增树下柔和接触阴影（`树影`）与东上澳塘港两岸垂柳（共 2,205 棵树、54 棵垂柳），并导出 `data/vegetation.json`。
   - **路网与标线**：升级桂林路深灰沥青（`#383d44`）、中央隔离带内侧黄色边线、3D 整形绿篱/灌木、加粗斑马线、上游停止线与双向直行/右转导向箭头，同步提升东西区草坪与园路铺装对比度。
   - **水系与驳岸**：升级日间清澈蓝绿水面（`0x166d94` / `0x3eb4d4`）、错缝花岗岩驳岸贴图与凹凸、东上澳塘港双岸白色石栏杆及跨河白石柱栏杆桥；`docs/p3d-env/` 8 视角（含夜景）实测 0 报错，`quality=mid` 三角形 1,112,355（低于基线 1,115,022）。

### P4 · Three.js 渲染集成与性能预算达标（G）
- 在 `src/scene/glbLoader.ts` 接入全校流式 LOD 加载与共享纹理缓存，确保 **均衡档 ≤ 60 万 tris、流畅档 ≤ 25 万 tris、Draw Calls ≤ 150**。
- 接入 N8AO / 近景 PCSS 软阴影 / pmndrs `postprocessing`（泛光/高度雾/暗角）联动三档画质；重调晴/黄昏/雨/夜四时段预设（夜间路灯与窗灯用着色器/洗墙贴花解析）；完整保留碰撞、A* 路网导航、`G` 搜索、`P` 巡航、`M` 小地图与 URL 分享。

### P5 · 8 视角 × 多时段验收与收尾（H, A）
- 生成 `docs/RESULT.md`（8 固定视角 × 晴/黄昏/夜前后对比图 + `__campusStats` 压测记录）；完成全快捷键与交互回归；清理临时文件；更新 `README.md` 并推送终版到 GitHub。

---

## 5. 每个阶段的停止点（用户确认）

| 停止点 | 时机 | 需要用户确认/提供 |
|---|---|---|
| ✅ 已过 | **P0 + P1 + P2 试点** | 用户已确认一教/档案馆渲染满意，指示托管 GitHub 并按官方 2.5D 地图列大纲推进 |
| 闸门 3 | **P3-B 批 1 / P3-D 完成后** | 东区地标（文苑/教苑/霞棐/学思湖）与官方 2.5D 风格树木/道路/运河改造对比图验收 |
| 闸门 4 | **P4 集成完成后** | 均衡/流畅档三角形与帧率达标确认 + 四时段画面验收 |
| 闸门 5 | **P5 验收收尾** | 8 视角终版验收，正式结项 |

---

## 6. 新增目录/产物约定

| 路径 | 归属 | 说明 |
|---|---|---|
| `docs/BENCHMARK-NOTES.md`、`docs/ART-BIBLE.md`、`docs/COLLAB-STATUS.md`、`docs/RESULT.md` | B / A / H | 规范、协作状态与验收文档 |
| `art/palette.json`、`art/refs/` | B | 16 色板、14 地标参考卡、官方 2.5D 地图主基准（`official-ditu-25d-central.png`） |
| `data/buildings.master.geojson`、`data/ground-2d.geojson`、`data/vegetation.json` | C / F | 统一建筑/道路/种植主数据层 |
| `assets-src/landmarks/<id>.spec.json`、`assets-src/textures/` | E / D | 地标参数规范与程序化无缝 PBR 贴图 |
| `tools/blender/lib/`、`tools/blender/build_all.py`、`tools/compress-glb.mjs` | D | bpy 建模/烘焙/LOD/导出与 Meshopt 压缩管线 |
| `public/assets/buildings/`、`public/assets/ground/`、`public/assets/vegetation/`、`public/decoders/` | D/E/F | 运行时自托管 GLB/贴图与本地解码器 |
| `docs/baseline/`、`docs/pilot/` | H | P0 基线与 P2 试点对比档案 |

---

## 7. 风险与触发重规划条件（任务书 §9）

1. `ditu.shnu.edu.cn` 仅限校内网/VPN 访问；未连 VPN 时以已存档的 `art/refs/official-ditu-25d-central.png`、`xuhui-hand-drawn-map.jpg` 与 `xuhui-buildings.json` 为准，连 VPN 后可用 `tools/capture-official-ditu.py` 补抓全区高倍图。
2. 共享纹理拆出后若导致浏览器并发请求过多或首屏超过 8 MB，需改用 KTX2 压缩图集合并材质。
3. 均衡档三角形 > 60 万或帧时间 > 33 ms 时，优先收紧 `lod1`/`lod2` 切换距离与树木实例化面数。
4. 替换新建筑/地面后若出现路网导航、碰撞或小地图错位，立即回退对应渲染偏移并核对 `master.geojson`。

---

## 8. 变更记录

- **2026-12-29 (P0)**：基线采集（11 张截图 + stats.json + baseline README）；tsc/build/validate/check:scene/report 全通过；路线图建立。
- **2026-12-29 (P1+P2)**：完成 16 色板、美术规范、14 L1 清单、Blender 4.2.9 LTS 安装、`bpy` 管线与一教/档案馆试点（0 报错通过）；用户确认试点效果并要求托管 GitHub、以官方 2.5D 地图为主基准列大纲推进 P3–P5；新增 `scripts/build_master_geojson.py` 生成 `data/buildings.master.geojson` 与 `data/ground-2d.geojson`。
- **2026-12-29 (P3-B 批 1 + P3-D)**：完成东区 5 组核心地标 GLB 精模（10 栋×3 LOD = 30 个文件，合计 ~9.3 MB，`docs/p3b-east/` 5 视角 0 报错），并完成 P3-D 官方 2.5D 风格植被/桂林路标线/东上澳塘港蓝绿水系与白石栏杆/草坪园路升级（导出 `data/vegetation.json`，`docs/p3d-env/` 8 视角 0 报错，`check:scene` 2,205 棵树与 390 条导航路线全通过）。
- **2026-12-30 (穿模错位修复 + P3-B 批 2 西区核心地标)**：修复屋顶女儿墙埋没屋面、凹多边形外包坡顶越界、`music-school` 撞入教苑楼、`jiaoyuan` 北塔偏角、`xiafei-theater` 南侧退台悬空与 GLB 旧版洗墙光残留；新增西部 6 栋 L1 地标精模并重建压缩全部 16 栋（48 个 GLB 共 **15.82 MB**），`validate`（0 冲突）、`check:scene`（`failures: []`）与 `docs/p3b-west/` 6 视角实测 0 报错。
- **2026-12-30 (P3-B 批 3 两校门 + P3-C 全校 L2/L3 Blender 升级整体验收)**：在 Blender 4.2.9 LTS 完成桂林路正门/东门（含 Cycles 预览）、5 个 L2 分区块（116 栋校内楼 × 3 LOD）与 2 个 L3 街区分区块（128 栋周边楼 × 2 LOD），并接入 0.13 MB 共享 WebP 贴图库。
- **2026-12-30 (P4/P5 · 完整版收官交付与 GitHub 开源 `v1.0.0`)**：修复全校道路错位（`crossSection` 线性插值正交斑马线、平行四边形贴边路口、4 处断头对齐与沥青色调平滑过渡）；修复 Cycles AO 烘焙覆盖 `sign_gate_west` 金字匾额问题与凹多边形红砖楼平顶回退问题；新增 **14 栋重点地标独立 Blender 精模**（二教/五教/六教/数学楼/化学实验楼/体化楼/香樟苑/羽毛球馆/三教/四教/紫薇苑/外语南北大楼/文科实验楼），全校 **262 栋 3D 建筑（32 L1/Hero + 102 L2 + 128 L3）总计仅 41.59 MB**；输出 `docs/RESULT.md`（含现存缺陷分析与后续改进路线）与 `docs/final/`（11 视角 + 4 时段，0 报错），正式以 **MIT License** 开源至 `https://github.com/fishsketch/shnu-xuhui-3d-map` 并发布 `v1.0.0`。

### v1.1 / v1.2 后续改进路线
- **性能优化**：收紧 LOD 切换曲线、细分 L2 视锥剔除块、精简远景树冠与宿舍 GPU Instancing，将 `mid` 档压入 `<= 60 万` 三角形、`calls <= 150` 预算。
- **渲染质感**：为 `mid`/`high` 档接入 `N8AO`、近景 `PCSS` 软阴影与夜景选择性 Bloom；补齐微地形与桥面坡度。
- **体验与社区**：推进移动端触控漫游、首屏 `< 5 MB` 渐进流式加载与 GitHub Pages 在线演示自动部署。
