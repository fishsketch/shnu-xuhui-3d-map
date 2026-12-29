import * as THREE from 'three';
import { OSM_CAMPUS } from '../data/campusData';
import {
  CAMPUS_PLAZAS,
  GATE_OPENINGS,
  MEDIAN_GAPS,
  SPEED_BUMPS,
  ZEBRA_CROSSING_Z,
} from '../data/campusRoads';
import { CURB_WIDTH, getRoadNetwork, type PreparedRoad } from '../data/roadNetwork';
import type { Collider, ColliderObb } from '../types/campus';
import { clipPolylineOutside, offsetPolygon, offsetPolyline, pointInPolygon, positiveWinding, signedDistToPolygon, type Pt } from '../utils/geo';
import {
  createAsphaltMaterial,
  createBoundaryBrickMaterial,
  createCityGroundMaterial,
  createCopingMaterial,
  createCurbMaterial,
  createGrassMaterial,
  createJunctionMaterial,
  createMetalMaterial,
  createPaintMaterial,
  createPavingMaterial,
  createSidewalkMaterial,
  LAYER,
  type AsphaltKind,
} from './materials';
import { curbGeometry, discGeometry, mergeAll, placedBox, polygonGeometry, ribbonGeometry, variableRibbonGeometry } from './meshUtils';
import { getWaterShapes } from './waterShapes';


/** 各类地面高度（米）。层间只差几厘米，靠 polygonOffset 保证叠放次序 */
export const Y = {
  grass: 0.012,
  paving: 0.03,
  walk: 0.05,
  footway: 0.054,
  road: 0.07,
  curbTop: 0.15,
} as const;

export interface GroundResult {
  group: THREE.Group;
  colliders: Collider[];
  /** 漫游时脚下的地面高度 */
  heightAt: (x: number, z: number) => number;
}

/** 把大量小几何体按材质合并，控制绘制调用数 */
export class Collector {
  private readonly bins = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(material: THREE.Material, geo: THREE.BufferGeometry | null): void {
    if (!geo || geo.getAttribute('position').count === 0) {
      geo?.dispose();
      return;
    }
    const list = this.bins.get(material);
    if (list) list.push(geo);
    else this.bins.set(material, [geo]);
  }

  flush(group: THREE.Group, castShadow = false): void {
    for (const [material, list] of this.bins) {
      const merged = mergeAll(list);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = material.name;
      mesh.receiveShadow = true;
      mesh.castShadow = castShadow;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    this.bins.clear();
  }
}

function asphaltKind(road: PreparedRoad): AsphaltKind {
  switch (road.def.kind) {
    case 'main':
      return 'main';
    case 'city':
      return 'city';
    case 'arterial':
      return 'arterial';
    default:
      return 'plain';
  }
}

function shortestEdge(poly: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    best = Math.min(best, Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return best;
}

/** 环境光遮蔽环：贴墙一圈由深到透明的渐变面 */
function aoRingGeometry(poly: Pt[], innerOffset: number, width: number): THREE.BufferGeometry {
  const inner = offsetPolygon(poly, innerOffset);
  const outer = offsetPolygon(poly, innerOffset + width);
  const pos: number[] = [];
  const t: number[] = [];
  const push = (p: Pt, v: number) => {
    pos.push(p[0], Y.paving + 0.004, p[1]);
    t.push(v);
  };
  for (let i = 0; i < inner.length; i++) {
    const j = (i + 1) % inner.length;
    push(inner[i], 0);
    push(inner[j], 0);
    push(outer[j], 1);
    push(inner[i], 0);
    push(outer[j], 1);
    push(outer[i], 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1));
  return geo;
}

/** 在道路上按 z 值取横断面：中心点与右向单位向量 */
function crossSection(road: PreparedRoad, z: number): { x: number; z: number; rx: number; rz: number; tx: number; tz: number } {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < road.center.length; i++) {
    const d = Math.abs(road.center[i][1] - z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const p = road.center[best];
  const prev = road.center[Math.max(0, best - 1)];
  const next = road.center[Math.min(road.center.length - 1, best + 1)];
  let tx = next[0] - prev[0];
  let tz = next[1] - prev[1];
  const len = Math.hypot(tx, tz) || 1;
  tx /= len;
  tz /= len;
  return { x: p[0], z: p[1], rx: -tz, rz: tx, tx, tz };
}

export function createGround(): GroundResult {
  const net = getRoadNetwork();
  const water = getWaterShapes();
  const group = new THREE.Group();
  const colliders: Collider[] = [];
  const col = new Collector();
  const hard = new Collector();

  const grassMat = createGrassMaterial();
  const stoneMat = createPavingMaterial('stone-grid');
  const brickPaverMat = createPavingMaterial('brick-paver');
  const apronMat = createPavingMaterial('apron');
  const walkwayMat = createPavingMaterial('walkway');
  const walkCampusMat = createSidewalkMaterial('campus', 1.8);
  const walkCityMat = createSidewalkMaterial('city', 2.8);
  const footwayMat = createSidewalkMaterial('footway', 2.8);
  const curbMat = createCurbMaterial();
  const paintMat = createPaintMaterial();
  const wallBrickMat = createBoundaryBrickMaterial();
  const copingMat = createCopingMaterial();
  const railMat = createMetalMaterial(0x2b2f33, 0.4, 0.75);
  const whiteRailMat = createMetalMaterial(0xe8e9e6, 0.45, 0.3);
  const asphalt: Record<AsphaltKind, THREE.MeshStandardMaterial> = {
    main: createAsphaltMaterial('main', 7.2),
    city: createAsphaltMaterial('city', 7.4),
    arterial: createAsphaltMaterial('arterial', 12.6),
    plain: createAsphaltMaterial('plain', 6.0),
  };
  const junction: Record<AsphaltKind, THREE.MeshStandardMaterial> = {
    main: createJunctionMaterial('main'),
    city: createJunctionMaterial('city'),
    arterial: createJunctionMaterial('arterial'),
    plain: createJunctionMaterial('plain'),
  };
  // 名称也用于离线场景回归，确保合批后每一条中心线下都有可见路面。
  footwayMat.name='路面/步行';
  for(const [type,mat] of Object.entries(asphalt))mat.name='路面/'+type;
  for(const [type,mat] of Object.entries(junction))mat.name='路口/'+type;
  const bumpMat = new THREE.MeshStandardMaterial({ color: 0xe3b32c, roughness: 0.6 });
  const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x3f6b34, roughness: 0.95 });
  const aoRingMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -LAYER.aoRing,
    uniforms: { uColor: { value: new THREE.Color(0.09, 0.1, 0.11) }, uStrength: { value: 0.42 } },
    vertexShader: /* glsl */ `
      attribute float aT;
      varying float vT;
      void main() {
        vT = aT;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      varying float vT;
      void main() {
        float a = pow(1.0 - clamp(vT, 0.0, 1.0), 1.8) * uStrength;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });

  const westPoly = OSM_CAMPUS.campusPolygons.west as Pt[];
  const eastPoly = OSM_CAMPUS.campusPolygons.east as Pt[];

  // ---------- 1. 城市基底（在河道与湖泊处开洞，露出下层水面） ----------
  const S = 3600;
  // 大范围底图三角形经过水体开洞后很狭长。只作远景底色，在天空之后、
  // 校园之前绘制，不让其深度舍入误差盖住几厘米高的校道与操场。
  const baseMat = createCityGroundMaterial();
  baseMat.depthWrite = false;
  baseMat.polygonOffset = false;
  const base = new THREE.Mesh(
    polygonGeometry([[-S,-S], [S,-S], [S,S], [-S,S]],
      [water.canalPoly, water.riverPoly, water.lakeOuter, water.parkLake], 0),
    baseMat
  );
  base.renderOrder = -9;
  base.receiveShadow = true;
  base.matrixAutoUpdate = false;
  group.add(base);

  // ---------- 2. 校园及相邻公园绿地 ----------
  col.add(grassMat, polygonGeometry(water.kangjianPark, [water.parkLake], Y.grass));
  col.add(grassMat, polygonGeometry(water.guilinPark, [], Y.grass));
  col.add(grassMat, polygonGeometry(positiveWinding(westPoly), [], Y.grass));
  col.add(grassMat, polygonGeometry(positiveWinding(eastPoly), [water.lakeOuter], Y.grass));
  {
    const guilinE = net.byId.get('guilin-e');
    if (guilinE) {
      // 桂林路东人行道与东上澳塘港西岸之间的绿化带
      const edge = offsetPolyline(
        guilinE.center.filter((p) => p[1] > -338 && p[1] < 292),
        guilinE.half + CURB_WIDTH + guilinE.walk
      );
      // 运河 +t 向南，右向量指向西岸
      const bank = offsetPolyline(
        water.canalWest.filter((p) => p[1] > -342 && p[1] < 296), 0.52
      );
      // 桂林路东幅自南向北、运河自北向南，首尾相接即成环
      col.add(grassMat, polygonGeometry([...edge, ...bank], [], Y.grass));
      // 东上澳塘港东岸到东部校区西围墙之间的一窄条绿地
      const eastBank = offsetPolyline(
        water.canalEast.filter((p) => p[1] > -166 && p[1] < 293), -0.52
      );
      col.add(grassMat, polygonGeometry([...eastBank, [190.84, 291.0], [160.4, 157.77], [108.9, -166.5]], [], Y.grass));
    }
    // 北侧河道南岸到西部校区北围墙之间的一窄条绿地
    const southBank = offsetPolyline(
      water.riverSouth.filter((p) => p[0] > -338 && p[0] < 20), 0.52
    );
    col.add(grassMat, polygonGeometry([...southBank, [30.0, -339.9], [-184.29, -276.9], [-343.05, -242.68]], [], Y.grass));
    // 北侧河道北岸与北侧城市支路之间的绿地
    const northBank = water.riverNorth.filter((p) => p[0] > -520 && p[0] < 10);
    if (northBank.length > 3) {
      const a = offsetPolyline(northBank, -0.5);
      const b = offsetPolyline(northBank, -4.2);
      col.add(grassMat, polygonGeometry([...a, ...b.reverse()], [], Y.grass));
    }
  }

  // ---------- 3. 铺装：广场、湖滨步道、建筑散水、接触阴影 ----------
  for (const pl of CAMPUS_PLAZAS) {
    col.add(pl.kind === 'brick-paver' ? brickPaverMat : stoneMat, polygonGeometry(pl.polygon, [], Y.paving));
  }
  col.add(walkwayMat, polygonGeometry(water.lakeOuter, [offsetPolygon(water.lake, 0.72)], Y.paving));
  {
    const aoPos: number[] = [];
    const aoT: number[] = [];
    for (const b of OSM_CAMPUS.buildings) {
      const poly = b.polygon as Pt[];
      const base = 0.42;
      const aw = Math.min(2.3, Math.max(0.6, shortestEdge(poly) * 0.38 - base));
      const inner = offsetPolygon(poly, base);
      const outer = offsetPolygon(poly, base + aw);
      col.add(apronMat, polygonGeometry(outer, [inner], Y.paving));
      const ring = aoRingGeometry(poly, base, aw + 0.9);
      aoPos.push(...(ring.getAttribute('position').array as Float32Array));
      aoT.push(...(ring.getAttribute('aT').array as Float32Array));
    }
    const aoGeo = new THREE.BufferGeometry();
    aoGeo.setAttribute('position', new THREE.Float32BufferAttribute(aoPos, 3));
    aoGeo.setAttribute('aT', new THREE.Float32BufferAttribute(aoT, 1));
    const aoMesh = new THREE.Mesh(aoGeo, aoRingMat);
    aoMesh.renderOrder = 2;
    aoMesh.matrixAutoUpdate = false;
    group.add(aoMesh);
  }

  // ---------- 4. 道路：沥青、人行道、路缘石 ----------
  const buildings = OSM_CAMPUS.buildings.map((b) => positiveWinding(b.polygon as Pt[]));
  const blockedByOthers = (x: number, z: number, self: PreparedRoad, mode: 'walk' | 'curb') =>
    (self.def.zone !== 'city' && buildings.some((poly) =>
      signedDistToPolygon(x, z, poly) < (mode === 'walk' ? self.walk : CURB_WIDTH) / 2 + 0.1)) ||
    net.index.query(x, z, 20).some((h) => {
      const q = net.roads[h.road];
      if (q === self) return false;
      const limit = q.half + (mode === 'walk' && q.walk > 0 ? q.walk + CURB_WIDTH : 0) + 0.03;
      return h.d <= limit;
    });

  for (const r of net.roads) {
    const kind = asphaltKind(r);
    if (r.def.kind === 'walk') {
      // 步行道：整条就是铺装面
      col.add(footwayMat, ribbonGeometry(r.center, r.def.width, 0, Y.footway, 2.0));
      continue;
    }
    col.add(asphalt[kind], ribbonGeometry(r.center, r.def.width, 0, Y.road, 12));
    if (r.walk <= 0) continue;
    const sides: number[] = r.def.walkSides === 'left' ? [-1] : r.def.walkSides === 'right' ? [1] : [-1, 1];
    for (const side of sides) {
      const walkLine = offsetPolyline(r.center, side * (r.half + CURB_WIDTH + r.walk * 0.5));
      const walkRuns = clipPolylineOutside(walkLine, (x, z) => blockedByOthers(x, z, r, 'walk'), 1.0, 0.3);
      for (const run of walkRuns) {
        if (run.length < 2) continue;
        col.add(
          r.def.zone === 'city' ? walkCityMat : walkCampusMat,
          ribbonGeometry(run, r.walk, 0, Y.walk, 2.0)
        );
      }
      const curbLine = offsetPolyline(r.center, side * (r.half + CURB_WIDTH * 0.5));
      const curbRuns = clipPolylineOutside(curbLine, (x, z) => blockedByOthers(x, z, r, 'curb'), 1.0, -0.03);
      for (const run of curbRuns) {
        if (run.length < 2) continue;
        col.add(curbMat, curbGeometry(run, CURB_WIDTH, Y.road, Y.curbTop, Y.walk, (side < 0 ? 1 : -1) as 1 | -1));
      }
    }
  }

  // 道路尽端：人行道绕过圆形收口
  for (const j of net.junctions) {
    if (j.roadIds.length !== 1) continue;
    const r = net.byId.get(j.roadIds[0]);
    if (!r || r.walk <= 0) continue;
    const last = r.center.length - 1;
    const atStart = Math.hypot(r.center[0][0] - j.x, r.center[0][1] - j.z) < Math.hypot(r.center[last][0] - j.x, r.center[last][1] - j.z);
    const tip = atStart ? r.center[0] : r.center[last];
    const inner = atStart ? r.center[Math.min(last, 3)] : r.center[Math.max(0, last - 3)];
    // 尽端之外的方向
    const phi = Math.atan2(tip[1] - inner[1], tip[0] - inner[0]);
    const innerR = r.half + CURB_WIDTH;
    const ring = new THREE.RingGeometry(innerR, innerR + r.walk, 20, 1, -phi - Math.PI / 2, Math.PI);
    ring.rotateX(-Math.PI / 2);
    ring.translate(j.x, Y.walk, j.z);
    col.add(r.def.zone === 'city' ? walkCityMat : walkCampusMat, ring);
  }

  // ---------- 5. 路口与尽端收口 ----------
  const kindRank: AsphaltKind[] = ['plain', 'main', 'city', 'arterial'];
  for (const j of net.junctions) {
    // 步道交汇或尽端使用同色铺砖，不生成黑色车道路口。
    if (j.roadIds.every((id) => net.byId.get(id)?.def.kind === 'walk')) {
      col.add(footwayMat, discGeometry(j.x, j.z, j.radius, Y.footway+.004, 20, 2));
      continue;
    }
    let top: AsphaltKind = 'plain';
    for (const id of j.roadIds) {
      const r = net.byId.get(id);
      if (!r || r.def.kind === 'walk') continue;
      const k = asphaltKind(r);
      if (kindRank.indexOf(k) > kindRank.indexOf(top)) top = k;
    }
    col.add(junction[top], discGeometry(j.x, j.z, j.radius, Y.road, 36, 6));
  }

  // ---------- 6. 桂林路中央绿化隔离带 + 护栏 ----------
  {
    const roadA = net.byId.get('guilin-w');
    const roadB = net.byId.get('guilin-e');
    type MedianSample = { m: Pt; w: number };
    const flushMedian = (run: MedianSample[]) => {
      if (run.length >= 3) {
        const center = run.map((s) => s.m);
        const widths = run.map((s) => s.w - 0.76);
        // 两侧立缘石 + 中间绿篱
        for (const side of [-1, 1] as const) {
          const line = run.map((s, i) => {
            const half = widths[i] * 0.5 + CURB_WIDTH * 0.5;
            const prev = run[Math.max(0, i - 1)].m;
            const next = run[Math.min(run.length - 1, i + 1)].m;
            const tx = next[0] - prev[0];
            const tz = next[1] - prev[1];
            const len = Math.hypot(tx, tz) || 1;
            return [s.m[0] + (-tz / len) * half * side, s.m[1] + (tx / len) * half * side] as Pt;
          });
          col.add(curbMat, curbGeometry(line, CURB_WIDTH, Y.road, Y.curbTop, Y.road, (side < 0 ? 1 : -1) as 1 | -1));
        }
        col.add(hedgeMat, variableRibbonGeometry(center, widths.map((w) => Math.max(0.2, w)), [0], Y.curbTop + 0.02, 6));
        // 中央护栏：立柱 + 两道横杆
        for (let i = 0; i < center.length; i++) {
          hard.add(railMat, placedBox(0.1, 1.0, 0.1, center[i][0], Y.curbTop + 0.5, center[i][1]));
          if (i === 0) continue;
          const p = center[i - 1];
          const q = center[i];
          const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
          const rot = -Math.atan2(q[1] - p[1], q[0] - p[0]);
          colliders.push({cx:(p[0]+q[0])/2,cz:(p[1]+q[1])/2,hx:len/2,hz:.12,rotY:rot,maxY:1.18,label:'桂林路中央护栏'});
          for (const h of [0.55, 0.95]) {
            hard.add(whiteRailMat, placedBox(len, 0.12, 0.07, (p[0] + q[0]) / 2, Y.curbTop + h, (p[1] + q[1]) / 2, rot));
          }
        }
      }
      run.length = 0;
    };
    if (roadA && roadB) {
      const run: MedianSample[] = [];
      for (let z = -344; z <= 376; z += 4) {
        const a = crossSection(roadA, z);
        const b = crossSection(roadB, z);
        const w = Math.hypot(a.x - b.x, a.z - b.z) - roadA.half - roadB.half;
        const inGap = MEDIAN_GAPS.some(([z0, z1]) => z > z0 && z < z1);
        if (w < 1.0 || inGap) {
          flushMedian(run);
          continue;
        }
        run.push({ m: [(a.x + b.x) * 0.5, (a.z + b.z) * 0.5], w });
      }
      flushMedian(run);
    }
  }

  // ---------- 7. 人行横道 ----------
  {
    const roadA = net.byId.get('guilin-w');
    const roadB = net.byId.get('guilin-e');
    if (roadA && roadB) {
      for (const z of ZEBRA_CROSSING_Z) {
        const a = crossSection(roadA, z);
        const b = crossSection(roadB, z);
        const ax = a.x + a.rx * (roadA.half - 0.15);
        const az = a.z + a.rz * (roadA.half - 0.15);
        const bx = b.x + b.rx * (roadB.half - 0.15);
        const bz = b.z + b.rz * (roadB.half - 0.15);
        const span = Math.hypot(bx - ax, bz - az);
        const ux = (bx - ax) / span;
        const uz = (bz - az) / span;
        for (let s = 0.3; s + 0.45 < span; s += 0.9) {
          const cx = ax + ux * (s + 0.225);
          const cz = az + uz * (s + 0.225);
          col.add(
            paintMat,
            ribbonGeometry(
              [
                [cx - a.tx * 2.3, cz - a.tz * 2.3],
                [cx + a.tx * 2.3, cz + a.tz * 2.3],
              ],
              0.45,
              0,
              Y.road + 0.006,
              4.6
            )
          );
        }
      }
    }
  }

  // ---------- 8. 减速带 ----------
  for (const sb of SPEED_BUMPS) {
    const hit = net.index.nearest(sb.x, sb.z);
    if (!hit) continue;
    const road = net.roads[hit.road];
    const a = road.center[hit.seg];
    const b = road.center[hit.seg + 1];
    const rot = Math.atan2(b[0] - a[0], b[1] - a[1]);
    hard.add(bumpMat, placedBox(road.def.width-.35,.095,.38,hit.x,Y.road+.043,hit.z,rot));
    for(let k=0;k<6;k++){
      const dx=(k/5-.5)*(road.def.width-1);
      hard.add(paintMat,placedBox(.39,.012,.38,hit.x+Math.cos(rot)*dx,Y.road+.097,hit.z-Math.sin(rot)*dx,rot));
    }
  }

  // ---------- 9. 校园围墙：红色矮墙 + 花岗岩压顶 + 深色铁艺栏杆 ----------
  for (const poly of [westPoly, eastPoly]) {
    for (let i = 0; i < poly.length; i++) {
      const p0 = poly[i];
      const p1 = poly[(i + 1) % poly.length];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const pieces = Math.max(1, Math.ceil(len / 3.2));
      for (let k = 0; k < pieces; k++) {
        const t0 = k / pieces;
        const t1 = (k + 1) / pieces;
        const ax = p0[0] + (p1[0] - p0[0]) * t0;
        const az = p0[1] + (p1[1] - p0[1]) * t0;
        const bx = p0[0] + (p1[0] - p0[0]) * t1;
        const bz = p0[1] + (p1[1] - p0[1]) * t1;
        const segLen = Math.hypot(bx - ax, bz - az);
        const mx = (ax + bx) * 0.5;
        const mz = (az + bz) * 0.5;
        if (net.onAsphalt(mx, mz, 0.5)) continue;
        if (buildings.some((b) => signedDistToPolygon(mx, mz, b) < 0.8)) continue;
        const inGate = GATE_OPENINGS.some((g) => {
          const l = Math.hypot(g.dirX, g.dirZ) || 1;
          const along = ((mx - g.x) * g.dirX + (mz - g.z) * g.dirZ) / l;
          const perp = Math.abs((mx - g.x) * g.dirZ - (mz - g.z) * g.dirX) / l;
          return Math.abs(along) < g.width * 0.5 && perp < 5;
        });
        if (inGate) continue;
        const rot = -Math.atan2(bz - az, bx - ax);
        hard.add(wallBrickMat, placedBox(segLen + 0.02, 0.8, 0.3, mx, 0.4, mz, rot, 4, 4));
        hard.add(copingMat, placedBox(segLen + 0.06, 0.07, 0.4, mx, 0.835, mz, rot));
        // 铁艺栏杆：竖杆 + 上横管
        const n = Math.max(2, Math.round(segLen / 0.42));
        for (let k2 = 0; k2 <= n; k2++) {
          const t = k2 / n;
          hard.add(railMat, placedBox(0.035, 1.05, 0.035, ax + (bx - ax) * t, 1.395, az + (bz - az) * t, rot));
        }
        hard.add(railMat, placedBox(segLen, 0.06, 0.06, mx, 1.9, mz, rot));
        colliders.push({ cx: mx, cz: mz, hx: segLen * 0.5, hz: 0.22, rotY: rot, maxY: 2, label: '校园围墙' } satisfies ColliderObb);
      }
    }
  }

  // 校门两侧的砖砌门柱由 props 模块负责，这里只合并墙体
  hard.flush(group, true);
  col.flush(group);

  const heightAt = (x: number, z: number): number => {
    let surface = 0;
    for (const hit of net.index.query(x, z, 12)) {
      const r = net.roads[hit.road];
      if (hit.d <= r.half + 0.01) {
        if (r.def.kind !== 'walk') return Y.road;
        surface = Y.footway;
      } else if (r.walk && hit.d <= r.half + CURB_WIDTH + r.walk && surface !== Y.footway) {
        surface = hit.d <= r.half + CURB_WIDTH ? Y.curbTop : Y.walk;
      }
    }
    if (surface) return surface;
    if (pointInPolygon(x, z, westPoly) || pointInPolygon(x, z, eastPoly)) return Y.grass;
    return 0;
  };

  return { group, colliders, heightAt };
}
