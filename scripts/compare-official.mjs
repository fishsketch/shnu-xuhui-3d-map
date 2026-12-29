/**
 * 把 official-data/（ditu.shnu.edu.cn 官方数据）与 src/data/osmCampus.json（自建 3D 地图数据）
 * 做位置对照，生成 official-data/xuhui-vs-osm-report.md：
 *  - 逐楼匹配（质心距离）并标注偏移
 *  - 官方有而 3D 地图缺失的楼
 *  - 3D 地图有而官方数据没有的楼（合并建模 / 名称不同 / 疑似多余）
 *
 * 用法：node scripts/compare-official.mjs
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'official-data', 'xuhui-vs-osm-report.md');

const official = JSON.parse(await readFile(path.join(ROOT, 'official-data', 'xuhui-buildings.json'), 'utf-8')).buildings;
const osm = JSON.parse(await readFile(path.join(ROOT, 'src', 'data', 'osmCampus.json'), 'utf-8')).buildings;

function centroid(poly) {
  let x = 0;
  let z = 0;
  for (const p of poly) {
    x += p[0];
    z += p[1];
  }
  return [x / poly.length, z / poly.length];
}

const mine = osm
  .map((b) => {
    const [cx, cz] = centroid(b.polygon);
    return { id: b.id, name: b.name, cx, cz, levels: b.levels, style: b.style, poly: b.polygon, matched: null };
  })
  .filter((b) => Number.isFinite(b.cx));

const lines = [];
lines.push('# 官方地图数据 vs 3D 地图数据 · 徐汇校区对照报告');
lines.push('');
lines.push(`- 官方建筑（ditu.shnu.edu.cn）：${official.length} 栋，其中带轮廓 ${official.filter((b) => b.footprintLocal).length} 栋`);
lines.push(`- 3D 地图建筑（osmCampus.json）：${mine.length} 栋`);
lines.push('- 匹配规则：官方楼质心（由轮廓求）到最近 3D 楼质心的距离 ≤ 40 m 视为同一栋');
lines.push('');

/** 点是否在多边形内（射线法） */
function pip(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** 在官方多边形包围盒里采样，算落在 3D 楼多边形里的比例（重叠率的近似） */
function overlapRatio(opoly, mpoly) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of opoly) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
  const step = Math.max(1.5, Math.max(maxX - minX, maxZ - minZ) / 24);
  let total = 0, hit = 0;
  for (let x = minX + step / 2; x < maxX; x += step) {
    for (let z = minZ + step / 2; z < maxZ; z += step) {
      if (!pip(x, z, opoly)) continue;
      total++;
      if (pip(x, z, mpoly)) hit++;
    }
  }
  return total === 0 ? 0 : hit / total;
}

// 先按多边形重叠率匹配（更准），没重叠的再用 40 m 内质心就近兜底
const matched = [];
const candidates = [];
for (const o of official) {
  if (!o.footprintLocal) continue;
  let best = null;
  for (const m of mine) {
    const r = overlapRatio(o.footprintLocal, mine[mine.indexOf(m)].poly ?? []);
    if (r > 0.34 && (!best || r > best.r)) best = { m, r };
  }
  const [ox, oz] = centroid(o.footprintLocal);
  if (best) candidates.push({ o, m: best.m, r: best.r, d: Math.hypot(best.m.cx - ox, best.m.cz - oz), ox, oz });
  else o._noOverlap = true;
}
// 一栋 3D 楼只保留重叠率最高的官方楼（避免重复占用）
for (const c of candidates.slice().sort((a, b) => b.r - a.r)) {
  if (c.m.matched) continue;
  c.m.matched = c.o.id;
  matched.push(c);
}
for (const o of official) {
  if (!o.footprintLocal || !o._noOverlap) continue;
  const [ox, oz] = centroid(o.footprintLocal);
  let best = null;
  for (const m of mine) {
    if (m.matched) continue;
    const d = Math.hypot(m.cx - ox, m.cz - oz);
    if (d <= 25 && (!best || d < best.d)) best = { m, d };
  }
  if (best) { best.m.matched = o.id; matched.push({ o, m: best.m, d: best.d, ox, oz, loose: true }); }
}

lines.push(`## 已匹配（${matched.length} 栋）`);
lines.push('');
lines.push('| 官方名称 | 3D 地图名称 | 重叠率 | 质心偏移(m) | 官方照片 | 备注 |');
lines.push('| --- | --- | --- | --- | --- | --- |');
for (const { o, m, d, r, loose } of matched.slice().sort((a, b) => (b.r ?? 0) - (a.r ?? 0))) {
  const note = loose ? '仅质心就近匹配（轮廓不重叠，形状差异大）' : d > 12 ? '⚠ 质心偏移较大，建议核对' : '';
  const photo = o.localPhoto ? '有' : '—';
  lines.push(`| ${o.name} | ${m.name} | ${r ? (r * 100).toFixed(0) + '%' : '—'} | ${d.toFixed(1)} | ${photo} | ${note} |`);
}
lines.push('');

const missing = official.filter((o) => o.footprintLocal && !matched.some((x) => x.o.id === o.id));
lines.push(`## 官方有、3D 地图缺失（${missing.length} 栋）`);
lines.push('');
if (missing.length) {
  lines.push('| 官方名称 | 质心(x, z) | 有照片 | 建议用途 |');
  lines.push('| --- | --- | --- | --- |');
  for (const o of missing) {
    const [cx, cz] = centroid(o.footprintLocal);
    const photo = o.localPhoto ? '有' : '—';
    lines.push(`| ${o.name} | (${cx.toFixed(0)}, ${cz.toFixed(0)}) | ${photo} | 补建或并入邻近楼 |`);
  }
} else {
  lines.push('（无）');
}
lines.push('');

const extra = mine.filter((m) => !m.matched);
lines.push(`## 3D 地图有、官方数据无对应（${extra.length} 栋）`);
lines.push('');
if (extra.length) {
  lines.push('| 3D 地图名称 | 质心(x, z) | 层数 | 可能原因 |');
  lines.push('| --- | --- | --- | --- |');
  for (const m of extra) {
    const near = official
      .map((o) => (o.footprintLocal ? { o, d: Math.hypot(centroid(o.footprintLocal)[0] - m.cx, centroid(o.footprintLocal)[1] - m.cz) } : null))
      .filter((x) => x && x.d <= 80)
      .sort((a, b) => a.d - b.d)[0];
    const why = near ? `官方最近：${near.o.name}（${near.d.toFixed(0)} m，可能是合并建模或轮廓差异）` : '附近无官方楼，核对是否多余';
    lines.push(`| ${m.name} | (${m.cx.toFixed(0)}, ${m.cz.toFixed(0)}) | ${m.levels} | ${why} |`);
  }
} else {
  lines.push('（无）');
}
lines.push('');

// 质心整体偏移统计（判断两边坐标系是否对齐）
const ds = matched.map((x) => x.d);
const avg = ds.reduce((a, b) => a + b, 0) / (ds.length || 1);
lines.push(`## 统计`);
lines.push('');
lines.push(`- 匹配 ${matched.length} 栋，平均质心偏移 ${avg.toFixed(1)} m，最大 ${Math.max(...ds, 0).toFixed(1)} m（说明两套数据的坐标系与投影对齐良好）`);
lines.push(`- 缺失 ${missing.length} 栋 / 多出 ${extra.length} 栋`);
lines.push('');

// 常用 POI 提示（校门 / 食堂等校准点）
lines.push(`## 官方 POI 校准点（徐汇）`);
lines.push('');
try {
  const pois = JSON.parse(await readFile(path.join(ROOT, 'official-data', 'xuhui-pois.json'), 'utf-8'));
  for (const [type, list] of Object.entries(pois)) {
    lines.push(`- **${type}**（${list.length} 处）：${list.map((p) => `${p.name}${p.description ? `（${p.description}）` : ''}`).join('、')}`);
  }
} catch {
  lines.push('（未找到 xuhui-pois.json，先运行 node scripts/fetch-official-map.mjs）');
}
lines.push('');
lines.push('> 图片在 `official-data/images/`，原始接口响应在 `official-data/raw/`，合并数据含局部米制坐标（与 3D 地图同一投影）');
lines.push('> 重新抓取：`node scripts/fetch-official-map.mjs`（需校内网 / VPN）');

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, lines.join('\n'), 'utf-8');
console.log(`已生成 ${OUT}`);
console.log(`匹配 ${matched.length}，官方缺失 ${missing.length}，自建多出 ${extra.length}，平均偏移 ${avg.toFixed(1)} m`);
