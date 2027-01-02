# 上师大徐汇 3D 地图 · 下一位 Agent 执行指南

**2027-01-02 接手基线 · v2.0 已完成（全校道路标线、贴路缘行道树、开敞草坪与 4 处标志性景观岛街景校准），以下为后续建议。**

## v2.0 已完成项（详见 [docs/v2.0-roads-trees/README.md](v2.0-roads-trees/README.md) 与 [compare.html](v2.0-roads-trees/compare.html)）

- **道路、标线与新增广场**：新增体化楼南侧法桐步道 `tihua-approach`（`[-230.8,-63.6] → [-234.3,-83.8]`）与 4 处实证广场（`plaza-liujiao`、`plaza-admin-court`、`plaza-bowen`、`plaza-wujiao`）；将校内 `main` 道路中线直接改为黄色虚线（`materials.ts`），消除白黄重影。
- **全校行道树街景化校准**：`environment.ts` 按 20 处全景校准 22 条主干道树种与株距（悬铃木/香樟/银杏/樱花），贴路缘种植并遵守 `walkSides` 与分隔带方向，新增齐平花岗岩树池石框 `pitCurbMesh`，扩展 `vergeStreet` 覆盖 8 条支路及 `tihua-approach`，保留文苑大草坪与教师群雕等 6 处开敞禁种区，并强制零树干压路面。树木总量 `2,891` + `52` 垂柳（原 `2,207`），三档树冠零穿模。
- **4 处标志性景观岛**：综合办公楼大圆形花坛环岛（240 簇万寿菊 + 绿叶垫 + 苏铁）、桂林路正门东侧河滨花坛岛、六教南庭院 4 座环纹海枣树池（三段式下垂羽叶）、博文楼前 4 座木条纹花箱（alpha 镂空盆景灌木）。
- **回归门禁**：`validate` **0 冲突**（129 条道路 / 178 处路口），`check:scene` **`failures: []`**（含零树干压路面、环岛碰撞、`tihua-approach` 通行性、390 条路线），`徐汇3D地图-单文件.html`（**5.57 MB**）严格断网 `glError: 0, blockedExternal: []`。

## v1.6 已完成项（详见 [docs/v1.6-heroes/README.md](v1.6-heroes/README.md) 与 [compare.html](v1.6-heroes/compare.html)）

- **七大地标 Blender 4.2 + Cycles AO 重建**：新增 `tools/blender/landmarks/v16_heroes.py` 与 6 组 PBR/牌匾贴图（`pebbledash_gray`、`ochre_spandrel`、`timber_louver`、`cream_tile`、`crimson_fascia_albedo`、`sign_wujiao_tourism`），统一 `porticos.json` 共享参数并几何选边重建 `wujiao`（五教/旅游学院）、`tihua-hall`（修正为 3F 红砖明黄肚板坡顶）、`sanjiao`（五层米白平顶 + 四柱砂岩门廊）、`sijiao`（红陶砖 + 木百叶 + 转角玻璃楼梯塔）、`ziweiyuan`（奶油瓷砖女儿墙 + 4 组屋顶风帽）；升级 `admin.py`（两层八角切面深色玻璃中庭 + 7 级踏步 + 玻璃雨篷 + 赤陶腰线）与 `west_conf_gym.py`（`ball-gym` 五开间黑花岗岩柱墩、暖木格栅玻璃门、3×2 高窗与清晰匾额）。
- **目录备注与微景观**：确认 `boiler-house` 与 `waibinlou` 重合面积已为 `0.00 m²` 并更新 `scripts/scene-links.mjs`；在 `src/scene/props.ts` 新增 **11 辆**静态停放车辆（`InstancedMesh` + OBB 碰撞）、五教花台与车位标线、四教 `P 文馨路停车场` 牌与花槽、紫薇苑西侧绿灰钢丝围栏（留出入口净空）。
- **回归门禁**：`manifest.json` 保持 **45 组** / 133 GLB（**40.51 MB**），`validate` **0 冲突**，`check:scene` **`failures: []`**（13 项门厅对齐全过、390 条路线、三档树冠零穿模），`build` / `build:offline`（**5.57 MB**）与严格断网 `file:///` 检查均通过。

## v1.5 已完成项（详见 [docs/v1.5-xiangzhang/README.md](v1.5-xiangzhang/README.md) 与 [compare.html](v1.5-xiangzhang/compare.html)）

- **P0 香樟苑东门统一**：共享 `assets-src/landmarks/porticos.json`（`13.0×3.4 m`、4 柱 `u=±5.7,±1.9, v=2.7`），消除约 55 m 错位（`[-324.06, 66.83]` → `[-275.705, 93.105]`），实走与严格断网单文件（5.56 MB）均验证通过。
- **P1 香樟苑与东广场精修**：新增白瓷小砖 PBR 与 `tools/blender/landmarks/xiangzhang.py`（双圆角鼓楼、竖向楼梯间玻璃带、红门面与退进玻璃门、2F 开敞廊、3F 高窗带、南侧圆端胶囊窗），报刊亭移至东南圆角两级砖台，5 组黄伞桌椅移至东北台地。
- **P2 #1 音乐厅西入口修复**：修复 `tools/blender/landmarks/concert_hall.py` OBB 角度反相缺陷（原西侧为白墙），对齐共享双红柱碰撞（`u=±5.6, v=3.9`）并还原 61847 宫灯与红花岗岩踏步。
- **顺延升级 · 六教（商学院）与二教（数理学院）**：新增 `tools/blender/landmarks/teaching_west_v15.py`，修复六教入口选边至南侧庭院 `e3`（`[28.955, -53.485]`），补齐六教两层红砖门框、木栈道青绿遮阳伞及二教厚砖挑檐、四根深褐花岗岩方柱与百叶空调架。
- **补充精修 · 二教圆形雪松环岛花坛 & 中日友好园小园林与小湖**：依据 `64278/back.jpg`、`64281/{front,right}.jpg`、手绘导览图与卫星图，补建二教门前圆形橘陶小砖雪松环岛花坛（`[-164.8, -151.8]`, `r=3.15 m`，双框近似圆碰撞 + 两侧弧端粉花花带 + `stone-grid` 广场）以及教师群雕背后的 `gardenPond` 腰形小湖（中心约 `(-55, 60)`，驳岸、太湖石、荷叶荷花、亲水木平台、`tag:'water'` 碰撞）、红柱紫藤花架凉亭、石灯笼、长椅、水杉、樱花与红枫，并将前景绿篱降低至 `0.34 m` 完整露出「厚德 博学 求是 笃行」金铭。全部树叶改用 `tintedFoliage()` alpha 镂空材质。
- **回归门禁**：`validate` **0 冲突**，`check:scene` **`failures: []`**（含新增门厅/立柱/接驳、二教圆形花坛及友好园小湖水面阻挡断言，390 条路线、三档树冠零穿模），`manifest.json` 保持 **45 组**，`徐汇3D地图-单文件.html` 约 **5.56 MB**。

## 下一批建议任务（v1.6）

1. **目录 24 项 `复核` 与 2 项 `待核` 轮廓核查**：参照 [校方目录对照报告](../official-data/xuhui-vs-scene-report.md)，优先成组核对西四至西九学生宿舍的楼号/连廊/附楼，再复核文苑楼（13.7% IoU）、教苑楼（24.8%）、文科实验楼（16.1%）、六教C座（15.9%）及 `boiler-house` 与 `waibinlou` 重叠。逐项记录前后 IoU 与中心偏差，证据不足保持原位。
2. **桂林路过街口、跨河桥与学思湖岸**：复测路缘、栏杆接缝、树影与远近景切换；有实拍或明确缺陷再引入桥面微拱与缓坡驳岸，同步更新视觉表面、`heightAt`、碰撞与 A* 路线。
3. **其余高频地标街景精修**：按文苑楼/香樟苑精细度继续推进 `wujiao`（全景 64279）、`sanjiao`（61893）、`sijiao`（61851）、`ziweiyuan`（61895）、`tihua-hall`（63510）与 `ball-gym`（64259）。

## 可以直接发给接手 Agent 的指令

> 在 `H:\上师大の生活\26下半年 大三上\徐汇3D地图` 内继续推进 v1.6。先读 `docs/DEFECTS-AND-HANDOFF.md` 与 `docs/v1.5-xiangzhang/README.md`，优先成组核查校方目录 24 项 `复核` 轮廓（西四–西九、文苑/教苑/锅炉房），再复测桥头路缘与学思湖驳岸。沿用“备份 → 基线截图 → 失败测试 → 增量重建 → 全套门禁 → 同机位对照 + 断网单文件复核”工作流，保留他人未提交工作。

---

## 1. 先修香樟苑，再做下一栋（v1.4 → v1.5 原始记录，已完成）

### P0 · 让精模、单文件版和导航使用同一处主入口

本次在项目场景中读取了 `built.landmarks`，并按 Blender 脚本的选边规则复算了主门。下表坐标为本地米制 `[x,z]`。差值来自两个模型的选边结果，不能当作实地测量误差。

| 核查点 | 接手时的值 | 依据 |
| --- | --- | --- |
| 网页精模主门所在东墙中点 | `[-275.705, 93.105]` | `data/buildings.master.geojson` 和 `tools/blender/landmarks/campus_halls.py` 的 `xiangzhang` 分支 |
| 运行时入口 `entrance` | `[-324.060, 66.825]`，在北侧 | `src/scene/buildings.ts` 的 `chooseEntrance` 自动选边 |
| 当前漫游落点 `spawn` | `[-325.044, 60.501]` | 地标启动漫游和路径规划使用的室外点 |
| 东广场步道 | `canteen-spur` 从 `[-235.2,93]` 至 `[-269,93]`，宽 2.8 米 | `src/data/campusRoads.ts` |
| 近景门廊 | Blender 设为宽 13 米、深 3.2 米、4 柱。TS 初值为宽 14 米、深 4 米、2 柱 | 两边还有各自的限宽、限深规则，须核对最终几何 |

1. **先复现再动手。** 保存第 3 节的基线图。搜索“香樟苑”，分别点进入漫游、从正门导航、从东广场步行接近。核实到达侧、面朝方向、门柱和步道净空。
2. **先写会失败的测试。** 在 `scripts/scene-check.js` 搜索“门厅未对齐”，给 `xiangzhang` 增加独立的东墙参考点检查。沿用现有 0.25 米内部对齐容差。另测 `spawn` 在东墙外、半径 0.4 米可站立、从步道末端至落点可走，门柱中心不能穿过。入口是墙边锚点，落点在门外，两者分开断言。
3. **统一几何。** 检查 `ENTRANCE_HINTS`、`GRAND`、`buildEntrance`、`frameObstacle`。优先复用 `assets-src/landmarks/porticos.json` 和 `tools/blender/landmarks/porticos.py` 的共享参数方案，核对柱距、台阶、雨篷底高和南侧次入口。保留其他楼的自动选边及避障。检查 `src/scene/props.ts` 已有报刊亭、黄伞区和 `src/data/campusRoads.ts` 的 `plaza-xiangzhang`。不要为修入口平移整栋楼。
4. **记录修复后的两个坐标。** 核实步行、骑行与驾车换步行的最后一段都能到达，且网页精模加载前后和断网版没有换门、隐形柱、悬空台阶。若现场依据推翻了东墙方案，保留对照证据并同步调整主门定义与测试。

### P1 · 精修同一段街景

先看[建筑照 61744](../official-data/images/buildings/61744_2013042312290618.JPG)、[全景 64290 正面](../official-data/panorama-reference/64290/front.jpg)和[右侧](../official-data/panorama-reference/64290/right.jpg)。重点对照白色小砖圆角墙、横向开敞廊、红色底层门面、广场台阶和树荫下的黄伞。已有物件先核对位置与比例。以模型轮廓、门窗进深、遮挡关系和材质尺度为主，避免堆叠广告、标签或重复设施。历史照片不能证明现状，投影机位也不能直接用作门坐标。

### P2 · 后续按独立批次推进

| 顺序 | 工作内容 | 完成标志 |
| --- | --- | --- |
| 1 | 音乐厅 `concert-hall`。对照[建筑照 61847](../official-data/images/buildings/61847_20130812121315462.jpg)、`assets-src/landmarks/concert-hall.spec.json`、`tools/blender/landmarks/concert_hall.py` 与 TS。精模已有两根红柱，TS 通用入口声明为 0 柱，另有手工装饰。 | 核验红柱实际阻挡、灯笼、台阶、挑檐和高窗，交付西入口正面与斜视对照。目录 61847 与全景 64274“小音乐厅”需分开辨认。 |
| 2 | 对照[校方目录报告](../official-data/xuhui-vs-scene-report.md)，先按西四至西九宿舍的楼号、连廊、附楼和邻接关系成组核查，再看文苑楼与教苑楼。 | 97 项可比轮廓中 24 项需复核，另有 63855 百奥奇公司和 64218 靶场待核。逐项记下证据、调整前后交并比及中心偏差。证据不足保留原位。 |
| 3 | 复测桂林路过街口、沿河桥头和学思湖岸的路缘、栏杆接缝、树影与远近景切换。 | 有实拍或明确缺陷再改坡度。视觉表面、`heightAt`、碰撞与路线同时验证。按相同设备、机位、画质比较调用数、三角形和实测帧耗时。 |


## 2. 先了解现有成果和修改入口

- 看[文苑楼与湖区对照](v1.3-east/compare.html)、[桂林路两侧对照](v1.4-streets/compare.html)及[上轮验收和精度限制](v1.4-streets/README.md)。文苑楼、学思湖、九曲桥、陶行知像、正门、教苑楼群、新图书馆均有专项处理。全校窗框、天空与夜灯、行道树、车棚、长椅、树池、车辆朝向也已处理。复用这些成果，有证据再返工。
- 地面用米制 `[x,z]`，东为 +x，南为 +z，高为 +y。Blender 以楼体中心为原点时用 `(x-cx, -(z-cz), 高度)`。保留 `src/data/osmCampus.json` 原始快照，避免重复做 GCJ-02 转换。模型、字体和贴图使用本地资源。
- 先看 `git status --short` 和本次目标文件的差异。工作区已有多轮未提交改动，保留未跟踪文件。重建前备份目标 GLB 和清单到本轮输出目录。多人协作时按楼栋分工，由一人依次写共享清单、报告、`dist` 和单文件。

| 需要改什么 | 从哪里查起 |
| --- | --- |
| 楼体与道路 | `src/data/campusModel.ts`、`layout.ts`、`survey.ts` 管理布局与校准，`campusRoads.ts`、`roadNetwork.ts` 管理道路与路网。先找源数据，生成的 GeoJSON 只作核查和 Blender 输入。 |
| 街景与导航 | `src/scene/buildings.ts` 查门、简模和碰撞，`src/scene/props.ts` 查设施，`src/scene/environment.ts` 查环境。沿 `src/main.ts`、`src/controls/roamController.ts`、`src/ui/hud.ts` 追踪选点和漫游。 |
| 精模与切换 | `tools/blender/landmarks/` 按 ID 查专用生成器，`tools/blender/lib/facade.py` 查共用立面。近景保留窗洞进深，远处简化窗格，避免背板挡玻璃。保留 `sign_*` 和 `AO_UV`，检查 `src/scene/glbLoader.ts` 的分级加载和旧模型隐藏逻辑。 |
| 双击离线版 | `scripts/make-standalone.mjs` 当前内嵌 7 组，香樟苑和音乐厅使用 TS 模型。优先让两版的门廊位置、轮廓和通行一致。若增加内嵌模型，连同材质和解码依赖一起断网复测，记录体积变化。 |

## 3. 每批工作流 · 先留原图，再改，再从同一位置验收

### A. 准备并保留基线

在 PowerShell 运行。项目已有依赖时直接复用。需要 Node、Python 和 Python Playwright 的 Chromium。仅生成精模时需要 Blender，本机路径为 `H:\tools\blender\blender.exe`。以下任一步失败先看报错并停止后续发布，避免混用新旧产物。

```powershell
Set-Location -LiteralPath 'H:\上师大の生活\26下半年 大三上\徐汇3D地图'
git status --short
npm run build
```

下面的函数直接调用现有截图脚本，只在当前 Python 进程注册两个机位。保留同一个 PowerShell 窗口。首次运行使用空的批次目录，已有基线时换一个批次名，避免覆盖。

```powershell
$Batch = 'v15-xz'
function Save-XiangzhangView([string]$Stage) {
@'
import sys, runpy
m = runpy.run_path('tools/capture-landmarks.py')
shots = {
    'xz-east': ('xiangzhang', [-249, 1.72, 93], [-275.7, 4.4, 93.1]),
    'xz-corner': ('xiangzhang', [-261, 1.72, 109.86], [-275.7, 4.6, 93.1]),
}
m['VIEWS'].update(shots)
m['capture'](m['OUT'] / sys.argv[1], list(shots))
'@ | python -X utf8 - $Stage
    if ($LASTEXITCODE) { throw '截图失败，查浏览器错误和模型加载状态' }
}
Save-XiangzhangView "$Batch/before"
```

截图与 `stats.json` 写在 `output/playwright/east-west/<批次>/<阶段>/`。脚本自动启动本地服务并读取 `dist`。交接时在当前构建用高清 1280 × 720 试拍，两个机位均加载 45 组、`glError=0`。正面能看清步道中线与四柱，东南侧斜视能看清侧墙、台阶和报刊亭遮挡。建议把照片放在旁边逐项对照。

| 机位 | 当前绘制调用 | 当前三角形 | 重点检查 |
| --- | ---: | ---: | --- |
| `xz-east` | 128 | 1,377,151 | 门廊与步道对齐、牌匾清晰度、入口层次 |
| `xz-corner` | 142 | 1,379,791 | 转角体量、窗洞、侧面进深与亭子位置 |

### B. 修复并按改动范围重建

先复现第 1 节的失败用例，再修代码。只改 TS 入口与碰撞可以直接进入 C。若修改了楼体轮廓、数据校准或道路，按顺序刷新报告和建模输入，检查目标楼和周围楼的差异。

```powershell
npm run report
if ($LASTEXITCODE) { throw '报告生成失败' }
npm run data:master
```

`report` 会写 `official-data/xuhui-scene-index.json` 和对照报告。`data:master` 据此更新 `data/buildings.master.geojson` 与 `data/ground-2d.geojson`。若改动影响精模几何或 Blender 脚本，再执行以下增量重建。

```powershell
python -X utf8 tools/blender/build_all.py --only xiangzhang
if ($LASTEXITCODE) { throw 'Blender 增量构建失败' }
node tools/compress-glb.mjs --only xiangzhang
```

核对 `public/assets/buildings/manifest.json` 和 `xiangzhang.lod*.glb`。`--only` 适用于白名单中且已在主数据和清单内的独立地标。其他分区先查生成器分组。单楼改动避免全量 `npm run assets`、整批窗框重建或重复压缩。改共享门廊时列出全部使用方，逐一复测。

### C. 构建、复拍与实走

```powershell
npm run validate
if ($LASTEXITCODE) { throw '布局校验失败' }
npm run check:scene
if ($LASTEXITCODE) { throw '场景校验失败' }
npm run build
if ($LASTEXITCODE) { throw '网页构建失败' }
npm run build:offline
if ($LASTEXITCODE) { throw '单文件构建失败' }
Save-XiangzhangView "$Batch/after"
Save-XiangzhangView "$Batch/night"
python -X utf8 tools/capture-landmarks.py "$Batch/control" gate library court cycles seating
```

- **场景回归**。对照 `output/playwright/east-west/end-check.log`。上轮布局零冲突，129 个目的地、131 个楼体、128 条道路，390 条路线、7,386 个路面采样、5 个上岛采样、3 条正门通道通过。增减须能解释。确认新增的香樟苑断言真的执行了。此测试不能证明精模的门在正确位置。
- **完整网页**。在另一窗口从项目根目录执行 `npm run preview -- --host 127.0.0.1 --port 4186 --strictPort`，打开 [本地预览](http://127.0.0.1:4186/)。保留界面实走 P0 路线，切换日夜和高、中、低画质，观察从远到近是否跳动、重影、穿模。截图脚本隐藏界面并固定渲染，目录末级为 `night` 才拍夜景。检查 `stats.json` 的 `errors` 为空、`glError` 为 0，精模与旧楼体不重叠。
- **单文件**。断网双击根目录 `徐汇3D地图-单文件.html`，重复搜索、导航、落地转身和进出广场，检查贴图和控制台。当前体积约 5.55 MB。完整网页有 45 组、133 个 GLB，共 33,145,396 字节。记录变化原因。模型组数变化时同步核实截图脚本内的固定数量判断。截图统计用于同机位比较，帧率另用正常运行页面测量。

## 4. 本轮交付清单

建议将精选结果放到 `docs/v1.5-xiangzhang/`，完整运行日志和中间图留在本轮输出目录。按下表交接，完成 P0 后再扩展范围。

| 项目 | 必须能复查的内容 |
| --- | --- |
| 证据与结果 | 引用照片编号，列出修复前后入口与落点、选边原因、实证细节和估绘部分。 |
| 对照与验收 | 两个机位修改前后图、夜景、带导航界面的到达图及断网截图。附命令结果、关键性能数字与未通过项目。 |
| 修改范围 | 列出源码、重建的模型 ID、清单和产物路径。确认旧工作未被覆盖，下一步只列尚未解决的问题。 |

**现行指南到此结束。** 以下归档保留 v1.2 当时的判断，部分路径、命令和任务状态已过期。出现冲突时以当前代码、本地照片、本次实测和上面的指南为准。

<details>
<summary>历史附录 · v1.2 原始审计与协作记录，仅供追溯</summary>

# Defects Audit & Multi-AI Collaboration Handoff (`docs/DEFECTS-AND-HANDOFF.md`)

> 后续进展见[东区街景复核与遗留问题](v1.3-east/README.md)及[同机位对照](v1.3-east/compare.html)。下文保留 v1.2 的历史记录，实施前请核对现有代码。

> **Purpose**: Brutally honest engineering audit of remaining defects in **SHNU Xuhui 3D Campus Map (`shnu-xuhui-3d-map`)** after the `v1.2` internal road realignment, structured so **another AI assistant can immediately pick up and fix specific modules without breaking invariants**.

---

## 1. Quickstart & Hard Invariants (Read Before Editing Anything)

- **Coordinate System**: Right-handed metric `x-z` ground plane (`+x` = East, `+z` = South, `+y` = Up), origin `(121.414, 31.1631)` WGS84 (`GCJ-02 -> WGS84 -> local` already baked; **never apply a second GCJ-02 offset**).
- **Zero External Runtime Assets**: No runtime CDN, no live map tiles, no external fonts/textures. Everything loads from local `public/assets/`.
- **Immutable Source Snapshot**: **NEVER edit `src/data/osmCampus.json`**.
- **3D Asset Pipeline** (`Blender 4.2.9 LTS` + `@gltf-transform`):
  - L1 Hero Landmarks: `tools/blender/landmarks/*.py` -> `tools/blender/build_all.py` -> `node tools/compress-glb.mjs` (Draco + Meshopt + WebP).
  - L2/L3 Procedural Zones: `tools/blender/batch_l2_l3.py` reading `data/buildings.master.geojson`.
  - After changing `src/data/campusRoads.ts` or `src/data/campusBuildings.ts`, regenerate master GeoJSON via `npm run data:master`.
- **5 Mandatory Quality Gates** (ALL must pass with 0 errors before considering any change complete):
  ```powershell
  npm run data:master
  npx tsc --noEmit
  npm run build
  npm run validate       # Must report: 0 个冲突
  npm run check:scene    # Must report: failures: [], 390 navigation routes passable, 0 tree-in-wall across low/mid/high
  npm run report         # Refreshes official-data/xuhui-vs-scene-report.md & xuhui-scene-index.json
  ```

---

## 2. What Was Fixed in `v1.2` (Campus Internal Road Realignment)

Realigned `src/data/campusRoads.ts` and `src/scene/ground.ts` against `official-data/xuhui-hand-drawn-map.jpg`, `art/refs/official-ditu-25d-central.png`, and 18-zoom Esri satellite imagery (`0` layout conflicts, `failures: []`, all `390` A* routes verified):

| Zone | Road ID(s) | Defect Fixed | Visual Verification |
| :--- | :--- | :--- | :--- |
| **East Campus** | `north-lake-road` | Downgraded from 5.6m black asphalt highway to 2.6m curved garden `walk` restoring open `文苑大草坪` | [01-east-lawn-lake.png](../docs/v1.2-roads/01-east-lawn-lake.png) |
| **East Campus** | `yanhe`, `education-south` | Deleted fake 95m south asphalt dead-end tail (`[177,189.5] -> [198,284.4]`), terminating cleanly at `south-ring-east` | [01-east-lawn-lake.png](../docs/v1.2-roads/01-east-lawn-lake.png) |
| **East Campus** | `lake-west`, `art-east`, `east-mid`, `east-n`, `east-third-n`, `wenyuan-ave` | Eliminated `lake-west -> art-east` jog; curved `east-mid` NW around XueSi Lake; downgraded `east-third-n` to `walk`; narrowed `wenyuan-ave` to 6.0m | [01-east-lawn-lake.png](../docs/v1.2-roads/01-east-lawn-lake.png) |
| **West North** | `library-lane`, `north-spur`, `two-west`, `tihua-walk` | Tilted `library-lane` ~8° parallel to New/Old Library; removed `north-spur` 90° stair-step; snapped 7 connected paths | [02-west-north-roads.png](../docs/v1.2-roads/02-west-north-roads.png) |
| **West North** | `w-ns`, `w-ne`, `w-ne-walk` | Kept `w-ns` (4.4m) as single N-S courtyard axis; converted forest-cutting `w-ne` N-S leg into 2.2m `w-ne-walk` | [02-west-north-roads.png](../docs/v1.2-roads/02-west-north-roads.png) |
| **West South** | `canteen-road`, `canteen-spur`, `south-ring`, `west-track-e`, `dorm-loop-n` | Tilted `canteen-road` & `dorm-loop-n` ~8°; downgraded `canteen-spur` to 2.8m `walk` across `香樟苑东广场`; curved `south-ring` south of West Stadium; removed `west-track-e` kink | [03-west-south-xiangzhang.png](../docs/v1.2-roads/03-west-south-xiangzhang.png) |

---

## 3. Remaining Defects Inventory (Brutally Honest, Prioritized)

### P0 — Structural Fidelity & Official Catalog Alignment

1. **24 Buildings Still Flagged `复核` (`IoU < 25%` or Centroid Delta `> 15 m`) + 2 `待核`**
   - **Evidence**: `official-data/xuhui-vs-scene-report.md` (`97` comparable footprints, `24` flagged `复核`, `2` `待核`).
   - **Key Affected IDs**:
     - West dorms where OSM merged/split wing polygons differ from official bounds: `osm-863132795` (西五, 13.4% IoU / 28.9m), `osm-863132793` (西六, 21.2% / 25.5m), `osm-863132761` (西七, 22.1% / 28.7m), `osm-863132763` (西八, 10.7% / 25.8m), `osm-863132764` (西九, 13.7% / 29.6m), `osm-863132794` (西四, 21.7% / 24.5m), `west-dorm-10` (23.8% / 15.4m), `osm-863132789` (西十一, 21.3%), `osm-863132790` (西十二, 22.8%).
     - Academic/service buildings: `wenyuan` (文苑楼, 13.7% / 25.3m — official bound spans podium + annex), `jiaoyuan` (教苑楼, 24.8% / 15.4m), `liberal-arts-lab` (文科实验楼, 16.1% / 24.3m), `liujiao-c` (六教C座, 15.9% / 6.5m), `osm-863132759` (学术交流中心, 20.1% / 22.9m), `boiler-house` (外宾楼锅炉房, 17.5% — partial overlap with `waibinlou`), `power-lab` (北区变电站, 12.1% / 11.9m).
     - Unconfirmed (`待核`): `63855` 百奥奇公司, `64218` 靶场.
   - **Files**: `src/data/campusBuildings.ts`, `official-data/xuhui-vs-scene-report.md`.
   - **Fix Recipe**: Cross-check each of the 24 polygons against `official-data/` GeoJSON bounds & satellite imagery, separate/merge podium annexes cleanly, eliminate `boiler-house`/`waibinlou` overlap, and run `npm run data:master` + `assets` rebuild for touched zones.

2. **Flat `y = 0` Ground Plane & Zero Bridge Camber / Lake Embankment Slope**
   - **Root Cause**: `src/scene/ground.ts` and `src/scene/water.ts` extrude roads, plazas, and canal edges onto a flat `y = 0` (`Y.road`, `Y.walk`, `Y.grass`) plane without vertical relief.
   - **Impact**: Canal bridges (`gate-avenue`, `north-bridge-walk`, `south-bridge-walk`, `guilin-w/e`, `qinzhou-w1/w2`) sit flat instead of having subtle arched/cambered bridge decks + abutment steps; XueSi Lake shores lack sloped stone/grass embankments (`y = -0.35m` to `+0.15m`).
   - **Files**: `src/scene/ground.ts`, `src/scene/water.ts`.
   - **Fix Recipe**: Add `y(t)` parabolic deck camber (`+0.35m..+0.65m` mid-span) for `bridges` road segments, match bridge railing/curb `y` along the span, and add sloped embankment strips around XueSi Lake & East Shang'aotang Canal.

---

### P1 — Architectural, Material & Micro-Scale Realism

3. **102 L2 Buildings Lack Per-Building Cycles UV2 AO Baking & Rooftop/Wall Micro-Props**
   - **Root Cause**: Only the 32 L1 hero landmarks in `tools/blender/landmarks/` run through Cycles AO baking (`tools/blender/lib/bake_export.py`). The 102 L2 buildings (`tools/blender/batch_l2_l3.py`) share procedural instanced wall/window geometry with no baked crevice AO, no exterior AC condenser units, no rooftop exhaust/HVAC penthouses, and no exterior fire-escape stairs or balcony clotheslines.
   - **Impact**: Under medium/close camera zoom, L2 academic halls & dorms appear noticeably flatter in window reveals and cornice crevices than L1 landmarks.
   - **Files**: `tools/blender/batch_l2_l3.py`, `tools/blender/lib/bake_export.py`, `src/scene/buildings.ts`.

4. **Hero Landmark Facades Still Improvable Against 360° Panoramas**
   - **Files**: `tools/blender/landmarks/campus_halls.py`, `tools/blender/landmarks/teaching_west.py`, `tools/blender/landmarks/teaching_east.py`.
   - **Specific Gaps**:
     - `jiaoyuan` (教苑楼, East Campus `[198, 28]`): needs deeper curved glass atrium + denser vertical sun-shading fins matching `official-data/panorama-reference/`.
     - `wenyuan` (文苑楼, `[235, -138]`): needs distinct museum lower-podium glass foyer + stepped terrace framing.
     - `west-lib-main` (新图书馆, `[-335, -135]`): stepped terrace glazing & west reading-room louvers can be sharper.
     - `xiangzhang` (香樟苑, `[-300, 92]`): rounded corner drum window bays and upper-floor terrace railings can be elevated beyond rectangular proxy trims.

5. **Composite Junction Curb Radii & Sidewalk Miter Seams**
   - **Root Cause**: `compositeJunctionGeometry` + `collectJunctionArms` in `src/scene/ground.ts` use uniform heuristic Bezier fillet distances regardless of real curb radius at major intersections (`guanshengyuan` × `guilin`, `qinzhou` × `guilin`, `gate-avenue` × `yanhe`). Acute/obtuse T-junction sidewalks can show slight overlapping miter triangles (`z`-fighting risk if heights match).
   - **Files**: `src/scene/ground.ts` (`Y.walk`, `compositeJunctionGeometry`, `ribbonGeometry`).

6. **Sports Facilities & XueSi Lake Shoreline Micro-Props Missing**
   - **Files**: `src/scene/ground.ts`, `src/scene/props.ts`, `src/scene/water.ts`.
   - **Specific Gaps**:
     - West & East Stadiums (`[-140, 95]` & `[450, 95]`) and West Basketball/Tennis courts (`[-205, 105]`, `[-295, 185]`): missing basketball backboards/hoops, tennis net posts & perimeter green chain-link fence meshes, and stadium floodlight towers/bleacher benches.
     - XueSi Lake (`[315, -15]`): lacks layered lakeside rockeries, shoreline reeds/lotus pads, Nine-Bend Bridge (`九曲桥`) carved stone balusters, and lakeside pavilion seating matching panorama `64286`.
     - Campus life micro-props: zero campus sculptures (`陶行知像`, `孔子像`), sparse waste-sorting bins, zero static parked cars in campus parking bays (`[-155, -240]`, `[335, -80]`) or campus shuttle stops.

---

### P2 — Rendering Quality, Lighting & Mobile Performance

7. **Triangle Count & Draw-Call Budget Exceeds Strict Mobile Target**
   - **Observed Stats** (`docs/v1.1-details/stats.json` & `tools/capture-v1.2-roads.py`): `quality=high` renders `~1.93M–2.28M` triangles and `202–464` draw calls depending on frustum; `low` still renders `~940k` triangles.
   - **Root Cause**: No HLOD/billboard impostors for distant L3 city-ring blocks (`l3-city-west`, `l3-city-east`), no progressive zone streaming (all 262 GLBs load up front), and textures use standard WebP rather than GPU-resident KTX2/BasisU (`CompressedTexture`).
   - **Files**: `src/scene/buildings.ts`, `src/main.ts`, `tools/compress-glb.mjs`.

8. **Shadow Frustum Softness & Lack of Screen-Space AO / Night Bloom**
   - **Root Cause**: Single directional sun shadow map covers the entire `~1 km²` campus (`src/scene/lighting.ts` / `src/main.ts`), softening building contact shadows at ground level. No `N8AO`/`GTAO` pass in day mode and no `UnrealBloomPass` on warm interior windows / streetlights in night mode (`?time=night`).
   - **Files**: `src/main.ts`, `src/scene/lighting.ts`.

---

## 4. Ready-to-Assign Work Packages for Collaborating AIs

To avoid merge conflicts when multiple AIs assist in parallel, assign **one file-disjoint package per AI**:

| Package | Owner Scope (Exclusive Files) | Goal | Gate to Pass |
| :--- | :--- | :--- | :--- |
| **WP-1: Remaining 24 `复核` Footprints** | `src/data/campusBuildings.ts` (only flagged IDs) | Improve IoU > 40%, resolve `boiler-house` overlap & 2 `待核` | `npm run data:master; npm run validate; npm run report` |
| **WP-2: Hero & L2 Facade + Cycles AO** | `tools/blender/landmarks/*.py`, `tools/blender/batch_l2_l3.py` | Add L2 AO/AC/HVAC props + refine `jiaoyuan`/`wenyuan`/`xiangzhang` | `npm run assets; npm run check:scene` (`<= 45 MB` assets) |
| **WP-3: Bridge Camber & Junction Curbs** | `src/scene/ground.ts`, `src/scene/water.ts` | Add arched bridge decks, lake embankments, per-junction curb radii | `npx tsc --noEmit; npm run build; npm run check:scene` |
| **WP-4: Sports, Lake & Campus Micro-Props** | `src/scene/props.ts` | Add hoops, fences, floodlights, lake rocks/reeds, sculptures, parked cars | `npm run validate; npm run check:scene` (0 prop-on-road/in-wall) |
| **WP-5: Performance & Lighting Polish** | `src/main.ts`, `src/scene/lighting.ts`, `tools/compress-glb.mjs` | CSM/tighter shadow frustum, optional `N8AO`/night Bloom, KTX2/zone LOD | `npm run build` + `capture-v1.2-roads.py` (`0` WebGL errors) |


</details>
