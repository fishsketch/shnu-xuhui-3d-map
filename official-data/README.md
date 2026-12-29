# 上海师范大学官方校园地图数据（离线包）

来源：**ditu.shnu.edu.cn（学校官方校园地图服务系统，v5.2.13）**，抓取于 2026-12-21。
用途：3D 地图建模对照、位置校准、交给其他 AI / 工具辅助建模。**无需再挂 VPN。**

## 坐标说明（重要）

- 官方接口返回的经纬度是 **GCJ-02（国测局加密坐标，"火星坐标"）**，与 OSM / GPS 的 WGS-84 在本校区域相差约 **(+0.00464 经度, −0.00187 纬度) ≈ 430 米**。本目录所有 `*-buildings/pois/…json` 已做 GCJ-02 → WGS-84 逆变换，再投影到与 3D 地图一致的局部米制坐标（原点 LAT0=31.1631, LON0=121.4140，x 向东、z 向南）。
- 验证方法：一教官方轮廓与 OSM 轮廓质心偏移 4.7 m（GCJ 修正后），文苑楼/外语北大楼位置与官方全景"博物馆"拍摄点吻合。

## 文件一览

| 文件 | 内容 |
| --- | --- |
| `xuhui-buildings.json` | 徐汇 112 栋：名称 / 别名 / 编号 / 官方照片路径 / GCJ 修正后的局部坐标 / **建筑轮廓多边形** |
| `fengxian-buildings.json` | 奉贤同上 |
| `all-buildings.json` | 两校区合并（含只有轮廓没有列表条目的地物） |
| `xuhui-pois.json` | 徐汇生活设施 POI（餐饮 / 医疗 / 银行 / 体育等 14 类，如"清真食堂（香樟苑二楼西南角）"） |
| `xuhui-scenery.json` | 校园风光点（15 处，含照片） |
| `xuhui-panoramas.json` | **40 个 360° 全景拍摄点**（名称 + 位置 + 查看页） |
| `org-tree.json` | 校内单位组织树 |
| `poi-categories.json` | POI 分类代码表 |
| `guide-list.json` | 办事指南分类 |
| `images/buildings/`（256 张） | 官方楼栋照片（1280 宽） |
| `images/poi/`（77 张） | 设施照片 |
| `images/scenery/`（15 张） | 风光照片 |
| `panoramas/`（40 个 html） | 全景查看页（krpano 1.0.8；页面依赖旧版 Flash，已在本地另存六面 JPEG 作为人工对照） |
| `panorama-reference/` | 徐汇 20 个全景点的六面 JPEG 与 `index.json`，仅作本地建模核对，不嵌入前端 |
| `raw/` | 接口原始 JSON（未加工，字段最全） |
| `xuhui-vs-osm-report.md` | 官方数据 vs 3D 地图（osmCampus.json）逐楼对照报告 |

## 已用这份数据修正过的问题（2026-12-21）

1. **文苑楼 / 外语北大楼错位**：OSM 无楼名，此前把 (297,−144) 的高层标成了文苑楼；官方数据显示它是**外语北大楼**，真正的**文苑楼**是 (185..279, −209..−115) 的建筑群（博物馆全景点在 (238,−156)）。3D 地图已换位并把三栋裙楼并入文苑楼建筑群。
2. **一教门口的升旗台 / 国旗 / 校训碑**：实际不存在，已移除；改为在官方全景点位放置**校训·教师塑像 (−54,4)、陶行知雕像 (300,−15 学思湖心岛)、为人师表绿篱 (−254,60)**。
3. 路灯 / 设施放置增加了距水面 2.2 m 的净距检查。

## 刷新数据

```bash
node scripts/fetch-official-map.mjs            # 全量（含图片，幂等可续传）
node scripts/fetch-official-map.mjs --no-images # 只抓接口 JSON
node scripts/compare-official.mjs              # 重新生成对照报告
```

需要能访问 ditu.shnu.edu.cn（校内网或学校 VPN）。接口前缀 `https://ditu.shnu.edu.cn/openmap/mapi/`，主要端点见 `scripts/fetch-official-map.mjs`。

> 数据属于学校内部资产，仅限个人学习与本 3D 地图项目使用，请勿公开再分发。
