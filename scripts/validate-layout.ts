/**
 * 校园布局校验：检查道路、水面、道具、校门之间以及它们与 建筑轮廓之间的冲突。
 *
 * 用法：npm run validate
 * 退出码非 0 表示存在必须修复的冲突。
 */
import { getWaterShapes, waterDistance } from '../src/scene/waterShapes';
import directory from '../src/data/campusServices.json';
import { CAMPUS_BUILDINGS, OSM_CAMPUS } from '../src/data/campusData';
import {
  BIKE_SHEDS,
  BULLETIN_BOARDS,
  CAMPUS_PLAZAS,
  GATE_OPENINGS,
  ROAD_SIGNS,
  SPEED_BUMPS,
} from '../src/data/campusRoads';
import { getRoadNetwork, type PreparedRoad } from '../src/data/roadNetwork';
import {
  pointInPolygon,
  polygonPolygonDist,
  positiveWinding,
  polylineNearest,
  rectCorners,
  segSegDist,
  signedDistToPolygon,
  type Pt,
} from '../src/utils/geo';

interface Issue {
  level: 'ERROR' | 'WARN';
  topic: string;
  msg: string;
}

const net = getRoadNetwork();
const issues: Issue[] = [];
const err = (topic: string, msg: string) => issues.push({ level: 'ERROR', topic, msg });
const warn = (topic: string, msg: string) => issues.push({ level: 'WARN', topic, msg });

const buildings = OSM_CAMPUS.buildings.map((b) => ({
  id: b.id,
  named: b.named,
  poly: positiveWinding(b.polygon as Pt[]),
  bbox: [Math.min(...b.polygon.map((p) => p[0])), Math.min(...b.polygon.map((p) => p[1])), Math.max(...b.polygon.map((p) => p[0])), Math.max(...b.polygon.map((p) => p[1]))] as [number, number, number, number],
}));

const water = getWaterShapes();
const destinations = new Set(CAMPUS_BUILDINGS.map(p => p.id));
if (destinations.size !== CAMPUS_BUILDINGS.length) err('duplicate-id', '目的地标识重复');
if (net.roads.length !== net.byId.size) err('duplicate-id', '道路标识重复');
for (const item of directory) {
  if (!destinations.has(item.sceneId)) err('service', item.name+' 入口不存在 '+item.sceneId);
}
const seenBuildings = new Set<string>();
for (const b of OSM_CAMPUS.buildings) {
  if (seenBuildings.has(b.id)) err('duplicate-id', b.id);
  seenBuildings.add(b.id);
  if (b.named && !destinations.has(b.id)) err('landmark', b.id+' 缺少入口');
  if (b.partOf) {
    const owner = OSM_CAMPUS.buildings.find(owner=>owner.id===b.partOf);
    if (!owner || owner.partOf || !destinations.has(owner.id) || owner.zone!==b.zone || b.named)
      err('annex', b.id+' 的主体楼无效 '+b.partOf);
  }
  const boundary = OSM_CAMPUS.campusPolygons[b.zone];
  if (!boundary || b.polygon.some(([x,z])=>signedDistToPolygon(x,z,boundary) > 0.01))
    err('campus', b.id+' 超出校界');
  if (b.polygon.length < 3 || b.polygon.some(p=>p.some(v=>!Number.isFinite(v))) ||
      !Number.isFinite(b.height) || b.height <= 0) err('invalid-volume', b.id);
  if (!b.bbox.every(v => Number.isFinite(v) && v > 0)) err('invalid-size', b.id);
  if (water.bodies.some(poly=>polygonPolygonDist(b.polygon,poly)===0)) err('building-water', b.id);
  for (const pitch of OSM_CAMPUS.pitches) {
    if (polygonPolygonDist(b.polygon, pitch.polygon) === 0) err('building-pitch', b.id);
  }
}
function* roadSamples(r: PreparedRoad, spacing = 1.5): Generator<{ x: number; z: number; nx: number; nz: number; bridge: boolean }> {
  for (let i = 0; i < r.center.length - 1; i++) {
    const a = r.center[i];
    const b = r.center[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const n = Math.max(1, Math.ceil(len / spacing));
    const nx = -(b[1] - a[1]) / len;
    const nz = (b[0] - a[0]) / len;
    for (let k = 0; k < n; k++) {
      const t = k / n;
      yield { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, nx, nz, bridge: r.bridge[i] };
    }
  }
}

// ---------- 1. 路面 / 人行道 与建筑 ----------
const ASPHALT_CLEARANCE = 0.6;
for (const r of net.roads) {
  const hit = new Map<string, { pen: number; x: number; z: number }>();
  for (const s of roadSamples(r)) {
    if (s.bridge) continue;
    for (const lat of [0, -r.half, r.half, -(r.half + (r.walk > 0 ? r.walk + 0.32 : 0)), r.half + (r.walk > 0 ? r.walk + 0.32 : 0)]) {
      const x = s.x + s.nx * lat;
      const z = s.z + s.nz * lat;
      for (const b of buildings) {
        if (x < b.bbox[0] - 8 || x > b.bbox[2] + 8 || z < b.bbox[1] - 8 || z > b.bbox[3] + 8) continue;
        const sd = signedDistToPolygon(x, z, b.poly);
        const required = Math.abs(lat) <= r.half + 0.01 ? r.half - Math.abs(lat) + ASPHALT_CLEARANCE : r.half - Math.abs(lat) - 0.2;
        const pen = required - sd;
        if (pen > 0) {
          const prev = hit.get(b.id);
          if (!prev || pen > prev.pen) hit.set(b.id, { pen, x, z });
        }
      }
    }
  }
  for (const [bid, v] of hit) {
    const onAsphalt = v.pen > ASPHALT_CLEARANCE + 0.2;
    const f = (n: number) => n.toFixed(1);
    (onAsphalt ? err : warn)(
      'road-building',
      `${r.def.id}(${r.def.name || r.def.kind}) ${onAsphalt ? '路面压入' : '人行道贴靠'} ${bid} ${f(Math.max(0, v.pen - (onAsphalt ? ASPHALT_CLEARANCE : -0.2)))}m @(${f(v.x)},${f(v.z)})`,
    );
  }
}

// ---------- 2. 路面 与 水面 ----------
for (const r of net.roads) {
  let worst = -Infinity;
  let at = '';
  for (const s of roadSamples(r)) {
    if (s.bridge) continue;
    for (const lat of [-r.half, 0, r.half]) {
      const x = s.x + s.nx * lat;
      const z = s.z + s.nz * lat;
      const wd = waterDistance(x, z);
      if (wd < 0.8 && -wd > worst) {
        worst = -wd;
        at = `(${x.toFixed(1)},${z.toFixed(1)})`;
      }
    }
  }
  if (worst > -Infinity) err('road-water', `${r.def.id}(${r.def.name || r.def.kind}) 路面进入水面 ${worst.toFixed(1)}m @${at}`);
}

// 校内道路应当经校门大道相连，不能借校外围路掩盖校内断点。
const campus = net.roads.filter((r) => r.def.zone !== 'city');
const connected = new Set(['gate-avenue']);
let previous = 0;
while (connected.size !== previous) {
  previous = connected.size;
  for (const j of net.junctions) {
    if (!j.roadIds.some((id) => connected.has(id))) continue;
    for (const id of j.roadIds) if (net.byId.get(id)?.def.zone !== 'city') connected.add(id);
  }
}
for (const r of campus) {
  if (!connected.has(r.def.id)) err('road-link', `${r.def.id} 与校内路网断开`);
  // 逐线段检验整幅路面，防止宿舍路再次覆盖篮球场或田径跑道。
  for (const pitch of OSM_CAMPUS.pitches) {
    const poly = pitch.polygon;
    const crosses = r.center.some((p, i) => pointInPolygon(p[0], p[1], poly) ||
      (i > 0 && poly.some((q, k) => segSegDist(r.center[i - 1], p, q, poly[(k + 1) % poly.length]) < r.half)));
    if (crosses) err('road-pitch', `${r.def.id} 压入${pitch.name}`);
  }
}

// ---------- 3. 道路相互重叠 ----------
for (let i = 0; i < net.roads.length; i++) {
  const r = net.roads[i];
  for (let j = i + 1; j < net.roads.length; j++) {
    const q = net.roads[j];
    const [ax, az, bx, bz] = r.bbox;
    const [cx, cz, dx, dz] = q.bbox;
    if (ax > dx || bx < cx || az > dz || bz < cz) continue;
    let overlap = 0;
    let first: Pt | null = null;
    for (const s of roadSamples(r, 3)) {
      const h = polylineNearest(q.center, s.x, s.z);
      if (!h) continue;
      const limit = r.half + q.half - 0.3;
      if (h.d >= limit) continue;
      const nearJunction = net.junctions.some(
        (jn) => jn.roadIds.includes(r.def.id) && jn.roadIds.includes(q.def.id) && Math.hypot(jn.x - s.x, jn.z - s.z) < jn.radius + 1
      );
      if (nearJunction) continue;
      overlap += 3;
      if (!first) first = [s.x, s.z];
    }
    if (overlap > 14) {
      const city = r.def.zone === 'city' && q.def.zone === 'city';
      (city ? warn : err)('road-overlap', `${r.def.id} 与 ${q.def.id} 路面平行重叠约 ${overlap.toFixed(0)}m，起于 (${first![0].toFixed(0)},${first![1].toFixed(0)})`);
    }
  }
}

// ---------- 4. 道具 ----------
const buildingClearance = (corners: Pt[], need: number): string | null => {
  for (const b of buildings) {
    if (polygonPolygonDist(corners, b.poly) < need) return b.id;
  }
  return null;
};
const inWater = (pts: Pt[]): boolean => pts.some((p) => waterDistance(p[0], p[1]) < 0.5);

/** 道具朝向：未指定时取最近道路的走向（长轴平行于道路） */
function propRot(x: number, z: number): number {
  const hit = net.index.nearest(x, z);
  if (!hit) return 0;
  const road = net.roads[hit.road];
  const a = road.center[hit.seg];
  const b = road.center[hit.seg + 1];
  return -Math.atan2(b[1] - a[1], b[0] - a[0]);
}
for (const s of BIKE_SHEDS) {
  const corners = rectCorners(s.x, s.z, 12, 4.2, s.rotY ?? propRot(s.x, s.z));
  const b = buildingClearance(corners, 1.0);
  if (b) err('bike-shed', `单车棚 @(${s.x},${s.z}) 压到/贴近建筑 ${b}`);
  if (inWater([...corners, [s.x, s.z]])) err('bike-shed', `单车棚 @(${s.x},${s.z}) 进入水面`);
  if (corners.some((c) => net.onAsphalt(c[0], c[1], 0.3))) err('bike-shed', `单车棚 @(${s.x},${s.z}) 压到路面`);
}
for (const s of BULLETIN_BOARDS) {
  const corners = rectCorners(s.x, s.z, 4.6, 1.0, s.rotY ?? propRot(s.x, s.z));
  const b = buildingClearance(corners, 0.5);
  if (b) err('bulletin', `宣传栏 @(${s.x},${s.z}) 压到/贴近建筑 ${b}`);
  if (inWater(corners)) err('bulletin', `宣传栏 @(${s.x},${s.z}) 进入水面`);
  if (net.onAsphalt(s.x, s.z, 0.3)) err('bulletin', `宣传栏 @(${s.x},${s.z}) 立在路面上`);
}
for (const s of ROAD_SIGNS) {
  for (const b of buildings) {
    if (signedDistToPolygon(s.x, s.z, b.poly) < 0.5) err('road-sign', `路名牌 ${s.label} @(${s.x},${s.z}) 压到建筑 ${b.id}`);
  }
  if (net.onAsphalt(s.x, s.z, 0.2)) err('road-sign', `路名牌 ${s.label} @(${s.x},${s.z}) 立在路面上`);
}
for (const s of SPEED_BUMPS) {
  if (net.asphaltDistance(s.x, s.z) > 0.5) err('speed-bump', `减速带 @(${s.x},${s.z}) 不在路面上`);
}

// ---------- 5. 校门开口 ----------
for (const g of GATE_OPENINGS) {
  let best = Infinity;
  for (const poly of [OSM_CAMPUS.campusPolygons.west, OSM_CAMPUS.campusPolygons.east] as Pt[][]) {
    best = Math.min(best, signedDistToPolygon(g.x, g.z, poly));
  }
  if (Math.abs(best) > 2.5) err('gate', `${g.name} @(${g.x},${g.z}) 不在校园围墙上（偏离 ${best.toFixed(1)}m）`);
  if (!net.onAsphalt(g.x, g.z, 1.5)) err('gate', `${g.name} @(${g.x},${g.z}) 处没有道路连接`);
}

// ---------- 6. 广场 ----------
for (const pl of CAMPUS_PLAZAS) {
  for (const b of buildings) {
    if (polygonPolygonDist(pl.polygon,b.poly) === 0)
      err('plaza', `广场 ${pl.name} 与建筑 ${b.id} 相交`);
  }
}

// ---------- 7. 建筑间净距 ----------
for (let i = 0; i < buildings.length; i++) {
  for (let j = i + 1; j < buildings.length; j++) {
    const a = buildings[i];
    const b = buildings[j];
    if (a.bbox[0] > b.bbox[2] + 1 || a.bbox[2] < b.bbox[0] - 1 || a.bbox[1] > b.bbox[3] + 1 || a.bbox[3] < b.bbox[1] - 1) continue;
    const d = polygonPolygonDist(a.poly, b.poly);
    if (d < 0.5) err('building-building', `${a.id} 与 ${b.id} 净距不足（间距 ${d.toFixed(2)}m）`);
  }
}

// ---------- 输出 ----------
const order: Record<string, number> = { 'road-building': 0, 'road-water': 1, 'road-overlap': 2, 'bike-shed': 3, bulletin: 4, 'road-sign': 5, 'speed-bump': 6, gate: 7, plaza: 8, 'building-building': 9 };
issues.sort((a, b) => order[a.topic] - order[b.topic]);
const errors = issues.filter((i) => i.level === 'ERROR');
const warns = issues.filter((i) => i.level === 'WARN');
const topics = [...new Set(issues.map((i) => i.topic))];
for (const t of topics) {
  console.log(`\n# ${t}`);
  for (const i of issues.filter((x) => x.topic === t)) console.log(`  [${i.level}] ${i.msg}`);
}
console.log(`\n道路 ${net.roads.length} 条 / 路口 ${net.junctions.filter((j) => j.roadIds.length > 1).length} 处 / 建筑 ${buildings.length} 栋`);
console.log(errors.length === 0 ? `布局校验通过：0 个冲突${warns.length ? `，${warns.length} 条提示` : ''}。` : `布局校验未通过：${errors.length} 个冲突，${warns.length} 条提示。`);
if (errors.length > 0) process.exitCode = 1;
