import { buildMonuments } from './monuments';
import porticos from '../../assets-src/landmarks/porticos.json';
import college from '../../assets-src/landmarks/jiaoyuan.spec.json';
import { FLOOR_HEIGHT } from '../data/floorHeights';
import * as THREE from 'three';
import { CAMPUS_BUILDINGS, OSM_CAMPUS } from '../data/campusData';
import { GATE_OPENINGS } from '../data/campusRoads';
import { getRoadNetwork } from '../data/roadNetwork';
import type { BuiltLandmark, BuildingData, BuildingStyle, Collider, ColliderPoly, OsmBuildingRaw } from '../types/campus';
import {
  makeRng,
  offsetPolygon,
  pointInPolygon,
  polygonCentroid,
  positiveWinding,
  signedDistToPolygon,
  type Poly,
  type Pt,
} from '../utils/geo';
import { Collector, Y } from './ground';
import {
  insetLimit,
  mergeAll,
  placedBox,
  placedCylinder,
  polygonGeometry,
  ribbonGeometry,
  sweptRoofGeometry,
  sweptRoofTop,
  wallGeometry,
} from './meshUtils';
import {
  createFacadeMaterial,
  inscription,
  createFlatRoofMaterial,
  createSignboardMaterial,
  createTileRoofMaterial,
  type FacadeSpec,
  type NightEmissive,
  type PbrFacadeBundle,
} from './materials';
import { getWaterShapes } from './waterShapes';

export interface BuildingsBuildResult {
  /** 全部建筑的可见几何（按材质合并），整体加入场景一次即可 */
  group: THREE.Group;
  landmarks: BuiltLandmark[];
  colliders: Collider[];
  /** 植被需要避让的入口门前区域，[x, z] */
  entrances: Pt[];
  nightEmissive: NightEmissive[];
  setLegacyVisible: (id: string, visible: boolean) => void;
  update: (elapsed: number, dt: number) => void;
}

const PLINTH_H = 0.75;

/** 入口局部坐标系：原点在墙边中点，局部 +z 垂直墙面向外，rot 为 three.js 绕 Y 旋转角 */
interface Frame {
  x: number;
  z: number;
  rot: number;
  /** 所在墙边长度 */
  len: number;
}

/** 入口规模 */
interface EntranceSpec {
  doorW: number;
  canopyW: number;
  depth: number;
  canopyY: number;
  canopyThick: number;
  columns: number;
  pillarW: number;
  sign?: string;
}

/** 每种建筑风格一张立面贴图：开间 / 层高统一，12 种风格共用 12 张贴图 */
const FACADE_STYLES: Record<BuildingStyle, FacadeSpec> = {
  yijiao: { id: 'yijiao', wall: '#b66a50', trim: '#583c30', glass: ['#859495', '#54636a', '#30363c'], bay: 3.95, floor: FLOOR_HEIGHT['yijiao'], cols: 4, rows: 4, windowWidth: 0.61, windowHeight: 0.62, brick: true, sills: true, lit: 0.45 },
  wenyuan: { id: 'wenyuan', wall: '#b66d52', trim: '#eee3ce', glass: ['#a9c3d6', '#5a7a92', '#33475a'], bay: 3.6, floor: FLOOR_HEIGHT['wenyuan'], cols: 5, rows: 5, windowWidth: 0.46, windowHeight: 0.55, brick: true, lit: 0.4 },
  xiafei: { id: 'xiafei', wall: '#9e3d33', trim: '#2d3640', glass: ['#b4c9d8', '#64809a', '#3a4d61'], bay: 4.5, floor: FLOOR_HEIGHT['xiafei'], cols: 4, rows: 4, windowWidth: 0.6, windowHeight: 0.62, lit: 0.35 },
  jiaoyuan: { id: 'jiaoyuan', wall: '#ece2d2', trim: '#b5563f', glass: ['#a5c0d4', '#5c7d99', '#354a5e'], bay: 3.9, floor: FLOOR_HEIGHT['jiaoyuan'], cols: 4, rows: 5, windowWidth: 0.56, windowHeight: 0.6, bands: true, lit: 0.4 },
  'library-main': { id: 'library-main', wall: '#dad7ce', trim: '#8a96a3', glass: ['#b6cdda', '#6a8aa2', '#3d5468'], bay: 4.2, floor: FLOOR_HEIGHT['library-main'], cols: 4, rows: 4, windowWidth: 0.66, windowHeight: 0.6, bands: true, lit: 0.55 },
  'library-old': { id: 'library-old', wall: '#a8493a', trim: '#efe7d8', glass: ['#9db4c2', '#5d7a8b', '#384c59'], bay: 3.2, floor: FLOOR_HEIGHT['library-old'], cols: 4, rows: 3, windowWidth: 0.46, windowHeight: 0.58, brick: true, sills: true, lit: 0.3 },
  'ball-gym': { id: 'ball-gym', wall: '#e2ddd3', trim: '#8e9aa6', glass: ['#b9cedd', '#6b8ba3', '#3e5569'], bay: 5.0, floor: FLOOR_HEIGHT['ball-gym'], cols: 3, rows: 2, windowWidth: 0.7, windowHeight: 0.5, lit: 0.4 },
  'music-hall': { id: 'music-hall', wall: '#e9e5db', trim: '#984533', glass: ['#a7bfd0', '#607f98', '#374b5c'], bay: 3.4, floor: FLOOR_HEIGHT['music-hall'], cols: 4, rows: 3, windowWidth: 0.44, windowHeight: 0.6, brick: true, sills: true, lit: 0.35 },
  'classic-brick': { id: 'classic-brick', wall: '#ad4b3b', trim: '#ece4d5', glass: ['#a2b9c8', '#5e7c90', '#374b59'], bay: 3.4, floor: FLOOR_HEIGHT['classic-brick'], cols: 4, rows: 4, windowWidth: 0.46, windowHeight: 0.58, brick: true, sills: true, lit: 0.35 },
  'modern-academic': { id: 'modern-academic', wall: '#e3ded5', trim: '#9aa8b8', glass: ['#b0c8da', '#6688a2', '#3a5065'], bay: 3.8, floor: FLOOR_HEIGHT['modern-academic'], cols: 4, rows: 4, windowWidth: 0.56, windowHeight: 0.58, bands: true, lit: 0.4 },
  canteen: { id: 'canteen', wall: '#efe4d3', trim: '#d2884a', glass: ['#bcd1de', '#7090a8', '#425669'], bay: 4.2, floor: FLOOR_HEIGHT['canteen'], cols: 4, rows: 3, windowWidth: 0.62, windowHeight: 0.56, lit: 0.3 },
  garden: { id:'garden', wall:'#ede7da', trim:'#734b37', glass:['#a7bec2','#617982','#41555c'], bay:3.7, floor: FLOOR_HEIGHT['garden'], cols:4, rows:3, windowWidth:.41, windowHeight:.55, sills:true, lit:.33 },
  utility: { id:'utility', wall:'#cec5b1', trim:'#e1ded7', glass:['#84979d','#7e8381','#526068'], bay:4.8, floor: FLOOR_HEIGHT['utility'], cols:3, rows:2, windowWidth:.46, windowHeight:.31, lit:.12 },
  'tower-ivory': { id:'tower-ivory', wall:'#ebe9de', trim:'#a6b0ae', glass:['#97b4bd','#668797','#415467'], bay:3.5, floor: FLOOR_HEIGHT['tower-ivory'], cols:5, rows:4, windowWidth:.61, windowHeight:.64, bands:true, lit:.49, litWarmth:'#ffdda2' },
  'tower-brick': { id:'tower-brick', wall:'#ae4b33', trim:'#d5c4a8', glass:['#8ab2be','#5b7e8c','#3e535f'], bay:3.6, floor: FLOOR_HEIGHT['tower-brick'], cols:5, rows:5, windowWidth:.57, windowHeight:.62, brick:true, sills:true, lit:.44, litWarmth:'#ffe3b5' },
  dorm: { id: 'dorm', wall: '#e6dccd', trim: '#b8b0a2', glass: ['#aec6d6', '#63849d', '#394e62'], bay: 3.4, floor: FLOOR_HEIGHT['dorm'], cols: 4, rows: 5, windowWidth: 0.5, windowHeight: 0.55, balconies: true, lit: 0.5, litWarmth: '#ffe3a6' },
};

type RoofStyle = 'flat' | 'hip-red' | 'hip-slate' | 'vault';
const ROOF_STYLE: Record<BuildingStyle, RoofStyle> = {
  yijiao: 'hip-slate',
  wenyuan: 'flat',
  xiafei: 'flat',
  jiaoyuan: 'flat',
  'library-main': 'flat',
  'library-old': 'hip-red',
  'ball-gym': 'vault',
  'music-hall': 'hip-slate',
  'classic-brick': 'hip-red',
  'modern-academic': 'flat',
  canteen: 'flat',
  dorm: 'flat',
  'tower-brick': 'flat',
  'tower-ivory': 'flat',
  garden: 'hip-slate',
  utility: 'flat',
};

/** 重点地标的门斗规模（门宽 / 雨篷宽度 / 出挑 / 檐口高度 / 立柱数 / 匾额） */
const GRAND: Record<string, EntranceSpec> = {
  'concert-hall': { ...porticos['concert-hall'], sign: '音 乐 厅' },
  jiaoyuan: { ...porticos.jiaoyuan, sign: '教 苑 楼' },
  'west-lib-main': porticos['west-lib-main'],
  'west-lib-old': { doorW: 8, canopyW: 11, depth: 4, canopyY: 5.2, canopyThick: 0.6, columns: 2, pillarW: 0.6, sign: '零点书房' },
  'ball-gym': { ...porticos['ball-gym'], sign: '球 类 馆' },
  'tihua-hall': { ...porticos['tihua-hall'], sign: '体 化 楼' },
  admin: { ...porticos.admin, sign: '综合办公楼' },
  sanjiao: { ...porticos.sanjiao, sign: '第三教学楼' },
  sijiao: { ...porticos.sijiao, sign: '第四教学楼' },
  liujiao: { ...porticos.liujiao, sign: '第六教学大楼' },
  wujiao: { ...porticos.wujiao, sign: '旅游学院' },
  'math-building': { doorW: 8, canopyW: 12, depth: 3.8, canopyY: 5.0, canopyThick: 0.6, columns: 2, pillarW: 0.6, sign: '化学实验楼' },
  'foreign-lang': { doorW: 10, canopyW: 14, depth: 4, canopyY: 5.6, canopyThick: 0.7, columns: 2, pillarW: 0.6, sign: '外语新大楼' },
  'foreign-lang-north': { doorW: 10, canopyW: 14, depth: 4, canopyY: 5.6, canopyThick: 0.7, columns: 2, pillarW: 0.6, sign: '外语北大楼' },
  no5: { doorW: 6, canopyW: 9, depth: 3.2, canopyY: 4.6, canopyThick: 0.5, columns: 2, pillarW: 0.5, sign: '对外汉语学院' },
  no9: { doorW: 8, canopyW: 12, depth: 3.8, canopyY: 5.0, canopyThick: 0.6, columns: 2, pillarW: 0.6, sign: '学思园' },
  'west-conference': {doorW:7, canopyW:11, depth:3.6, canopyY:4.8, canopyThick:.6, columns:2, pillarW:.5, sign:'会议中心 · 校史馆'},
  no13: { doorW: 8, canopyW: 12, depth: 3.8, canopyY: 5.0, canopyThick: 0.6, columns: 2, pillarW: 0.6, sign: '13号楼' },
  erjiao: { ...porticos.erjiao, sign: '第二教学楼' },
  'env-geo': { doorW: 8, canopyW: 12, depth: 3.8, canopyY: 5.2, canopyThick: 0.6, columns: 2, pillarW: 0.6, sign: '环境与地理科学学院' },
  'east-art': { doorW: 8, canopyW: 12, depth: 3.8, canopyY: 4.8, canopyThick: 0.6, columns: 2, pillarW: 0.6, sign: '美术学院' },
  'west-art': { doorW: 6, canopyW: 9, depth: 3, canopyY: 4.4, canopyThick: 0.5, columns: 2, pillarW: 0.5, sign: '乒乓馆' },
  hospital: { doorW: 6, canopyW: 9, depth: 3, canopyY: 4.3, canopyThick: 0.4, columns: 2, pillarW: 0.5, sign: '校医院' },
  xiangzhang: { ...porticos.xiangzhang, sign: '香樟苑' },
  taoliju: { doorW: 6, canopyW: 9, depth: 3, canopyY: 4.2, canopyThick: 0.4, columns: 2, pillarW: 0.5, sign: '桃李居' },
  danguiyuan: { doorW: 6, canopyW: 9, depth: 3, canopyY: 3.9, canopyThick: 0.4, columns: 2, pillarW: 0.5, sign: '丹桂苑' },
  ziweiyuan: { ...porticos.ziweiyuan, sign: '紫薇苑' },
};

/** 主入口所在墙边的参考点（取离它最近的长边） */
const ENTRANCE_HINTS: Record<string, Pt> = {
  yijiao: [-135, -14],
  'stadium-stand-w': [-96,85],
  'concert-hall': [162.2, -31.2],
  'west-lib-main': [-298, -152],
  jiaoyuan: [223.8, 27.4],
  // 64285 文苑楼南入口面向草坪。64273 则在楼内拍摄，不能用来推断主门。
  wenyuan: [235, -126],
  erjiao: [-163,-147],
  wujiao: [-180.72, -249.0],
  'tihua-hall': [-234.69, -86.0],
  sanjiao: [383.15, -3.24],
  sijiao: [213.19, 146.25],
  ziweiyuan: [437.74, -4.7],
  admin: [6.0, 113.5],
  'ball-gym': [15.66, 65.13],
  'west-computing': [-379, -148],
  'music-school': [236,-41],
  'east-bath': [448,-62],
  'xiafei-theater': [197,116],
  qinfang: [300,62],
  xiangzhang: [-275.705, 93.105],
  liujiao: [28.955, -53.485],
};

function frameOf(a: Pt, b: Pt): Frame {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  return { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, rot: Math.atan2(dz / len, -dx / len), len };
}

/** 局部坐标 → 世界坐标（与 three.js rotateY 一致：local +x → (cos, −sin)，local +z → (sin, cos)） */
function at(frame: Frame, lx: number, lz: number): [number, number] {
  return [frame.x + Math.cos(frame.rot) * lx + Math.sin(frame.rot) * lz, frame.z - Math.sin(frame.rot) * lx + Math.cos(frame.rot) * lz];
}

/** 入口朝向：面向最近的道路，且门前不能被别的建筑或水面挡住 */
function chooseEntrance(b: OsmBuildingRaw, all: OsmBuildingRaw[], net: ReturnType<typeof getRoadNetwork>, lake: Poly, hint?: Pt): Frame {
  const p = positiveWinding(b.polygon);
  const campus = OSM_CAMPUS.campusPolygons[b.zone];
  let best: { frame: Frame; score: number } | null = null;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const c = p[(i + 1) % p.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 4.5) continue;
    const frame = frameOf(a, c);
    const [px,pz] = at(frame,0,5);
    const front = at(frame,0,2.1);
    const near = net.index.query(px,pz,40).filter(h=>net.roads[h.road].def.zone !== 'city');
    const street = near.reduce((d,h)=>Math.min(d,h.d),45);
    let score = hint ? Math.hypot(frame.x - hint[0], frame.z - hint[1])
                     : street + Math.max(0, 10-len)*1.5;
    // 即使有参考点，也要排除内凹的死角、临水面或墙外的落点。
    if (!pointInPolygon(px,pz,campus) || pointInPolygon(px,pz,lake)) score+=150;
    if (all.some(o=>signedDistToPolygon(px,pz,o.polygon)<1.25 ||
                    signedDistToPolygon(front[0],front[1],o.polygon)<.85)) score+=350;
    if (!hint && net.onAsphalt(...front,.4)) score+=4;
    if (!best || score < best.score) best = { frame, score };
  }
  return best?.frame ?? frameOf(p[0], p[1]);
}

function frameBox(frame: Frame, w: number, h: number, d: number, lx: number, ly: number, lz: number, tile?: [number, number]): THREE.BufferGeometry {
  const [x, z] = at(frame, lx, lz);
  return tile ? placedBox(w, h, d, x, ly, z, frame.rot, tile[0], tile[1]) : placedBox(w, h, d, x, ly, z, frame.rot);
}

/** 竖立牌面，局部 +z 朝外 */
function framePlate(frame: Frame, w: number, h: number, lx: number, ly: number, lz: number, flip = false): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateY(frame.rot + (flip ? Math.PI : 0));
  const [x, z] = at(frame, lx, lz);
  g.translate(x, ly, z);
  return g;
}

interface EntranceMats {
  blocks: Collider[];
  door: THREE.Material;
  glass: THREE.Material;
  canopy: THREE.Material;
  pillar: THREE.Material;
  plinth: THREE.Material;
  lamp: THREE.Material;
}

/** 门斗和碰撞统一沿同一个墙面局部坐标放置。雨篷下可以通行。 */
function frameObstacle(list: Collider[], frame: Frame, w: number, d: number, lx: number, lz: number,
                       top: number, label: string, minY=0): void {
  const [cx,cz] = at(frame,lx,lz);
  list.push({cx,cz,hx:w*.5,hz:d*.5,rotY:frame.rot,maxY:top,minY,label});
}

function buildEntrance(shared: Collector, frame: Frame, spec: EntranceSpec, mats: EntranceMats, wallTop: number): [number, number] {
  const doorH = Math.min(2.9, spec.canopyY - PLINTH_H - .12);
  const canopyW = Math.min(spec.canopyW, frame.len - .95);
  const doorW = Math.min(spec.doorW, canopyW - 1.3, frame.len * .62);
  // 按实际路缘压缩外挑深度，狭窄路段改悬挑，不把柱子立在通道里。
  const net = getRoadNetwork();
  const half = (canopyW-1.6)/2;
  const sample = [-half,0,half].map(x=>at(frame,x,0));
  const limit = Math.min(...sample.map(([x,z])=>net.asphaltDistance(x,z)));
  const depth = Math.min(spec.depth,Math.max(1.05,limit-.25));
  const columns = depth<2.75 || frame.len<7 ? 0 : frame.len<14 ? Math.min(spec.columns,2) : spec.columns;
  const steps = Math.min(2.15,depth*.94);
  for(let i=0;i<4;i++) {
    const h=PLINTH_H*(1-i/4);
    const d=steps/4;
    shared.add(mats.plinth,frameBox(frame,doorW+1+i*.22,h,d,0,h/2,d*(i+.5)));
  }
  frameObstacle(mats.blocks,frame,doorW+1.3,steps*.75,0,steps*.375,PLINTH_H,'门阶');
  frameObstacle(mats.blocks,frame,canopyW,depth,0,depth*.5-.15,spec.canopyY+spec.canopyThick,'雨篷',spec.canopyY-.12);
  if (doorW > 5.5) {
    const n = Math.max(2, Math.round(doorW / 3.4));
    const step = doorW / n;
    for (let k = 0; k < n; k++) {
      const lx = (k - (n - 1) / 2) * step;
      shared.add(mats.door, frameBox(frame, step * 0.7, doorH, 0.22, lx, PLINTH_H + doorH / 2, 0.1));
      if (k < n - 1) shared.add(mats.glass, frameBox(frame, step * 0.22, doorH - 0.3, 0.14, lx + step / 2, PLINTH_H + doorH / 2, 0.06));
    }
  } else {
    shared.add(mats.glass, frameBox(frame, doorW, doorH, 0.2, 0, PLINTH_H + doorH / 2, 0.1));
  }
  const t = spec.canopyThick;
  shared.add(mats.canopy, frameBox(frame, canopyW, t, depth, 0, spec.canopyY + t / 2, depth / 2 - 0.15));
  for (let k = 0; k < columns; k++) {
    const lx = columns === 1 ? 0 : (k / (columns - 1) - 0.5) * (canopyW - 1.6);
    frameObstacle(mats.blocks,frame,spec.pillarW,spec.pillarW,lx,depth-.7,spec.canopyY,'门廊立柱');
    shared.add(mats.pillar, frameBox(frame, spec.pillarW, spec.canopyY, spec.pillarW, lx, spec.canopyY / 2, depth - 0.7));
  }
  if (depth >= 3) {
    const lamps = Math.max(2, Math.round(canopyW / 4));
    for (let k = 0; k < lamps; k++) {
      const lx = ((k + 0.5) / lamps - 0.5) * (canopyW - 1.5);
      shared.add(mats.lamp, frameBox(frame, 0.5, 0.08, 0.3, lx, spec.canopyY - 0.05, depth - 1.1));
    }
  }
  if (spec.sign) {
    // 墙上放不下时改挂在雨篷立面上
    const w = Math.min(canopyW - 0.6, spec.sign.length * 1.35 + 1.2);
    const signY = Math.min(spec.canopyY + t + 0.75, wallTop - 0.65);
    const onFascia = signY < spec.canopyY + t + 0.55;
    const material = createSignboardMaterial(spec.sign, onFascia ? '#8c1f1a' : '#f1ede4', onFascia ? '#f5d276' : '#8c1f1a');
    shared.add(material, framePlate(frame, w, onFascia ? Math.min(1.0, t - 0.1) : 1.1, 0, onFascia ? spec.canopyY + t / 2 : signY, onFascia ? depth - 0.13 : 0.16));
  }
  return at(frame, 0, depth + 2.4);
}

/** 四坡屋面的内收 / 抬升序列 */
function hipProfile(poly: Poly, slope: number): Array<[number, number]> {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  const limit = insetLimit(poly, Math.min(16, Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) * 0.48));
  const profile: Array<[number, number]> = [[0, 0]];
  for (let k = 1; k <= 6; k++) profile.push([(limit * k) / 6, (limit * k * slope) / 6]);
  return profile;
}

/** 筒拱屋面（球类馆） */
function vaultProfile(poly: Poly): Array<[number, number]> {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  const r = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) * 0.5;
  const limit = insetLimit(poly, r * 0.85);
  const profile: Array<[number, number]> = [[0, 0]];
  for (let k = 1; k <= 8; k++) {
    const d = (limit * k) / 8;
    profile.push([d, 0.55 * Math.sqrt(Math.max(0, 2 * r * d - d * d))]);
  }
  return profile;
}

/** 一教门楼、宿舍开间和文苑楼竖向分格。所有附加构件随真实墙面旋转，按材质合批。 */
function createFacadeDetails(solid: Collector, group: THREE.Group, night: NightEmissive[]) {
  const ivory = new THREE.MeshStandardMaterial({color:0xeadfc9,roughness:.76});
  const sandstone = new THREE.MeshStandardMaterial({color:0xcbb69c,roughness:.78});
  const brick = new THREE.MeshStandardMaterial({color:0x873b31,roughness:.9});
  const slate = new THREE.MeshStandardMaterial({color:0x354250,roughness:.7});
  const tile = createTileRoofMaterial('#473e3d',1,1);
  const terra = new THREE.MeshStandardMaterial({color:0xab604a,roughness:.91});
  const joinery = new THREE.MeshStandardMaterial({color:0x533e32,roughness:.58});
  const window = new THREE.MeshStandardMaterial({color:0x436777,roughness:.22,metalness:.52,emissive:0xe4ba7d,emissiveIntensity:0});
  night.push({mat:window,nightIntensity:.32});

  // 暖色扇形洗墙光，发光贴片只在黄昏或夜间可见，不增加实时点光源。
  const lighting = new Collector();
  const ramp = document.createElement('canvas');
  ramp.width=96;
  ramp.height=160;
  const ctx = ramp.getContext('2d')!;
  for (let y=0;y<160;y++) {
    const f=y/159;
    const w=48*(1-.68*f);
    const g=ctx.createLinearGradient(48-w,y,48+w,y);
    for (const t of [0,.14,.5,.86,1]) {
      const c=Math.round(255*Math.pow(f,1.25)*Math.pow(Math.sin(Math.PI*t),1.6));
      g.addColorStop(t,'rgb('+c+','+c+','+c+')');
    }
    ctx.fillStyle=g;
    ctx.fillRect(0,y,96,1);
  }
  const wash = new THREE.MeshStandardMaterial({color:0,emissive:0xffbc73,emissiveIntensity:0,
    emissiveMap:new THREE.CanvasTexture(ramp),transparent:true,depthWrite:false,
    blending:THREE.AdditiveBlending,roughness:1,metalness:1});
  night.push({mat:wash,nightIntensity:.72});
  function flood(f:Frame, width:number, count:number, bottom:number, h:number, offset:number):void {
    for(let i=0;i<count;i++) {
      const x=((i+.5)/count-.5)*width;
      lighting.add(wash,framePlate(f,width/count*1.32,h,x,bottom+h/2,offset));
      solid.add(slate,frameBox(f,.64,.15,.35,x,bottom,offset+.05));
    }
  }

  function add(b:OsmBuildingRaw, entrance:Frame, h:number, targetSolid: Collector = solid, skipWash = false):void {
    const tower = b.style==='tower-ivory' || b.style==='tower-brick';
    if (!tower && b.id!=='yijiao' && b.id!=='wenyuan') return;
    const loop = positiveWinding(b.polygon);
    const faces=loop.map((p,i)=>frameOf(p,loop[(i+1)%loop.length]));
    if (b.id==='yijiao') {
      // 63541 正立面与 64280 前、上视面。屋脊深灰，红色山花，三列窗带由四条浅色壁柱分隔。
      const f=entrance;
      const eaves=h+1.45, peak=eaves+3.55;
      targetSolid.add(terra,frameBox(f,15.1,eaves-.6,4.2,0,(eaves+.6)*.5,.05));
      targetSolid.add(terra,frameBox(f,15.1,2.3,10.4,0,eaves-1.15,-4.5));
      targetSolid.add(ivory,frameBox(f,7.32,eaves-4.8,.12,0,(eaves+4.8)*.5,2.19));
      for(let k=0;k<3;k++){
        const y=7.32+k*4.2;
        for(const x of [-5.25, -2.32, 0, 2.32, 5.25]){
          const side=Math.abs(x)>4;
          const w=side?1.02:2.1;
          const bottom=side?y-.75:y-1.12;
          const height=side?1.55:2.38;
          targetSolid.add(joinery,frameBox(f,w+.16,height+.16,.14,x,bottom+height/2,2.26));
          targetSolid.add(window,frameBox(f,w,height,.06,x,bottom+height/2,2.35));
          targetSolid.add(joinery,frameBox(f,w,.08,.08,x,bottom+height*.71,2.40));
          if(!side) for(const dx of [-.52,0,.52]) targetSolid.add(joinery,frameBox(f,.052,height,.07,x+dx,bottom+height/2,2.4));
          targetSolid.add(sandstone,frameBox(f,w+.21,.13,.32,x,bottom-.12,2.32));
        }
      }
      for(const x of [-3.48,-1.16,1.16,3.48]){
        targetSolid.add(ivory,frameBox(f,.52,eaves-5.1,.5,x,(eaves+5.1)/2,2.39));
        targetSolid.add(ivory,frameBox(f,.68,.26,.64,x,eaves-.32,2.39));
      }
      const pediment = new THREE.Shape();
      pediment.moveTo(-7.6,0);pediment.lineTo(0,3.55);pediment.lineTo(7.6,0);pediment.closePath();
      const g=new THREE.ExtrudeGeometry(pediment,{depth:11.7,bevelEnabled:false});
      g.rotateY(f.rot);
      const [gx,gz]=at(f,0,-9.67);
      g.translate(gx,eaves-.03,gz);
      targetSolid.add(brick,g);
      for(const side of [-1,1]){
        const eave = new THREE.BoxGeometry(9.52,.31,13.35);
        eave.rotateZ(-side*.414).rotateY(f.rot);
        const [x,z]=at(f,side*4.23,-3.4);
        eave.translate(x,peak-1.75,z);
        targetSolid.add(tile,eave);
        targetSolid.add(ivory,frameBox(f,.16,eaves-1,.2,side*7.32,eaves/2+.5,2.22));
      }
      targetSolid.add(ivory,frameBox(f,17.4,.33,1.6,0,eaves-.05,2.43));
      targetSolid.add(joinery,frameBox(f,17.65,.18,.35,0,eaves+.13,3.14));
      targetSolid.add(slate,frameBox(f,.42,.28,13.6,0,peak+.16,-3.4));
      for(const wall of faces.filter(a=>a.len>25)) {
        targetSolid.add(ivory,frameBox(wall,wall.len,.42,1.08,0,h-.18,.38));
        targetSolid.add(joinery,frameBox(wall,wall.len+.5,.19,1.35,0,h+.10,.46));
        const n=Math.max(2,Math.round(wall.len/8));
        if (!skipWash) flood(wall,wall.len,n,1.1,h-1.5,.17);
      }
      return;
    }
    for(const f of faces) {
      const n=Math.max(3,Math.round(f.len/FACADE_STYLES[b.style].bay));
      const width=f.len/n;
      if (b.id==='wenyuan') {
        // 主塔两端收分，深色中缝与浅色挑檐区分南北长立面和山墙。
        const main=f.len>32;
        const base=main ? 8.6 : 1;
        for(let i=0;i<=n;i++){
          const x=(i/n-.5)*(f.len-.38);
          if (main && Math.abs(x)<3.6) continue;
          targetSolid.add(sandstone,frameBox(f,.42,h-base,.4,x,(h+base)/2,.18));
        }
        targetSolid.add(ivory,frameBox(f,f.len+.65,.64,.82,0,h+.5,.16));
        if(!main) continue;
        targetSolid.add(window,frameBox(f,6.1,h-base+2.32,.56,0,(h+base+2.32)/2,.37));
        for(const x of [-3.3,-1.05,1.05,3.3]){
          targetSolid.add(ivory,frameBox(f,Math.abs(x)>2?.63:.12,h-base+2.5,.85,x,(h+base+2.5)/2,.5));
        }
        for(let k=3;k<=b.levels;k++)targetSolid.add(sandstone,frameBox(f,6.25,.24,.26,0,PLINTH_H+3.3*k,.81));
        for(const side of [-1,1]){
          targetSolid.add(sandstone,frameBox(f,8.65,1.95,1.06,side*7.75,h+1.64,.01));
          targetSolid.add(ivory,frameBox(f,9.55,.48,1.65,side*7.75,h+2.8,.26));
        }
        targetSolid.add(ivory,frameBox(f,7.45,.36,1.04,0,h+2.39,.21));
        if (!skipWash) flood(f,f.len,7,base+.1,26,1);
      } else if(f.len>26) {
        // 西四至西九长边的通长阳台、分户隔板和顶层开敞构架。
        const frameMat=b.style==='tower-ivory'?ivory:sandstone;
        const span=(n-2)*width;
        for(let i=1;i<n;i++) {
          const x=(i/n-.5)*f.len;
          targetSolid.add(frameMat,frameBox(f,.21,h-1,.93,x,(h+3.8)/2,.48));
        }
        for(let k=1;k<b.levels;k++){
          const y=PLINTH_H+k*FACADE_STYLES[b.style].floor;
          targetSolid.add(frameMat,frameBox(f,span+.37,.19,1.05,0,y,.5));
          targetSolid.add(slate,frameBox(f,span+.18,.088,.09,0,y+1.03,.93));
          targetSolid.add(b.style==='tower-brick'?brick:sandstone,frameBox(f,span+.2,.53,.11,0,y+.33,.92));
        }
        targetSolid.add(frameMat,frameBox(f,span+.7,.33,1.48,0,h+1.38,.39));
      } else if (f.len>10) {
        targetSolid.add(b.style==='tower-brick'?brick:ivory,frameBox(f,width*2,h-5,.42,0,(h+5)/2,.12));
        for(let i=2;i<b.levels;i++)targetSolid.add(window,frameBox(f,1.25,1.5,.22,0,2.2+i*3.05,.39));
      }
    }
  }
  return {add,finish:()=>lighting.flush(group,false)};
}

/** 校方全景 64285 的南门。错层檐口下为一大两小三个独立拱洞，拱内玻璃后退。 */
function buildWenyuan(shared: Collector, frame: Frame, topY: number, glass: THREE.Material, stone: THREE.Material, brick: THREE.Material, mullion: THREE.Material): [number, number] {
  const box=(m:THREE.Material,w:number,h:number,d:number,x:number,y:number,z:number) =>
    shared.add(m,frameBox(frame,w,h,d,x,y,z));
  const place=(m:THREE.Material,s:THREE.Shape,d:number,z:number) => {
    const geo = new THREE.ExtrudeGeometry(s,{depth:d,bevelEnabled:false,curveSegments:18});
    const [x0,z0]=at(frame,0,z);
    geo.rotateY(frame.rot).translate(x0,PLINTH_H,z0);
    shared.add(m,geo);
  };
  const openings=[[-5.38,1.02,3.15],[0,2.57,4.9],[5.38,1.02,3.15]];
  const front=new THREE.Shape();
  front.moveTo(-7.75,0);
  for (const [x,r,h] of openings) {
    front.lineTo(x-r,0);front.lineTo(x-r,h);
    front.absarc(x,h,r,Math.PI,0,true);front.lineTo(x+r,0);
    const edge=new THREE.Shape();
    edge.moveTo(x-r-.43,0);edge.lineTo(x-r-.43,h);
    edge.absarc(x,h,r+.43,Math.PI,0,true);
    edge.lineTo(x+r+.43,0);edge.lineTo(x+r,0);edge.lineTo(x+r,h);
    edge.absarc(x,h,r,0,Math.PI,false);edge.lineTo(x-r,0);edge.closePath();
    place(stone,edge,.42,4.9);
    box(mullion,r*2+.38,h+r+.14,.28,x,PLINTH_H+(h+r)/2,3.45);
    box(glass,r*2,h+r,.13,x,PLINTH_H+(h+r)/2,3.66);
    for(const j of [-1,0,1])box(mullion,.065,h+r,.12,x+j*r*.5,PLINTH_H+(h+r)/2,3.78);
    box(stone,2*r+.18,.18,.33,x,PLINTH_H+h-.12,3.8);
    if(!x) box(mullion,r*2,.2,.35,0,PLINTH_H+2.88,3.82);
  }
  front.lineTo(7.75,0);front.lineTo(7.75,9.65);front.lineTo(-7.75,9.65);front.closePath();
  place(brick,front,1.52,3.52);
  box(brick,15.5,9.65,3.5,0,PLINTH_H+4.825,1.73);
  box(stone,15.8,.27,5.3,0,10.51,2.56);
  box(brick,10.7,1.14,5,0,11.05,2.47);
  box(stone,11.1,.26,5.4,0,11.72,2.57);
  box(stone,.78,.94,.65,0,8.59,5.18);
  shared.add(inscription('文 苑 楼','#efc572'),framePlate(frame,6.1,1.26,0,10.02,5.11));
  for(const side of [-1,1]) {
    box(brick,10.25,9.24,2.1,side*12.8,5.35,1);
    box(stone,10.8,.32,2.67,side*12.94,10,1.18);
    for(let i=0;i<6;i++){
      const x=side*(8.41+1.57*i);
      box(stone,1.36,7.48,.25,x,5.15,2.14);
      for(const y of [3.31,7.01])box(glass,1.03,2.68,.14,x,y,2.32);
    }
    box(stone,3.72,.23,.64,side*5.8,9,5.12);
    // 顶部退台与开放山花，中央留出透空。
    box(brick,6.22,3.86,12,side*6.83,topY+1.87,-6.02);
    box(stone,6.62,.37,12.5,side*6.83,topY+3.89,-6);
    const cap=new THREE.BoxGeometry(4.28,.48,1.07);
    const [x,z]=at(frame,side*1.97,-.13);
    cap.rotateZ(-side*.24).rotateY(frame.rot).translate(x,topY+4.25,z);
    shared.add(stone,cap);
  }
  for(let i=0;i<4;i++) box(stone,15.7+.35*i,.2,1.22,0,.66-i*.17,5.03+i*.31);
  return at(frame,0,8.35);
}

/** 霞棐剧院：悬挑门洞体量 + 石材裙房 + 通高玻璃门厅 */
function buildXiafei(shared: Collector, frame: Frame, facade: THREE.Material, tileW: number, tileH: number, glass: THREE.Material, cream: THREE.Material): [number, number] {
  shared.add(cream, frameBox(frame, frame.len * 0.4, 7.2, 6.0, -frame.len * 0.2, PLINTH_H + 3.6, 2.8));
  shared.add(glass, frameBox(frame, frame.len * 0.34, 6.8, 4.8, frame.len * 0.24, PLINTH_H + 3.4, 2.0));
  shared.add(facade, frameBox(frame, 22, 9.5, 7.5, frame.len * 0.24, PLINTH_H + 5.6, 3.4, [tileW, tileH]));
  shared.add(createSignboardMaterial('霞 棐 剧 院', '#7c2f25', '#f5cf6e'), framePlate(frame, 11, 1.7, frame.len * 0.24, PLINTH_H + 9.3, 7.2));
  return at(frame, frame.len * 0.24, 9.75);
}

function spawnBlocked(p: Pt, self: OsmBuildingRaw, all: OsmBuildingRaw[], lake: Poly): boolean {
  if (pointInPolygon(p[0], p[1], lake)) return true;
  for (const o of all) {
    if (signedDistToPolygon(p[0], p[1], o.polygon) < (o===self?1.1:1.4)) return true;
  }
  return false;
}

/** 闭合 / 开口折线的高亮描边（坐标相对 offset 点），贴合真实轮廓 */
function outlineMesh(loop: Pt[], width: number, y: number, offset: Pt): THREE.Mesh {
  const mesh = new THREE.Mesh(
    ribbonGeometry(
      loop.map((p) => [p[0] - offset[0], p[1] - offset[1]]),
      width,
      0,
      y
    ),
    new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
  );
  mesh.raycast = () => {};
  mesh.visible = false;
  return mesh;
}

export function buildAllCampusBuildings(): BuildingsBuildResult {
  const net = getRoadNetwork();
  const lake = getWaterShapes().lake;
  const buildings = OSM_CAMPUS.buildings;
  const group = new THREE.Group();
  const shared = new Collector();
  const GLB_ISOLATED_IDS = new Set([
    'yijiao',
    'archive',
    'wenyuan',
    'jiaoyuan',
    'osm-863132645',
    'osm-863132647',
    'xiafei-theater',
    'concert-hall',
    'music-school',
    'west-lib-main',
    'west-lib-old',
    'no5',
    'west-conference',
    'ball-gym',
    'admin',
    'erjiao',
    'wujiao',
    'liujiao',
    'math-east',
    'math-building',
    'tihua-hall',
    'xiangzhang',
    'badminton-hall',
    'sanjiao',
    'sijiao',
    'ziweiyuan',
    'foreign-lang-north',
    'foreign-south',
    'liberal-arts-lab',
  ]);
  const isolatedCollectors = new Map<string, Collector>();
  const legacyVisualById = new Map<string, THREE.Group>();
  const l2ZoneFor = (b: OsmBuildingRaw): string => {
    const cx = b.center[0];
    const cz = b.center[1];
    if (cx < 95) {
      if (b.style === 'dorm' || b.style === 'canteen' || b.style === 'tower-ivory' || b.style === 'tower-brick') {
        return 'l2-west-dorms';
      }
      return cz <= 15 ? 'l2-west-academic' : 'l2-west-south';
    }
    return b.style === 'dorm' || b.style === 'canteen' ? 'l2-east-dorms' : 'l2-east-academic';
  };
  const collectorFor = (b: OsmBuildingRaw): Collector => {
    const key = GLB_ISOLATED_IDS.has(b.id) ? b.id : l2ZoneFor(b);
    let c = isolatedCollectors.get(key);
    if (!c) {
      c = new Collector();
      isolatedCollectors.set(key, c);
    }
    return c;
  };
  const colliders: Collider[] = [];
  const entrances: Pt[] = [];
  const landmarks: BuiltLandmark[] = [];
  const nightEmissive: NightEmissive[] = [];
  const rand = makeRng(1954);

  const details = createFacadeDetails(shared,group,nightEmissive);
  const bundles = new Map<BuildingStyle, PbrFacadeBundle>();
  for (const style of Object.keys(FACADE_STYLES) as BuildingStyle[]) {
    const bundle = createFacadeMaterial(FACADE_STYLES[style]);
    bundles.set(style, bundle);
    nightEmissive.push({ mat: bundle.material, nightIntensity: bundle.nightEmissiveIntensity });
  }

  const flatRoofMat = createFlatRoofMaterial();
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0xcbc6bb, roughness: 0.8 });
  const darkPlinthMat = new THREE.MeshStandardMaterial({ color: 0x5b6066, roughness: 0.75 });
  const parapetMat = new THREE.MeshStandardMaterial({ color: 0xd6d2c8, roughness: 0.78 });
  const redTileMat = createTileRoofMaterial('#8a3a2e', 1, 1);
  const slateTileMat = createTileRoofMaterial('#3f4751', 1, 1);
  // 球类馆筒拱：浅灰白色金属屋面
  const vaultMat = new THREE.MeshStandardMaterial({ color: 0xdde2e5, roughness: 0.45, metalness: 0.35 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x4a231b, roughness: 0.5, metalness: 0.1 });
  const glassCurtainMat = new THREE.MeshStandardMaterial({ color: 0x6fa3c6, roughness: 0.12, metalness: 0.6, transparent: true, opacity: 0.82 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0xebe7de, roughness: 0.6 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f2ed, roughness: 0.55 });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xefe5d3, roughness: 0.75 });
  const warmRedMat = new THREE.MeshStandardMaterial({ color: 0x8f4338, roughness: 0.65 });
  const roofPropMat = new THREE.MeshStandardMaterial({ color: 0xa8a6a1, roughness: 0.85 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: new THREE.Color(0xffe2a0), emissiveIntensity: 0.05, roughness: 0.3 });
  nightEmissive.push({ mat: lampMat, nightIntensity: 1.6 });
  const invisibleMat = new THREE.MeshBasicMaterial({ visible: false });
  const mats: EntranceMats = { blocks:colliders, door: doorMat, glass: glassCurtainMat, canopy: canopyMat, pillar: canopyMat, plinth: plinthMat, lamp: lampMat };
  const plainMats: EntranceMats = { ...mats, canopy: plinthMat, pillar: plinthMat };

  /** 屋顶设备：放在轮廓内缩 2.2 米的范围内 */
  const addRoofProps = (target: Collector, poly: Poly, topY: number, count: number): void => {
    const inner = offsetPolygon(poly, -2.2);
    const c = polygonCentroid(poly);
    for (let k = 0; k < count; k++) {
      const x = c[0] + (rand() - 0.5) * 6;
      const z = c[1] + (rand() - 0.5) * 6;
      if (!pointInPolygon(x, z, inner)) continue;
      target.add(roofPropMat, placedBox(2.6, 1.7, 2.0, x, topY + 0.85, z, rand() * Math.PI));
    }
  };

  /** 地标 = 不可见的拾取代理 + 高亮描边；可见几何已按材质合并进 group */
  const makeLandmark = (poi: BuildingData, origin: Pt, hit: THREE.BufferGeometry, ring: THREE.Mesh, anchor: THREE.Vector3, spawn: [number, number], entrance: [number, number] | null, colliderList: Collider[]): void => {
    const g = new THREE.Group();
    g.position.set(origin[0], 0, origin[1]);
    const proxy = new THREE.Mesh(hit, invisibleMat);
    proxy.userData.buildingId = poi.id;
    g.add(proxy, ring);
    group.add(g);
    landmarks.push({ id: poi.id, data: poi, group: g, hitMeshes: [proxy], colliders: colliderList, labelAnchor: anchor, highlightRing: ring, spawn, entrance });
  };

  // ---------- 校准后的建筑主体 ----------
  for (const b of buildings) {
    const poly: Poly = b.polygon;
    const style = FACADE_STYLES[b.style];
    const bundle = bundles.get(b.style)!;
    const topY = b.id === 'jiaoyuan' ? college.podium.height
      : b.id === college.annexNorth ? college.pergola.northHeight
      : b.id === college.annexSouth ? college.pergola.southHeight
      : b.id === 'west-lib-main' ? 26.5 : PLINTH_H + b.height;
    const cx = b.center[0];
    const cz = b.center[1];
    const poi = CAMPUS_BUILDINGS.find((p) => p.id === b.id);
    const named = b.named && !!poi;

    // 勒脚 / 台基：外扩 0.4 米
    const targetCol = collectorFor(b);
    const plinth = offsetPolygon(poly, b.id==='west-2-link' ? .1 : .4);
    const plinthMaterial = b.id === 'wenyuan' ? darkPlinthMat : plinthMat;
    targetCol.add(plinthMaterial, polygonGeometry(plinth, [], PLINTH_H));
    targetCol.add(plinthMaterial, wallGeometry(plinth, Y.grass, PLINTH_H, 2, 1));

    // 主体立面：弧长 UV，整栋楼窗户尺度统一
    targetCol.add(bundle.material, wallGeometry(poly, PLINTH_H, topY, bundle.tileW, bundle.tileH, style.bay));

    // 屋顶
    const roof = ROOF_STYLE[b.style];
    if (roof === 'flat') {
      targetCol.add(flatRoofMat, polygonGeometry(poly, [], topY));
      const parapet = offsetPolygon(poly, 0.08);
      targetCol.add(parapetMat, polygonGeometry(parapet, [poly], topY + 0.9));
      targetCol.add(parapetMat, wallGeometry(parapet, topY, topY + 0.9, 2, 1));
      addRoofProps(targetCol, poly, topY, b.style === 'dorm' ? 4 : b.height > 20 ? 2 : 1);
    } else {
      const profile = roof === 'vault' ? vaultProfile(poly) : hipProfile(poly, b.id === 'yijiao' ? 0.62 : 0.55);
      const swept = sweptRoofGeometry(poly, profile, 0.45, 4);
      if (swept) {
        swept.translate(0, topY, 0);
        targetCol.add(roof === 'hip-red' ? redTileMat : roof === 'hip-slate' ? slateTileMat : vaultMat, swept);
        const top = sweptRoofTop(poly, profile);
        targetCol.add(flatRoofMat, polygonGeometry(top.pts, [], topY + top.h + 0.02));
      } else {
        targetCol.add(flatRoofMat, polygonGeometry(poly, [], topY));
      }
    }

    // 入口：贴着真实墙边
    const frame = chooseEntrance(b, buildings, net, lake, ENTRANCE_HINTS[b.id]);
    if (b.id==='yijiao') {
      // 南墙被 OSM 拆成三段，最长边的中点偏东。校方南入口凸出轮廓居中约 x=-135.5。
      [frame.x,frame.z]=at(frame,-4,0);
    }
    details.add(b,frame,topY,targetCol,GLB_ISOLATED_IDS.has(b.id));
    const grand = b.partOf ? undefined : GRAND[b.id];
    let spawn: [number, number];
    if (b.id==='yijiao') {
      // 低雨篷与四根方柱，最中间留出通行空间。门前不设旗台、立屏或校训牌。
      const f=frame;
      frameObstacle(colliders,f,15.1,2.18,0,1.09,19,'一教门楼');
      targetCol.add(doorMat,frameBox(f,10.9,3.7,.17,0,2.06,2.21));
      for(const x of [-3.18,0,3.18]){
        targetCol.add(glassCurtainMat,frameBox(f,2.16,2.89,.15,x,1.93,2.33));
        targetCol.add(doorMat,frameBox(f,.08,2.92,.12,x,1.94,2.44));
        targetCol.add(doorMat,frameBox(f,2.2,.08,.12,x,2.77,2.44));
      }
      for(let i=0;i<3;i++){
        const h=.39-i*.11, d=4.02+.37*i;
        targetCol.add(plinthMat,frameBox(f,12.3+i*.45,h,d,0,h/2,2.13+d*.5));
      }
      frameObstacle(colliders,f,13,4.8,0,4.5,.39,'门阶');
      for (const x of [-5.15,-1.44,1.44,5.15]){
        const w=Math.abs(x)>4?1.12:.71;
        targetCol.add(canopyMat,frameBox(f,w,4.0,.89,x,2.19,5.54));
        targetCol.add(plinthMat,frameBox(f,w+.07,.41,.95,x,.51,5.54));
        frameObstacle(colliders,f,w,.91,x,5.54,4.24,'门廊立柱');
      }
      targetCol.add(canopyMat,frameBox(f,16.7,1.09,4.86,0,4.65,4.48));
      targetCol.add(whiteMat,frameBox(f,17.23,.26,5.18,0,5.31,4.53));
      for(let i=-2;i<=2;i++){
        targetCol.add(whiteMat,frameBox(f,.22,1.52,.25,i*3.89,4.39,6.87));
        targetCol.add(whiteMat,frameBox(f,.36,.24,.45,i*3.89,3.65,6.84));
      }
      for(const x of [-5.81,-1.94,1.94,5.81]){
        targetCol.add(plinthMat,frameBox(f,3.46,.72,.04,x,4.66,6.93));
        targetCol.add(canopyMat,frameBox(f,3.3,.57,.05,x,4.66,6.956));
      }
      frameObstacle(colliders,f,17.23,5.18,0,4.53,5.45,'雨篷',4.06);
      spawn=at(f,0,11.4);
    } else if (b.id === 'wenyuan') {
      frameObstacle(colliders,frame,15.6,5.35,0,2.675,11.9,'文苑楼门厅');
      for(const x of [-12.8,12.8])frameObstacle(colliders,frame,10.25,2.42,x,1.21,10.2,'文苑楼裙房');
      frameObstacle(colliders,frame,16.8,1.37,0,5.88,.75,'门阶');
      spawn = buildWenyuan(targetCol, frame, topY, glassCurtainMat, creamMat, warmRedMat, doorMat);
    } else if (b.id === 'xiafei-theater') {
      frameObstacle(colliders,frame,frame.len*.4,5.8,-frame.len*.2,2.9,8,'剧院门厅');
      frameObstacle(colliders,frame,22,7.15,frame.len*.24,3.575,11.2,'剧院入口');
      spawn = buildXiafei(targetCol, frame, bundle.material, bundle.tileW, bundle.tileH, glassCurtainMat, creamMat);
    } else if (b.id === 'west-lib-main') {
      spawn = buildEntrance(targetCol, frame, grand!, { ...mats, canopy: whiteMat, pillar: whiteMat }, topY);
      frameObstacle(colliders,frameOf(poly[16],poly[0]),13.7,1.8,0,.9,4.87,'图书馆侧厅');
      targetCol.add(createSignboardMaterial('上海师范大学图书馆', '#c9c4ba', '#7c342b', 1024, 192), framePlate(frame, 6.72, .93, 0, 4.7, 4.81));
    } else if (b.id === 'jiaoyuan') {
      spawn = buildEntrance(targetCol, frame, grand!, mats, topY);
      const tower = [2, 3, 4, 5].map(i=>poly[i]);
      targetCol.add(bundle.material, wallGeometry(tower, topY, college.tower.height, bundle.tileW, bundle.tileH, style.bay));
      targetCol.add(flatRoofMat, polygonGeometry(tower, [], college.tower.height));
      for (let j=0; j<=8; j++) {
        frameObstacle(colliders,frame,.57,.84,(j-4)*(frame.len-.6)/8,.39,topY,'教苑楼廊柱');
      }
    } else if (b.id === 'concert-hall') {
      const cs = porticos['concert-hall'];
      spawn = buildEntrance(targetCol, frame, { ...grand!, columns: 0 }, mats, topY);
      const colR = cs.pillarW * 0.5;
      const colV = cs.depth - cs.columnInset;
      for (const lx of [-cs.columnSpan * 0.5, cs.columnSpan * 0.5]) {
        const [cx, cz] = at(frame, lx, colV);
        targetCol.add(warmRedMat, placedCylinder(colR, colR * 0.94, cs.canopyY, cx, 0, cz, 14));
        targetCol.add(warmRedMat, placedCylinder(colR + 0.08, colR + 0.04, 0.46, cx, 0, cz, 14));
        frameObstacle(colliders, frame, cs.pillarW, cs.pillarW, lx, colV, cs.canopyY, '音乐厅红柱');
      }
      for (const [lx, lz, lr, lh] of [
        [-6.65, colV + 0.12, 0.36, 0.54],
        [-2.2, colV - 0.15, 0.42, 0.62],
        [2.2, colV - 0.15, 0.42, 0.62],
        [6.65, colV + 0.12, 0.36, 0.54],
      ] as Array<[number, number, number, number]>) {
        const [x, z] = at(frame, lx, lz);
        targetCol.add(warmRedMat, placedCylinder(lr, lr * 0.92, lh, x, cs.canopyY - 0.56 - lh, z, 12));
        targetCol.add(lampMat, placedCylinder(lr * 0.42, lr * 0.42, 0.14, x, cs.canopyY - 0.66 - lh, z, 10));
        targetCol.add(doorMat, placedCylinder(0.03, 0.03, 0.54, x, cs.canopyY - 0.56, z, 6));
      }
      targetCol.add(glassCurtainMat, frameBox(frame, 10.6, 1.35, 0.42, 0, 4.6, 0.18));
    } else if (b.id === 'xiangzhang') {
      spawn = buildEntrance(targetCol, frame, grand!, { ...mats, canopy: warmRedMat, pillar: whiteMat }, topY);
      // 底层红色门面（让开中央 10m 门洞）与圆角转角体量（兼容无 GLB 的离线单文件版）
      const doorHalf = porticos.xiangzhang.doorW * 0.5;
      const wingOuter = Math.min(7.6, frame.len * 0.5 - 2.0);
      const wingW = Math.max(0.8, wingOuter - doorHalf);
      for (const side of [-1, 1]) {
        targetCol.add(warmRedMat, frameBox(frame, wingW, 4.04, 0.40, side * (doorHalf + wingW * 0.5), PLINTH_H + 2.02, 0.20));
        const [dx, dz] = at(frame, side * (frame.len * 0.5 - 0.1), -0.1);
        targetCol.add(whiteMat, placedCylinder(1.72, 1.72, topY - PLINTH_H + 0.35, dx, PLINTH_H, dz, 16));
      }
      targetCol.add(warmRedMat, frameBox(frame, porticos.xiangzhang.doorW + 0.4, 1.15, 0.40, 0, 4.35, 0.20));
    } else if (b.id === 'liujiao') {
      spawn = buildEntrance(targetCol, frame, grand!, { ...mats, canopy: warmRedMat, pillar: warmRedMat }, topY);
      const frameV = porticos.liujiao.depth - 0.7;
      for (const lx of [-5.7, -1.9, 1.9, 5.7]) {
        targetCol.add(warmRedMat, frameBox(frame, 0.62, 4.15, 0.68, lx, 6.88, frameV));
      }
      targetCol.add(warmRedMat, frameBox(frame, 13.25, 0.72, 0.76, 0, 8.95, frameV));
      targetCol.add(creamMat, frameBox(frame, 3.85, 3.15, 0.34, 0, 6.95, frameV + 0.06));
    } else if (b.id === 'erjiao') {
      spawn = buildEntrance(targetCol, frame, grand!, { ...mats, canopy: warmRedMat, pillar: darkPlinthMat }, topY);
    } else {
      const spec: EntranceSpec =
        grand ??
        (named
          ? { doorW: Math.min(12, Math.max(6, frame.len * 0.3)), canopyW: Math.min(15, Math.max(8, frame.len * 0.36)), depth: 3.6, canopyY: 5.0, canopyThick: 0.6, columns: 2, pillarW: 0.6, sign: b.name.split(/[（(]/)[0].slice(0, 9) }
          : { doorW: 3.4, canopyW: 5.4, depth: 2.0, canopyY: 4.0, canopyThick: 0.3, columns: 0, pillarW: 0 });
      if (b.partOf || frame.len < 4.8) spawn = at(frame, 0, 2.6);
      else if (b.style === 'utility' || b.levels === 1) {
        spawn = buildEntrance(targetCol,frame,{doorW:2.5,canopyW:4,canopyY:3.15,depth:1.3,
          canopyThick:.32,columns:0,pillarW:0},plainMats,topY);
      } else spawn = buildEntrance(targetCol, frame, spec, named ? mats : plainMats, topY);
    }
    if (spawnBlocked(spawn, b, buildings, lake)) {
      const near = net.index.nearest(frame.x, frame.z);
      spawn = near ? [near.x, near.z] : [cx, cz];
    }
    entrances.push([frame.x + Math.sin(frame.rot) * 2, frame.z + Math.cos(frame.rot) * 2]);

    const roofY = b.id === college.annexNorth ? college.pergola.northTop
      : b.id === college.annexSouth ? college.pergola.southTop
      : b.id === 'west-lib-main' ? 29.85
      : topY + (b.id === 'yijiao' ? 6 : roof === 'flat' ? (b.id==='wenyuan'?5.1:1.8) : 5.5);
    const collider: ColliderPoly = { poly, maxY: roofY, label: b.name };
    // 漫游、降落、镜头和 A* 共用这一份完整列表，地标的拾取代理不负责阻挡。
    colliders.push(collider);
    if (!named) continue;
    // 拾取代理 = 墙体 + 封顶（俯视也能点中）
    const local: Poly = poly.map((p) => [p[0] - cx, p[1] - cz]);
    const pieces = [wallGeometry(local, PLINTH_H, topY), polygonGeometry(local, [], topY).toNonIndexed()];
    const bodies = [collider];
    if (b.id === 'jiaoyuan') {
      const tower = [2, 3, 4, 5].map(i=>local[i]);
      const maxY = college.tower.crownHeight+.2;
      const body = {poly: [2, 3, 4, 5].map(i=>poly[i]), maxY, label:'教苑楼 A 座'};
      colliders.push(body);
      bodies.push(body);
      pieces.push(wallGeometry(tower,topY,maxY), polygonGeometry(tower,[],maxY).toNonIndexed());
    }
    const hit = mergeAll(pieces)!;
    const loop = offsetPolygon(poly, 1.5);
    loop.push(loop[0]);
    const ring = outlineMesh(loop, 0.9, Y.paving + 0.22, [cx, cz]);
    const anchor = new THREE.Vector3(frame.x + Math.sin(frame.rot) * 1.5, topY + 3, frame.z + Math.cos(frame.rot) * 1.5);
    makeLandmark(poi!, [cx, cz], hit, ring, anchor, spawn, [frame.x, frame.z], bodies);
  }

  // 主楼和附楼共用搜索项与入口，拾取和描边均覆盖完整建筑群。
  for (const b of buildings) {
    if (!b.partOf) continue;
    const owner = landmarks.find(lm => lm.id === b.partOf);
    if (!owner) continue;
    const origin: Pt = [owner.group.position.x, owner.group.position.z];
    const local: Poly = b.polygon.map(([x,z])=>[x-origin[0],z-origin[1]]);
    const h = b.id === college.annexNorth ? college.pergola.northTop
      : b.id === college.annexSouth ? college.pergola.southTop : PLINTH_H + b.height;
    const hit = mergeAll([wallGeometry(local,0,h),polygonGeometry(local,[],h)])!;
    const proxy = new THREE.Mesh(hit,invisibleMat);
    proxy.userData.buildingId = owner.id;
    owner.group.add(proxy);
    owner.hitMeshes.push(proxy);
    const loop = offsetPolygon(local,.95);
    loop.push(loop[0]);
    const ring = owner.highlightRing;
    ring.geometry = mergeAll([ring.geometry,ribbonGeometry(loop,.9,0,Y.paving+.22)])!;
    const body = colliders.find(c=>'poly' in c && c.poly===b.polygon);
    if (body) owner.colliders.push(body);
  }

  // ---------- 一教：北侧次入口 ----------
  {
    const yijiao = buildings.find((b) => b.id === 'yijiao');
    if (yijiao) {
      const north = chooseEntrance(yijiao, buildings, net, lake, [-142, -36]);
      entrances.push(
        buildEntrance(
          collectorFor(yijiao),
          north,
          { doorW: 8, canopyW: 18, depth: 4.4, canopyY: 6.2, canopyThick: 1.1, columns: 4, pillarW: 0.9 },
          mats,
          PLINTH_H + 4 * FACADE_STYLES.yijiao.floor
        )
      );
    }
  }

  // ---------- 校园纪念物（全景辨认形态，结合可用地块布置） ----------
  buildMonuments(shared, colliders);

  shared.flush(group, true);
  for (const [id, col] of isolatedCollectors) {
    const sub = new THREE.Group();
    sub.name = `legacy-${id}`;
    col.flush(sub, true);
    group.add(sub);
    legacyVisualById.set(id, sub);
  }
  details.finish();

  // ---------- 校门 / 学思湖 / 操场 POI：不可见拾取体 + 描边 ----------
  for (const poi of CAMPUS_BUILDINGS) {
    const spawn: [number, number] = [poi.roamSpawn[0], poi.roamSpawn[2]];
    const gate = GATE_OPENINGS.find((g) => g.id === poi.id);
    if (gate) {
      const rot = -Math.atan2(gate.dirZ, gate.dirX);
      const h = gate.id === 'gate-west' ? poi.size[1] : 7;
      const proxy = new THREE.Mesh(placedBox(gate.width, h, 2.5, 0, h/2, 0, rot), invisibleMat);
      proxy.userData.buildingId = poi.id;
      const half = gate.width / 2;
      const ring = outlineMesh(
        [
          [-Math.cos(rot) * half, Math.sin(rot) * half],
          [Math.cos(rot) * half, -Math.sin(rot) * half],
        ],
        1.0,
        Y.road + 0.2,
        [0, 0]
      );
      const g = new THREE.Group();
      g.position.set(gate.x, 0, gate.z);
      g.add(proxy, ring);
      group.add(g);
      landmarks.push({ id: poi.id, data: poi, group: g, hitMeshes: [proxy], colliders: [], labelAnchor: new THREE.Vector3(gate.x, h+.5, gate.z), highlightRing: ring, spawn, entrance: null });
    } else if (poi.id === 'xuesi-lake' || OSM_CAMPUS.pitches.some(p=>p.id===poi.id)) {
      const outline: Pt[] = poi.id === 'xuesi-lake' ? lake : (OSM_CAMPUS.pitches.find((p) => p.id === poi.id)?.polygon ?? []);
      if (outline.length < 3) continue;
      const c = polygonCentroid(outline);
      const proxy = new THREE.Mesh(polygonGeometry(outline.map((p) => [p[0] - c[0], p[1] - c[1]]), [], 0.6), invisibleMat);
      proxy.userData.buildingId = poi.id;
      const loop = offsetPolygon(outline, 1.0);
      loop.push(loop[0]);
      const ring = outlineMesh(loop, 1.2, Y.paving + 0.2, c);
      const g = new THREE.Group();
      g.position.set(c[0], 0, c[1]);
      g.add(proxy, ring);
      group.add(g);
      landmarks.push({ id: poi.id, data: poi, group: g, hitMeshes: [proxy], colliders: [], labelAnchor: new THREE.Vector3(c[0], poi.id === 'xuesi-lake' ? 9 : 7, c[1]), highlightRing: ring, spawn, entrance: null });
    } else if (!landmarks.some(lm=>lm.id===poi.id)) {
      const [x,z]=poi.position;
      const local:Pt[]=Array.from({length:25},(_,i)=>[2.6*Math.cos(i*Math.PI/12),2.6*Math.sin(i*Math.PI/12)]);
      const ring=outlineMesh(local,.4,Y.road+.18,[0,0]);
      makeLandmark(poi,[x,z],placedBox(3.1,3.4,2.1,0,1.7,0),ring,new THREE.Vector3(x,4.3,z),spawn,[x,z],[]);
    }
  }

  const setLegacyVisible = (id: string, visible: boolean): void => {
    const sub = legacyVisualById.get(id);
    if (sub) sub.visible = visible;
  };

  const update = (): void => {
  };

  return { group, landmarks, colliders, entrances, nightEmissive, setLegacyVisible, update };
}
