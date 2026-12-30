# 多 Agent 协作状态与接口契约（Antigravity ⇄ DeepSeek）

> 本文件为 Antigravity（视觉研究 / Blender 管线 / 地标建模 / Three.js 渲染）与 DeepSeek（数据工程 / `ROADMAP.md` 维护）之间的协同边界与数据接口契约。双方严禁越界修改对方独占目录。

---

## 1. 目录所有权边界

| 负责方 | 角色 | 独占写入目录 / 文件 | 禁止修改 |
|---|---|---|---|
| **Antigravity** | B 视觉研究 + D Blender 管线 + E 地标建模 + F/G 渲染集成 | `docs/COLLAB-STATUS.md`、`docs/BENCHMARK-NOTES.md`、`docs/ART-BIBLE.md`、`docs/pilot/`、`art/`、`assets-src/`、`tools/`、`public/`、`src/scene/`、`src/main.ts`、`package.json` | `docs/ROADMAP.md`、`src/data/osmCampus.json`、`data/buildings.master.geojson`、`data/ground-2d.geojson` |
| **DeepSeek** | C 数据工程 + P0 协调者 | `docs/ROADMAP.md`、`data/buildings.master.geojson`、`data/ground-2d.geojson`、`official-data/` 报告收敛 | `art/`、`assets-src/`、`tools/`、`public/`、`src/scene/`、`src/main.ts` |

---

## 2. 数据接口契约：`data/buildings.master.geojson`

`tools/blender/build_all.py` 优先读取 `data/buildings.master.geojson`（若尚未生成，则自动回退到 `src/data/osmCampus.json` + `assets-src/landmarks/*.spec.json`）。

### 坐标系约定
- **局部米制平面坐标 `[x, z]`**：原点 WGS84 `(121.414, 31.1631)`，**`+x` 向东，`+z` 向南**（与 `src/data/osmCampus.json` 完全一致）。
- `official-data/` 已完成 GCJ-02 → WGS84 逆算与局部投影，**严禁二次逆偏移**。

### GeoJSON Schema
```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "geometry": {
        "type": "Polygon",
        "coordinates": [
          [ [x0, z0], [x1, z1], ... ]
        ]
      },
      "properties": {
        "id": "yijiao",
        "name": "第一教学大楼",
        "officialId": 63541,
        "tier": "L1",
        "style": "yijiao",
        "levels": 4,
        "floorHeight": 4.05,
        "height": 21.35,
        "roofType": "hip-slate",
        "center": [-148.5, -27.63],
        "entranceHint": [-139.92, -12.70],
        "photos": ["official-data/images/buildings/63541_20130626111847257.jpg"],
        "panoramas": ["official-data/panorama-reference/64280"],
        "partOf": null
      }
    }
  ]
}
```

### 字段枚举说明
- `tier`: `"L1"`（14 栋核心地标，使用 `assets-src/landmarks/<id>.spec.json`） | `"L2"`（校内普通建筑，使用统一立面语法批量生成） | `"L3"`（校外街区低模）
- `roofType`: `"flat"` | `"hip-slate"` | `"hip-red"` | `"gable-chinese"` | `"vault"` | `"pergola"`
- `partOf`: 附楼指向主楼 `id`，主楼或独立楼为 `null`

---

## 3. 实时进度追踪

| 阶段 / 模块 | 负责方 | 状态 | 关键产出与指标 |
|---|---|---|---|
| **P0 · 基线建立** | DeepSeek | ✅ 已完成 | `docs/baseline/`（11 张截图 + `stats.json`） |
| **P1 · 视觉规范与色板 (B)** | Antigravity | ✅ 已完成（闸门 1） | `docs/BENCHMARK-NOTES.md`、`docs/ART-BIBLE.md`、`art/palette.json`（16 主色）、`art/refs/`（含官方 2.5D 地图主基准） |
| **P1/P3-A · 统一建筑与地面数据 (C)** | Antigravity（统一接管） | ✅ 基础版已生成 | `scripts/build_master_geojson.py` → `data/buildings.master.geojson`（259 栋）、`data/ground-2d.geojson`（129 要素） |
| **P2 · Blender 管线与一教/档案馆试点 (D)** | Antigravity | ✅ 已完成（用户已确认） | `H:\tools\blender`（4.2.9 LTS）、`tools/textures/generate_textures.py`、`tools/blender/lib/`、`tools/compress-glb.mjs`、`src/scene/glbLoader.ts`、`docs/pilot/`（0 错误） |
| **GitHub 托管** | Antigravity | ✅ 已同步 | 私有仓库 `fishsketch/shnu-xuhui-3d-map` (`main`) |
| **P3-B 批 1 · 东区核心地标** | Antigravity | ✅ 已完成 | 文苑楼/教苑楼群/霞棐剧院/音乐厅+音乐学院/学思湖六角亭（WebP+Meshopt 压缩，5 视角 `docs/p3b-east/` 0 报错） |
| **P3-D · 官方 2.5D 风格环境改造** | Antigravity | ✅ 已完成 | 有机多瓣叶片纹理树冠（2,205 棵）+ 树影 + `data/vegetation.json` + 桂林路深灰沥青/黄线/导向箭头/3D 绿篱 + 东上澳塘港蓝绿水面/白石栏杆/沿河垂柳（`docs/p3d-env/` 8 视角 0 报错） |
| **P3-B 批 2 · 西区核心地标 + 穿模修复** | Antigravity | ✅ 已完成 | 修复屋顶/音乐学院楼/教苑楼/霞棐剧院穿模错位；完成新/老图书馆、小红楼、会议中心、球类馆、综合办公楼 6 栋 L1 精模（全 16 栋 48 个 GLB 共 **15.82 MB**，`docs/p3b-west/` 6 视角 0 报错） |
| **P3-B 批 3 · 两校门** | Antigravity | ✅ 已完成 | 桂林路 100 号正门（3D 菱形锥镂空花格）+ 81 号东门（Blender 4.2.9 LTS + Cycles AO + Cycles 预览 `docs/p3c-full/blender-gate-*.png`） |
| **P3-C · 全校 L2 + L3 Blender 批量升级** | Antigravity | ✅ 已完成 | 5 个 L2 分区块 + 2 个 L3 街区分区块 + 0.13 MB 共享 WebP 贴图库 |
| **P4/P5 · 完整版收官验收与开源发布 (`v1.0.0`)** | Antigravity | ✅ 已完成 | **32 栋 L1/Hero + 102 栋 L2 + 128 栋 L3 = 262 栋 Blender 3D 建筑**（共 **41.59 MB**）；修复斑马线斜错/路口圆盘压边/4 处断头；[RESULT.md](RESULT.md) & `docs/final/` 11 视角 + 5 项校验 0 报错；已转公开仓库并发布 `v1.0.0`（MIT License） |
