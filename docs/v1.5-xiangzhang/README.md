# 徐汇校区街景精修 · v1.5（香樟苑 + 音乐厅 + 六教 + 二教 + 中日友好园 + 二教圆形花坛）

[打开同机位滑块对照页](compare.html) · [香樟苑东门](xz-east-after.png) · [香樟苑实走到达](xz-nav-ui.png) · [断网单文件](xz-offline.png) · [音乐厅西入口](ch-west-after.png) · [六教商学院](lj-south-after.png) · [二教数理学院](ej-south-after.png) · [二教圆形花坛](erjiao-roundabout-after.png) · [二教门厅回望](erjiao-back-after.png) · [教师群雕与园林](garden-statue-after.png) · [中日友好园小湖](garden-pond-after.png)

本轮按 [交接指南](../DEFECTS-AND-HANDOFF.md) 完成 **P0 香樟苑入口/导航/碰撞统一**、**P1 香樟苑与东广场街景精修**，以及 **P2 #1 音乐厅西入口修复**，并顺延按文苑楼精细度标准升级了 **六教（商学院）** 与 **二教（数理学院）** 两栋高频教学楼。全部模型均由本地 Blender 4.2.9 LTS 增量重建并通过 Cycles AO 烘焙与 Meshopt/WebP 压缩，清单保持 **45 组**、**133 个 GLB**。

## 一、核心修复与前后坐标对照

| 建筑 | 缺陷 | 修复前 `entrance` / `spawn` | 修复后 `entrance` / 门廊参数 | 参考依据 |
| --- | --- | --- | --- | --- |
| **香樟苑** `xiangzhang` | 精模门在东墙、运行时自动选到北墙，错位约 55 m；广场报刊亭与黄伞遮挡视线 | `[-324.060, 66.825]` / `[-325.044, 60.501]` | `[-275.705, 93.105]`（东墙 `e4`），`porticos.json` `13.0×3.4 m`、4 柱（`u=±5.7,±1.9`, `v=2.7`） | [61744](../../official-data/images/buildings/61744_2013042312290618.JPG)、[64290 正面](../../official-data/panorama-reference/64290/front.jpg)、[右侧](../../official-data/panorama-reference/64290/right.jpg) |
| **音乐厅** `concert-hall` | 精模因 OBB 角度反相把门廊建在东侧，正西侧为白墙；TS 声明 0 柱缺双红柱碰撞 | 正西白墙 / 0 柱碰撞 | `[162.250, -31.190]`（西墙 `e1`），`porticos.json` `14.5×4.8 m`、2 红柱（`u=±5.6`, `v=3.9`） | [61847](../../official-data/images/buildings/61847_20130812121315462.jpg) |
| **六教 · 商学院** `liujiao` | 运行时入口偏至西侧附翼 `e5`，南侧庭院无两层红砖门框 | `[3.470, -44.115]` | `[28.955, -53.485]`（南墙 `e3`），`porticos.json` `13.0×3.4 m`、4 柱（`u=±5.7,±1.9`, `v=2.7`） | [64283](../../official-data/panorama-reference/64283/front.jpg)、[63493](../../official-data/images/buildings/63493_20130509161943880.jpg) |
| **二教 · 数理学院** `erjiao` | 门廊仅 2 根白柱、缺乏红砖厚挑檐与深褐花岗岩方柱、无百叶空调架 | 2 白柱无两侧碰撞 | `[-166.685, -163.955]`（南墙 `e6`），`porticos.json` `13.0×3.6 m`、4 柱（`u=±5.7,±1.9`, `v=2.9`） | [64278](../../official-data/panorama-reference/64278/front.jpg)、[63508](../../official-data/images/buildings/63508_20130509161254413.jpg) |

## 二、实证细节与估绘边界

- **香樟苑**：实证还原白瓷小砖外墙（新增 `xiangzhang_tile` PBR 贴图）、双圆角白砖鼓楼与竖向暗框楼梯间玻璃带、红色底层餐饮门面与中央退进双开玻璃门、二层开敞廊、三层高窗带、南立面圆端胶囊横窗与弧形雨篷、内转角敞开式外楼梯、东广场圆角两级砖台报刊亭（红顶蓝底檐篷）及 5 组树荫黄伞餐饮桌椅。报刊亭具体海报内容、空调外机数量与屋顶排风机位置为估绘。
- **音乐厅**：修复西入口几何选边后，实证还原白色灰泥主体、浅灰花岗岩裙墙、红砖门柱与侧壁柱、高窗分格、深灰混凝土悬挑雨篷、三阶红褐花岗岩踏步、两根红圆柱与四盏金色流苏红宫灯（外侧两盏外移至 `u=±6.65` 避开柱面穿插）。
- **六教 & 二教**：实证还原六教两层三开间红砖镂空门框、米色铭牌底板、无障碍坡道、庭院木栈道与两顶青绿遮阳伞，以及二教厚重红砖挑檐、四根深褐花岗岩方柱、右侧无障碍坡道与两侧深色百叶空调架。六教木栈道与遮阳伞尺寸为示意估绘。
- **历史影像限制**：项目内建筑照片与全景多摄于 2013 年，不能代表现况装修或植被变化。保留 `src/data/osmCampus.json` 与既有地理轮廓，未为修入口平移楼体。

## 三、门禁、性能与产物规模

| 检验项 | 结果 |
| --- | --- |
| `npm run validate` | 通过：**0 个冲突**（128 条道路 / 177 处路口 / 131 栋建筑） |
| `npm run check:scene` | 通过：`failures: []`；**16 项新增门厅/立柱/接驳断言全部通过**；390 条 A\* 路线全部可达（`worstDistance: 0.75`）；`low/mid/high` 三档树冠零穿模 |
| `npm run build` & `npm run build:offline` | 均 0 错误通过 |
| 真实 HUD + 严格断网 `file:///` 验证 | `glError: 0`，`errors: []`，`blockedExternal: []`，`embeddedLoaded: 7/7`，搜索「香樟苑」正确落于东广场步道末端并正对中央门廊 |
| 133 个 GLB 磁盘总量 | **36,198,060 字节（~36.20 MB）**（上轮 33,145,396 字节，增加主要来自 4 栋精模 AO/白瓷小砖贴图与窗格细部） |
| `徐汇3D地图-单文件.html` | **5,555,832 字节（~5.56 MB）**（内嵌 7 组精模，香樟苑/音乐厅/六教/二教均同步复用 TS 共享门廊几何与碰撞） |

### 同机位绘制统计（1280×720 高清档，均加载 45 组、`glError=0`）

| 机位 | 修改前 Calls / Tris | 修改后 Calls / Tris |
| --- | ---: | ---: |
| `xz-east` | 128 / 1,377,151 | 135 / 1,377,544 |
| `xz-corner` | 142 / 1,379,791 | 149 / 1,380,184 |
| `ch-west` | 190 / 1,347,088 | 192 / 1,349,868 |
| `ch-oblique` | 210 / 1,364,338 | 212 / 1,367,118 |
| `lj-south` | 140 / 1,304,876 | 145 / 1,303,490 |
| `ej-south` | 103 / 1,214,889 | 106 / 1,212,475 |

## 四、主要修改与新增文件

- 共享门廊参数：`assets-src/landmarks/porticos.json`
- 运行时与道具：`src/scene/buildings.ts`、`src/scene/props.ts`、`src/data/campusRoads.ts`（`plaza-xiangzhang` 西沿）
- Blender 精模与材质：`tools/blender/landmarks/xiangzhang.py`（新增）、`tools/blender/landmarks/concert_hall.py`（重写修复朝向）、`tools/blender/landmarks/teaching_west_v15.py`（新增 `liujiao` & `erjiao`）、`tools/blender/build_all.py`、`tools/blender/lib/materials.py`
- 新增 PBR 贴图：`assets-src/textures/xiangzhang_tile_{albedo,roughness,normal}.png`、`shop_red_albedo.png`、`gold_trim_albedo.png`
- 回归断言：`scripts/scene-check.js`
- 备份与中间产物：`output/playwright/east-west/v15-xz/backup/`
- 尚未解决的后续项见 [DEFECTS-AND-HANDOFF.md](../DEFECTS-AND-HANDOFF.md)（24 项目录 `复核` 轮廓、2 项 `待核`、桥面坡度与湖岸驳岸、其余教学楼精修）。

## 五、补充精修：二教门前圆形雪松环岛花坛 & 中日友好园小园林与小湖

针对用户反馈补充排查原型影像（[64278/back.jpg](../../official-data/panorama-reference/64278/back.jpg)、[64281/front.jpg](../../official-data/panorama-reference/64281/front.jpg)、[64281/right.jpg](../../official-data/panorama-reference/64281/right.jpg)、校方手绘导览图及本地卫星缩放图），完成两处地标微环境还原（未改 Blender 清单，保持 **45 组 / 133 GLB**）：

| 补建项目 | 位置与几何参数 | 实证还原要素 | 估绘边界 |
| --- | --- | --- | --- |
| **二教门前圆形雪松环岛花坛** | `[-164.8, -151.8]`，外半径 `3.15 m`；双正交方框近似圆台碰撞（`hx=hz=2.28 m`） | 竖贴橘陶小砖圆台（36 道竖向砖缝 + 8 个泄水孔）、浅灰花岗岩压顶、暗土与 56 簇 alpha 镂空红檵木/暗绿灌木、三脚木支撑架、6 层雪松针叶冠（底枝 `y=3.55 m` 保通透）；两侧各 1 条弧端粉花花带（`[-181.5, -157.5]`、`[-148.5, -159.5]`）；`plaza-erjiao` 铺装改为 `stone-grid` | 砖缝与泄水孔间距、灌木丛数量与两侧花带长度 |
| **中日友好园小园林** | 教师群雕 `[-54, 4]` 南侧（背后），红柱紫藤花架 `[-66.5, 25.0]`、日式石灯笼 `[-46.5, 48.0]` | 降低前景绿篱（`h=0.34 m`, `z=1.88`）完整露出「厚德 博学 求是 笃行」八字金铭并加宽弧形花坛；新增红柱紫藤/常春藤花架凉亭（带木长椅与柱碰撞）、3 棵高耸水杉（避开 `west-track-n`）、2 棵樱花树、1 棵红枫与 2 张湖畔长椅；全部树叶改用 `tintedFoliage()` alpha 镂空材质 | 花架精准尺寸、水杉与樱花精确坐标/株数 |
| **中日友好园小湖 `gardenPond`** | 中心约 `(-55, 60)`（`x ∈ [-63.5, -46.2]`, `z ∈ [48.2, 72.4]`），`WATER_Y=-0.30` | 在 `waterShapes.ts` 与 `ground.ts` 同步开洞；苔石斜坡驳岸与压顶、6 组太湖石假山（含碰撞）、14 簇荷叶与粉荷花、衔接 `garden-loop` 的东岸亲水木平台（`[-44.2, 58.0]`，含栏杆碰撞与 `WalkPlatform`）、重排 `garden-loop` 绕湖东/南侧并补 `tag: 'water'` 水面阻挡 | 精确岸线轮廓、太湖石形态、荷花密度 |

### 补充门禁与同机位绘制统计（1280×720 高清档，均加载 45 组、`glError=0`）

| 机位 | 修改前 Calls / Tris | 修改后 Calls / Tris | 关键核验 |
| --- | ---: | ---: | --- |
| `erjiao-roundabout` | 105 / 1,214,866 | 115 / 1,227,394 | 橘陶竖砖缝、花岗岩压顶、木支撑架、alpha 镂空灌木与雪松、stone-grid 广场 |
| `erjiao-back` | 223 / 1,397,218 | 246 / 1,425,252 | 门厅回望通透度、两侧净空（`x=-160.6` / `-169.0` 可通行） |
| `garden-statue` | 131 / 1,383,725 | 143 / 1,399,545 | 八字金铭完整可见、前景弧形花带、红枫、花架凉亭、三棵水杉及远景小湖 |
| `garden-pond` | 144 / 1,358,644 | 153 / 1,367,868 | 腰形小湖倒影、荷叶荷花、太湖石、亲水木平台、石灯笼、长椅与樱花树 |

- **校验结果**：`npm run validate` **0 个冲突**（128 条道路 / 177 处路口 / 131 栋建筑）；`npm run check:scene` **`failures: []`**（新增圆形花坛中心阻挡、两侧可通行、`gardenPond` 水面阻挡全部通过，390 条 A\* 路线可达，`low/mid/high` 零树穿模）；`npm run build` 与 `npm run build:offline` 0 错误通过（`徐汇3D地图-单文件.html` 现为 **5,562,645 字节，~5.56 MB**）。
- **主要变更文件**：`src/scene/waterShapes.ts`、`src/scene/water.ts`、`src/scene/ground.ts`、`src/scene/monuments.ts`、`src/data/campusRoads.ts`、`scripts/scene-check.js`。
