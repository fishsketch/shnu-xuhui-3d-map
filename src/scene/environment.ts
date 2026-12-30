import cityFootprints from '../data/cityFootprints.json';
import * as THREE from 'three';
import { OSM_CAMPUS } from '../data/campusData';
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
  cloudMaterial: THREE.MeshStandardMaterial;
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
  cloudMaterial: THREE.MeshStandardMaterial;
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
  camphor: [0x3c7e2c, 0x4e9636, 0x2f6c24, 0x5ea540],
  plane: [0x5b8f38, 0x70a544, 0x4b7d2e, 0x7eb04c],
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
      0.085 * Math.sin(x * 4.3 + y * 3.1) * Math.cos(z * 4.7 - y * 2.3) +
      0.055 * Math.cos(x * 7.1 - z * 6.3 + y * 5.2);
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
  for (let i = 0; i < 24; i++) {
    const a = i * 2.4;
    const len = 1.2 + rand() * 2.35;
    const r = 1.15 + rand() * 0.90;
    const g = new THREE.CylinderGeometry(0.11, 0.018, len, 3);
    g.rotateZ(0.06 + rand() * 0.12);
    g.rotateY(-a);
    g.translate(Math.cos(a) * r, 4.64 - len / 2, Math.sin(a) * r);
    parts.push(g);
  }
  return mergeAll(parts)!;
}

export function createCampusEnvironment(camera: THREE.Camera, ctx: VegetationContext): EnvironmentResult {
  const net = getRoadNetwork();
  const water = getWaterShapes();
  const rand = makeRng(1954);
  const group = new THREE.Group();

  // ---------- 天空 / 星空 / 云 ----------
  const skyMaterial = createSkyMaterial();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), skyMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.raycast = () => {};
  group.add(sky);

  const starMaterial = new THREE.PointsMaterial({ color: 0xdfe8ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const stars = new THREE.Points(starGeometry(rand), starMaterial);
  stars.frustumCulled = false;
  stars.renderOrder = -9;
  stars.raycast = () => {};
  group.add(stars);

  const cloudMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 0.92 });
  const clouds: Array<{ mesh: THREE.Group; speed: number }> = [];
  const cloudGeo = new THREE.IcosahedronGeometry(1, 2);
  for (let i = 0; i < 10; i++) {
    const cg = new THREE.Group();
    const n = 4 + Math.floor(rand() * 3);
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(cloudGeo, cloudMaterial);
      const r = 38 + rand() * 40;
      m.position.set((k - n / 2) * 52 + (rand() - 0.5) * 30, (rand() - 0.5) * 16, (rand() - 0.5) * 70);
      m.scale.set(r, r * 0.36, r * 0.72);
      m.rotation.y = rand() * Math.PI;
      cg.add(m);
    }
    const a = (i / 10) * Math.PI * 2 + rand() * 0.5;
    const dist = 760 + rand() * 480;
    cg.position.set(Math.cos(a) * dist, 430 + rand() * 150, Math.sin(a) * dist);
    cg.rotation.y = rand() * Math.PI;
    group.add(cg);
    clouds.push({ mesh: cg, speed: 3 + rand() * 4 });
  }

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
  const openGround = (x: number, z: number): boolean =>
    ctx.pitches.every((p) => signedDistToPolygon(x, z, p) > 3) && CAMPUS_PLAZAS.every((p) => signedDistToPolygon(x, z, p.polygon) > 1.5);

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

  /** 行道树：种在人行道外沿，自动避让路口、路灯、建筑与设施 */
  const street = (road: PreparedRoad, spacing: number, kind: TreeKind, limit: number): void => {
    if (road.walk < 1.4) return;
    const cum = cumulative(road);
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
      // 两幅路只在背离中央分隔带的一侧种树，避免树冠盖住整条道路
      const sides = ONE_WAY_ROADS[road.def.id] ? ([ONE_WAY_ROADS[road.def.id]] as const) : ([-1, 1] as const);
      for (const side of sides) {
        if (rand() < 0.1) continue;
        const lat = side * (road.half + CURB_WIDTH + road.walk - 0.7);
        const x = a[0] + tx * t - (tz / len) * lat;
        const z = a[1] + tz * t + (tx / len) * lat;
        if (limit > 0 && (Math.abs(x) > limit || Math.abs(z) > limit * 0.62)) continue;
        if (net.onAsphalt(x, z, 1.3, road.def.id)) continue;
        if (buildingDistance(x, z) < 2.4) continue;
        if (waterDistance(x, z) < 6.5) continue;
        if (nearFootprint(x, z, 1.4) || nearEntrance(x, z, 3.2)) continue;
        if (!openGround(x, z)) continue;
        spots.push({ x, z, y: Y.walk, scale: 0.78 + rand() * 0.22, rot: rand() * Math.PI * 2, kind, pit: true });
      }
    }
  };
  for (const road of net.roads) {
    if (road.def.kind === 'walk') continue;
    if (road.def.zone === 'city') street(road, 11, 'plane', 640);
    else street(road, 10, rand() < 0.5 ? 'camphor' : 'plane', 0);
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
    for (const [x, z] of ctx.islandTrees) spots.push({ x, z, y: 0.42, scale: 0.7 + rand() * 0.25, rot: rand() * Math.PI * 2, kind: rand() < 0.75 ? 'willow' : 'pine', pit: false });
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

  // 所有档位共享树位和树干碰撞。取实际各团簇的水平外包半径，树冠过近就收小或略过。
  const reach = new Map(Object.entries(BLOBS).map(([kind,blobs])=>
    [kind, Math.max(...blobs.map(([x,,z,r])=>Math.hypot(x,z)+r))]));
  spots = spots.filter(s=>{
    if (s.x>54 && s.x<118 && Math.abs(s.z+39+(s.x-70)*.12)<14) return false;
    if (Math.hypot(s.x-299.97,s.z+14.56)<7.5 || nearEntrance(s.x,s.z,3.4)) return false;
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
  const trunkMesh = new THREE.InstancedMesh(trunkGeometry(), createBarkMaterial(), capacity);
  const strandMesh = new THREE.InstancedMesh(strandGeometry(), new THREE.MeshStandardMaterial({ color: 0x76b244, roughness: 0.84 }), capacity);
  const pitMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.08, 1.5), createSoilMaterial(), capacity);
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
  for (const m of [blobMesh, trunkMesh, strandMesh, pitMesh]) {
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

  /** 按画质选择枝叶团簇数量及几何细节。 */
  const setQuality = (level: QualityLevel): void => {
    blobMesh.geometry = level === 'low' ? simpleCrown : level === 'mid' ? midCrown : fullCrown;
    trunkMesh.geometry = level === 'high' ? fullTrunk : simpleTrunk;
    const maxBlobs = level === 'low' ? 2 : level === 'mid' ? 3 : 4;
    const kept = spots;
    const totalBlobs = kept.reduce((n, s) => n + Math.min(BLOBS[s.kind].length, maxBlobs), 0);
    blobMesh.count = totalBlobs;
    trunkMesh.count = kept.length;
    shadowMesh.count = kept.length;
    pitMesh.count = kept.filter((s) => s.pit).length;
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
        pos.set(s.x, s.y + 0.03, s.z);
        scl.set(1, 1, 1);
        matrix.compose(pos, quat, scl);
        pitMesh.setMatrixAt(pi++, matrix);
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
        scl.set(r * s.scale, r * flat * s.scale, r * s.scale);
        matrix.compose(pos, quat, scl);
        blobMesh.setMatrixAt(bi, matrix);
        color.setHex(palette[k % palette.length]);
        color.offsetHSL((tint() - 0.5) * 0.02, 0, (tint() - 0.5) * 0.06);
        blobMesh.setColorAt(bi, color);
        bi++;
      }
    });
    blobMesh.instanceMatrix.needsUpdate = true;
    trunkMesh.instanceMatrix.needsUpdate = true;
    shadowMesh.instanceMatrix.needsUpdate = true;
    pitMesh.instanceMatrix.needsUpdate = true;
    strandMesh.instanceMatrix.needsUpdate = true;
    if (blobMesh.instanceColor) blobMesh.instanceColor.needsUpdate = true;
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

  const update = (_elapsed: number, dt: number): void => {
    sky.position.copy(camera.position);
    stars.position.copy(camera.position);
    for (const c of clouds) {
      c.mesh.position.x += c.speed * dt;
      if (c.mesh.position.x > 1500) c.mesh.position.x = -1500;
    }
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

  return { group, colliders, skyMaterial, cloudMaterial, starMaterial, nightEmissive: [], vegetationSpots, update, setRainEnabled, setQuality };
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
    sunPos: [240, 320, 210], sunColor: 0xfff6e5, sunIntensity: 3.5, hemiSky: 0xdff0ff, hemiGround: 0x768868, hemiIntensity: 0.62,
    fillColor: 0xbbe0ff, fillIntensity: 0.28, fogColor: 0xd9e6ef, fogDensity: 0.00034,
    zenith: 0x3f86d4, horizon: 0xd6e6f2, ground: 0xb4b1a9, sunGlow: 0xfff3d6, glowStrength: 1.0,
    waterDeep: 0x166d94, waterShallow: 0x3eb4d4, waterSkyLow: 0xc2eaf8, waterSkyHigh: 0x4ca2e6, waterSun: 0xfff1c9, waterSpec: 1.15, waterWave: 0.24,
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
    sunPos: [180, 260, -180], sunColor: 0x9bb8ff, sunIntensity: 0.9, hemiSky: 0x3b4f7c, hemiGround: 0x1a1e29, hemiIntensity: 0.3,
    fillColor: 0x34476b, fillIntensity: 0.12, fogColor: 0x141c2c, fogDensity: 0.0007,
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
  rig.cloudMaterial.color.setHex(p.cloud);
  rig.starMaterial.opacity = p.stars;
  rig.sunDirection.set(...p.sunPos).normalize();
  sky.uSunDir.value.copy(rig.sunDirection);
  water.uSunDir.value.copy(rig.sunDirection);
  rig.setRainEnabled?.(mode === 'rain');
}
