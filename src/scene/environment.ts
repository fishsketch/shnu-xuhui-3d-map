import cityFootprints from '../data/cityFootprints.json';
import * as THREE from 'three';
import { OSM_CAMPUS } from '../data/campusData';
import { ISLAND_TOP } from '../data/lakeBridge';
import { CAMPUS_PLAZAS, ONE_WAY_ROADS } from '../data/campusRoads';
import { CURB_WIDTH, getRoadNetwork, type PreparedRoad } from '../data/roadNetwork';
import type { Collider, QualityLevel, TimeOfDay } from '../types/campus';
import { makeRng, offsetPolygon, offsetPolyline, signedDistToPolygon, type Poly, type Pt } from '../utils/geo';
import { Y } from './ground';
import { mergeAll } from './meshUtils';
import {
  createBarkMaterial,
  createFoliageMaterial,
  createSkyMaterial,
  createSoilMaterial,
  createTreeShadowMaterial,
  createTwigMaterial,
  createWillowMaterial,
  type NightEmissive,
} from './materials';
import type { Footprint } from './props';
import { getWaterShapes, waterDistance } from './waterShapes';

export interface VegetationContext {
  /** 建筑入口门前区域（植被避让） */
  entrances: Pt[];
  /** 路灯 / 车棚 / 宣传栏等设施占位 */
  footprints: Footprint[];
  /** 湖心岛树木位置 */
  islandTrees: Pt[];
  /** 运动场轮廓 */
  pitches: Poly[];
}

export interface EnvironmentResult {
  colliders: Collider[];
  group: THREE.Group;
  skyMaterial: THREE.ShaderMaterial;
  starMaterial: THREE.PointsMaterial;
  nightEmissive: NightEmissive[];
  vegetationSpots: ReadonlyArray<{ x: number; z: number; y: number; scale: number; kind: string; pit: boolean }>;
  update: (elapsed: number, dt: number) => void;
  setRainEnabled: (enabled: boolean) => void;
  setQuality: (level: QualityLevel) => void;
}

/** 光照系统：时光切换只依赖这些句柄 */
export interface LightingRig {
  scene: THREE.Scene;
  hemiLight: THREE.HemisphereLight;
  sunLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  skyMaterial: THREE.ShaderMaterial;
  waterMaterial: THREE.ShaderMaterial;
  nightEmissive: NightEmissive[];
  /** 路灯地面光斑 */
  poolMaterial: THREE.MeshBasicMaterial | null;
  starMaterial: THREE.PointsMaterial;
  renderer: THREE.WebGLRenderer;
  /** 当前太阳方向（指向光源），供阴影相机跟随 */
  sunDirection: THREE.Vector3;
  setRainEnabled?: (enabled: boolean) => void;
}

type TreeKind = 'camphor' | 'plane' | 'ginkgo' | 'sakura' | 'willow' | 'pine';

interface TreeSpot {
  x: number;
  z: number;
  y: number;
  scale: number;
  rot: number;
  kind: TreeKind;
  /** 人行道上的行道树带树池 */
  pit: boolean;
  pitRotation?: number;
}

/** 树冠团簇：局部偏移 (x, y, z)、半径、竖向压扁系数 */
const BLOBS: Record<TreeKind, Array<[number, number, number, number, number]>> = {
  camphor: [
    [0, 4.6, 0, 2.6, 0.92],
    [1.6, 3.9, 1.0, 2.0, 0.9],
    [-1.5, 4.0, -0.9, 2.0, 0.9],
    [0.3, 3.6, -1.5, 1.8, 0.85],
  ],
  plane: [
    [0, 6.4, 0, 3.2, 0.72],
    [2.3, 5.6, 0.8, 2.4, 0.7],
    [-2.2, 5.7, -0.7, 2.4, 0.7],
    [0, 5.4, 2.1, 2.2, 0.7],
  ],
  ginkgo: [
    [0, 5.6, 0, 2.4, 1.3],
    [0.9, 4.4, 0.5, 1.8, 1.2],
    [-0.8, 4.6, -0.6, 1.8, 1.2],
  ],
  sakura: [
    [0, 3.9, 0, 2.5, 0.7],
    [1.6, 3.5, 0.6, 1.9, 0.7],
    [-1.5, 3.6, -0.5, 1.9, 0.7],
  ],
  willow: [
    [0, 4.6, 0, 2.3, 1.15],
    [1.4, 4.2, 0.6, 1.7, 1.25],
    [-1.3, 4.3, -0.7, 1.7, 1.25],
  ],
  pine: [
    [0, 2.4, 0, 2.7, 0.36],
    [0, 3.8, 0, 2.2, 0.36],
    [0, 5.1, 0, 1.7, 0.36],
    [0, 6.3, 0, 1.0, 0.42],
  ],
};

const PALETTE: Record<TreeKind, number[]> = {
  camphor: [0x477539, 0x55893f, 0x356234, 0x639449],
  plane: [0x688742, 0x79984b, 0x52713e, 0x80a058],
  ginkgo: [0xa8a83c, 0xc2b846, 0x8d9636],
  sakura: [0xd87c94, 0xeb9cb2, 0xc46780],
  willow: [0x6fa842, 0x84bc4e, 0x5c9436],
  pine: [0x245632, 0x2f683c, 0x1d4729],
};

/** 树干比例：行道树 (悬铃木) 更高更粗 */
const TRUNK_SCALE: Record<TreeKind, [number, number, number]> = {
  camphor: [1, 1, 1],
  plane: [1.25, 1.25, 1.25],
  ginkgo: [0.9, 0.95, 0.9],
  sakura: [0.8, 0.75, 0.8],
  willow: [1, 0.9, 1],
  pine: [1.1, 0.6, 1.1],
};

const cumCache = new WeakMap<PreparedRoad, number[]>();
function cumulative(road: PreparedRoad): number[] {
  let cum = cumCache.get(road);
  if (cum) return cum;
  cum = [0];
  for (let i = 1; i < road.center.length; i++) cum.push(cum[i - 1] + Math.hypot(road.center[i][0] - road.center[i - 1][0], road.center[i][1] - road.center[i - 1][1]));
  cumCache.set(road, cum);
  return cum;
}

function inFootprint(x: number, z: number, f: Footprint, margin: number): boolean {
  const dx = x - f.cx;
  const dz = z - f.cz;
  const c = Math.cos(f.rotY);
  const s = Math.sin(f.rotY);
  return Math.abs(dx * c - dz * s) <= f.hx + margin && Math.abs(dx * s + dz * c) <= f.hz + margin;
}

/** 有机多瓣树冠几何：水平半径严格收敛在 0.99 内（满足树冠净距约束），并烘焙垂直 AO 与朝上柔化法线 */
function createCrownGeometry(widthSegs: number, heightSegs: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.96, widthSegs, heightSegs);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const bump =
      1.0 +
      0.16 * Math.sin(x * 4.3 + y * 3.1) * Math.cos(z * 4.7 - y * 2.3) +
      0.095 * Math.cos(x * 7.1 - z * 6.3 + y * 5.2);
    x *= bump;
    y *= bump;
    z *= bump;
    if (y < 0) y *= 0.78;
    const rXZ = Math.hypot(x, z);
    if (rXZ > 0.99) {
      const k = 0.99 / rXZ;
      x *= k;
      z *= k;
    }
    pos.setXYZ(i, x, y, z);
    const t = THREE.MathUtils.clamp((y + 0.85) / 1.75, 0, 1);
    const puff = (bump - 1.0) * 0.65;
    colors[i * 3] = THREE.MathUtils.clamp(0.54 + t * 0.56 + puff, 0.38, 1.16);
    colors[i * 3 + 1] = THREE.MathUtils.clamp(0.60 + t * 0.54 + puff, 0.42, 1.18);
    colors[i * 3 + 2] = THREE.MathUtils.clamp(0.56 + t * 0.38 + puff * 0.5, 0.40, 1.05);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const norm = g.getAttribute('normal') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const upBias = new THREE.Vector3();
  for (let i = 0; i < norm.count; i++) {
    v.fromBufferAttribute(norm, i);
    upBias.set(pos.getX(i), pos.getY(i) + 0.55, pos.getZ(i)).normalize();
    v.lerp(upBias, 0.45).normalize();
    norm.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

/** 树梢沿不规则球面分叉，绕自身轴转动，斜看也能看到叶片。 */
function twigGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[]=[];
  const rng=makeRng(64279);
  for(let i=0;i<56;i++){
    const y=(i+.5)/28-1, r=Math.sqrt(1-y*y);
    const a=i*2.39996, direction=new THREE.Vector3(r*Math.cos(a),y,r*Math.sin(a));
    const q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction);
    const g=new THREE.PlaneGeometry(.36+rng()*.23,.55+rng()*.2);
    g.rotateY(rng()*Math.PI).translate(0,.855+rng()*.046,0).applyQuaternion(q);
    const p=g.getAttribute('position');
    for(let k=0;k<p.count;k++){
      const x=p.getX(k),z=p.getZ(k),trim=Math.max(1,Math.hypot(x,z)/1.023);
      p.setXYZ(k,x/trim,p.getY(k)*(y<0 ? .78 : .96),z/trim);
    }
    parts.push(g);
  }
  return mergeAll(parts)!;
}

/** 从树干中上部抽出四根主枝，随树干实例一起缩放、转向。 */
function forkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[]=[];
  const add=(a:THREE.Vector3,b:THREE.Vector3,r:number,t:number)=>{
    const axis=b.clone().sub(a), mid=a.clone().lerp(b,.5);
    const g=new THREE.CylinderGeometry(t,r,axis.length(),5,1,true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis.normalize()));
    parts.push(g.translate(mid.x,mid.y,mid.z));
  };
  for(let i=0;i<4;i++){
    const a=i*2.4, base=1.98+i*.23;
    const joint=new THREE.Vector3(.68*Math.cos(a),base+.76,.68*Math.sin(a));
    add(new THREE.Vector3(0,base,0),joint,.13,.085);
    for(const sign of [-1,1]){
      const t=a+sign*.36;
      add(joint,new THREE.Vector3(1.37*Math.cos(t),base+1.65+sign*.23,1.37*Math.sin(t)),.088,.032);
    }
  }
  return mergeAll(parts)!;
}

/** 刷白树干：0.6 米以下白色，向上渐变到褐色（1.2 米处已是树皮色） */
function trunkGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.16, 0.27, 3.6, 7, 3);
  g.translate(0, 1.8, 0);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const white = new THREE.Color(0xe9e5dc);
  const brown = new THREE.Color(0x6b5442);
  for (let i = 0; i < pos.count; i++) {
    const c = pos.getY(i) < 1.1 ? white : brown;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** 柳枝沿冠缘成簇下垂，枝梢自然外展。 */
function strandGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rand = makeRng(913);
  for (let i = 0; i < 42; i++) {
    const a = i * 2.4;
    const len = 2.15 + rand() * 2.25;
    const r = 1.45 + rand() * 0.66;
    const g = new THREE.PlaneGeometry(0.66 + rand()*0.3, len, 1, 4);
    const pos = g.getAttribute('position');
    for (let j=0; j<pos.count; j++) {
      const t=0.5-pos.getY(j)/len;
      pos.setXYZ(j,pos.getX(j)+0.12*Math.sin(a+5*t),4.88-t*len,r+0.58*Math.sin(t*2.33));
    }
    g.computeVertexNormals();
    g.rotateY(a);
    parts.push(g);
  }
  return mergeAll(parts)!;
}

export function createCampusEnvironment(camera: THREE.Camera, ctx: VegetationContext): EnvironmentResult {
  const net = getRoadNetwork();
  const water = getWaterShapes();
  // 独立保存旧版布点开始时的种子，改天空与星星不再挪动行道树。
  const rand = makeRng(1480233688);
  const group = new THREE.Group();

  // ---------- 天空 / 星空 / 云 ----------
  const skyMaterial = createSkyMaterial();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), skyMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.raycast = () => {};
  group.add(sky);

  const starMaterial = new THREE.PointsMaterial({ color: 0xdfe8ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const stars = new THREE.Points(starGeometry(makeRng(1954)), starMaterial);
  stars.frustumCulled = false;
  stars.renderOrder = -9;
  stars.raycast = () => {};
  group.add(stars);

  // ---------- 植被布点 ----------
  let spots: TreeSpot[] = [];
  const buildingBoxes = [...OSM_CAMPUS.buildings.map(b=>b.polygon),...cityFootprints.map(b=>b.poly as Poly)].map(poly=>{
    const xs=poly.map(p=>p[0]), zs=poly.map(p=>p[1]);
    return {poly,minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs)};
  });
  const campus = [OSM_CAMPUS.campusPolygons.west, OSM_CAMPUS.campusPolygons.east];

  /** 建筑净距（正值表示在建筑外多少米） */
  const buildingDistance = (x: number, z: number): number => {
    let best = Infinity;
    for (const b of buildingBoxes) {
      const outside = Math.max(b.minX - x, x - b.maxX, b.minZ - z, z - b.maxZ, 0);
      if (outside > best) continue;
      const d = signedDistToPolygon(x, z, b.poly);
      if (d < best) best = d;
    }
    return best;
  };
  const nearFootprint = (x: number, z: number, margin: number): boolean => ctx.footprints.some((f) => Math.hypot(x - f.cx, z - f.cz) < f.hx + f.hz + margin && inFootprint(x, z, f, margin));
  const nearEntrance = (x: number, z: number, margin: number): boolean => ctx.entrances.some((p) => Math.hypot(x - p[0], z - p[1]) < margin);
  const openGround = (x: number, z: number, pitchMargin = 3.0): boolean =>
    ctx.pitches.every((p) => signedDistToPolygon(x, z, p) > pitchMargin) &&
    CAMPUS_PLAZAS.every((p) => signedDistToPolygon(x, z, p.polygon) > 1.5);
  // 街景实证开敞草坪与前庭禁种区（保留四周树冠，中间保持阳光草坪与核心视廊）
  const inOpenLawnOrForecourt = (x: number, z: number): boolean =>
    (x > 184 && x < 268 && z > -112 && z < -56) ||   // 文苑大草坪（64285）
    (x > -76 && x < -34 && z > -14 && z < 10) ||     // 教师群雕前大草坪（64281）
    (x > 26 && x < 54 && z > 68 && z < 96) ||        // 综合办公楼环岛庭院（64282）
    (x > -10 && x < 8 && z > 100 && z < 124) ||      // 综合办公楼西门玻璃中庭（64282）
    (x > 12 && x < 46 && z > -54 && z < -26) ||      // 六教商学院南庭院（64283）
    (x > -240 && x < -228 && z > -88 && z < -56);    // 体化楼法桐大道内侧（63510）

  /** 草坪上的自然分布：抖动网格，按密度随机保留 */
  const scatter = (x0: number, z0: number, x1: number, z1: number, spacing: number, keep: number, pick: () => TreeKind, bounds: Poly[] = campus): void => {
    for (let gx = x0; gx <= x1; gx += spacing) {
      for (let gz = z0; gz <= z1; gz += spacing) {
        if (rand() > keep) continue;
        const x = gx + (rand() - 0.5) * spacing * 0.9;
        const z = gz + (rand() - 0.5) * spacing * 0.9;
        const inside = bounds.find((poly) => signedDistToPolygon(x, z, poly) < -2.4);
        if (!inside) continue;
        if (buildingDistance(x, z) < 3.2) continue;
        if (net.onCorridor(x, z, 2.2)) continue;
        if (waterDistance(x, z) < 4.0) continue;
        if (inOpenLawnOrForecourt(x, z)) continue;
        if (!openGround(x, z) || nearFootprint(x, z, 1.6) || nearEntrance(x, z, 5.5)) continue;
        spots.push({ x, z, y: Y.grass, scale: 0.85 + rand() * 0.5, rot: rand() * Math.PI * 2, kind: pick(), pit: false });
      }
    }
  };
  scatter(-482, -300, 96, 262, 12.5, 0.62, () => {
    const r = rand();
    return r < 0.09 ? 'pine' : r < 0.17 ? 'ginkgo' : r < 0.21 ? 'sakura' : 'camphor';
  });
  scatter(104, -200, 522, 302, 12.5, 0.62, () => {
    const r = rand();
    return r < 0.08 ? 'pine' : r < 0.19 ? 'sakura' : r < 0.27 ? 'ginkgo' : 'camphor';
  });

  /** 街景实证分路树种与株距表（参考 20 处全景与 63510） */
  const ROAD_TREE_SPEC: Record<string, { kind: TreeKind; spacing: number; pitchMargin?: number; sideFilter?: -1 | 1 }> = {
    'guilin-w': { kind: 'plane', spacing: 7.6 },
    'guilin-e': { kind: 'plane', spacing: 7.6 },
    guanshengyuan: { kind: 'plane', spacing: 7.8 },
    'qinzhou-w1': { kind: 'plane', spacing: 7.8 },
    'qinzhou-w2': { kind: 'plane', spacing: 7.8 },
    caobao: { kind: 'plane', spacing: 8.0 },
    hongcao: { kind: 'plane', spacing: 8.0 },
    'xuesi-west': { kind: 'plane', spacing: 6.8, pitchMargin: 0.75 },
    'gate-avenue': { kind: 'plane', spacing: 7.0 },
    xueqin: { kind: 'camphor', spacing: 7.4 },
    'canteen-road': { kind: 'camphor', spacing: 7.6 },
    xuefu: { kind: 'camphor', spacing: 7.8 },
    'east-avenue-w': { kind: 'camphor', spacing: 7.8 },
    'south-ring': { kind: 'camphor', spacing: 8.0 },
    'wenyuan-ave': { kind: 'ginkgo', spacing: 7.6 },
    yanhe: { kind: 'camphor', spacing: 8.0, sideFilter: -1 },
    'lake-west': { kind: 'camphor', spacing: 8.2 },
    'lake-south': { kind: 'sakura', spacing: 8.0 },
    'theater-road': { kind: 'camphor', spacing: 8.0 },
    'art-east': { kind: 'camphor', spacing: 8.2 },
    'dorm-west': { kind: 'camphor', spacing: 8.2 },
    'south-ring-east': { kind: 'camphor', spacing: 8.4 },
  };

  /** 行道树：紧贴路缘种植（参考 64280/64284/64288/64289），自动遵守 walkSides 与分隔带方向 */
  const street = (road: PreparedRoad, spacing: number, kind: TreeKind, limit: number, pitchMargin = 1.6, sideFilter?: -1 | 1): void => {
    if (road.walk < 1.4) return;
    const cum = cumulative(road);
    let sides: readonly (-1 | 1)[];
    if (sideFilter !== undefined) sides = [sideFilter];
    else if (road.def.walkSides === 'left') sides = [-1];
    else if (road.def.walkSides === 'right') sides = [1];
    else if (ONE_WAY_ROADS[road.def.id]) sides = [ONE_WAY_ROADS[road.def.id]];
    else sides = [-1, 1];
    for (let s = 4; s < road.length - 4; s += spacing) {
      let i = 0;
      while (i < cum.length - 2 && cum[i + 1] <= s) i++;
      const a = road.center[i];
      const b = road.center[i + 1];
      const t = (s - cum[i]) / (cum[i + 1] - cum[i] || 1);
      const tx = b[0] - a[0];
      const tz = b[1] - a[1];
      const len = Math.hypot(tx, tz) || 1;
      if (road.bridge[i]) continue;
      for (const side of sides) {
        const lat = side * (road.half + CURB_WIDTH + Math.min(0.78, road.walk * 0.44));
        const x = a[0] + tx * t - (tz / len) * lat;
        const z = a[1] + tz * t + (tx / len) * lat;
        if (limit > 0 && (Math.abs(x) > limit || Math.abs(z) > limit * 0.62)) continue;
        if (net.onAsphalt(x, z, 0.9, road.def.id)) continue;
        if (buildingDistance(x, z) < 2.4) continue;
        if (waterDistance(x, z) < 5.0) continue;
        if (nearFootprint(x, z, 1.4) || nearEntrance(x, z, 3.2)) continue;
        if (!openGround(x, z, pitchMargin)) continue;
        if (spots.some((q) => Math.hypot(x - q.x, z - q.z) < 4.5)) continue;
        spots.push({ x, z, y: Y.walk, scale: 0.80 + rand() * 0.22, rot: rand() * Math.PI * 2, kind, pit: true, pitRotation: -Math.atan2(tz, tx) });
      }
    }
  };
  for (const road of net.roads) {
    if (road.def.kind === 'walk') continue;
    const spec = ROAD_TREE_SPEC[road.def.id];
    if (road.def.zone === 'city') {
      street(road, spec?.spacing ?? 8.2, spec?.kind ?? 'plane', 640, spec?.pitchMargin ?? 1.6, spec?.sideFilter);
    } else {
      street(road, spec?.spacing ?? 8.6, spec?.kind ?? (rand() < 0.5 ? 'camphor' : 'plane'), 0, spec?.pitchMargin ?? 1.6, spec?.sideFilter);
    }
  }

  /** 无独立人行道的校内车行支路及标志性步行道（如体化楼法桐大道 63510）路侧绿带行道树 */
  const vergeStreet = (id: string, spacing: number, kind: TreeKind, vergeOffset: number, pitchMargin = 1.6): void => {
    const road = net.byId.get(id);
    if (!road) return;
    const cum = cumulative(road);
    for (let s = 3.5; s < road.length - 3.0; s += spacing) {
      let i = 0;
      while (i < cum.length - 2 && cum[i + 1] <= s) i++;
      const a = road.center[i];
      const b = road.center[i + 1];
      const t = (s - cum[i]) / (cum[i + 1] - cum[i] || 1);
      const tx = b[0] - a[0];
      const tz = b[1] - a[1];
      const len = Math.hypot(tx, tz) || 1;
      if (road.bridge[i]) continue;
      for (const side of [-1, 1] as const) {
        const lat = side * (road.half + vergeOffset);
        const x = a[0] + tx * t - (tz / len) * lat;
        const z = a[1] + tz * t + (tx / len) * lat;
        if (net.onAsphalt(x, z, 0.9)) continue;
        if (net.onCorridor(x, z, 0.35, road.def.id)) continue;
        if (buildingDistance(x, z) < 2.8) continue;
        if (waterDistance(x, z) < 3.5) continue;
        if (nearFootprint(x, z, 1.4) || nearEntrance(x, z, 3.8)) continue;
        if (!openGround(x, z, pitchMargin)) continue;
        if (spots.some((q) => Math.hypot(x - q.x, z - q.z) < 4.6)) continue;
        spots.push({ x, z, y: Y.grass, scale: 0.78 + rand() * 0.22, rot: rand() * Math.PI * 2, kind, pit: false });
      }
    }
  };
  vergeStreet('xueren', 8.5, 'camphor', 1.5);
  vergeStreet('dorm-avenue', 8.5, 'camphor', 1.5);
  vergeStreet('library-lane', 8.2, 'camphor', 1.6);
  vergeStreet('north-spur', 9.0, 'camphor', 1.5);
  vergeStreet('w-ns', 8.5, 'camphor', 1.5);
  vergeStreet('west-track-e', 8.5, 'plane', 1.5, 0.75);
  vergeStreet('east-n', 8.8, 'camphor', 1.5);
  vergeStreet('tihua-approach', 6.2, 'plane', 1.4);

  // 文苑大草坪外围精选树阵（64285/left,right.jpg：草坪内开敞，东北与东南边缘保留香樟与水杉/雪松）
  for (const [x, z, kind, scale] of [
    [258.0, -96.0, 'pine', 1.18],
    [262.0, -88.0, 'pine', 1.08],
    [264.0, -76.0, 'camphor', 1.12],
    [248.0, -60.0, 'camphor', 1.05],
    [192.0, -62.0, 'camphor', 1.06],
    [195.0, -98.0, 'ginkgo', 0.96],
    [206.0, -104.0, 'ginkgo', 0.92],
  ] as Array<[number, number, TreeKind, number]>) {
    if (!net.onAsphalt(x, z, 0.8) && buildingDistance(x, z) >= 3.0 && waterDistance(x, z) >= 3.5) {
      spots.push({ x, z, y: Y.grass, scale, rot: x * 1.17, kind, pit: false });
    }
  }

  /** 环湖垂柳 + 湖心岛 */
  {
    const ring = offsetPolygon(water.lake, 2.6);
    ring.push(ring[0]);
    // 弧长均匀布点，长岸线与短折边共用余量。曲桥口、陶像与楼门前留观景空隙。
    let next=5;
    for (let i=1;i<ring.length;i++){
      const [x0,z0]=ring[i-1], [x1,z1]=ring[i];
      const len=Math.hypot(x1-x0,z1-z0);
      for(;next<len;next+=9+rand()*5){
        const x=x0+(x1-x0)*next/len, z=z0+(z1-z0)*next/len;
        if (net.onAsphalt(x,z,1.1) || nearFootprint(x,z,2) || Math.hypot(x-275.2,z-31)<5) continue;
        if (waterDistance(x,z)<1 || buildingDistance(x,z)<3.1 || nearEntrance(x,z,5)) continue;
        if (spots.some(s=>Math.hypot(x-s.x,z-s.z)<4.4))continue;
        spots.push({x,z,y:Y.paving,scale:.84+rand()*.48,rot:rand()*Math.PI*2,kind:'willow',pit:true});
      }
      next-=len;
    }
    // 岛上补植不改变后续校区的随机树位。
    const islandRand = makeRng(64286);
    for (const [x, z] of ctx.islandTrees) spots.push({ x, z, y: ISLAND_TOP, scale: 0.86 + islandRand() * 0.24, rot: islandRand() * Math.PI * 2, kind: z < -15 ? 'camphor' : 'willow', pit: false });
  }

  /** 东上澳塘港两岸垂柳（按官方 2.5D 地图补充沿河垂柳，避让桥梁与车行道） */
  for (const [bankLine, offsetSign, zMin, zMax] of [
    [water.canalWest, 2.2, -300, 270],
    [water.canalEast, -2.3, -155, 270],
  ] as const) {
    const bankSamples = offsetPolyline(bankLine, offsetSign);
    let acc = 6;
    for (let i = 1; i < bankSamples.length; i++) {
      const [x0, z0] = bankSamples[i - 1];
      const [x1, z1] = bankSamples[i];
      const segLen = Math.hypot(x1 - x0, z1 - z0);
      for (; acc < segLen; acc += 18 + rand() * 8) {
        const t = acc / segLen;
        const x = x0 + (x1 - x0) * t;
        const z = z0 + (z1 - z0) * t;
        if (z < zMin || z > zMax) continue;
        if (net.onCorridor(x, z, 2.2)) continue;
        if (waterDistance(x, z) < 1.15 || buildingDistance(x, z) < 3.2) continue;
        if (nearFootprint(x, z, 1.8) || nearEntrance(x, z, 4.5)) continue;
        if (spots.some((s) => Math.hypot(x - s.x, z - s.z) < 5.2)) continue;
        spots.push({ x, z, y: Y.grass, scale: 0.82 + rand() * 0.36, rot: rand() * Math.PI * 2, kind: 'willow', pit: false });
      }
      acc -= segLen;
    }
  }

  // 在公园的真实边界内补树冠，保留小径和湖岸净空。树种及位置为示意。
  const parkTree = (): TreeKind => rand() < .84 ? 'camphor' : rand() < .65 ? 'pine' : 'ginkgo';
  scatter(85,-430,635,-180,11.2,.8,parkTree,[water.kangjianPark]);
  scatter(-175,-610,23,-327,10.6,.86,parkTree,[water.guilinPark]);

  // 校方 64277 和 64287 中留有独立的树池，保留正对入口和院内步道的视线。
  for(const [x,z,scale] of [[-297.4,-132.6,1.16],[-297,-128.7,.96],[194.8,14.8,.91],[216.8,40.2,.97],[190,38.5,.78]]) {
    spots.push({x,z,y:Y.paving,scale,rot:x*1.39,kind:'camphor',pit:x>0});
  }
  // 所有档位共享树位和树干碰撞。取实际各团簇的水平外包半径，树冠过近就收小或略过。
  const reach = new Map(Object.entries(BLOBS).map(([kind,blobs])=>
    [kind, Math.max(...blobs.map(([x,,z,r])=>Math.hypot(x,z)+r))]));
  spots = spots.filter(s=>{
    if (net.onAsphalt(s.x, s.z, 0.35)) return false;
    if (s.x > 54 && s.x < 82 && Math.abs(s.z + 39 + (s.x - 70) * 0.12) < 9.5) return false;
    if (s.x >= 82 && s.x < 118 && Math.abs(s.z + 39 + (s.x - 70) * 0.12) < 12.5) return false;
    if ((s.y !== ISLAND_TOP && Math.hypot(s.x-299.97,s.z+14.56)<7.5) || nearEntrance(s.x,s.z,3.4)) return false;
    // 64285：从大草坪到三拱门之间是开敞的花坛、石径，两侧保留行道树。
    if (s.z > -122 && s.z < -77 && Math.abs(s.x-235.16) < 11) return false;
    if (Math.abs(s.x+54)<6.4 && s.z>-6 && s.z<7) return false;
    if (Math.abs(s.x+257)<5 && Math.abs(s.z-24)<7.5) return false;
    const gap=buildingDistance(s.x,s.z);
    s.scale=Math.min(s.scale,(gap-.44)/reach.get(s.kind)!);
    return s.scale>.64;
  });
  const colliders: Collider[] = spots.map(s=>({
    cx:s.x,cz:s.z,rotY:0,hx:.225*s.scale,hz:.225*s.scale,maxY:s.y+3.6*s.scale,label:'树干'
  }));
  // ---------- 实例化渲染 ----------
  const capacity = spots.length;
  const fullCrown = createCrownGeometry(10, 7);
  const midCrown = createCrownGeometry(8, 5);
  const simpleCrown = createCrownGeometry(6, 4);
  const blobMesh = new THREE.InstancedMesh(fullCrown, createFoliageMaterial(), capacity * 4);
  const farCrowns = new THREE.InstancedMesh(createCrownGeometry(5, 3), blobMesh.material, capacity * 4);
  farCrowns.name = '远景树冠';
  farCrowns.castShadow = true;
  const trunkMesh = new THREE.InstancedMesh(trunkGeometry(), createBarkMaterial(), capacity);
  const twigs = new THREE.InstancedMesh(twigGeometry(),createTwigMaterial(),capacity*4);
  const bark=trunkMesh.material.clone();
  bark.vertexColors=false;
  bark.color.setHex(0x725948);
  const forks = new THREE.InstancedMesh(forkGeometry(),bark,capacity);
  twigs.name='近景枝叶';
  forks.name='近景树杈';
  const strandMesh = new THREE.InstancedMesh(strandGeometry(), createWillowMaterial(), capacity);
  const pitMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.34, 0.044, 1.34), createSoilMaterial(), capacity);
  const pitCurbMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.62, 0.036, 1.62),
    new THREE.MeshStandardMaterial({ color: 0xb8b5ac, roughness: 0.82 }),
    capacity
  );
  pitCurbMesh.name = '树池石框';
  const shadowGeo = new THREE.PlaneGeometry(1, 1);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMesh = new THREE.InstancedMesh(shadowGeo, createTreeShadowMaterial(), capacity);
  blobMesh.name = '树冠';
  trunkMesh.name = '树干';
  strandMesh.name = '垂柳';
  shadowMesh.name = '树影';
  shadowMesh.renderOrder = 3;
  // 低画质只更换几何精度，保持树位、色彩和可通行空间一致。
  const fullTrunk = trunkMesh.geometry;
  const simpleTrunk = new THREE.CylinderGeometry(0.16, 0.26, 3.6, 6, 1).translate(0, 1.8, 0);
  const simpleColors = new Float32Array(simpleTrunk.getAttribute('position').count * 3);
  for (let i = 0; i < simpleColors.length / 3; i++) simpleColors.set([0.19, 0.105, 0.052], i * 3);
  simpleTrunk.setAttribute('color', new THREE.BufferAttribute(simpleColors, 3));
  for (const m of [blobMesh, farCrowns, trunkMesh, strandMesh, pitMesh, pitCurbMesh, twigs, forks]) {
    m.frustumCulled = false;
    m.receiveShadow = true;
    group.add(m);
  }
  shadowMesh.frustumCulled = false;
  shadowMesh.castShadow = false;
  shadowMesh.receiveShadow = false;
  group.add(shadowMesh);
  blobMesh.castShadow = true;
  trunkMesh.castShadow = true;
  strandMesh.castShadow = true;

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const color = new THREE.Color();

  // 两个实例批次共享位置、颜色和轮廓。相机移动超过 12 米才重排，转动视角无需上传。
  const crownMatrices = new Float32Array(capacity * 4 * 16);
  const crownColors = new Float32Array(capacity * 4 * 3);
  const lastEye = new THREE.Vector3(Infinity, Infinity, Infinity);
  let crownCount = 0;
  let detailRange = 0;
  let twigRange = 0;
  function splitCrowns(force = false): void {
    const eye = camera.position;
    if (!force && lastEye.distanceToSquared(eye) < 144) return;
    lastEye.copy(eye);
    blobMesh.count = farCrowns.count = twigs.count = forks.count = 0;
    for (let i = 0; i < crownCount; i++) {
      const m = i*16;
      const dx = crownMatrices[m+12]-eye.x, dy = crownMatrices[m+13]-eye.y, dz = crownMatrices[m+14]-eye.z;
      const dist = dx*dx + dy*dy + dz*dz;
      const batch = dist < detailRange*detailRange ? blobMesh : farCrowns;
      matrix.fromArray(crownMatrices, m);
      batch.setMatrixAt(batch.count, matrix);
      batch.setColorAt(batch.count++, color.fromArray(crownColors, i*3));
      if(dist<twigRange*twigRange){
        twigs.setMatrixAt(twigs.count,matrix);
        twigs.setColorAt(twigs.count++,color.multiplyScalar(1.12));
      }
    }
    if(twigRange>0) spots.forEach((s,i)=>{
      if((s.x-eye.x)**2+(s.z-eye.z)**2+(s.y+3-eye.y)**2 > (twigRange+18)**2) return;
      trunkMesh.getMatrixAt(i,matrix);
      forks.setMatrixAt(forks.count++,matrix);
    });
    for (const batch of [blobMesh, farCrowns, twigs, forks]) {
      batch.visible = batch.count > 0;
      batch.instanceMatrix.needsUpdate = true;
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    }
  }

  /** 按画质选择枝叶团簇数量及几何细节。 */
  const setQuality = (level: QualityLevel): void => {
    blobMesh.geometry = level === 'low' ? simpleCrown : level === 'mid' ? midCrown : fullCrown;
    trunkMesh.geometry = level === 'high' ? fullTrunk : simpleTrunk;
    const maxBlobs = level === 'low' ? 2 : level === 'mid' ? 3 : 4;
    const kept = spots;
    detailRange = level === 'high' ? 185 : level === 'mid' ? 125 : 75;
    twigRange = level === 'high' ? 78 : level === 'mid' ? 44 : 0;
    trunkMesh.count = kept.length;
    shadowMesh.count = kept.length;
    pitMesh.count = kept.filter((s) => s.pit).length;
    pitCurbMesh.count = pitMesh.count;
    strandMesh.count = kept.filter((s) => s.kind === 'willow').length;
    let bi = 0;
    let pi = 0;
    let si = 0;
    kept.forEach((s, idx) => {
      const tint = makeRng(1954 + idx * 359);
      pos.set(s.x, s.y, s.z);
      quat.setFromAxisAngle(up, s.rot);
      const ts = TRUNK_SCALE[s.kind];
      scl.set(ts[0] * s.scale, ts[1] * s.scale, ts[2] * s.scale);
      matrix.compose(pos, quat, scl);
      trunkMesh.setMatrixAt(idx, matrix);
      color.setHSL(0.08, 0.05, 0.9 + tint() * 0.1);
      trunkMesh.setColorAt(idx, color);

      const shadowDiameter = (reach.get(s.kind) ?? 3.2) * s.scale * 1.65;
      pos.set(s.x, s.y + 0.028, s.z);
      scl.set(shadowDiameter, 1, shadowDiameter);
      matrix.compose(pos, quat, scl);
      shadowMesh.setMatrixAt(idx, matrix);

      if (s.pit) {
        pos.set(s.x, s.y + 0.011, s.z);
        scl.set(1, 1, 1);
        matrix.compose(pos, quat.setFromAxisAngle(up, s.pitRotation ?? 0), scl);
        pitMesh.setMatrixAt(pi, matrix);
        pos.set(s.x, s.y + 0.008, s.z);
        matrix.compose(pos, quat, scl);
        pitCurbMesh.setMatrixAt(pi++, matrix);
        quat.setFromAxisAngle(up, s.rot);
      }
      if (s.kind === 'willow') {
        pos.set(s.x, s.y, s.z);
        scl.setScalar(s.scale);
        matrix.compose(pos, quat, scl);
        strandMesh.setMatrixAt(si++, matrix);
      }
      const palette = PALETTE[s.kind];
      for (let k = 0; k < Math.min(BLOBS[s.kind].length, maxBlobs); k++) {
        const [ox, oy, oz, r, flat] = BLOBS[s.kind][k];
        const cx = s.x + (ox * Math.cos(s.rot) + oz * Math.sin(s.rot)) * s.scale;
        const cz = s.z + (-ox * Math.sin(s.rot) + oz * Math.cos(s.rot)) * s.scale;
        pos.set(cx, s.y + oy * s.scale, cz);
        quat.setFromAxisAngle(up,s.rot+k*1.873);
        scl.set(r * s.scale, r * flat * s.scale, r * s.scale*(.83+.16*tint()));
        matrix.compose(pos, quat, scl);
        matrix.toArray(crownMatrices, bi*16);
        color.setHex(palette[k % palette.length]);
        color.offsetHSL((tint() - 0.5) * 0.02, 0, (tint() - 0.5) * 0.06);
        color.toArray(crownColors, bi*3);
        bi++;
      }
    });
    crownCount = bi;
    splitCrowns(true);
    trunkMesh.instanceMatrix.needsUpdate = true;
    shadowMesh.instanceMatrix.needsUpdate = true;
    pitMesh.instanceMatrix.needsUpdate = true;
    pitCurbMesh.instanceMatrix.needsUpdate = true;
    strandMesh.instanceMatrix.needsUpdate = true;
    if (trunkMesh.instanceColor) trunkMesh.instanceColor.needsUpdate = true;
  };

  // ---------- 雨：跟随相机的线段幕 ----------
  const rainCount = 720;
  const rainSpan = 150;
  const rainHeight = 85;
  const rainPos = new Float32Array(rainCount * 6);
  const resetDrop = (i: number, top: boolean): void => {
    const n = i * 6;
    rainPos[n] = (rand() - 0.5) * rainSpan;
    rainPos[n + 1] = top ? rainHeight * (0.3 + rand() * 0.7) : rand() * rainHeight;
    rainPos[n + 2] = (rand() - 0.5) * rainSpan;
    const length = 1.15 + rand() * 1.85;
    rainPos[n+3] = rainPos[n] + length*.095;
    rainPos[n+4] = rainPos[n+1] - length;
    rainPos[n+5] = rainPos[n+2] + length*.03;
  };
  for (let i = 0; i < rainCount; i++) resetDrop(i, false);
  const rainGeo = new THREE.BufferGeometry();
  const rainAttr = new THREE.BufferAttribute(rainPos, 3);
  rainGeo.setAttribute('position', rainAttr);
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xc4dcEE, transparent: true, opacity: 0.38, depthWrite: false }));
  rain.name='江南细雨';
  rainAttr.setUsage(THREE.DynamicDrawUsage);
  rain.visible = false;
  rain.frustumCulled = false;
  group.add(rain);
  const setRainEnabled = (enabled: boolean): void => {
    rain.visible = enabled;
  };

  const update = (elapsed: number, dt: number): void => {
    splitCrowns();
    sky.position.copy(camera.position);
    stars.position.copy(camera.position);
    skyMaterial.uniforms.uCloudTime.value = elapsed;
    if (rain.visible) {
      rain.position.set(camera.position.x, Math.max(0, camera.position.y - 20), camera.position.z);
      const floor = camera.position.y < 30 ? -2 : -20;
      const fall = 32 * dt;
      for (let i = 0; i < rainCount; i++) {
        const n = i * 6;
        rainPos[n + 1] -= fall;
        rainPos[n + 4] -= fall;
        if (rainPos[n + 4] < floor) resetDrop(i,true);
      }
      rainAttr.needsUpdate = true;
    }
  };

  const vegetationSpots = spots.map((s) => ({
    x: Number(s.x.toFixed(2)),
    z: Number(s.z.toFixed(2)),
    y: Number(s.y.toFixed(3)),
    scale: Number(s.scale.toFixed(3)),
    kind: s.kind,
    pit: s.pit,
  }));

  return { group, colliders, skyMaterial, starMaterial, nightEmissive: [], vegetationSpots, update, setRainEnabled, setQuality };
}

function starGeometry(rand: () => number): THREE.BufferGeometry {
  const count = 1100;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    const y = 0.06 + rand() * 0.94;
    const r = Math.sqrt(1 - y * y);
    arr[i * 3] = Math.cos(a) * r * 1740;
    arr[i * 3 + 1] = y * 1740;
    arr[i * 3 + 2] = Math.sin(a) * r * 1740;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// ---------------------------------------------------------------------------
// 时光系统
// ---------------------------------------------------------------------------

interface TimePreset {
  sunPos: [number, number, number];
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fillColor: number;
  fillIntensity: number;
  fogColor: number;
  fogDensity: number;
  zenith: number;
  horizon: number;
  ground: number;
  sunGlow: number;
  glowStrength: number;
  waterDeep: number;
  waterShallow: number;
  waterSkyLow: number;
  waterSkyHigh: number;
  waterSun: number;
  waterSpec: number;
  waterWave: number;
  exposure: number;
  /** 夜景自发光相对强度 */
  night: number;
  pool: number;
  cloud: number;
  stars: number;
  environment: number;
}

const PRESETS: Record<TimeOfDay, TimePreset> = {
  day: {
    sunPos: [240, 320, 210], sunColor: 0xfff6e5, sunIntensity: 3.05, hemiSky: 0xe6f3ff, hemiGround: 0xc3bba6, hemiIntensity: 1.24,
    fillColor: 0xdbe9ff, fillIntensity: 0.54, fogColor: 0xd9e6ef, fogDensity: 0.00048,
    zenith: 0x3f86d4, horizon: 0xd6e6f2, ground: 0xb4b1a9, sunGlow: 0xfff3d6, glowStrength: 1.0,
    waterDeep: 0x244d47, waterShallow: 0x56877a, waterSkyLow: 0xc2dae1, waterSkyHigh: 0x659ac1, waterSun: 0xfff1c9, waterSpec: 1.00, waterWave: 0.19,
    exposure: 1.04, night: 0, pool: 0, cloud: 0xffffff, stars: 0, environment: 0.34,
  },
  sunset: {
    sunPos: [-340, 115, 220], sunColor: 0xff9a4d, sunIntensity: 3.2, hemiSky: 0xffc9a0, hemiGround: 0x5d4843, hemiIntensity: 0.4,
    fillColor: 0x958cc4, fillIntensity: 0.18, fogColor: 0xf0bd98, fogDensity: 0.00058,
    zenith: 0x4b5a94, horizon: 0xf6b98a, ground: 0x8d7a74, sunGlow: 0xffc27a, glowStrength: 1.6,
    waterDeep: 0x1e4c68, waterShallow: 0x487a96, waterSkyLow: 0xf3ad7f, waterSkyHigh: 0x6c6fa6, waterSun: 0xffb86c, waterSpec: 1.3, waterWave: 0.26,
    exposure: 1.05, night: 0.35, pool: 0.4, cloud: 0xffd9c2, stars: 0, environment: 0.3,
  },
  rain: {
    sunPos: [160, 260, 120], sunColor: 0xc4d3e0, sunIntensity: 0.9, hemiSky: 0xc3d4e2, hemiGround: 0x5c686e, hemiIntensity: 0.9,
    fillColor: 0x8aa0b3, fillIntensity: 0.3, fogColor: 0xa9b7c0, fogDensity: 0.00095,
    zenith: 0x6d7f8c, horizon: 0xb4c2ca, ground: 0x8f9598, sunGlow: 0xdfe7ec, glowStrength: 0.15,
    waterDeep: 0x224e5d, waterShallow: 0x4b7d89, waterSkyLow: 0xa9c4cf, waterSkyHigh: 0x7d94a3, waterSun: 0xd2e3ea, waterSpec: 0.5, waterWave: 0.42,
    exposure: 0.95, night: 0.5, pool: 0.65, cloud: 0x9aa4ac, stars: 0, environment: 0.6,
  },
  night: {
    sunPos: [180, 260, -180], sunColor: 0x9bb8ff, sunIntensity: 0.9, hemiSky: 0x526998, hemiGround: 0x342f36, hemiIntensity: 0.48,
    fillColor: 0x475371, fillIntensity: 0.26, fogColor: 0x141c2c, fogDensity: 0.0007,
    zenith: 0x0a1122, horizon: 0x22324f, ground: 0x111722, sunGlow: 0xcfe0ff, glowStrength: 0.5,
    waterDeep: 0x0c243a, waterShallow: 0x164164, waterSkyLow: 0x243b5e, waterSkyHigh: 0x101c33, waterSun: 0xa8c6ff, waterSpec: 0.7, waterWave: 0.3,
    exposure: 1.1, night: 1, pool: 1, cloud: 0x3a4457, stars: 0.9, environment: 0.25,
  },
};

/**
 * 户外环境贴图：用当前天空着色器 + 太阳高光球烘焙一张 PMREM，
 * 供玻璃、金属、车漆反射。色调随时段同步（applyTimeOfDay 之后调用 update 重烘）。
 * 不用 RoomEnvironment：那是室内摄影棚环境，平均辐亮度太高，会把太阳直射的阴影冲淡。
 */
export class SkyEnvironmentBaker {
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly scene = new THREE.Scene();
  private readonly skyUniforms: Record<string, THREE.IUniform>;
  private readonly sun: THREE.Mesh;
  private readonly sunMaterial: THREE.MeshBasicMaterial;
  private target: THREE.WebGLRenderTarget | null = null;

  constructor(renderer: THREE.WebGLRenderer, skyMaterial: THREE.ShaderMaterial) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.skyUniforms = skyMaterial.uniforms;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 12), skyMaterial);
    dome.frustumCulled = false;
    this.scene.add(dome);
    // 地面圆盘：低反照率的草绿灰，代替天空球下半球
    const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 24), new THREE.MeshBasicMaterial({ color: 0x66705a }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.5;
    this.scene.add(ground);
    this.sunMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.sun = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), this.sunMaterial);
    this.scene.add(this.sun);
  }

  /** 重烘环境贴图并返回纹理（旧贴图释放） */
  update(): THREE.Texture {
    const uniforms = this.skyUniforms;
    const dir = uniforms.uSunDir.value as THREE.Vector3;
    const glow = uniforms.uSunGlow.value as number;
    this.sun.position.copy(dir).multiplyScalar(44);
    this.sunMaterial.color.copy(uniforms.uSunColor.value as THREE.Color).multiplyScalar(6 + glow * 6);
    this.sun.visible = glow > 0.2;
    this.target?.dispose();
    this.target = this.pmrem.fromScene(this.scene, 0.02, 0.1, 120);
    return this.target.texture;
  }

  dispose(): void {
    this.target?.dispose();
    this.pmrem.dispose();
  }
}

export function nightLevel(mode: TimeOfDay): number {
  return PRESETS[mode].night;
}

export function applyTimeOfDay(mode: TimeOfDay, rig: LightingRig): void {
  const p = PRESETS[mode];
  rig.sunLight.position.set(...p.sunPos);
  rig.sunLight.color.setHex(p.sunColor);
  rig.sunLight.intensity = p.sunIntensity;
  rig.hemiLight.color.setHex(p.hemiSky);
  rig.hemiLight.groundColor.setHex(p.hemiGround);
  rig.hemiLight.intensity = p.hemiIntensity;
  rig.fillLight.color.setHex(p.fillColor);
  rig.fillLight.intensity = p.fillIntensity;
  const fog = rig.scene.fog as THREE.FogExp2;
  fog.color.setHex(p.fogColor);
  fog.density = p.fogDensity;
  rig.scene.environmentIntensity = p.environment;
  const sky = rig.skyMaterial.uniforms;
  sky.uZenith.value.setHex(p.zenith);
  sky.uHorizon.value.setHex(p.horizon);
  sky.uGround.value.setHex(p.ground);
  sky.uSunColor.value.setHex(p.sunGlow);
  sky.uSunGlow.value = p.glowStrength;
  const water = rig.waterMaterial.uniforms;
  water.uDeepColor.value.setHex(p.waterDeep);
  water.uShallowColor.value.setHex(p.waterShallow);
  water.uSkyLow.value.setHex(p.waterSkyLow);
  water.uSkyHigh.value.setHex(p.waterSkyHigh);
  water.uSunColor.value.setHex(p.waterSun);
  water.uSpecStrength.value = p.waterSpec;
  water.uWaveStrength.value = p.waterWave;
  rig.renderer.toneMappingExposure = p.exposure;
  for (const item of rig.nightEmissive) item.mat.emissiveIntensity = item.nightIntensity * p.night;
  if (rig.poolMaterial) rig.poolMaterial.opacity = 0.9 * p.pool;
  sky.uCloudColor.value.setHex(p.cloud);
  rig.starMaterial.opacity = p.stars;
  rig.sunDirection.set(...p.sunPos).normalize();
  sky.uSunDir.value.copy(rig.sunDirection);
  water.uSunDir.value.copy(rig.sunDirection);
  rig.setRainEnabled?.(mode === 'rain');
}
