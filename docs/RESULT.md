# 上海师范大学徐汇校区 3D 实景地图 · `v1.0.0` 完整版验收报告 (`RESULT.md`)

> **版本**：`v1.0.0`（完整版 · Open-Source Release） · **完成时间**：2026-12-30  
> **视觉基准**：学校官方 2.5D 校园地图（[official-ditu-25d-central.png](../art/refs/official-ditu-25d-central.png)）+ 官方建筑实景照片（256 张）+ 360° 全景点位  
> **核心准则**：零外部运行时请求、不改 `src/data/osmCampus.json`、保留全部碰撞/A* 路网导航/4 时段/3 画质/单文件回退。

![全校鸟瞰](final/web-01-overview-day.png)

---

## 一、总览：从 P0 基线到全校完整版

| 维度 | P0 基线（旧单文件） | `v1.0.0` 完整版（`dist/` + `public/assets/`） |
|---|---|---|
| **建模引擎与管线** | 纯 Three.js 贴图方盒子 | **Blender 4.2.9 LTS 无头 `bpy` 批量建模 + Cycles AO + Meshopt/WebP 压缩** |
| **全校建筑覆盖** | 仅代码程序化挤出 | **32 栋 L1/Hero 独立精模 + 102 栋 L2 分区精修楼宇 + 128 栋 L3 街区 = 262 栋 Blender 3D 建筑** |
| **共享贴图与资产总重** | 内嵌 Canvas 贴图 | **41.59 MB**（115 个 GLB `41.46 MB` + 16 套共享 WebP PBR 贴图 `0.13 MB`） |
| **道路与路口对齐** | 离散采样斜斑马线、大圆盘压人行道、4 处断头 | **线性插值正交斑马线、平行四边形贴边路口、直顺黄线、4 处断头对齐（127 道路 / 181 路口 / 0 冲突）** |
| **植被、水系与地面** | 二十面体绿球 + 深暗河道 | **2,205 棵有机多瓣树 + 54 棵垂柳 + 树下软影 + 桂林路 3D 绿篱/导向箭头 + 东上澳塘港蓝绿水面与白石栏杆** |
| **全校鸟瞰性能** | `mid`: 241 calls / 1,115,022 tris | `low`: **356 calls / 939,596 tris** · `mid`: **356 calls / 1,204,196 tris** · `high`: **379 calls / 2,277,342 tris**（`2-3 ms`/帧） |
| **自动化回归与报错** | 11 视角基线 | `tsc` / `build` / `validate`（0 冲突）/ `check:scene`（`failures: []`，390 条导航全通）/ 11 视角 **0 JS/WebGL 报错** |

---

## 二、道路错位专项修复清单

1. **修复离散 `crossSection` 引起的斑马线斜错与黄线锯齿**（[ground.ts](../src/scene/ground.ts)）：
   - 将 `crossSection(road, z)` 从“最近折点吸附”改为**精确线段线性插值**，消除最高达 1.65 m 的 Z 轴阶跃误差。
   - 新增 `intersectRayWithRoad`：以 `guilin-w` 垂直法向为基准跨越 `guilin-e`，使桂林路 4 组斑马线与上游停止线严格正交；中央隔离带内侧黄色边线改用 `offsetPolyline` + `clipPolylineOutside` 生成，彻底拉直。
2. **消除桂林路 100 号正门等路口的暗色半月圆盘压边**（[ground.ts](../src/scene/ground.ts)、[roadNetwork.ts](../src/data/roadNetwork.ts)、[materials.ts](../src/scene/materials.ts)）：
   - 对交叉车辆道路改用严格贴合路缘的 `parallelogramPatchGeometry` 平行四边形补片，共线衔接路口半径严格限制为 `min(rA.half, rB.half) - 0.02`，不再覆盖盲道与人行道；城市复合路口改按质心重算并上限 `10.5 m`；主干校道 `main` 沥青色调微调至 `#40454d` 与桂林路 `#383d44` 平滑过渡。
3. **修复 4 处校内支路/步道断头**（[campusRoads.ts](../src/data/campusRoads.ts)）：
   - `east-ns` 起点对齐 `[177, -51]`、`lab-court` 终点对齐 `[-209, -192]`、`garden-loop` 终点对齐 `[-81.38, 76]`、`north-bridge-walk` 起点对齐 `[86.0, -95.4]`，并统一 `gate-avenue` 宽为 `6.8 m`。

---

## 三、全校 3D 建筑资产总表（262 栋 Blender 建模）

- **原有核心 L1 + 两校门（18 栋，Cycles AO 烘焙）**：`yijiao`（一教）、`archive`（档案馆）、`wenyuan`（文苑楼）、`jiaoyuan` + `osm-863132645` + `osm-863132647`（教苑楼群）、`xiafei-theater`（霞棐剧院）、`concert-hall`（音乐厅）、`music-school`（音乐学院）、`xuesi-pavilion`（学思湖六角亭）、`west-lib-main`（新图）、`west-lib-old`（老图）、`no5`（5 号楼小红楼）、`west-conference`（会议中心）、`ball-gym`（球类馆）、`admin`（综合办公楼）、`gate-west`（桂林路 100 号正门，已修复 Cycles AO 覆盖金字匾额 BUG）、`gate-east`（桂林路 81 号东门）。
- **新增 14 栋重点地标独立精模**（[campus_halls.py](../tools/blender/landmarks/campus_halls.py)）：
  - **西部**：`erjiao`（二教）、`wujiao`（五教）、`liujiao`（六教商学院，标志性两层红砖方框门斗）、`math-east`（数学楼）、`math-building`（化学实验楼）、`tihua-hall`（体化楼）、`xiangzhang`（香樟苑食堂）、`badminton-hall`（羽毛球馆，高窗+采光脊屋面）。
  - **东部**：`sanjiao`（三教，米白墙+砖红窗套+底层柱廊）、`sijiao`（四教文馨楼）、`ziweiyuan`（紫薇苑食堂，陶土红砖+米白角柱+三联屋顶采光天窗）、`foreign-lang-north`（外语北大楼）、`foreign-south`（外语南大楼）、`liberal-arts-lab`（文科实验楼）。
- **全校凹多边形红砖坡屋顶与色彩修正**（[roof.py](../tools/blender/lib/roof.py)、[batch_l2_l3.py](../tools/blender/batch_l2_l3.py)）：
  - 纯 Python 实现凹多边形内收扫掠四坡顶 `build_swept_hip_roof_into_bm`，解决 L/U/T 形历史红砖楼退化为平顶的问题；修正 `classic-brick` 窗间墙由黄灰灰泥改为正宗上师大红砖，并为高层宿舍增设屋顶构架。
- **分区批量升级**：5 个 L2 校内分区（102 栋 × 3 LOD）+ 2 个 L3 校外街区（128 栋 × 2 LOD），全部通过 `mesh.validate()`（`meshErrors: false`）。

---

## 四、最终验收画廊（`docs/final/` · 0 JS/WebGL 报错）

- **Cycles 正门校准**：[blender-gate-west.png](final/blender-gate-west.png) · [blender-gate-east.png](final/blender-gate-east.png)
- **8 个固定日间高清视角**：
  - [全校鸟瞰](final/web-01-overview-day.png) · [桂林路 100 号正门](final/web-02-gate-west.png) · [中轴两校门与商学院片区](final/web-03-gate-east-central.png)
  - [东部学思湖与教学楼群](final/web-04-east-lake-halls.png) · [东部南区与剧院/紫薇苑](final/web-05-east-south.png) · [西部一教/二教/化学/体化区](final/web-06-west-core.png)
  - [西部新老图/香樟苑/公寓群](final/web-07-west-lib-living.png) · [校园人视近景漫游](final/web-08-roam-street.png)
- **多时段光照预设**：[黄昏](final/web-09-sunset.png) · [细雨](final/web-10-rain.png) · [夜景](final/web-11-night.png)
- **`v1.1` 卫星图校准微尺度升级专项**：[冠生园路三岔口](v1.1-details/01-guanshengyuan-t-junction.png) · [三教与学思湖入口](v1.1-details/02-sanjiao-lake-entrance.png) · [香樟苑东广场](v1.1-details/03-xiangzhang-plaza.png) · [学人路学生生活区大门](v1.1-details/04-gate-life-dorms.png) · [钦州南路复合路口](v1.1-details/05-qinzhou-composite-south-gate.png) · [东区红瓦宿舍与紫薇苑](v1.1-details/06-east-dorms-ziweiyuan.png) · [体化楼与二教广场](v1.1-details/07-west-core-tihua-erjiao.png)
- **性能与 QA 数据**：[stats.json](final/stats.json) · [qa-report.json](final/qa-report.json)

---

## 五、工程复盘：现存缺陷分析与后续改进方向

1. **渲染面数与 Draw Call 预算超标**：当前 `low`（939,596 tris / 356 calls）、`mid`（1,204,196 tris / 356 calls）虽在桌面端单帧 `2-3 ms`，但未压入严格的 `low <= 25 万 / mid <= 60 万 / calls <= 150` 轻量化预算。主因在于 2,205 棵多瓣树冠实例化面数高（4,410–8,677 冠层）且 L2 分区块跨度大、视锥裁剪粒度粗 → **后续**：收紧 LOD 切换阈值、细分 L2 空间剔除块、复用宿舍楼 GPU Instancing，并精简 `lod2` 树冠。
2. **微尺度细节与地形微高差缺口**：建筑坐标与层高基于 OSM + 官方 2.5D 图 + 256 张照片推算（非无人机倾斜摄影），102 栋 L2 楼宇共用统一立面语法，缺少首层商铺门脸、自行车棚、室外连廊与看台细分，地面仍处于 `y = 0` 平面，且 [xuhui-vs-scene-report.md](../official-data/xuhui-vs-scene-report.md) 仍有 24 条次要附楼/退台待核对 → **后续**：补齐微地形与桥面坡度，逐批精修生活区/教学区小品细节。
3. **L2/L3 烘焙 AO 与实时后期缺失**：为控制体积，L2/L3 分区块未烘焙单栋独立 Cycles UV2 AO 贴图，明暗立体感弱于 L1；渲染器尚未启用屏幕空间环境光遮蔽（`N8AO`/`GTAO`）、近景软阴影（`PCSS`）与夜景选择性 Bloom → **后续**：在 `mid`/`high` 档接入轻量后期链提升建筑体块对比度。
4. **复合城市路口与动态校园生态**：3 条及以上城市主干道复合路口仍采用质心圆面收口，锐角街角贴合度不如多边形倒角精确；校内车辆与行人尚为静态场景 → **后续**：升级城市多路交叉口多边形倒角生成，引入轻量动态校车与校园人流。
5. **首屏传输、移动端适配与室内导览**：`mid`/`high` 首次加载需拉取十余 MB GLB，移动端尚未适配双指手势与虚拟摇杆漫游，且导航止步于室外大门 → **后续**：引入视距优先流式加载与 KTX2 纹理压缩（目标首屏 `< 5 MB`）、完善移动端触控 UI，并探索教学楼楼层室内导览。
6. **开源在线预览与协作模板**：当前缺少 GitHub Actions 自动部署在线演示（GitHub Pages / Cloudflare Pages）及师生纠错 Issue 模板 → **后续**：在 `v1.1` 补全 CI/CD 与社区贡献指南。
