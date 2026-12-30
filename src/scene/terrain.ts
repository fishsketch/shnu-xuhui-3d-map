import * as THREE from 'three';
import { OSM_CAMPUS } from '../data/campusData';
import type { Collider, ColliderObb, WalkPlatform } from '../types/campus';
import { orientedRect, type OrientedRect, type Poly, type Pt } from '../utils/geo';
import { createCityContext, type CityContextResult } from './cityContext';
import { Collector, createGround, Y } from './ground';
import { createBasketballCourtMaterial, createMetalMaterial, createStadiumMaterial, LAYER, type NightEmissive } from './materials';
import { pitchGeometry, placedBox, placedCylinder } from './meshUtils';
import { createProps, type Footprint } from './props';
import { createWater } from './water';

export interface TerrainResult {
  group: THREE.Group;
  colliders: Collider[];
  /** 可站立的抬升平台（曲桥、湖心岛） */
  platforms: WalkPlatform[];
  waterMaterial: THREE.ShaderMaterial;
  nightEmissive: NightEmissive[];
  /** 路灯地面光斑材质（夜晚提高不透明度） */
  poolMaterial: THREE.MeshBasicMaterial;
  /** 校外街区立面（夜晚亮灯） */
  cityFacadeMaterial: THREE.MeshStandardMaterial;
  /** 需要植被避让的设施占位 */
  footprints: Footprint[];
  /** 湖心岛上预留的树木位置 */
  islandTrees: Pt[];
  /** 运动场轮廓（植被避让） */
  pitches: Poly[];
  setLegacyPavilionVisible: (visible: boolean) => void;
  setLegacyGateVisible: (id: string, visible: boolean) => void;
  setLegacyCityVisible: (id: string, visible: boolean) => void;
  heightAt: (x: number, z: number) => number;
  update: (elapsed: number, dt: number) => void;
}

const STAND_ROWS = 7;
const STAND_TREAD = 0.9;
const STAND_RISE = 0.42;

/** 局部坐标 (lx 沿长轴, lz 向后) → 世界坐标；rot 为 three.js 绕 Y 旋转角 */
function framePoint(cx: number, cz: number, rot: number, lx: number, lz: number): [number, number] {
  return [cx + Math.cos(rot) * lx + Math.sin(rot) * lz, cz - Math.sin(rot) * lx + Math.cos(rot) * lz];
}

export function createCampusTerrain(): TerrainResult {
  const group = new THREE.Group();
  const colliders: Collider[] = [];
  const platforms: WalkPlatform[] = [];

  const ground = createGround();
  const water = createWater();
  const props = createProps();
  const city: CityContextResult = createCityContext();
  group.add(ground.group, city.group, water.group, props.group);
  colliders.push(...ground.colliders, ...water.colliders, ...props.colliders, ...city.colliders);
  platforms.push(...water.platforms);

  // ---------- 运动场：贴真实多边形 ----------
  const solid = new Collector();
  const stadiumMat = createStadiumMaterial();
  // 西体育场实景为露天看台，仅东侧校区保留带灯的顶棚。
  stadiumMat.emissive.setHex(0xe5f4ff);
  stadiumMat.emissiveMap = stadiumMat.map;
  stadiumMat.emissiveIntensity = 0;
  const floodlight = new THREE.MeshStandardMaterial({color:0xf0f4fa, emissive:0xe0f4ff, emissiveIntensity:0});
  const courtMat = createBasketballCourtMaterial();
  if (courtMat.map) {
    courtMat.map.wrapS = THREE.RepeatWrapping;
    courtMat.map.wrapT = THREE.RepeatWrapping;
  }
  // 场地排在草地之上：没有层号的话会被带 polygonOffset 的草地盖住
  for (const mat of [stadiumMat, courtMat]) {
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -LAYER.pitch;
  }
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xcfc9bd, roughness: 0.86 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0xc9d6de, roughness: 0.5, metalness: 0.2, side: THREE.DoubleSide });
  const steelMat = createMetalMaterial(0x5a6168, 0.45, 0.7);
  const seatBlue = new THREE.MeshStandardMaterial({ color: 0x2f5fa6, roughness: 0.6 });
  const seatRed = new THREE.MeshStandardMaterial({ color: 0xb23c33, roughness: 0.6 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.5 });
  const rimMat = createMetalMaterial(0xd8552f, 0.4, 0.5);
  const pitches: Poly[] = [];

  for (const pitch of OSM_CAMPUS.pitches) {
    const poly: Poly = pitch.polygon;
    const rect = orientedRect(poly);
    pitches.push(poly);
    const court = !pitch.id.endsWith('-stadium');
    const columns = court && rect.halfShort > 15 ? 2 : 1;
    const rows = court && rect.halfLong > 25 ? 2 : 1;
    const surface = new THREE.Mesh(pitchGeometry(poly, rect, columns, rows, Y.grass + .02), court ? courtMat : stadiumMat);
    surface.receiveShadow = true;
    surface.matrixAutoUpdate = false;
    group.add(surface);

    if (court) {
      buildHoops(solid, rect, columns, rows, steelMat, whiteMat, rimMat);
      continue;
    }
    const east = pitch.id === 'east-stadium';
    const stands: Stand[] = east ? [{
      cx:rect.cx+rect.ax*(rect.halfShort+1.8), cz:rect.cz+rect.az*(rect.halfShort+1.8),
      rot:Math.atan2(rect.ax,rect.az),len:Math.min(rect.halfLong*2-12,rect.halfLong*1.5),rows:2, covered:true,
    }] : WEST_STANDS;
    for (const stand of stands) {
      buildStand(solid, colliders, stand, concreteMat, canopyMat, steelMat, seatBlue, seatRed, floodlight);
      const {cx,cz,rot,len,rows} = stand;
      props.footprints.push({cx,cz,hx:len/2,hz:rows===2?1.6:4.35,rotY:rot});
    }
  }
  solid.flush(group, true);

  const update = (elapsed: number, dt: number): void => {
    water.update(elapsed);
    props.update(dt);
  };

  return {
    group,
    colliders,
    platforms,
    waterMaterial: water.material,
    nightEmissive: [...water.nightEmissive, ...props.nightEmissive,
      { mat:city.facadeMaterial, nightIntensity:.32 }, { mat: floodlight, nightIntensity: 3.2 }, { mat: stadiumMat, nightIntensity: .48 }],
    poolMaterial: props.poolMaterial,
    cityFacadeMaterial: city.facadeMaterial,
    footprints: props.footprints,
    islandTrees: water.islandTrees,
    pitches,
    setLegacyPavilionVisible: water.setLegacyPavilionVisible,
    setLegacyGateVisible: props.setLegacyGateVisible,
    setLegacyCityVisible: city.setLegacyCityVisible,
    heightAt: ground.heightAt,
    update,
  };
}

/** 篮球场：按场地长宽平铺，与单片球场底线对齐 */
function buildHoops(col: Collector, rect: OrientedRect, columns: number, rows: number, steel: THREE.Material, board: THREE.Material, rim: THREE.Material): void {
  const lx = -rect.az;
  const lz = rect.ax;
  // u 沿短边、v 沿长边，均为 0..1
  const at = (u: number, v: number): [number, number] => [
    rect.cx + rect.ax * ((u - 0.5) * 2 * rect.halfShort) + lx * ((v - 0.5) * 2 * rect.halfLong),
    rect.cz + rect.az * ((u - 0.5) * 2 * rect.halfShort) + lz * ((v - 0.5) * 2 * rect.halfLong),
  ];
  for (let column=0; column<columns; column++) {
    for (let row=0; row<rows; row++) {
      const u = (column+.5) / columns;
      for (const end of [-1, 1]) {
        // 球场底线位于每片贴图的 14/384 与 370/384 处
        const vEnd = (row + (end < 0 ? .036 : .964)) / rows;
        const [px, pz] = at(u, vEnd + end * .031 / rows);
        col.add(steel, placedCylinder(0.09, 0.12, 3.6, px, Y.grass, pz, 8));
        const [bx, bz] = at(u, vEnd + end * .012 / rows);
        col.add(board, placedBox(1.8, 1.05, 0.06, bx, 3.3, bz, Math.atan2(lx * end, lz * end)));
        const [rx, rz] = at(u, vEnd - end * .012 / rows);
        const ring = new THREE.TorusGeometry(0.23, 0.02, 6, 14);
        ring.rotateX(Math.PI / 2);
        ring.translate(rx, 3.05, rz);
        col.add(rim, ring);
      }
    }
  }
}

interface Stand { cx:number; cz:number; rot:number; len:number; rows:number; covered?:boolean }

/** 校方 64201 / 64202 分列司令台南北。沿跑道内收，给学思西路一侧通道留出净宽。 */
export const WEST_STANDS: Stand[] = [
  {cx:-97.25, cz:52, rot:Math.PI/2+.16, len:27, rows:STAND_ROWS},
  {cx:-88.8, cz:116, rot:Math.PI/2+.16, len:29, rows:STAND_ROWS},
];

/** 局部 +z 指向看台后方。 */
function buildStand(
  col: Collector,
  colliders: Collider[],
  stand: Stand,
  concrete: THREE.Material,
  canopy: THREE.Material,
  steel: THREE.Material,
  seatA: THREE.Material,
  seatB: THREE.Material,
  floodlight: THREE.Material
): void {
  const {cx,cz,rot,len,rows} = stand;
  const depth = rows * STAND_TREAD + (rows === 2 ? 1.4 : 2.4);
  for (let r = 0; r < rows; r++) {
    const h = (r + 1) * STAND_RISE;
    const lz = 1.0 + r * STAND_TREAD + STAND_TREAD * 0.5;
    const [x, z] = framePoint(cx, cz, rot, 0, lz - depth * 0.5);
    col.add(concrete, placedBox(len, h, STAND_TREAD, x, Y.grass + h * 0.5, z, rot, 4, 2));
    if (!stand.covered) {
      // 64201、64202 是水泥阶梯与通长浅灰长凳，顶棚仅在中间的司令台。
      const [sx,sz] = framePoint(cx,cz,rot,0,lz-depth/2-.18);
      col.add(steel,placedBox(len-1.5,.075,.37,sx,Y.grass+h+.048,sz,rot));
      continue;
    }
    // 顶棚下的分段座椅
    const segs = Math.floor(len / 6);
    for (let sIdx = 0; sIdx < segs; sIdx++) {
      const [sx, sz] = framePoint(cx, cz, rot, (sIdx - (segs - 1) / 2) * 6, lz - depth * 0.5 - 0.18);
      col.add(sIdx % 2 === 0 ? seatA : seatB, placedBox(5.6, 0.07, 0.42, sx, Y.grass + h + 0.035, sz, rot));
    }
  }
  const backH = rows * STAND_RISE;
  if (!stand.covered) {
    const at=(x:number,z:number)=>framePoint(cx,cz,rot,x,z);
    const edge = 1+rows*STAND_TREAD-depth*.5;
    const [bx,bz]=at(0,edge+.09);
    col.add(concrete,placedBox(len,backH,.2,bx,Y.grass+backH/2,bz,rot));
    const n=Math.ceil(len/2.6);
    for(let i=0;i<=n;i++) {
      const [x,z]=at((i/n-.5)*(len-.12),edge);
      col.add(steel,placedCylinder(.05,.05,1.09,x,Y.grass+backH,z,6));
    }
    for(const dy of [.28,.61,1.04]) {
      const [x,z]=at(0,edge);
      col.add(steel,placedBox(len,.055,.055,x,Y.grass+backH+dy,z,rot));
    }
    for(const sign of [-1,1]) {
      const [x,z]=at(sign*(len*.5-.07),edge-rows*STAND_TREAD*.5);
      for(const rise of [.5,1.02]){
        const rail=new THREE.BoxGeometry(.055,.055,rows*Math.hypot(STAND_TREAD,STAND_RISE));
        rail.rotateX(-Math.atan2(STAND_RISE,STAND_TREAD)).rotateY(rot);
        rail.translate(x,Y.grass+backH*.5+rise+.18,z);
        col.add(steel,rail);
      }
      for(let r=0;r<rows;r++){
        const [px,pz]=at(sign*(len*.5-.07),edge-(r+.5)*STAND_TREAD);
        col.add(steel,placedCylinder(.035,.035,1.02,px,Y.grass+backH-r*STAND_RISE,pz,6));
      }
    }
    colliders.push({cx,cz,hx:len*.5,hz:depth*.5,rotY:rot,maxY:Y.grass+backH+1.1,label:'露天看台'});
    return;
  }
  const colH = backH + 4.6;
  const backLz = 1.0 + rows * STAND_TREAD;
  const [wx, wz] = framePoint(cx, cz, rot, 0, backLz + 0.15 - depth * 0.5);
  col.add(concrete, placedBox(len, backH + 1.0, 0.3, wx, Y.grass + (backH + 1.0) * 0.5, wz, rot, 4, 2));
  for (const lx of [-len / 2 + 1.2, -len / 6, len / 6, len / 2 - 1.2]) {
    const [px, pz] = framePoint(cx, cz, rot, lx, backLz - 0.6 - depth * 0.5);
    col.add(steel, placedBox(0.35, colH, 0.35, px, Y.grass + colH * 0.5, pz, rot));
  }
  for (const side of [-1, 1]) {
    const lx = side * (len/2 - 1.2);
    const lz = backLz - 0.6 - depth/2;
    const [px, pz] = framePoint(cx, cz, rot, lx, lz);
    const top = Y.grass + colH + 12;
    col.add(steel, placedCylinder(.13, .22, 12, px, Y.grass + colH, pz, 8));
    col.add(steel, placedBox(4.8, 1.65, .35, px, top, pz, rot));
    for (let i = -2; i <= 2; i++) {
      const [x,z] = framePoint(cx, cz, rot, lx + i*.9, lz-.22);
      for (const dy of [-.36,.36]) col.add(floodlight, placedBox(.78,.6,.14,x,top+dy,z,rot));
    }
    colliders.push({cx:px,cz:pz,hx:2.4,hz:.3,rotY:rot,maxY:top+1,label:'看台灯架'});
  }
  const [kx, kz] = framePoint(cx, cz, rot, 0, backLz * 0.5 - 0.4 - depth * 0.5);
  col.add(canopy, placedBox(len + 1.6, 0.22, backLz + 1.6, kx, Y.grass + colH, kz, rot, 4, 4));
  // 看台前沿矮墙
  const [fx, fz] = framePoint(cx, cz, rot, 0, 0.5 - depth * 0.5);
  col.add(concrete, placedBox(len, 1.0, 0.25, fx, Y.grass + 0.5, fz, rot, 4, 2));

  colliders.push({
    cx,
    cz,
    hx: len / 2,
    hz: depth / 2,
    rotY: rot,
    maxY: Y.grass + colH + 0.5,
    label: '看台',
  } satisfies ColliderObb);
}
