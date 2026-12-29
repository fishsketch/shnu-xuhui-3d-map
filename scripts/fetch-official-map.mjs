/**
 * 抓取上海师范大学官方校园地图（ditu.shnu.edu.cn）的公开数据，
 * 离线保存到 official-data/，供 3D 地图建模对照与校准使用。
 *
 * 用法：
 *   node scripts/fetch-official-map.mjs            # 全量（含图片）
 *   node scripts/fetch-official-map.mjs --no-images # 只抓接口 JSON
 *
 * 说明：
 * - 需要能访问 ditu.shnu.edu.cn（校内网或学校 VPN）。
 * - 幂等：已存在的文件跳过，可反复运行续传。
 * - 坐标换算与 scripts/build_osm_campus.py 完全一致
 *   （LAT0=31.1631, LON0=121.4140 的等距圆柱投影，z 轴朝北为负）。
 */

import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'official-data');
const BASE = 'https://ditu.shnu.edu.cn/openmap/mapi';
const SITE = 'https://ditu.shnu.edu.cn';
const LAT0 = 31.1631;
const LON0 = 121.414;
const M_PER_LAT = 111320;
const M_PER_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const OFFLINE = process.argv.includes('--offline');
const NO_IMAGES = OFFLINE || process.argv.includes('--no-images');

/** GCJ-02（国测局火星坐标）→ WGS-84 逆变换。ditu.shnu.edu.cn 全部坐标都是 GCJ-02（2026-12 实测：一教偏移 +0.00464/-0.00187，与标准公式一致） */
function gcj2wgs(lon, lat) {
  const a = 6378245.0;
  const ee = 0.00669342162296594323;
  const transform = (x, y, isLon) => {
    let r = isLon
      ? 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
      : -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    r += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
    r += isLon
      ? (20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0 / 3.0
      : (20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0 / 3.0;
    r += isLon
      ? (150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0 / 3.0
      : (160.0 * Math.sin((y / 12.0) * Math.PI) + 320.0 * Math.sin((y * Math.PI) / 30.0)) * 2.0 / 3.0;
    return r;
  };
  const offset = (lon, lat) => {
    const dLat = transform(lon - 105.0, lat - 35.0, false);
    const dLon = transform(lon - 105.0, lat - 35.0, true);
    const radLat = (lat / 180.0) * Math.PI;
    let magic = Math.sin(radLat);
    magic = 1 - ee * magic * magic;
    const sqrtMagic = Math.sqrt(magic);
    return [
      (dLat * 180.0) / (((a * (1 - ee)) / (magic * sqrtMagic)) * Math.PI),
      (dLon * 180.0) / ((a / sqrtMagic) * Math.cos(radLat) * Math.PI),
    ];
  };
  let wLon = lon;
  let wLat = lat;
  for (let i = 0; i < 2; i++) {
    const [dLat, dLon] = offset(wLon, wLat);
    wLon = lon - dLon;
    wLat = lat - dLat;
  }
  return [wLon, wLat];
}

/** 官方 GCJ-02 经纬度 → 本项目局部米制坐标（与 osmCampus.json 同一投影） */
function toLocal(lon, lat) {
  const [wLon, wLat] = gcj2wgs(lon, lat);
  return [round2((wLon - LON0) * M_PER_LON), round2(-(wLat - LAT0) * M_PER_LAT)];
}
function round2(v) {
  return Math.round(v * 100) / 100;
}

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

/** 限并发下载；404 记录但不中断 */
async function pool(items, worker, concurrency = 6) {
  const failures = [];
  let cursor = 0;
  let done = 0;
  const run = async () => {
    while (cursor < items.length) {
      const item = items[cursor++];
      try {
        await worker(item);
      } catch (err) {
        failures.push({ item: String(item).slice(0, 120), err: String(err.message || err) });
      }
      done++;
      if (done % 50 === 0) console.log(`  … ${done}/${items.length}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
  return failures;
}

async function fetchJson(name, relUrl) {
  const file = path.join(OUT, 'raw', name);
  if (await exists(file)) return JSON.parse(await readFileUtf8(file));
  if (OFFLINE) throw new Error('缺少离线原始数据 ' + name);
  const res = await fetch(`${BASE}/${relUrl}`);
  if (!res.ok) throw new Error(`${relUrl} -> HTTP ${res.status}`);
  const text = await res.text();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text, 'utf-8');
  return JSON.parse(text);
}

async function readFileUtf8(file) {
  const { readFile } = await import('node:fs/promises');
  return readFile(file, 'utf-8');
}

async function downloadImage(category, relUrl) {
  if (!relUrl || !/\.(jpe?g|png|gif|webp)$/i.test(relUrl)) return null;
  const base = relUrl.split('/').pop();
  const file = path.join(OUT, 'images', category, base);
  if (await exists(file)) return path.posix.join('images', category, base);
  const res = await fetch(`${SITE}${relUrl}`);
  if (!res.ok) throw new Error(`image ${relUrl} HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, buf);
  return path.posix.join('images', category, base);
}

async function downloadPanoHtml(relUrl) {
  if (!relUrl || !/\.html?$/i.test(relUrl)) return null;
  const base = relUrl.split('/').pop().replace(/\.html?$/i, '');
  const file = path.join(OUT, 'panoramas', `${base}.html`);
  if (await exists(file)) return `panoramas/${base}.html`;
  const res = await fetch(`${SITE}${relUrl}`);
  if (!res.ok) throw new Error(`pano ${relUrl} HTTP ${res.status}`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
  return `panoramas/${base}.html`;
}

async function main() {
  await mkdir(path.join(OUT, 'raw'), { recursive: true });
  console.log(OFFLINE ? '== 读取项目离线缓存 …' : '== 载入接口数据 …');
  const [campus, bdList, bdBound, catePoi, cateRoot, scenery, streetview, indoorStreetview, orgTree, guide, bookmark] = await Promise.all([
    fetchJson('campus-v1.json', 'campus/v1'),
    fetchJson('bd-v1-list.json', 'bd/v1/list'),
    fetchJson('bd-v1-bound.json', 'bd/v1/bound'),
    fetchJson('cate-v1-parent-POI.json', 'cate/v1?parent=POI'),
    fetchJson('cate-v1.json', 'cate/v1'),
    fetchJson('place-v1-list-SCENERY.json', 'place/v1/list?category=SCENERY'),
    fetchJson('place-v1-list-STREETVIEW.json', 'place/v1/list?category=STREETVIEW'),
    fetchJson('place-v1-indoor-list-STREETVIEW.json', 'place/v1/indoor/list?category=STREETVIEW'),
    fetchJson('org-v1-tree.json', 'org/v1/tree?isNotCampusFilter=false'),
    fetchJson('guide-v1.json', 'guide/v1'),
    fetchJson('direction-v1-bookmark.json', 'direction/v1/bookmark'),
  ]);
  const poiTypes = catePoi.result.map((c) => c.code);
  const pois = {};
  for (const t of poiTypes) {
    const d = await fetchJson(`poi-${t}.json`, `place/v1/poi?poiType=${t}`);
    pois[t] = d.result;
  }

  // 离线重建和 --no-images 都要保留已缓存的相对路径，避免覆写合并文件后丢失关联。
  const cached = async (category, url) => {
    if (!url) return null;
    const rel = path.posix.join('images', category, path.basename(url));
    return await exists(path.join(OUT,rel)) ? rel : null;
  };
  for (const list of Object.values(pois)) {
    for (const p of list) p.localPhoto = await cached('poi',p.imageURL);
  }
  for (const p of scenery.result) p.localPhoto = await cached('scenery',p.imageURL);
  const bdById = new Map(bdList.result.map((b) => [b.id, b]));
  const boundById = new Map(bdBound.result.map((b) => [b.id, b]));

  // ---------- 合并数据集 ----------
  console.log('== 合并建筑数据（列表 + 轮廓）…');
  const buildings = [];
  for (const b of bdList.result) {
    const bound = boundById.get(b.id);
    const rec = {
      id: b.id,
      name: b.name,
      alias: bound?.aliasName ?? null,
      code: b.code ?? null,
      campus: b.campus,
      campusId: b.campusId,
      description: b.description ?? null,
      officialPhoto: b.imageURL ?? null,
      localPhoto: await cached('buildings',b.imageURL),
      has3dModel: bound?.has3DModel ?? false,
      wgs84: b.location ? gcj2wgs(b.location.x, b.location.y) : null,
      local: b.location ? toLocal(b.location.x, b.location.y) : null,
      footprintWgs84: bound ? bound.bound.points.map((p) => gcj2wgs(p.x, p.y)) : null,
      footprintLocal: bound ? bound.bound.points.map((p) => toLocal(p.x, p.y)) : null,
    };
    buildings.push(rec);
  }
  // 只有轮廓、不在楼栋列表里的地物（校门、操场等）
  for (const bound of bdBound.result) {
    if (bdById.has(bound.id)) continue;
    buildings.push({
      id: bound.id,
      name: bound.name,
      alias: bound.aliasName,
      code: null,
      campus: null,
      campusId: null,
      description: null,
      officialPhoto: null,
      localPhoto: null,
      has3dModel: bound.has3DModel,
      wgs84: centroid(bound.bound.points.map((p) => gcj2wgs(p.x, p.y))),
      local: centroid(bound.bound.points.map((p) => toLocal(p.x,p.y))).map(round2),
      footprintWgs84: bound.bound.points.map((p) => gcj2wgs(p.x,p.y)),
      footprintLocal: bound.bound.points.map((p) => toLocal(p.x, p.y)),
      onlyInBounds: true,
    });
  }
  await writeJson('all-buildings.json', { meta: { source: 'ditu.shnu.edu.cn', projected: 'LAT0=31.1631 LON0=121.414' }, count: buildings.length, buildings });
  for (const [campusName, campusId] of [['xuhui', 72900], ['fengxian', 72901]]) {
    const list = buildings.filter((b) => b.campusId === campusId);
    await writeJson(`${campusName}-buildings.json`, { count: list.length, buildings: list });
  }

  // ---------- POI / 风光 / 全景 ----------
  console.log('== 合并 POI / 风光 / 全景数据 …');
  for (const [campusName, campusId] of [['xuhui', 72900], ['fengxian', 72901]]) {
    const poiOut = {};
    for (const [type, list] of Object.entries(pois)) {
      const sel = list
        .filter((p) => p.campusId === campusId)
        .map((p) => ({
          id: p.id,
          name: p.name,
          type,
          description: p.description ?? null,
          officialPhoto: p.imageURL ?? null,
          localPhoto: p.localPhoto ?? null,
          local: p.location ? toLocal(p.location.x, p.location.y) : null,
        }));
      if (sel.length) poiOut[type] = sel;
    }
    await writeJson(`${campusName}-pois.json`, poiOut);
    const scen = scenery.result
      .filter((p) => p.campusId === campusId)
      .map((p) => ({ id: p.id, name: p.name, description: p.description ?? null, officialPhoto: p.imageURL ?? null, localPhoto: p.localPhoto ?? null, local: p.location ? toLocal(p.location.x, p.location.y) : null }));
    await writeJson(`${campusName}-scenery.json`, { count: scen.length, items: scen });
    const pano = streetview.result
      .filter((p) => p.campusId === campusId)
      .map((p) => ({ id: p.id, name: p.name, viewerUrl: p.url ?? null, local: p.location ? toLocal(p.location.x, p.location.y) : null }));
    await writeJson(`${campusName}-panoramas.json`, { count: pano.length, items: pano, note: 'krpano 1.0.8 页面；旧版 XML/Flash 播放依赖不稳定，页面与本地 panorama-reference 六面 JPEG 一并保留供人工对照' });
  }
  await writeJson('org-tree.json', orgTree.result);
  await writeJson('guide-list.json', guide.result);
  await writeJson('poi-categories.json', catePoi.result);

  // ---------- 图片与全景页 ----------
  const failures = [];
  if (!NO_IMAGES) {
    console.log(`== 下载图片（${buildings.filter((b) => b.officialPhoto).length} 栋建筑照片等）…`);
    failures.push(...await pool(
      buildings.filter((b) => b.officialPhoto),
      async (b) => {
        b.localPhoto = await downloadImage('buildings', b.officialPhoto);
      }
    ));
    const poiFlat = Object.values(pois).flat();
    failures.push(...await pool(
      poiFlat.filter((p) => p.imageURL),
      async (p) => {
        p.localPhoto = await downloadImage('poi', p.imageURL);
      }
    ));
    failures.push(...await pool(
      scenery.result.filter((p) => p.imageURL),
      async (p) => {
        p.localPhoto = await downloadImage('scenery', p.imageURL);
      }
    ));
    failures.push(...await pool(
      streetview.result.filter((p) => p.url),
      async (p) => {
        p.localHtml = await downloadPanoHtml(p.url);
      }
    ));
    // 重写合并文件（现在带 localPhoto 路径）
    await writeJson('all-buildings.json', { meta: { source: 'ditu.shnu.edu.cn', projected: 'LAT0=31.1631 LON0=121.414' }, count: buildings.length, buildings });
    for (const [campusName, campusId] of [['xuhui', 72900], ['fengxian', 72901]]) {
      const list = buildings.filter((b) => b.campusId === campusId);
      await writeJson(`${campusName}-buildings.json`, { count: list.length, buildings: list });
      const poiOut = {};
      for (const [type, list2] of Object.entries(pois)) {
        const sel = list2
          .filter((p) => p.campusId === campusId)
          .map((p) => ({ id: p.id, name: p.name, type, description: p.description ?? null, officialPhoto: p.imageURL ?? null, localPhoto: p.localPhoto ?? null, local: p.location ? toLocal(p.location.x, p.location.y) : null }));
        if (sel.length) poiOut[type] = sel;
      }
      await writeJson(`${campusName}-pois.json`, poiOut);
      const scen = scenery.result
        .filter((p) => p.campusId === campusId)
        .map((p) => ({ id: p.id, name: p.name, description: p.description ?? null, officialPhoto: p.imageURL ?? null, localPhoto: p.localPhoto ?? null, local: p.location ? toLocal(p.location.x, p.location.y) : null }));
      await writeJson(`${campusName}-scenery.json`, { count: scen.length, items: scen });
    }
  }

  console.log(`== 完成。建筑 ${buildings.length}，POI 类型 ${poiTypes.length}，全景 ${streetview.total}，风光 ${scenery.total}`);
  if (failures.length) {
    console.log(`下载失败 ${failures.length} 项：`);
    for (const f of failures.slice(0, 10)) console.log('  -', f.item, f.err);
    process.exitCode = 1;
  }
}

function centroid(points) {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p[0];
    y += p[1];
  }
  return [x / points.length, y / points.length];
}

async function writeJson(name, data) {
  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, name), JSON.stringify(data, null, 1), 'utf-8');
}

main().catch((err) => {
  console.error('抓取失败：', err);
  process.exit(1);
});
