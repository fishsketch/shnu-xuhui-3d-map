import * as THREE from 'three';
import { OSM_CAMPUS } from '../data/campusData';
import { BIKE_SHEDS, BULLETIN_BOARDS, GATE_OPENINGS, ONE_WAY_ROADS, ROAD_SIGNS, type PropPoint } from '../data/campusRoads';
import { CURB_WIDTH, getRoadNetwork, type PreparedRoad } from '../data/roadNetwork';
import type { Collider, ColliderObb } from '../types/campus';
import { makeRng, offsetPolygon, pointInPolygon, signedDistToPolygon } from '../utils/geo';
import { Collector, Y } from './ground';
import { mergeAll, placedBox, placedCylinder } from './meshUtils';
import {
  createBoundaryBrickMaterial,
  createLampHeadMaterial,
  createLightPoolTexture,
  createMetalMaterial,
  createSignboardMaterial,
  type NightEmissive,
} from './materials';
import { getWaterShapes, waterDistance } from './waterShapes';

/** 需要植被避让的地面设施占位（带朝向的矩形） */
export interface Footprint {
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  rotY: number;
}

export interface PropsResult {
  group: THREE.Group;
  colliders: Collider[];
  footprints: Footprint[];
  nightEmissive: NightEmissive[];
  /** 路灯地面光斑，夜晚提高不透明度 */
  poolMaterial: THREE.MeshBasicMaterial;
  setLegacyGateVisible: (id: string, visible: boolean) => void;
  update: (dt: number) => void;
}

interface CarState {
  road: PreparedRoad;
  s: number;
  dir: 1 | -1;
  speed: number;
}

const CAR_COUNT = 36;
const CAR_LANE = 1.85;

const cumCache = new WeakMap<PreparedRoad, number[]>();
function cumulative(road: PreparedRoad): number[] {
  let cum = cumCache.get(road);
  if (cum) return cum;
  cum = [0];
  for (let i = 1; i < road.center.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(road.center[i][0] - road.center[i - 1][0], road.center[i][1] - road.center[i - 1][1]));
  }
  cumCache.set(road, cum);
  return cum;
}

/** 沿道路弧长取样，返回位置与行进方向（已按 dir 翻转） */
function sampleRoad(road: PreparedRoad, s: number, dir: 1 | -1): { x: number; z: number; tx: number; tz: number; segment: number } {
  const cum = cumulative(road);
  let i = 0;
  while (i < cum.length - 2 && cum[i + 1] <= s) i++;
  const seg = cum[i + 1] - cum[i] || 1;
  const t = (s - cum[i]) / seg;
  const a = road.center[i];
  const b = road.center[i + 1];
  const tx = ((b[0] - a[0]) / seg) * dir;
  const tz = ((b[1] - a[1]) / seg) * dir;
  return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, tx, tz, segment: i };
}

/** 最近的路段朝向：物体长轴平行道路时使用 */
function roadRotation(net: ReturnType<typeof getRoadNetwork>, p: PropPoint): number | null {
  const hit = net.index.nearest(p.x, p.z);
  if (!hit) return p.rotY ?? null;
  if (p.rotY !== undefined) return p.rotY;
  const center = net.roads[hit.road].center;
  const a = center[hit.seg];
  const b = center[hit.seg + 1];
  return -Math.atan2(b[1] - a[1], b[0] - a[0]);
}

/** 把物体局部坐标 (lx 沿长轴, lz 沿短轴) 变换到世界 */
function local(cx: number, cz: number, rot: number, lx: number, lz: number): [number, number] {
  return [cx + Math.cos(rot) * lx + Math.sin(rot) * lz, cz - Math.sin(rot) * lx + Math.cos(rot) * lz];
}

function obb(cx: number, cz: number, hx: number, hz: number, rotY: number, maxY: number, label: string): ColliderObb {
  return { cx, cz, hx, hz, rotY, maxY, label };
}

export function createProps(): PropsResult {
  const net = getRoadNetwork();
  const group = new THREE.Group();
  const colliders: Collider[] = [];
  const footprints: Footprint[] = [];
  const nightEmissive: NightEmissive[] = [];
  const solid = new Collector();
  const lit = new Collector();

  const steelMat = createMetalMaterial(0x3a3f45, 0.42, 0.75);
  const lightSteelMat = createMetalMaterial(0xb9c0c6, 0.35, 0.7);
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.82 });
  const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x7d786e, roughness: 0.75 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.6 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x2f3f4d,
    roughness: 0.15,
    metalness: 0.5,
    emissive: new THREE.Color(0xffd9a0),
    emissiveIntensity: 0,
  });
  nightEmissive.push({ mat: glassMat, nightIntensity: 0.5 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x8f6239, roughness: 0.8 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0xdde3e6, roughness: 0.55, side: THREE.DoubleSide });
  const bikeMat = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.5, metalness: 0.6 });
  const brickMat = createBoundaryBrickMaterial();
  const lampMat = createLampHeadMaterial();
  nightEmissive.push({ mat: lampMat, nightIntensity: 1.8 });

  const pointFree = (x: number, z: number): boolean => {
    if (net.onAsphalt(x, z, 0.5)) return false;
    if (waterDistance(x, z) < 2.2) return false;
    for (const b of OSM_CAMPUS.buildings) {
      if (signedDistToPolygon(x,z,b.polygon)<.85) return false;
    }
    return true;
  };

  // ---------- 路灯 ----------
  const poolMaterial = new THREE.MeshBasicMaterial({
    map: createLightPoolTexture(),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const pools: THREE.BufferGeometry[] = [];
  for (const road of net.roads) {
    if (road.def.kind === 'walk') continue;
    const city = road.def.zone === 'city';
    const spacing = city ? 34 : 26;
    let k = 0;
    for (let s = spacing * 0.6; s < road.length - spacing * 0.4; s += spacing, k++) {
      const hit = sampleRoad(road, s, 1);
      if (city && (Math.abs(hit.x) > 640 || Math.abs(hit.z) > 400)) continue;
      if (road.bridge[hit.segment]) continue;
      const side = k % 2 === 0 ? 1 : -1;
      // 右向量 (−tz, tx)；灯柱立在人行道外沿，灯臂伸回路面
      const lat = side * (road.half + (road.walk > 0 ? CURB_WIDTH + road.walk + 0.3 : 1.0));
      const x = hit.x - hit.tz * lat;
      const z = hit.z + hit.tx * lat;
      if (!pointFree(x, z)) continue;
      const towardX = hit.tz * side;
      const towardZ = -hit.tx * side;
      const armRot = -Math.atan2(towardZ, towardX);
      const h = city ? 8 : 5.5;
      const armLen = city ? 2.4 : 1.5;
      solid.add(steelMat, placedCylinder(0.07, 0.11, h, x, Y.walk, z, 8));
      solid.add(steelMat, placedBox(armLen, 0.08, 0.1, x + towardX * armLen * 0.5, Y.walk + h - 0.05, z + towardZ * armLen * 0.5, armRot));
      const headX = x + towardX * (armLen + 0.1);
      const headZ = z + towardZ * (armLen + 0.1);
      lit.add(lampMat, placedBox(0.6, 0.12, 0.3, headX, Y.walk + h - 0.16, headZ, armRot));
      const pool = new THREE.CircleGeometry(city ? 6.5 : 4.6, 18);
      pool.rotateX(-Math.PI / 2);
      pool.translate(headX, Y.road + 0.03, headZ);
      pools.push(pool);
      colliders.push(obb(x,z,.105,.105,0,h,'路灯'));
      footprints.push({ cx: x, cz: z, hx: 0.6, hz: 0.6, rotY: 0 });
    }
  }
  if (pools.length) {
    const merged = mergeAll(pools);
    if (merged) {
      const mesh = new THREE.Mesh(merged, poolMaterial);
      mesh.renderOrder = 5;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }

  // ---------- 校门 ----------
  const gateGroups = new Map<string, THREE.Group>();
  for (const gate of GATE_OPENINGS) {
    if (gate.structure === 'none') continue;
    const isMainGate = gate.id === 'gate-west' || gate.id === 'gate-east';
    const gSolid = isMainGate ? new Collector() : solid;
    const gLit = isMainGate ? new Collector() : lit;
    const gTarget = isMainGate ? new THREE.Group() : group;
    if (isMainGate) {
      gTarget.name = `legacy-${gate.id}`;
      group.add(gTarget);
      gateGroups.set(gate.id, gTarget);
    }
    const al = Math.hypot(gate.dirX, gate.dirZ) || 1;
    const ux = gate.dirX / al;
    const uz = gate.dirZ / al;
    const rot = -Math.atan2(uz, ux);
    const west = !gate.id.startsWith('gate-east');
    const zone = west ? OSM_CAMPUS.campusPolygons.west : OSM_CAMPUS.campusPolygons.east;
    // 围墙法线：指向校园外
    const testX = gate.x + -uz * 4;
    const testZ = gate.z + ux * 4;
    const outward = pointInPolygon(testX, testZ, zone) ? -1 : 1;
    const ox = -uz * outward;
    const oz = ux * outward;
    const faceRot = Math.atan2(ox, oz);
    if (gate.id === 'gate-west') {
      // 桂林路 100 号。中间车道、两侧小门和透空花格共用同一条石梁。
      const beam = (material: THREE.Material, w: number, h: number, d: number, x: number, y: number, z=0): void => {
        const [cx,cz] = local(gate.x, gate.z, faceRot, x, z);
        gSolid.add(material, placedBox(w,h,d,cx,y,cz,faceRot));
      };
      const barrier = (x: number, w: number, d: number, h: number, minY=0): void => {
        const [cx,cz] = local(gate.x, gate.z, faceRot, x, 0);
        colliders.push({...obb(cx,cz,w/2,d/2,faceRot,h,'正门构架'),minY});
      };
      beam(stoneMat,34.8,1.55,2.15,0,8.05);
      beam(darkStoneMat,35,.16,2.32,0,8.89);
      beam(stoneMat,16.2,.32,1.68,0,5.72);
      for (let k=-7;k<=7;k++) beam(darkStoneMat,.16,1.42,1.24,k,6.57);
      const sign = createSignboardMaterial('上 海 师 范 大 学','#d8d2c4','#92241e',1024,128);
      for(const side of [-1,1]) {
        // 前后均能从人行道读到校名，靠路一侧的格栅保持透空。
        addPlate(gTarget,sign,gate.x+side*ox*1.09,8.05,gate.z+side*oz*1.09,11.2,1.22,faceRot+(side<0?Math.PI:0));
        for (const x of [7.7,11.55,16.85]) {
          beam(stoneMat,.82,7.28,1.72,x*side,3.64);
          beam(darkStoneMat,.93,.53,1.84,x*side,.28);
          barrier(x*side,.94,1.84,7.3);
        }
        beam(stoneMat,4.8,.64,1.4,side*14.2,.38);
        for(let k=0;k<7;k++) beam(whiteMat,.2,6.58,.64,side*(12.26+.65*k),3.99);
        for(let k=1;k<=9;k++) beam(whiteMat,4.6,.18,.72,side*14.2,.64+k*.67);
        barrier(14.2*side,4.7,1.4,7.28);
        const [lx,lz] = local(gate.x,gate.z,faceRot,side*6.7,.1);
        gLit.add(lampMat,placedBox(1.1,.12,.48,lx,5.49,lz,faceRot));
      }
      barrier(0,34.8,2.25,9.05,7.03);
      barrier(0,16.2,1.72,7.32,5.35);
      footprints.push({cx:gate.x,cz:gate.z,hx:18,hz:3,rotY:rot});
      gSolid.flush(gTarget, true);
      gLit.flush(gTarget, false);
      continue;
    }
    const main = gate.structure === 'main';
    const ped = gate.structure === 'pedestrian';
    const pierW = main ? 1.6 : ped ? 0.7 : 1.0;
    const pierH = main ? 5.4 : ped ? 2.9 : 3.6;
    for (const side of [-1, 1] as const) {
      const [px, pz] = local(gate.x, gate.z, rot, side * (gate.width / 2 + pierW * 0.3), 0);
      gSolid.add(brickMat, placedBox(pierW, pierH - 0.3, pierW, px, (pierH - 0.3) / 2, pz, rot, 1.2, 1.2));
      gSolid.add(stoneMat, placedBox(pierW + 0.3, 0.3, pierW + 0.3, px, pierH - 0.15, pz, rot));
      colliders.push(obb(px, pz, pierW / 2 + 0.15, pierW / 2 + 0.15, rot, pierH, '门柱'));
      if (main) {
        gSolid.add(darkStoneMat, placedCylinder(0.08, 0.08, 0.3, px, pierH, pz, 8));
        const lamp = new THREE.SphereGeometry(0.28, 12, 10);
        lamp.translate(px, pierH + 0.55, pz);
        gLit.add(lampMat, lamp);
      }
    }
    if (ped) {
      // 人行门：石横梁 + 门名牌
      gSolid.add(stoneMat, placedBox(gate.width + pierW * 2 + 0.4, 0.42, 0.5, gate.x, pierH - 0.21, gate.z, rot));
      addPlate(gTarget, createSignboardMaterial(gate.name, '#2b2f36', '#f1e6c8', 512, 96), gate.x + ox * 0.27, pierH - 0.21, gate.z + oz * 0.27, 2.6, 0.36, faceRot);
    } else {
      // 校名石：立在门外一侧
      const stoneLen = main ? 6.4 : 3.6;
      const [sx, sz] = local(gate.x, gate.z, rot, gate.width / 2 + pierW + stoneLen / 2 + 0.6, 0);
      gSolid.add(darkStoneMat, placedBox(stoneLen + 0.4, 0.3, 1.0, sx, 0.15, sz, rot));
      gSolid.add(stoneMat, placedBox(stoneLen, 1.35, 0.55, sx, 0.975, sz, rot));
      if (main) {
        addPlate(gTarget, createSignboardMaterial('上海师范大学', '#efe8da', '#9b1b1b', 1024, 200), sx + ox * 0.29, 1.0, sz + oz * 0.29, stoneLen - 0.5, 0.95, faceRot);
      }
      colliders.push(obb(sx, sz, stoneLen / 2 + 0.2, 0.55, rot, 1.65, '校名石'));
      // 门卫室
      const gw = main ? 3.2 : 2.6;
      const gd = main ? 2.8 : 2.4;
      const [gx, gz] = local(gate.x, gate.z, rot, -(gate.width / 2 + 2.6), -2.4);
      gSolid.add(stoneMat, placedBox(gw, 2.7, gd, gx, 1.35, gz, rot, 2, 2));
      gSolid.add(darkStoneMat, placedBox(gw + 0.5, 0.22, gd + 0.5, gx, 2.81, gz, rot));
      gSolid.add(glassMat, placedBox(gw + 0.06, 1.1, gd * 0.5, gx, 1.7, gz, rot));
      colliders.push(obb(gx, gz, gw / 2, gd / 2, rot, 2.9, '门卫室'));
      // 道闸（抬起状态）
      const [bx, bz] = local(gate.x, gate.z, rot, -(gate.width / 2 - (main ? 7 : 4)), -3.2);
      gSolid.add(steelMat, placedBox(0.32, 1.1, 0.32, bx, 0.55, bz, rot));
      gSolid.add(whiteMat, placedBox(0.1, 4.6, 0.1, bx, 3.4, bz, rot));
    }
    if (isMainGate) {
      gSolid.flush(gTarget, true);
      gLit.flush(gTarget, false);
    }
    footprints.push({ cx: gate.x, cz: gate.z, hx: gate.width / 2 + 9, hz: 6, rotY: rot });
  }

  // ---------- 路名牌（牌面平行道路） ----------
  for (const sign of ROAD_SIGNS) {
    const rot = roadRotation(net, sign);
    if (rot === null) continue;
    solid.add(lightSteelMat, placedCylinder(0.04, 0.05, 2.7, sign.x, Y.walk, sign.z, 6));
    const plateMat = createSignboardMaterial(sign.label ?? '', '#1e4f9a', '#ffffff', 512, 128);
    const nx = Math.sin(rot);
    const nz = Math.cos(rot);
    addPlate(group, plateMat, sign.x + nx * 0.03, Y.walk + 2.45, sign.z + nz * 0.03, 1.3, 0.34, rot);
    addPlate(group, plateMat, sign.x - nx * 0.03, Y.walk + 2.45, sign.z - nz * 0.03, 1.3, 0.34, rot + Math.PI);
    footprints.push({ cx: sign.x, cz: sign.z, hx: 0.4, hz: 0.4, rotY: 0 });
  }

  // ---------- 自行车棚 ----------
  const bikeSpots: Array<{ x: number; z: number; rot: number }> = [];
  for (const shed of BIKE_SHEDS) {
    const rot = roadRotation(net, shed);
    if (rot === null) continue;
    const sx = shed.x;
    const sz = shed.z;
    solid.add(canopyMat, placedBox(12, 0.1, 4.2, sx, 2.5, sz, rot));
    solid.add(steelMat, placedBox(12.2, 0.14, 0.14, sx, 2.62, sz, rot));
    for (const lx of [-5.6, 0, 5.6]) {
      for (const lz of [-1.8, 1.8]) {
        const [wx, wz] = local(sx, sz, rot, lx, lz);
        solid.add(steelMat, placedCylinder(0.09, 0.09, 2.45, wx, Y.grass, wz, 8));
      }
    }
    for (let i = 0; i < 10; i++) {
      const [bx, bz] = local(sx, sz, rot, i * 0.78 - 3.5, 0);
      bikeSpots.push({ x: bx, z: bz, rot: rot + Math.PI / 2 });
    }
    colliders.push(obb(sx, sz, 6.1, 2.1, rot, 2.4, '自行车棚'));
    footprints.push({ cx: sx, cz: sz, hx: 6.4, hz: 2.5, rotY: rot });
  }
  const bikes = new THREE.InstancedMesh(bikeGeometry(), bikeMat, Math.max(1, bikeSpots.length));
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    bikeSpots.forEach((b, i) => {
      q.setFromAxisAngle(up, b.rot);
      m.compose(new THREE.Vector3(b.x, Y.grass, b.z), q, one);
      bikes.setMatrixAt(i, m);
    });
    bikes.count = bikeSpots.length;
  }
  bikes.instanceMatrix.needsUpdate = true;
  bikes.castShadow = true;
  group.add(bikes);

  // ---------- 宣传栏 ----------
  const posterTex = makePosterTexture();
  const posterMat = new THREE.MeshStandardMaterial({
    map: posterTex,
    roughness: 0.3,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: posterTex,
    emissiveIntensity: 0,
  });
  nightEmissive.push({ mat: posterMat, nightIntensity: 0.7 });
  for (const board of BULLETIN_BOARDS) {
    const rot = roadRotation(net, board);
    if (rot === null) continue;
    for (const lx of [-1.9, 1.9]) {
      const [px, pz] = local(board.x, board.z, rot, lx, 0);
      solid.add(steelMat, placedBox(0.14, 2.5, 0.14, px, Y.grass + 1.25, pz, rot));
    }
    solid.add(steelMat, placedBox(4.3, 0.1, 0.7, board.x, 2.55, board.z, rot));
    const glass = new THREE.Mesh(placedBox(3.9, 1.35, 0.14, board.x, 1.675, board.z, rot), posterMat);
    glass.castShadow = true;
    glass.matrixAutoUpdate = false;
    group.add(glass);
    footprints.push({ cx: board.x, cz: board.z, hx: 2.5, hz: 0.7, rotY: rot });
    colliders.push(obb(board.x, board.z, 2.2, 0.3, rot, 2.6, '宣传栏'));
  }

  // ---------- 湖滨长椅与垃圾桶 ----------
  {
    const ring = offsetPolygon(getWaterShapes().lake, 2.5);
    ring.push(ring[0]);
    let acc = 0;
    let n = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i];
      const b = ring[i + 1];
      acc += Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (acc < 8.5) continue;
      acc = 0;
      n++;
      const x = (a[0] + b[0]) / 2;
      const z = (a[1] + b[1]) / 2;
      if (net.onAsphalt(x, z, 1.2) || Math.hypot(x - 275.2, z - 31) < 4.5) continue;
      const rot = -Math.atan2(b[1] - a[1], b[0] - a[0]);
      solid.add(woodMat, placedBox(1.8, 0.07, 0.46, x, Y.paving + 0.455, z, rot));
      solid.add(woodMat, placedBox(1.8, 0.4, 0.06, x, Y.paving + 0.92, z, rot));
      for (const lx of [-0.7, 0.7]) {
        const [px, pz] = local(x, z, rot, lx, 0);
        solid.add(steelMat, placedBox(0.08, 0.42, 0.42, px, Y.paving + 0.21, pz, rot));
      }
      colliders.push(obb(x, z, 0.95, 0.35, rot, 1.1, '长椅'));
      footprints.push({ cx: x, cz: z, hx: 1.1, hz: 0.5, rotY: rot });
      if (n % 2 === 0) {
        const [tx, tz] = local(x, z, rot, 1.35, 0);
        solid.add(createMetalMaterial(0x2f5d3a, 0.5, 0.3), placedCylinder(0.26, 0.22, 0.85, tx, Y.paving, tz, 10));
        footprints.push({ cx: tx, cz: tz, hx: 0.4, hz: 0.4, rotY: 0 });
      }
    }
  }

  solid.flush(group, true);
  lit.flush(group, false);

  // ---------- 城市车流：右侧通行，沿车道中心行驶 ----------
  const carBody = new THREE.InstancedMesh(
    carBodyGeometry(),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.45 }),
    CAR_COUNT
  );
  const carDark = new THREE.InstancedMesh(
    carDarkGeometry(),
    new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.6, metalness: 0.3 }),
    CAR_COUNT
  );
  const cars: CarState[] = [];
  {
    const rand = makeRng(2024);
    const cityRoads = net.roads.filter((r) => r.def.zone === 'city');
    const total = cityRoads.reduce((s, r) => s + r.length, 0);
    const palette = [0xd9d9d9, 0x2b2f36, 0x8a8f96, 0x1f3a5f, 0x8c1c1c, 0x5b6b7a, 0xe8e4d8].map((c) => new THREE.Color(c));
    for (let i = 0; i < CAR_COUNT; i++) {
      let pick = rand() * total;
      let road = cityRoads[0];
      for (const r of cityRoads) {
        if (pick < r.length) {
          road = r;
          break;
        }
        pick -= r.length;
      }
      const dir = ONE_WAY_ROADS[road.def.id] ?? (rand() < 0.5 ? 1 : -1);
      cars.push({ road, s: rand() * road.length, dir, speed: 7 + rand() * 4.5 });
      carBody.setColorAt(i, palette[Math.floor(rand() * palette.length)]);
    }
  }
  if (carBody.instanceColor) carBody.instanceColor.needsUpdate = true;
  carBody.castShadow = true;
  carBody.frustumCulled = false;
  carDark.frustumCulled = false;
  group.add(carBody, carDark);
  const carMatrix = new THREE.Matrix4();
  const carQuat = new THREE.Quaternion();
  const carPos = new THREE.Vector3();
  const carScale = new THREE.Vector3(1, 1, 1);
  const upAxis = new THREE.Vector3(0, 1, 0);
  const update = (dt: number): void => {
    cars.forEach((car, i) => {
      car.s += car.speed * dt;
      if (car.s > car.road.length) car.s -= car.road.length;
      const p = sampleRoad(car.road, car.s, car.dir);
      carPos.set(p.x - p.tz * CAR_LANE, Y.road, p.z + p.tx * CAR_LANE);
      carQuat.setFromAxisAngle(upAxis, -Math.atan2(p.tz, p.tx));
      carMatrix.compose(carPos, carQuat, carScale);
      carBody.setMatrixAt(i, carMatrix);
      carDark.setMatrixAt(i, carMatrix);
    });
    carBody.instanceMatrix.needsUpdate = true;
    carDark.instanceMatrix.needsUpdate = true;
  };
  update(0);

  const setLegacyGateVisible = (id: string, visible: boolean): void => {
    const g = gateGroups.get(id);
    if (g) g.visible = visible;
  };

  return { group, colliders, footprints, nightEmissive, poolMaterial, setLegacyGateVisible, update };
}

/** 竖立的牌面：位置、尺寸、朝向（局部 +z 指向阅读者） */
function addPlate(
  group: THREE.Group,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  rotY: number
): void {
  const plate = new THREE.PlaneGeometry(w, h);
  plate.rotateY(rotY);
  plate.translate(x, y, z);
  const mesh = new THREE.Mesh(plate, material);
  mesh.matrixAutoUpdate = false;
  group.add(mesh);
}

/** 车身（车漆，使用实例颜色） */
function carBodyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    placedBox(4.3, 0.58, 1.78, 0, 0.62, 0),
    placedBox(1.9, 0.06, 1.5, -0.1, 1.45, 0),
  ];
  return mergeAll(parts)!;
}

/** 座舱玻璃与车轮（深色件） */
function carDarkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [placedBox(2.3, 0.52, 1.62, -0.1, 1.17, 0)];
  for (const wx of [-1.38, 1.38]) {
    for (const wz of [-0.78, 0.78]) {
      const wheel = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 10);
      wheel.rotateX(Math.PI / 2);
      wheel.translate(wx, 0.33, wz);
      parts.push(wheel);
    }
  }
  return mergeAll(parts)!;
}

function bikeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const wx of [-0.52, 0.52]) {
    const wheel = new THREE.TorusGeometry(0.32, 0.035, 6, 14);
    wheel.translate(wx, 0.32, 0);
    parts.push(wheel);
  }
  parts.push(placedBox(0.98, 0.05, 0.05, 0, 0.6, 0));
  parts.push(placedBox(0.5, 0.05, 0.05, -0.3, 0.86, 0));
  parts.push(placedBox(0.26, 0.06, 0.14, -0.38, 0.94, 0));
  parts.push(placedBox(0.05, 0.5, 0.05, 0.44, 0.72, 0));
  parts.push(placedBox(0.05, 0.05, 0.46, 0.44, 0.98, 0));
  return mergeAll(parts)!;
}

/** 宣传栏海报贴图（原创：色块 + 标题字 + 正文线条） */
function makePosterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const c = canvas.getContext('2d');
  if (c) {
    c.fillStyle = '#e9e6df';
    c.fillRect(0, 0, 1024, 320);
    const rand = makeRng(31);
    const titles = ['学习贯彻', '学术讲座', '社团招新', '奖学金评定', '志愿服务', '招聘信息', '艺术展览', '图书馆新刊'];
    for (let i = 0; i < 8; i++) {
      const x = 16 + i * 126;
      const hue = Math.floor(rand() * 360);
      c.fillStyle = `hsl(${hue}, 45%, ${62 + Math.floor(rand() * 12)}%)`;
      c.fillRect(x, 18, 110, 284);
      c.fillStyle = 'rgba(255,255,255,0.92)';
      c.fillRect(x + 8, 34, 94, 60);
      c.fillStyle = '#9b1b1b';
      c.font = 'bold 22px "Microsoft YaHei", "PingFang SC", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(titles[i], x + 55, 64);
      c.fillStyle = 'rgba(40,40,40,0.55)';
      for (let k = 0; k < 9; k++) c.fillRect(x + 10, 110 + k * 20, 60 + rand() * 34, 5);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
