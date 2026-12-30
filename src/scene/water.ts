import { LAKE_BRIDGE, bridgeEdge } from '../data/lakeBridge';
import * as THREE from 'three';
import { getRoadNetwork, type PreparedRoad } from '../data/roadNetwork';
import type { Collider, ColliderObb, WalkPlatform } from '../types/campus';
import { makeRng, offsetPolygon, offsetPolyline, pointInPolygon, polylineNearest, rectCorners, type Pt } from '../utils/geo';
import { Collector, Y } from './ground';
import { mergeAll, placedBox, polygonGeometry, ribbonGeometry, wallStripGeometry } from './meshUtils';
import {
  createCopingMaterial,
  createGrassMaterial,
  createMetalMaterial,
  createQuayStoneMaterial,
  createWaterMaterial,
  type NightEmissive,
} from './materials';
import { getWaterShapes } from './waterShapes';

export interface WaterResult {
  group: THREE.Group;
  /** 夜晚点亮的自发光材质 */
  nightEmissive: NightEmissive[];
  material: THREE.ShaderMaterial;
  colliders: Collider[];
  platforms: WalkPlatform[];
  /** 湖心岛上预留的树木位置（供植被模块使用） */
  islandTrees: Pt[];
  setLegacyPavilionVisible: (visible: boolean) => void;
  update: (elapsed: number) => void;
}

interface LineBridge {
  road: PreparedRoad;
  i0: number;
  i1: number;
}

function collectBridges(): LineBridge[] {
  const net = getRoadNetwork();
  const out: LineBridge[] = [];
  for (const road of net.roads) {
    let i = 0;
    while (i < road.bridge.length) {
      if (!road.bridge[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < road.bridge.length && road.bridge[j + 1]) j++;
      out.push({ road, i0: i, i1: j + 1 });
      i = j + 1;
    }
  }
  return out;
}

/** 沿线段把两端各延长 ext 米 */
function extendRun(pts: Pt[], ext: number): Pt[] {
  if (pts.length < 2) return pts;
  const first = pts[0];
  const second = pts[1];
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  const l0 = Math.hypot(second[0] - first[0], second[1] - first[1]) || 1;
  const l1 = Math.hypot(prev[0] - last[0], prev[1] - last[1]) || 1;
  return [
    [first[0] - ((second[0] - first[0]) / l0) * ext, first[1] - ((second[1] - first[1]) / l0) * ext],
    ...pts,
    [last[0] - ((prev[0] - last[0]) / l1) * ext, last[1] - ((prev[1] - last[1]) / l1) * ext],
  ];
}

export function createWater(): WaterResult {
  const net = getRoadNetwork();
  const water = getWaterShapes();
  const group = new THREE.Group();
  const colliders: Collider[] = [];
  const legacyPavilion = new THREE.Group();
  legacyPavilion.name = 'legacy-xuesi-pavilion';
  const setLegacyPavilionVisible = (visible: boolean): void => {
    legacyPavilion.visible = visible;
  };
  const platforms: WalkPlatform[] = [];
  const col = new Collector();
  const hard = new Collector();
  const nightEmissive: NightEmissive[] = [];

  const waterMat = createWaterMaterial();
  const bedMat = new THREE.MeshStandardMaterial({ color: 0x124459, roughness: 1 });
  const quayMat = createQuayStoneMaterial();
  const copingMat = createCopingMaterial();
  const whiteStoneMat = new THREE.MeshStandardMaterial({ color: 0xedeae2, roughness: 0.72 });
  const whiteCapMat = new THREE.MeshStandardMaterial({ color: 0xf5f3ed, roughness: 0.65 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xb6b3ab, roughness: 0.88 });
  const steelMat = createMetalMaterial(0xcfd6dc, 0.3, 0.8);
  const darkSteelMat = createMetalMaterial(0x33383d, 0.45, 0.7);
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x9a6a45, roughness: 0.82 });
  const redWoodMat = new THREE.MeshStandardMaterial({ color: 0x777365, roughness: 0.9 });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x77746d, roughness: 0.92, flatShading: true });
  const islandGrassMat = createGrassMaterial();
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f8f4b, roughness: 0.8, side: THREE.DoubleSide });
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xf5b5c8, roughness: 0.6 });

  // 水面统一比草地低约 0.3 米，形成下沉式驳岸
  const WATER_Y = -0.3;
  const BED_Y = -0.68;

  // ---------- 学思湖 ----------
  const lake = water.lake;
  {
    const loop = [...lake, lake[0]];
    col.add(waterMat, polygonGeometry(lake, [], WATER_Y));
    col.add(bedMat, polygonGeometry(lake, [], BED_Y));
    col.add(quayMat, wallStripGeometry(loop, BED_Y, Y.curbTop, 1.6));
    // 花岗岩压顶（高出湖滨步道一级台阶）
    const copingOuter = offsetPolygon(lake, 0.72);
    col.add(copingMat, polygonGeometry(copingOuter, [offsetPolygon(lake, -0.02)], Y.curbTop));
    col.add(copingMat, wallStripGeometry([...copingOuter, copingOuter[0]], Y.paving, Y.curbTop, 2));

    // 湖心岛
    const islandC: Pt = [299, -12];
    const islandR = 10.5;
    const islandTop = 0.42;
    const islandPoly: Pt[] = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const r = islandR * (0.92 + 0.08 * Math.sin(a * 3 + 0.7));
      islandPoly.push([islandC[0] + Math.cos(a) * r, islandC[1] + Math.sin(a) * r]);
    }
    const islandWall = [...islandPoly, islandPoly[0]];
    col.add(quayMat, wallStripGeometry(islandWall, BED_Y, islandTop - 0.06, 1.6));
    col.add(copingMat, polygonGeometry(islandPoly, [offsetPolygon(islandPoly, -0.7)], islandTop));
    col.add(islandGrassMat, polygonGeometry(offsetPolygon(islandPoly, -0.6), [], islandTop - 0.01));
    platforms.push({ poly: islandPoly, top: islandTop });

    // 从曲桥落点折向雕像前坪，保留 2.2 m 连续石板路。
    const islandPath: Pt[] = [[297.5,-4.7],[297.2,-7.2],[295,-9.3],[295,-11.3]];
    col.add(concreteMat,ribbonGeometry(islandPath,2.2,0,Y.paving,6));

    // 太湖石假山
    const rand = makeRng(404);
    for (const [rx, rz, rr] of [
      [8.0, -2.5, 0.78],
      [8.6, -4.2, 0.58],
      [7.0, -5.7, 0.48],
      [5.8, -4.1, 0.42],
    ] as Array<[number, number, number]>) {
      const rock = new THREE.DodecahedronGeometry(rr, 0);
      rock.scale(1.1, 1.25, 0.9);
      rock.rotateY(rand() * Math.PI);
      rock.translate(islandC[0] + rx, islandTop + rr * 0.75, islandC[1] + rz);
      hard.add(rockMat, rock);
      colliders.push({cx:islandC[0]+rx,cz:islandC[1]+rz,hx:rr*.89,hz:rr*.74,rotY:0,maxY:rr*2.1,label:'假山'});
    }

    // 全景远处仅能辨认出小型开放式休憩廊亭，保留低矮尺度并避免遮住坐像。
    const pav = new Collector();
    const pavX = islandC[0] + 6.2;
    const pavZ = islandC[1] + 2.6;
    const pavilionFloor: Pt[] = [
      [pavX-1.25,pavZ-.92],[pavX+1.25,pavZ-.92],
      [pavX+1.25,pavZ+.92],[pavX-1.25,pavZ+.92],
    ];
    pav.add(concreteMat,polygonGeometry(pavilionFloor,[],islandTop+0.025));
    platforms.push({poly:pavilionFloor,top:islandTop+0.03});
    const pavilionPostMat = new THREE.MeshStandardMaterial({color:0x713b2d,roughness:.88});
    const pavilionRoofMat = new THREE.MeshStandardMaterial({color:0x3c4248,roughness:.84});
    for(const dx of [-1.02,1.02])for(const dz of [-.72,.72]){
      const x=pavX+dx,z=pavZ+dz;
      pav.add(pavilionPostMat,placedBox(.14,2.15,.14,x,islandTop+1.1,z));
      colliders.push({cx:x,cz:z,hx:.1,hz:.1,rotY:0,maxY:islandTop+2.2,label:'小亭立柱'});
    }
    pav.add(pavilionRoofMat,placedBox(2.8,.14,2.05,pavX,islandTop+2.2,pavZ));
    pav.add(pavilionRoofMat,placedBox(2.55,.10,1.8,pavX,islandTop+2.32,pavZ));
    colliders.push({cx:pavX,cz:pavZ,hx:1.45,hz:1.08,rotY:0,minY:islandTop+2.0,maxY:islandTop+2.45,label:'小亭顶棚'});
    const benchMat = new THREE.MeshStandardMaterial({color:0x79684d,roughness:.88});
    for(const side of [-1,1]){
      const z=pavZ+side*.44;
      pav.add(benchMat,placedBox(1.05,.08,.2,pavX,islandTop+.42,z));
    }
    pav.flush(legacyPavilion, true);
    group.add(legacyPavilion);

    // 九曲桥：西岸通往湖心岛
    const bridgePts = LAKE_BRIDGE;
    const deck = [...bridgeEdge(1.3),...bridgeEdge(-1.3).reverse()];
    hard.add(woodMat,polygonGeometry(deck,[],Y.curbTop));
    hard.add(woodMat,wallStripGeometry([...deck,deck[0]],Y.curbTop-.26,Y.curbTop,1.2));
    platforms.push({poly:deck,top:Y.curbTop});
    for(let i=1;i<bridgePts.length;i++){
      const [x,z]=bridgePts[i], [u,v]=bridgePts[i-1];
      hard.add(concreteMat,placedBox(.42,.63,.42,(x+u)/2,Y.curbTop-.63,(z+v)/2));
    }
    for(const side of [-1,1]) {
      const edge = bridgeEdge(side*1.2);
      for(let i=1;i<edge.length;i++){
        const [x,z]=edge[i], [u,v]=edge[i-1];
        const len=Math.hypot(x-u,z-v), rot=-Math.atan2(z-v,x-u);
        const cx=(x+u)/2,cz=(z+v)/2;
        const n=Math.ceil(len/1.65);
        for(let k=0;k<n+Number(i===edge.length-1);k++){
          hard.add(redWoodMat,placedBox(.14,0.92,.14,u+(x-u)*k/n,Y.curbTop+.46,v+(z-v)*k/n));
        }
        hard.add(redWoodMat,placedBox(len,.16,.2,cx,Y.curbTop+.92,cz,rot));
        hard.add(redWoodMat,placedBox(len,.10,.14,cx,Y.curbTop+.42,cz,rot));
        colliders.push({cx,cz,hx:len/2,hz:.13,rotY:rot,maxY:Y.curbTop+.99,label:'曲桥石栏'} satisfies ColliderObb);
      }
    }

    // 湖岸护栏（留出曲桥登陆口）
    const railLine = offsetPolygon(lake, 0.5);
    for (let i = 0; i < railLine.length; i++) {
      const a = railLine[i];
      const b = railLine[(i + 1) % railLine.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.round(len / 2.2));
      for (let k = 0; k < n; k++) {
        const t0 = k / n;
        const t1 = (k + 1) / n;
        const x0 = a[0] + (b[0] - a[0]) * t0;
        const z0 = a[1] + (b[1] - a[1]) * t0;
        const x1 = a[0] + (b[0] - a[0]) * t1;
        const z1 = a[1] + (b[1] - a[1]) * t1;
        const mx = (x0 + x1) / 2;
        const mz = (z0 + z1) / 2;
        if (Math.hypot(mx - 275.2, mz - 31) < 2.8) continue;
        if (net.onAsphalt(mx, mz, 1.2)) continue;
        const rot = -Math.atan2(z1 - z0, x1 - x0);
        hard.add(darkSteelMat, placedBox(0.07, 0.95, 0.07, x0, Y.curbTop + 0.475, z0));
        colliders.push({cx:mx,cz:mz,hx:len/(2*n),hz:.07,rotY:rot,maxY:Y.curbTop+1.02,label:'湖岸护栏'});
        hard.add(steelMat, placedBox(len / n, 0.07, 0.07, mx, Y.curbTop + 0.95, mz, rot));
        hard.add(steelMat, placedBox(len / n, 0.05, 0.05, mx, Y.curbTop + 0.55, mz, rot));
      }
    }

    // 低矮水生植物只在岸边自然成簇，给开阔水面留出主要视野。
    const lr = makeRng(777);
    const leafGeo: THREE.BufferGeometry[] = [];
    const flowerGeo: THREE.BufferGeometry[] = [];
    let placed = 0;
    for (let tries = 0; tries < 2600 && placed < 58; tries++) {
      const x = 276 + lr() * 100;
      const z = -59 + lr() * 105;
      if (!pointInPolygon(x, z, lake)) continue;
      const edge = polylineNearest(loop, x, z);
      if (!edge || edge.d > 15) continue;
      if (Math.hypot(x - islandC[0], z - islandC[1]) < islandR + 2.2) continue;
      let nearBridge = false;
      for (const bp of bridgePts) {
        if (Math.hypot(x - bp[0], z - bp[1]) < 2.6) nearBridge = true;
      }
      for (let i = 0; i < bridgePts.length - 1 && !nearBridge; i++) {
        if (polylineNearest([bridgePts[i], bridgePts[i + 1]], x, z)!.d < 2.2) nearBridge = true;
      }
      if (nearBridge) continue;
      const r = 0.32 + lr() * 0.56;
      const leaf = new THREE.CylinderGeometry(r, r, 0.03, 9);
      leaf.translate(x, WATER_Y + 0.02, z);
      leafGeo.push(leaf);
      if (lr() < 0.16) {
        const fl = new THREE.ConeGeometry(0.22, 0.4, 6);
        fl.translate(x + r * 0.4, WATER_Y + 0.24, z);
        flowerGeo.push(fl);
      }
      placed++;
    }
    col.add(leafMat, mergeAll(leafGeo));
    col.add(flowerMat, mergeAll(flowerGeo));

    colliders.push({ poly: lake, maxY: 3, label: '学思湖', tag: 'water' });
  }

  // ---------- 康健园湖泊与两条河道 ----------
  const parkLake = water.parkLake;
  col.add(waterMat, polygonGeometry(parkLake, [], WATER_Y));
  col.add(bedMat, polygonGeometry(parkLake, [], BED_Y));
  col.add(quayMat, wallStripGeometry([...parkLake,parkLake[0]], BED_Y, Y.grass, 2));
  colliders.push({poly:parkLake, maxY:3, label:'康健园水面', tag:'water'});

  // 岸线是按河流方向的右、左岸排列。以同一轮廓开孔、铺水、放驳岸并阻挡行人。
  for (const {poly,banks,label} of [
    {poly:water.canalPoly, banks:[water.canalWest,water.canalEast],label:'东上澳塘港'},
    {poly:water.riverPoly, banks:[water.riverSouth,water.riverNorth],label:'漕河泾港'},
  ]) {
    col.add(waterMat, polygonGeometry(poly, [], WATER_Y-0.1));
    col.add(bedMat, polygonGeometry(poly, [], BED_Y));
    const blocked = (x: number, z: number) => net.onCorridor(x, z, 0.65);
    const railBlocked = (x: number, z: number) => net.onCorridor(x, z, 1.6) || z < -168 || z > 290;
    for (const [index,bank] of banks.entries()) {
      const side = index === 0 ? 1 : -1;
      col.add(quayMat, wallStripGeometry(bank, BED_Y, Y.walk, 1.6));
      const copingLine = offsetPolyline(bank, 0.42 * side);
      for (const run of clipRuns(copingLine, blocked)) {
        col.add(copingMat, ribbonGeometry(run, 0.86, 0, Y.curbTop, 2));
        for (const edge of [-1,1]) {
          const face = offsetPolyline(run, edge * 0.43);
          col.add(copingMat, wallStripGeometry(face, Y.grass, Y.curbTop, 2));
        }
      }
      if (label === '东上澳塘港') {
        for (const run of clipRuns(copingLine, railBlocked)) {
          for (let i = 0; i < run.length - 1; i++) {
            const p = run[i];
            const q = run[i + 1];
            const segLen = Math.hypot(q[0] - p[0], q[1] - p[1]);
            if (segLen < 0.3) continue;
            const rot = -Math.atan2(q[1] - p[1], q[0] - p[0]);
            const mx = (p[0] + q[0]) * 0.5;
            const mz = (p[1] + q[1]) * 0.5;
            hard.add(whiteCapMat, placedBox(segLen + 0.04, 0.10, 0.14, mx, Y.curbTop + 0.88, mz, rot));
            hard.add(whiteStoneMat, placedBox(segLen + 0.02, 0.08, 0.10, mx, Y.curbTop + 0.24, mz, rot));
            hard.add(whiteStoneMat, placedBox(segLen + 0.02, 0.05, 0.06, mx, Y.curbTop + 0.56, mz, rot));
            const posts = Math.max(1, Math.round(segLen / 2.8));
            for (let k = 0; k <= posts; k++) {
              if (k === posts && i < run.length - 2) continue;
              const t = k / posts;
              const px = p[0] + (q[0] - p[0]) * t;
              const pz = p[1] + (q[1] - p[1]) * t;
              hard.add(whiteStoneMat, placedBox(0.15, 0.90, 0.15, px, Y.curbTop + 0.45, pz, rot));
              hard.add(whiteCapMat, placedBox(0.19, 0.06, 0.19, px, Y.curbTop + 0.92, pz, rot));
            }
          }
        }
      }
    }
    colliders.push({poly, maxY:3, label, tag:'water'});
  }

  // ---------- 跨河桥梁 ----------
  for (const b of collectBridges()) {
    const run = extendRun(b.road.center.slice(b.i0, b.i1 + 1), 1.4);
    const walkExtra = b.road.walk > 0 ? b.road.walk + 0.32 : 0;
    const left = b.road.def.walkSides === 'right' ? 0 : walkExtra;
    const right = b.road.def.walkSides === 'left' ? 0 : walkExtra;
    const totalW = b.road.def.width + left + right + 1.1;
    // 单侧人行道时，整块桥板、通行区域及桥台一起偏移。
    const shift = (right-left) / 2;
    const deckY = b.road.def.kind === 'walk' ? Y.footway : Y.road;
    const cityStyle = b.road.def.zone === 'city' || b.road.def.kind === 'arterial';
    for (let i = 0; i < run.length - 1; i++) {
      const a = run[i];
      const c = run[i + 1];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const rot = -Math.atan2(c[1] - a[1], c[0] - a[0]);
      const mx = (a[0] + c[0]) / 2 + Math.sin(rot)*shift;
      const mz = (a[1] + c[1]) / 2 + Math.cos(rot)*shift;
      // 碰撞检测仅在桥面内放行，桥下水域和两侧栏杆仍然阻挡漫游。
      platforms.push({ poly: rectCorners(mx, mz, len + 0.06, totalW - 0.8, rot), top: deckY });
      hard.add(concreteMat, placedBox(len + 0.06, 0.55, totalW, mx, deckY - 0.28, mz, rot, 4, 4));
      for (const side of [-1, 1] as const) {
        if ((side === 1 && b.road.def.walkSides === 'left') ||
            (side === -1 && b.road.def.walkSides === 'right')) continue;
        const off = (totalW / 2 - 0.22) * side;
        const nx = Math.sin(rot) * off;
        const nz = Math.cos(rot) * off;
        const px = mx + nx;
        const pz = mz + nz;
        if (cityStyle) {
          hard.add(concreteMat, placedBox(len + 0.04, 0.95, 0.36, px, Y.walk + 0.475, pz, rot, 4, 2));
        } else {
          const n = Math.max(2, Math.round(len / 2.0));
          for (let k = 0; k <= n; k++) {
            const t = k / n;
            const pxPost = a[0] + (c[0] - a[0]) * t + nx;
            const pzPost = a[1] + (c[1] - a[1]) * t + nz;
            const isEnd = k === 0 || k === n;
            if (isEnd) {
              hard.add(whiteStoneMat, placedBox(0.34, 1.15, 0.34, pxPost, Y.walk + 0.575, pzPost, rot));
              hard.add(whiteCapMat, placedBox(0.40, 0.08, 0.40, pxPost, Y.walk + 1.18, pzPost, rot));
            } else {
              hard.add(whiteStoneMat, placedBox(0.15, 1.02, 0.15, pxPost, Y.walk + 0.51, pzPost, rot));
              hard.add(whiteCapMat, placedBox(0.19, 0.06, 0.19, pxPost, Y.walk + 1.04, pzPost, rot));
            }
          }
          hard.add(whiteCapMat, placedBox(len + 0.06, 0.11, 0.18, px, Y.walk + 1.02, pz, rot));
          hard.add(whiteStoneMat, placedBox(len + 0.04, 0.10, 0.14, px, Y.walk + 0.24, pz, rot));
          hard.add(darkSteelMat, placedBox(len, 0.05, 0.05, px, Y.walk + 0.62, pz, rot));
        }
        colliders.push({ cx: px, cz: pz, hx: len / 2, hz: 0.2, rotY: rot, maxY: Y.walk + 1.2, label: '桥栏杆' } satisfies ColliderObb);
      }
    }
    // 桥台
    for (const end of [0, 1] as const) {
      const p = end === 0 ? run[0] : run[run.length - 1];
      const q = end === 0 ? run[1] : run[run.length - 2];
      const rot = -Math.atan2(p[1] - q[1], p[0] - q[0]);
      const offset = end === 0 ? -shift : shift;
      hard.add(concreteMat, placedBox(1.2, 0.7, totalW, p[0]+Math.sin(rot)*offset, Y.road-0.36, p[1]+Math.cos(rot)*offset, rot, 4, 2));
    }
  }

  hard.flush(group, true);
  col.flush(group, true);

  return {
    group,
    material: waterMat,
    nightEmissive,
    colliders,
    platforms,
    islandTrees: [],
    setLegacyPavilionVisible,
    update: (elapsed: number) => {
      waterMat.uniforms.uTime.value = elapsed;
    },
  };
}

/** 把折线按 isBlocked 切成若干未被遮挡的段 */
function clipRuns(line: Pt[], isBlocked: (x: number, z: number) => boolean): Pt[][] {
  const out: Pt[][] = [];
  let run: Pt[] | null = null;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.5));
    for (let k = 0; k < steps; k++) {
      const p: Pt = [a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps];
      if (isBlocked(p[0], p[1])) {
        if (run && run.length > 1) out.push(run);
        run = null;
      } else {
        if (!run) run = [];
        run.push(p);
      }
    }
  }
  if (run && run.length > 1) out.push(run);
  const last = line[line.length - 1];
  const tail = out[out.length - 1];
  if (tail && !isBlocked(last[0], last[1])) tail.push(last);
  return out;
}
