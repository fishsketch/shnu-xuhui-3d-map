# 徐汇校区街景精修 · v1.6（七大地标精修 + 庭院停放车辆与微景观）

[打开同机位滑块对照页](compare.html) · [五教旅游学院](wujiao-south-after.png) · [体化楼](tihua-south-after.png) · [三教](sanjiao-south-after.png) · [四教文馨楼](sijiao-north-after.png) · [紫薇苑食堂](ziweiyuan-west-after.png) · [综合办公楼](admin-west-after.png) · [球类馆](ball-gym-front-after.png)

本轮按 [交接指南](../DEFECTS-AND-HANDOFF.md) 推进 **v1.6**，集中完成 **7 栋高频核心建筑** 的 Blender 4.2.9 LTS 专模街景级重建（统一共享门廊参数、几何选边、新增专用 PBR 贴图与 Cycles UV2 AO 烘焙），修复 `tihua-hall` 层数/风格与 `boiler-house` 过期重叠备注，并补齐校内静态停放车辆与庭院微景观。清单保持 **45 组**、**133 个 GLB**（压缩后 **40.51 MB**）。

## 一、七大地标修复与入口对齐对照

| 建筑 | 核心修复 | 共享入口锚点 `[x, z]` | 参考依据 |
| --- | --- | --- | --- |
| **五教 · 旅游学院** `wujiao` | 入口由 `e2` 修正至 `旅游学院` 门厅 `e4`；重建灰米水刷石立面、竖向壁柱、深红褐悬挑门头、双柱、木质坡道与屋顶楼梯间 | `[-180.72, -249.0]`（`porticos.json` `11.4×2.8 m`、2 柱） | [64279](../../official-data/panorama-reference/64279/front.jpg)、[63519](../../official-data/images/buildings/63519_20130509162437454.jpg) |
| **体化楼** `tihua-hall` | 修正 `survey.ts` 层数与风格（6F 米灰 → **3F 红砖坡顶**）；还原明黄窗下肚板、深灰花岗岩左右柱墩门厅（消除遮挡）、玻璃双开门与四坡屋顶 | `[-234.69, -86.0]`（`10.6×3.0 m`、2 柱） | [63510](../../official-data/images/buildings/63510_2013081214330292.jpg) |
| **三教** `sanjiao` | 平屋顶 + 楼梯间替换错误红瓦坡顶；补齐暖砂岩四柱门廊、红陶框玻璃双开门与空调外机 | `[383.15, -3.24]`（`13.6×3.4 m`、4 柱） | [61893](../../official-data/images/buildings/61893_20130424165408519.JPG) |
| **四教 · 文馨楼** `sijiao` | 重建红陶砖立面、1–2 层横条木百叶遮阳板、通长暗框窗、转角玻璃楼梯间塔楼与北门门廊 | `[213.19, 146.25]`（`13.0×3.2 m`、2 柱） | [61851](../../official-data/images/buildings/61851_20130812144628199.jpg) |
| **紫薇苑食堂** `ziweiyuan` | 奶油白小瓷砖女儿墙/宽壁柱、红陶砖主体、通长横窗、西门门廊与 4 组屋顶不锈钢无动力风帽 | `[437.74, -4.7]`（`12.0×3.2 m`、2 柱） | [61895](../../official-data/images/buildings/61895_20130424165537265.JPG) |
| **综合办公楼** `admin` | 西侧新增两层八角切面深色玻璃中庭、斜坡采光顶、7 级环绕深褐花岗岩踏步、悬挑玻璃雨篷、室内前台与赤陶色腰线；横梁按端点对齐并外移铭牌避开楼梯间玻璃 | `[6.0, 113.5]`（`11.6×4.2 m`、2 柱） | [64282](../../official-data/panorama-reference/64282/front.jpg)、[63568](../../official-data/images/buildings/63568_20130509160957912.jpg) |
| **球类馆** `ball-gym` | 几何选边锁定南立面 `e1`（面对综合办公楼）；五开间白色框架柱、底层黑花岗岩柱墩、暖木格栅玻璃双开门、上层 3×2 高窗、三阶红砖踏步与清晰「球类馆」匾额（拉开深度消除 Z-fighting） | `[15.66, 65.13]`（`14.0×2.2 m`、0 外柱） | [63564](../../official-data/images/buildings/63564_20130812133508549.jpg) |

## 二、目录复核与庭院微景观

- **目录核查与过期备注清理**：数值核验 `boiler-house`（外宾楼锅炉房）与 `waibinlou`（外宾楼）重合面积已为 **0.00 m²**，已在 `scripts/scene-links.mjs` 中更新过期说明。其余 24 项 `复核` 主要系校方 2.5D 目录含立面投影偏移的轮廓（如西四–西九高层宿舍、文苑楼、教苑楼、文科实验楼等），为保路网与卫星图地面占地一致未强行平移。
- **停放车辆与微景观**（`src/scene/props.ts`）：复用 `carBodyGeometry` / `carDarkGeometry` 通过 `InstancedMesh` 放置 **11 辆**静态停放车辆（五教前坪 5 辆、四教文馨路北侧 4 辆、教苑楼庭院 2 辆，全部含 OBB 碰撞与避让）；补齐五教前坪西南角白瓷砖阶梯花台与停车位标线、四教 `P 文馨路停车场` 蓝牌与砖砌花槽、紫薇苑西侧绿灰钢丝围栏（留出 `z=-11.5..+7.5` 入口净空）。
- **估绘边界**：空调外机分布、紫薇苑风帽精确间距、停放车辆具体数量/配色与花台植物形态为示意估绘；校方照片与全景多摄于 2013 年，不代表现况装修变化。

## 三、门禁、性能与产物规模

| 检验项 | 结果 |
| --- | --- |
| `npm run report` & `npm run data:master` | 通过（校方 112 条 / 97 项可比轮廓 / 259 项 Master GeoJSON） |
| `npm run validate` | 通过：**0 个冲突**（128 条道路 / 177 处路口 / 131 栋建筑） |
| `npm run check:scene` | 通过：`failures: []`；**13 项重点门厅对齐断言全过**（含全部 7 栋 v1.6 地标）；390 条 A\* 路线可达（`worstDistance: 0.75`）；`low/mid/high` 三档树冠零穿模 |
| `npm run build` & `npm run build:offline` | 均 0 错误通过（`徐汇3D地图-单文件.html`：**5,566,446 字节，~5.57 MB**） |
| 严格断网 `file:///` 检查 | `hasCanvas: true`, `glError: 0`, `errors: []`, `blockedExternal: []` |
| GLB 资产总量 | **45 组 / 133 个 GLB / 40,511,812 字节（~40.51 MB）** |

### 同机位绘制统计（1280×720 高清档，均加载 45 组、`glError=0`）

| 机位 | 修改前 Calls / Tris | 修改后 Calls / Tris |
| --- | ---: | ---: |
| `wujiao-south` | 92 / 1,083,024 | 101 / 1,096,988 |
| `tihua-south` | 132 / 1,230,239 | 146 / 1,239,313 |
| `sanjiao-south` | 127 / 1,160,898 | 130 / 1,175,086 |
| `sijiao-north` | 116 / 1,243,346 | 120 / 1,252,742 |
| `ziweiyuan-west` | 76 / 1,007,372 | 78 / 1,011,434 |
| `admin-west` | 302 / 1,387,390 | 314 / 1,399,782 |
| `ball-gym-front` | 274 / 1,466,438 | 291 / 1,478,310 |

## 四、主要修改与新增文件

- 数据与校验：`src/data/survey.ts`、`scripts/scene-links.mjs`、`scripts/scene-check.js`、`assets-src/landmarks/porticos.json`
- 运行时与微景观：`src/scene/buildings.ts`、`src/scene/props.ts`
- Blender 精模与材质：`tools/blender/landmarks/v16_heroes.py`（新增）、`tools/blender/landmarks/admin.py`（升级）、`tools/blender/landmarks/west_conf_gym.py`（升级）、`tools/blender/build_all.py`、`tools/blender/lib/materials.py`
- 新增 PBR 与牌匾贴图：`assets-src/textures/pebbledash_gray_*`、`ochre_spandrel_*`、`timber_louver_*`、`cream_tile_*`、`crimson_fascia_albedo.png`、`sign_wujiao_tourism.png`
- 备份：`output/playwright/east-west/v16-heroes/backup/`