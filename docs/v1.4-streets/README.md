# 徐汇校区街景复核 · 桂林路两侧

[打开 10 个机位](compare.html) · [正门](gate-after.png) · [新图书馆](library-after.png) · [教苑楼庭院](garden-after.png) · [河岸夜景](canal-night.png)

对照页中有 8 组同机位前后对照，另有花坛与河岸两个补拍角度。切换日景或夜景后可直接进入单文件漫游。校方照片来自项目本地目录，拍摄角度、焦距和年份与模型有差异。学思西路只做模型前后对照。

## 依据和保留的误差

街道细节补拍包括[教苑楼车棚原貌](cycles-before.png)、[车棚精修](cycles-after.png)、[学思湖长椅](seating-after.png)和[行道树池](tree-pits.png)。保留既有车棚和座椅布点，车架、座椅构造与树池纹样为示意。36 辆环境车辆沿原有道路行驶，反向车辆沿道路里程递减。车棚在约 60 米处切换简化自行车模型。

| 地点 | 参考 | 本轮建模与限制 |
| --- | --- | --- |
| 桂林路 100 号 | 建筑照 63478 | 六块独立字牌、浅色折面花格、中央车道、两侧小门、伸缩门和信号灯。门梁净高约 6.1 米，取自照片比例。信号灯为静态场景陈设。 |
| 新图书馆 | 目录 62103、全景 64277 | 阅览室长窗、书库窄窗、转角楼梯间、低檐门廊和题名石。沿用七层主馆设定。题名石字体、花台位置和尺寸为估绘。 |
| 教苑楼 | 建筑照 61850、全景 64287 | 区分十二层塔楼、六层裙楼、连廊和两栋配楼，补充横向挑檐、空调机位、屋顶花架、庭院铺装和修剪绿篱。院内通行方向按现有步道确定。 |
| 文苑楼和公共街道 | 建筑照 61733、全景 64285、已有模型 | 修正方鼎支脚及花坛标高。近处增加枝杈与叶簇，天空使用连续云纹。开灯分布由窗格位置生成，不代表真实使用情况。 |

保留本轮开始时的建筑地理轮廓。[目录核对报告](../../official-data/xuhui-vs-scene-report.md)中 97 项可比轮廓仍有 24 项需复核，另有 2 个目录条目待核。教苑楼的平面交并比为 24.8%，中心偏差 15.4 米。校方轮廓和当前场景可能包含不同配楼，暂未整体移动楼群。

## 资源与验证

| 项目 | 修改前 | 本轮 |
| --- | ---: | ---: |
| 133 个建筑 GLB 的磁盘总量 | 44,405,760 字节 | 33,145,396 字节 |
| 清单中最高精度三角面数合计 | 1,589,682 | 841,090 |
| 单文件内嵌的精细模型 | 2 | 7 |

完整地图有 45 组模型，本轮重建其中 30 组。近景窗框保留进深，远处用简化窗面，减少了遮住玻璃的实心背板和隐藏面。磁盘总量包含各档资源，不能据此推算首屏传输量或帧率。单文件约 5.55 MB，内嵌正门、新图书馆、教苑楼三栋、文苑楼和湖心亭，其余楼体使用程序模型。

本地 Chromium 已验证完整网页的正门日景和断网单文件的教苑楼夜景。两个版本分别载入 45 组与 7 组模型，加载成功的建筑没有残留重叠的旧模型。布局校验为零冲突，场景测试通过 390 条路线、7,386 个路面采样、5 个上岛踏步与石径采样及 3 条正门通道。前后对照图使用高清档、1280 × 720、隐藏界面的浏览器渲染。

## 复查方法

在项目根目录运行下列命令。对照页读取本目录下的截图和项目内的校方参考文件。重新截图写入 `output/playwright/east-west`，不覆盖本目录的对照基线。

```powershell
npm run data:master
npm run validate
npm run report
npm run build
npm run build:offline
npm run check:scene
python -X utf8 tools/capture-landmarks.py final gate screen avenue library library-court tower court garden canal college
python -X utf8 tools/capture-landmarks.py night gate library-court garden canal
```

在已有 45 组模型清单的工作区重建时，先使用 Blender 增量生成，只对本次输出执行一次压缩。[窗口批次记录](qa-report.json)覆盖 25 组，随后单独生成另外 5 组地标。

```powershell
python -X utf8 tools/blender/build_all.py --batch campus-windows
if ($LASTEXITCODE) { throw '窗口批次生成失败' }
$windows = (Get-Content docs/v1.4-streets/qa-report.json -Raw | ConvertFrom-Json).chunks.id -join ','
node tools/compress-glb.mjs --only $windows
if ($LASTEXITCODE) { throw '窗口批次压缩失败' }
$places = 'gate-west,west-lib-main,jiaoyuan,osm-863132645,osm-863132647'
python -X utf8 tools/blender/build_all.py --only $places
if ($LASTEXITCODE) { throw '地标生成失败' }
node tools/compress-glb.mjs --only $places
```
