# 徐汇校区街景路网与行道树全面精修 · v2.0

[打开 10 处走廊滑块对照页](compare.html) · [桂林路与正门](sv-guilin-gate-after.png) · [学思西路法桐](sv-xuesi-yijiao-after.png) · [体化楼法桐步道](sv-tihua-avenue-after.png) · [综合办公楼花坛环岛](sv-admin-roundabout-after.png) · [文苑大草坪与银杏大道](sv-wenyuan-lawn-after.png) · [六教海枣树池](sv-liujiao-court-after.png)

本轮对照校内 **20 处 360° 全景实景图与 63510 建筑照**，对全校道路标线、庭院广场、行道树树种/株距/贴缘位置、开敞草坪与标志性路侧景观岛进行系统性重构。未修改 `src/data/osmCampus.json` 与 Blender 资产清单（保持 **45 组 / 133 GLB / 40.51 MB**）。

## 一、道路、标线与新增广场

- **新增通道**：`tihua-approach`（体化楼南侧法桐步道，3.4 m 宽，`[-230.8, -63.6] → [-234.3, -83.8]`，参考 63510）。
- **新增 4 处实证广场**（`src/data/campusRoads.ts`，全部与相邻墙体保持净距、`validate` **0 冲突**）：`plaza-liujiao`（六教商学院南庭院）、`plaza-admin-court`（综合办公楼环岛前坪）、`plaza-bowen`（博文楼前庭广场）、`plaza-wujiao`（五教旅游学院前坪）。
- **校内主干道黄色虚线中线**（`src/scene/materials.ts`）：将 `createAsphaltMaterial('main')` 中心线直接改为清晰黄色虚线（参考全景 64288/right.jpg），消除白黄叠加重影。

## 二、全校行道树街景化校准（`src/scene/environment.ts`）

- **贴路缘种植 + 遵守 `walkSides` 与分隔带方向**：行道树移至人行道靠路缘侧（`road.half + CURB_WIDTH + min(0.78, road.walk * 0.44)`），移除随机 10% 缺株；新增齐平灰色花岗岩树池石框（`pitCurbMesh`，`1.62 × 1.62 m`）。
- **零树干压路面兜底**：新增最终过滤 `!net.onAsphalt(s.x, s.z, 0.35)`，并在 `scripts/scene-check.js` 增加全校逐株断言。
- **开敞草坪禁种区**：保留文苑大草坪（64285，配外围雪松/香樟/银杏精选树阵）、教师群雕前大草坪（64281）、综合办公楼环岛与西门中庭（64282）、六教南庭院（64283）及体化楼法桐大道内侧（63510）；收紧桂林路正门视廊开口使高大法桐紧贴门楼两侧（64284）。

| 道路类别 / ID | 校准树种 | 株距 (m) | 种植方式 | 参考依据 |
| --- | --- | ---: | --- | --- |
| 桂林路等城市主干道 (`guilin-w/e`, `guanshengyuan`, `qinzhou-w1/w2`, `caobao`, `hongcao`) | 悬铃木（法桐）`plane` | 7.6–8.0 | 人行道贴路缘（`walkSides`） | `64284/front,right.jpg` |
| `xuesi-west`, `gate-avenue` | 悬铃木（法桐）`plane` | 6.8–7.0 | 人行道贴路缘（`pitchMargin=0.75`） | `64280/left.jpg`, `64281/back.jpg` |
| `xueqin`, `canteen-road`, `xuefu`, `east-avenue-w`, `south-ring` | 香樟 `camphor` | 7.4–8.0 | 人行道贴路缘 | `64288/right.jpg`, `64290/left.jpg` |
| `wenyuan-ave` | 银杏 `ginkgo` | 7.6 | 人行道贴路缘 | `64285/left.jpg` |
| `yanhe`（仅东侧）、`lake-west`, `theater-road`, `art-east`, `dorm-west`, `south-ring-east` | 香樟 `camphor` | 8.0–8.4 | 人行道贴路缘 | 湖岸/沿河实景 |
| `lake-south` | 樱花 `sakura` | 8.0 | 人行道贴路缘 | 景观估绘 |
| 无独立人行道支路（`xueren`, `dorm-avenue`, `library-lane`, `north-spur`, `w-ns`, `west-track-e`, `east-n`） | 香樟 / 法桐 | 8.2–9.0 | `vergeStreet` 路侧绿带（`+1.5 m`） | `64277/right.jpg` |
| `tihua-approach` | 悬铃木（法桐）`plane` | 6.2 | 双侧对称绿带 | `63510` |

## 三、4 处标志性路侧景观岛

1. **综合办公楼大圆形花坛环岛**（`[42.0, 81.0]`，`r=4.0 m`，`64282/left.jpg`）：米黄竖缝砖墙、粉灰花岗岩压顶、绿叶底垫 + **240 簇**万寿菊/白/红花带、中央黄杨球、三段式自然下垂苏铁、双绿庭院灯柱与双正交方框碰撞。
2. **桂林路正门东侧河滨花坛岛**（`[103.5, -24.0]`，`64284/left.jpg`）：介于 `guilin-e` 东人行道与东上澳塘港之间，含万寿菊、苏铁与 3 株雪松（alpha 镂空叶簇）。
3. **六教商学院南庭院 4 座海枣树池**（`u=±3.8, v=5.4/10.6`，`64283/left,back.jpg`）：夹木栈道两侧，环纹树干 + 三段式下垂羽叶加那利海枣（避开青绿遮阳伞）。
4. **博文楼前 4 座木条纹花箱**（`64289/left.jpg`）：配 alpha 镂空枝叶三层修剪盆景灌木与 OBB 碰撞。

*估绘边界*：树木具体胸径/冠幅变化、花坛内花卉密度与部分支路树种为示意估绘；校方全景摄于 2013 年，不能代表现况绿化变迁。

## 四、门禁结果与 10 处走廊绘制统计

| 检验项 | 结果 |
| --- | --- |
| `npm run report` & `npm run data:master` | 通过（129 条道路 / 178 处路口 / 131 栋校内楼体 / 259 项 Master GeoJSON） |
| `npm run validate` | 通过：**0 个冲突** |
| `npm run check:scene` | 通过：`failures: []`；`raySamples: 7393`；**`2,891` 棵树木 + `52` 棵垂柳**；`crowns: {low: 5782, mid: 8673, high: 11372}` **三档零穿模**；**零树干压路面**；环岛碰撞与 `tihua-approach` 通行性通过；390 条 A\* 路线可达（`worstDistance: 0.75`） |
| `npm run build` & `npm run build:offline` | 均 0 错误通过（`徐汇3D地图-单文件.html`：**5,573,906 字节，~5.57 MB**） |
| 严格断网 `file:///` 检查 | `glError: 0`, `errors: []`, `blockedExternal: []` |

### 同机位绘制统计（1280×720 高清档，均加载 45 组、`glError=0`）

| 机位 | 修改前 Calls / Tris | 修改后 Calls / Tris |
| --- | ---: | ---: |
| `sv-guilin-gate` | 262 / 1,433,867 | 268 / 1,578,476 |
| `sv-xuesi-yijiao` | 196 / 1,360,016 | 199 / 1,529,355 |
| `sv-xuesi-teachers` | 177 / 1,387,441 | 179 / 1,552,500 |
| `sv-xueqin-avenue` | 185 / 1,464,255 | 188 / 1,633,838 |
| `sv-tihua-avenue` | 146 / 1,239,993 | 147 / 1,424,046 |
| `sv-liujiao-court` | 181 / 1,404,090 | 194 / 1,566,217 |
| `sv-admin-roundabout` | 276 / 1,397,628 | 289 / 1,567,667 |
| `sv-bowen-plaza` | 442 / 1,616,039 | 457 / 1,796,066 |
| `sv-wenyuan-lawn` | 180 / 1,352,723 | 182 / 1,515,752 |
| `sv-lib-lane` | 91 / 1,120,069 | 94 / 1,313,690 |