import * as THREE from 'three';
import westGate from '../../assets-src/landmarks/gate-west.spec.json';
import { OSM_CAMPUS } from '../data/campusData';
import { BIKE_SHEDS, BULLETIN_BOARDS, GATE_OPENINGS, ONE_WAY_ROADS, ROAD_SIGNS, type PropPoint } from '../data/campusRoads';
import { CURB_WIDTH, getRoadNetwork, type PreparedRoad } from '../data/roadNetwork';
import type { Collider, ColliderObb } from '../types/campus';
import { makeRng, offsetPolygon, pointInPolygon, signedDistToPolygon } from '../utils/geo';
import { Collector, Y } from './ground';
import { mergeAll, placedBox, placedCylinder } from './meshUtils';
import {
  createBoundaryBrickMaterial,
  createFoliageMaterial,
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
  const bikeMat = new THREE.MeshStandardMaterial({ vertexColors:true, roughness: .55, metalness: .26 });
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
      if (x>-298 && x<-283 && z>-161 && z<-123) continue; // 保留图书馆门前和题名石前的净空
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
  // ---------- 校门 ----------
  const gateGroups = new Map<string, THREE.Group>();
  for (const gate of GATE_OPENINGS) {
    if (gate.structure === 'none') continue;
    const gSolid = new Collector(), gLit = new Collector();
    const gTarget = new THREE.Group();
    gTarget.name = `legacy-${gate.id}`;
    group.add(gTarget);
    gateGroups.set(gate.id, gTarget);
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
      const {piers,pierWidth:w,pierDepth:d,span,clearance,beamBottom:base,height,plinth}=westGate;
      const [inner,middle,end]=piers;
      const mid=(middle+end)/2, screenW=end-middle-w;
      beam(stoneMat,span,height-base,2.18,0,(height+base)/2);
      beam(stoneMat,middle*2,base-clearance,1.36,0,(base+clearance)/2);
      barrier(0,span,2.32,height+.11,base-.14);
      barrier(0,middle*2,1.76,base,clearance);
      const plaques=Array.from('上海师范大学',char=>createSignboardMaterial(char,'#292728','#e5c688',256,256));
      const red=new THREE.MeshStandardMaterial({color:0xb31919,emissive:0xf7150c,emissiveIntensity:1.35});
      const hedge=new THREE.MeshStandardMaterial({color:0x40602d,roughness:.96});
      // These street fixtures stay visible when the detailed architectural mesh loads.
      const fixture=(mat:THREE.Material,w:number,h:number,d:number,u:number,y:number,v:number,tilt=0)=>{
        const [x,z]=local(gate.x,gate.z,faceRot,u,v);
        solid.add(mat,new THREE.BoxGeometry(w,h,d).rotateZ(tilt).rotateY(faceRot).translate(x,y,z));
      };
      const obstacle=(u:number,v:number,w:number,d:number,h:number,label:string)=>{
        const [x,z]=local(gate.x,gate.z,faceRot,u,v);
        colliders.push(obb(x,z,w/2,d/2,faceRot,h,label));
      };
      for(const side of [-1,1]) {
        plaques.forEach((mat,i)=>{
          const [x,z]=local(gate.x,gate.z,faceRot,side*(i-2.5)*1.46,side*.79);
          addPlate(gTarget,mat,x,7.61,z,1.24,1.26,faceRot+(side<0?Math.PI:0));
        });
        for(const u of piers) {
          beam(stoneMat,w,base,d,u*side,base/2);
          beam(darkStoneMat,w+.09,.78,d+.12,u*side,.39);
          barrier(u*side,w+.09,d+.12,base);
        }
        beam(darkStoneMat,screenW,plinth,1.21,side*mid,plinth/2);
        for(let k=0;k<=10;k++) {
          beam(whiteMat,.16,base-plinth,.6,side*(mid+screenW*(k/10-.5)),(base+plinth)/2);
          beam(whiteMat,screenW,.16,.6,side*mid,plinth+(base-plinth)*k/10);
        }
        barrier(mid*side,screenW,1.4,base);
        const [lx,lz]=local(gate.x,gate.z,faceRot,side*6.7,0);
        lit.add(lampMat,placedBox(.94,.09,.46,lx,clearance-.04,lz,faceRot));
        pools.push(new THREE.CircleGeometry(2.65,18).rotateX(-Math.PI/2).translate(lx,Y.road+.035,lz));
        fixture(darkStoneMat,screenW-.15,.38,.74,side*mid,.2,.99);
        fixture(hedge,screenW-.32,.43,.66,side*mid,.56,.99);
        obstacle(side*mid,1,screenW-.15,.76,.8,'门侧花池');

        // Folded stainless-steel gate. The central opening and both side paths remain clear.
        for(let k=0;k<5;k++){
          const u=side*(inner-.55-.18*k);
          fixture(lightSteelMat,.042,1.39,.065,u,.85,.26);
          const [x,z]=local(gate.x,gate.z,faceRot,u,.26);
          solid.add(steelMat,new THREE.CylinderGeometry(.083,.083,.09,10)
            .rotateX(Math.PI/2).rotateY(faceRot).translate(x,.157,z));
          if(k===4) break;
          fixture(steelMat,.185,.055,.075,u-side*.09,1.53,.26);
          for(const y of [.51,1.14]) for(const dir of [-1,1])
            fixture(lightSteelMat,.032,.69,.027,u-side*.09,y,.32+dir*.021,dir*.27);
        }
        obstacle(side*(inner-.90),.28,.89,.3,1.57,'伸缩门');

        // The two narrow signal poles and their visors in photo 63478.
        const u=side*10.35, v=3.12;
        const [x,z]=local(gate.x,gate.z,faceRot,u,v);
        solid.add(lightSteelMat,placedCylinder(.057,.083,4.85,x,Y.walk,z,10));
        solid.add(steelMat,placedCylinder(.135,.17,.34,x,Y.walk,z,10));
        obstacle(u,v,.32,.32,4.94,'正门信号灯');
        for(const [y,n,r] of [[3.99,3,.171],[2.45,2,.12]]) {
          fixture(steelMat,2.86*r,2.62*n*r,.24,u,y,v+.18);
          for(let k=0;k<n;k++){
            const dy=y+((n-1)/2-k)*r*2.52;
            const [cx,cz]=local(gate.x,gate.z,faceRot,u,v+.313);
            const lens=new THREE.CircleGeometry(r,18).rotateY(faceRot).translate(cx,dy,cz);
            lit.add(k===0?red:bikeMat,lens);
            fixture(steelMat,r*2.38,.034,.22,u,dy+r*1.11,v+.39);
          }
        }
      }
      footprints.push({cx:gate.x,cz:gate.z,hx:18,hz:3.6,rotY:faceRot});
      gSolid.flush(gTarget, true);
      gLit.flush(gTarget, false);
      continue;
    }
    const main = gate.structure === 'main';
    const ped = gate.structure === 'pedestrian';
    const pierW = main ? 1.6 : ped ? .72 : 1.1;
    const pierH = main ? 5.4 : ped ? 3.15 : 4.05;
    const half = main ? 15.8 : gate.width/2+pierW*.35;
    for (const side of [-1, 1] as const) {
      const [px, pz] = local(gate.x, gate.z, rot, side*half, 0);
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
    // 桂林路 81 号门局部坐标 (u,v) 对应建模时的 (Y,X)，附属门对应 (X,-Y)。
    const part=(mat:THREE.Material,u:number,v:number,y:number,w:number,h:number,d:number)=>{
      const [x,z]=local(gate.x,gate.z,rot,u,v);
      gSolid.add(mat,placedBox(w,h,d,x,y,z,rot));
    };
    const block=(u:number,v:number,w:number,d:number,h:number,label:string,minY=0)=>{
      const [x,z]=local(gate.x,gate.z,rot,u,v);
      colliders.push({...obb(x,z,w/2,d/2,rot,h,label),minY});
    };
    if (!main) {
      const beamH=ped ? .52 : .72, width=gate.width+pierW*2+.5;
      const y=pierH-.06-beamH/2;
      part(stoneMat,0,0,y,width,beamH,.58);
      block(0,0,width,.58,pierH,'门梁',pierH-.06-beamH);
      addPlate(gTarget,createSignboardMaterial(gate.name,'#2b2f36','#f1e6c8',512,96),
        gate.x+ox*.31,y,gate.z+oz*.31,Math.min(5.4,width*.68),beamH*.82,faceRot);
      const leaf=ped?1.45:1.85;
      for(const side of [-1,1]){
        const u=side*(half-pierW/2-leaf/2);
        for(const h of [.28,2.05]) part(steelMat,u,0,h,leaf,.08,.08);
        for(let i=-2;i<=2;i++) part(steelMat,u+i*(leaf-.16)/4,0,1.16,.06,1.82,.06);
        block(u,0,leaf,.08,2.1,'门侧栅栏');
      }
    } else {
      part(darkStoneMat,-20.4,0,.16,6.8,.32,1.05);
      part(stoneMat,-20.4,0,.98,6.4,1.35,.56);
      const [sx,sz]=local(gate.x,gate.z,rot,-20.4,.3);
      addPlate(gTarget,createSignboardMaterial('上海师范大学','#efe8da','#9b1b1b',1024,200),sx,1,sz,5.8,.96,faceRot);
      block(-20.4,0,6.8,1.05,1.66,'校名石');
    }
    const gw=main?3.2:ped?2.1:2.9, gd=main?2.8:ped?1.9:2.5, gh=ped?2.45:2.7;
    const gu=main?17.6:-(half+pierW/2+1.85), gv=main?-2.4:1.65;
    part(stoneMat,gu,gv,gh/2,gw,gh,gd);
    part(darkStoneMat,gu,gv,gh+.12,gw+.5,.22,gd+.5);
    part(glassMat,gu,gv,1.55,gw+.06,1.05,gd*.58);
    block(gu,gv,gw,gd,gh+.3,'门卫室');
    if(!ped){
      const u=main?11:1.2-half, v=main?-3.2:2.2, h=main?4.6:3.6;
      part(steelMat,u,v,.55,.32,1.1,.32);
      part(whiteMat,u,v,1.1+h/2,.1,h,.1);
      block(u,v,.32,.32,1.1+h,'道闸');
    }
    gSolid.flush(gTarget,true);
    gLit.flush(gTarget,false);
    footprints.push({ cx: gate.x, cz: gate.z, hx: gate.width / 2 + 9, hz: 6, rotY: rot });
  }

  const lightPools = mergeAll(pools);
  if (lightPools) {
    const mesh = new THREE.Mesh(lightPools, poolMaterial);
    mesh.renderOrder = 5;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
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

  // ---------- 自行车棚（弧形蓝色半透明顶棚 + 钢拱肋，参考全景 64290） ----------
  const bluePolyMat = new THREE.MeshStandardMaterial({
    color: 0x3b7db8,
    roughness: 0.28,
    metalness: 0.15,
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
  });
  const bikeSpots: Array<{ x: number; z: number; rot: number }> = [];
  for (const shed of BIKE_SHEDS) {
    const rot = roadRotation(net, shed);
    if (rot === null) continue;
    const sx = shed.x;
    const sz = shed.z;
    solid.add(darkStoneMat,placedBox(12.1,.07,3.92,sx,.039,sz,rot));
    for(let k=-5;k<=5;k++){
      const [px,pz]=local(sx,sz,rot,k*.82,0);
      solid.add(stoneMat,placedBox(.037,.008,2.35,px,.076,pz,rot));
    }
    const arch = new THREE.CylinderGeometry(2.3, 2.3, 12.0, 12, 1, true, Math.PI * 0.25, Math.PI * 0.5);
    arch.rotateZ(Math.PI / 2);
    arch.scale(1, 0.38, 1.0);
    arch.rotateY(rot);
    arch.translate(sx, 1.78, sz);
    solid.add(bluePolyMat, arch);
    for(const lx of [-5.96,-4,-2,0,2,4,5.96]){
      const rib=new THREE.TorusGeometry(2.3,.032,5,18,Math.PI/2);
      rib.rotateZ(Math.PI/4).rotateY(Math.PI/2).scale(1,.38,1);
      const [x,z]=local(sx,sz,rot,lx,0);
      solid.add(lightSteelMat,rib.rotateY(rot).translate(x,1.78,z));
    }
    for(const dz of [-1.62,1.62]){
      const [x,z]=local(sx,sz,rot,0,dz);
      solid.add(lightSteelMat,placedBox(12.08,.095,.09,x,2.395,z,rot));
    }
    for (const lx of [-5.6, 0, 5.6]) {
      const [rx, rz] = local(sx, sz, rot, lx, 0);
      solid.add(steelMat, placedBox(0.12, 0.12, 4.1, rx, 2.48, rz, rot));
      for (const lz of [-1.8, 1.8]) {
        const [wx, wz] = local(sx, sz, rot, lx, lz);
        solid.add(steelMat, placedCylinder(0.085, 0.085, 2.45, wx, Y.grass, wz, 8));
      }
    }
    for (let i = 0; i < 12; i++) {
      const [bx, bz] = local(sx, sz, rot, i * .82 - 4.52, Math.sin(i*17+sx)*.23);
      bikeSpots.push({ x: bx, z: bz, rot: rot + Math.PI / 2 + Math.cos(i*13.8+sx)*.12 });
    }
    colliders.push(obb(sx, sz, 6.1, 2.1, rot, 2.4, '自行车棚'));
    footprints.push({ cx: sx, cz: sz, hx: 6.4, hz: 2.5, rotY: rot });
  }
  // 每个车棚独立裁剪，远处只保留车轮与主梁，复用同一对几何体。
  const cycleDetail=bikeGeometry(),cycleBasic=bikeGeometry(true);
  for(let start=0;start<bikeSpots.length;start+=12) {
    const row=bikeSpots.slice(start,start+12);
    const bikes=new THREE.InstancedMesh(cycleDetail,bikeMat,row.length);
    const far=new THREE.InstancedMesh(cycleBasic,bikeMat,row.length);
    const lod=new THREE.LOD();
    lod.position.set((row[0].x+row[11].x)/2,0,(row[0].z+row[11].z)/2);
    const m = new THREE.Matrix4();
    const finishes=[0x86bacc,0xf9f3df,0xffba6c,0xa3b0bc,0x94cbaa,0xe2e3ea];
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    row.forEach((b, i) => {
      q.setFromAxisAngle(up, b.rot);
      one.setScalar(.91+.09*Math.abs(Math.sin(i*17)));
      bikes.setColorAt(i,new THREE.Color(finishes[(i*7+Math.floor(i/3))%finishes.length]));
      m.compose(new THREE.Vector3(b.x,.075,b.z).sub(lod.position),q,one);
      bikes.setMatrixAt(i, m);
    });
    bikes.castShadow=true;
    far.instanceMatrix=bikes.instanceMatrix;
    far.instanceColor=bikes.instanceColor;
    lod.addLevel(bikes,0);
    lod.addLevel(far,60,.12);
    group.add(lod);
  }

  // ---------- 香樟苑东广场：报刊亭（圆角两级砖台+红蓝檐篷）+ 5 组树荫黄伞餐饮桌椅 + 北侧花岗岩台阶（参考全景 64290） ----------
  {
    const parasolMat = new THREE.MeshStandardMaterial({ color: 0xf2c229, roughness: 0.62, side: THREE.DoubleSide });
    const parasolTrimMat = new THREE.MeshStandardMaterial({ color: 0xdfb01e, roughness: 0.68, side: THREE.DoubleSide });
    const kioskRedMat = new THREE.MeshStandardMaterial({ color: 0xb82e24, roughness: 0.52 });
    const kioskBlueMat = new THREE.MeshStandardMaterial({ color: 0x2c6fa8, roughness: 0.45 });
    const steelBinMat = createMetalMaterial(0x9ea5ab, 0.35, 0.68);
    // 报刊亭移至东南角外侧，避免挡住 xz-corner 门廊视角（参考 64290/right.jpg）
    const kx = -269.4, kz = 107.4, krot = -0.15;
    if (pointFree(kx, kz)) {
      // 两级圆角浅灰砖台
      solid.add(stoneMat, placedBox(5.2, 0.14, 3.6, kx, Y.paving + 0.07, kz, krot));
      solid.add(stoneMat, placedBox(4.7, 0.14, 3.1, kx, Y.paving + 0.21, kz, krot));
      const [rx, rz] = local(kx, kz, krot, 2.55, 0);
      solid.add(stoneMat, placedCylinder(1.75, 1.75, 0.14, rx, Y.paving, rz, 14));
      solid.add(stoneMat, placedCylinder(1.5, 1.5, 0.14, rx, Y.paving + 0.14, rz, 14));
      // 报刊亭白灰砖主体 + 红顶蓝底弧檐 + 退进售卖窗
      solid.add(whiteMat, placedBox(3.5, 2.42, 2.25, kx, Y.paving + 1.49, kz, krot));
      solid.add(darkStoneMat, placedBox(3.56, 0.32, 2.30, kx, Y.paving + 0.44, kz, krot));
      solid.add(kioskBlueMat, placedBox(4.15, 0.12, 2.95, kx, Y.paving + 2.66, kz, krot));
      solid.add(kioskRedMat, placedBox(4.25, 0.26, 3.05, kx, Y.paving + 2.85, kz, krot));
      solid.add(glassMat, placedBox(2.55, 1.15, 2.32, kx, Y.paving + 1.62, kz, krot));
      for (const mxk of [-0.85, 0, 0.85]) {
        const [pmx, pmz] = local(kx, kz, krot, mxk, 1.17);
        solid.add(steelMat, placedBox(0.05, 1.15, 0.05, pmx, Y.paving + 1.62, pmz, krot));
      }
      const [cxk, czk] = local(kx, kz, krot, 0, 1.18);
      solid.add(steelMat, placedBox(2.65, 0.08, 0.38, cxk, Y.paving + 1.04, czk, krot));
      colliders.push(obb(kx, kz, 2.0, 1.35, krot, 3.0, '校园报刊亭'));
      footprints.push({ cx: kx, cz: kz, hx: 2.8, hz: 2.0, rotY: krot });
    }
    // 东南角不锈钢圆桶垃圾箱
    const bx = -270.8, bz = 98.8;
    if (pointFree(bx, bz)) {
      solid.add(steelBinMat, placedCylinder(0.24, 0.22, 0.82, bx, Y.paving, bz, 14));
      solid.add(darkStoneMat, placedCylinder(0.26, 0.26, 0.06, bx, Y.paving + 0.82, bz, 14));
      footprints.push({ cx: bx, cz: bz, hx: 0.4, hz: 0.4, rotY: 0 });
    }
    // 北侧餐饮台地三级深色花岗岩边缘（让开 z=93 正东视廊与主通道）
    const stepX = -258.5, stepZ = 86.2, stepRot = -0.38;
    for (let s = 0; s < 3; s++) {
      const [sx, sz] = local(stepX, stepZ, stepRot, 0, s * 0.36);
      solid.add(darkStoneMat, placedBox(11.6, 0.11 * (3 - s), 0.36, sx, Y.paving + 0.055 * (3 - s), sz, stepRot));
    }
    // 5 组树荫黄伞餐饮桌椅整齐排布在东北侧台地，完全让开 z=93 东门视线
    const umbrellaSpots: Array<[number, number]> = [
      [-264.5, 83.2],
      [-261.2, 84.8],
      [-257.8, 86.2],
      [-254.5, 87.6],
      [-251.2, 88.9],
    ];
    for (const [ux, uz] of umbrellaSpots) {
      if (!pointFree(ux, uz)) continue;
      solid.add(steelMat, placedCylinder(0.04, 0.04, 2.38, ux, Y.paving, uz, 8));
      const cone = new THREE.ConeGeometry(1.38, 0.50, 12);
      cone.translate(ux, Y.paving + 2.38, uz);
      solid.add(parasolMat, cone);
      const valance = new THREE.CylinderGeometry(1.38, 1.38, 0.14, 12, 1, true);
      valance.translate(ux, Y.paving + 2.08, uz);
      solid.add(parasolTrimMat, valance);
      solid.add(woodMat, placedCylinder(0.64, 0.64, 0.06, ux, Y.paving + 0.72, uz, 10));
      solid.add(woodMat, placedCylinder(0.08, 0.14, 0.72, ux, Y.paving, uz, 6));
      for (const side of [-1, 1]) {
        const [bxp, bzp] = local(ux, uz, -0.35, 0, side * 0.88);
        solid.add(woodMat, placedBox(1.18, 0.06, 0.28, bxp, Y.paving + 0.44, bzp, -0.35));
        for (const lx of [-0.42, 0.42]) {
          const [lxp, lzp] = local(bxp, bzp, -0.35, lx, 0);
          solid.add(steelMat, placedBox(0.06, 0.44, 0.24, lxp, Y.paving + 0.22, lzp, -0.35));
        }
      }
      colliders.push(obb(ux, uz, 0.7, 0.7, 0, 2.4, '户外餐饮遮阳伞'));
      footprints.push({ cx: ux, cz: uz, hx: 1.5, hz: 1.5, rotY: 0 });
    }
  }

  // ---------- 六教商学院南前坪：木栈道 + 2 组青绿遮阳伞木桌椅（参考全景 64283） ----------
  {
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x8b6245, roughness: 0.86 });
    const tealMat = new THREE.MeshStandardMaterial({ color: 0x2b7e82, roughness: 0.64, side: THREE.DoubleSide });
    const ljRot = 0.155; // 平行 e3 墙面，local +z 指向外法线 (0.155, 0.988)
    const ljPt = (u: number, v: number): [number, number] => [28.955 - 0.988 * u + 0.155 * v, -53.485 + 0.155 * u + 0.988 * v];
    const [dx, dz] = ljPt(0, 8.2);
    if (pointFree(dx, dz)) {
      solid.add(deckMat, placedBox(4.2, 0.05, 7.6, dx, Y.paving + 0.025, dz, ljRot));
      for (const side of [-1, 1]) {
        solid.add(darkStoneMat, placedBox(0.10, 0.06, 7.6, ljPt(side * 2.1, 8.2)[0], Y.paving + 0.03, ljPt(side * 2.1, 8.2)[1], ljRot));
      }
    }
    for (const u of [-6.0, 6.0]) {
      const [ux, uz] = ljPt(u, 7.4);
      if (!pointFree(ux, uz)) continue;
      solid.add(steelMat, placedCylinder(0.04, 0.04, 2.38, ux, Y.paving, uz, 8));
      const cone = new THREE.ConeGeometry(1.42, 0.48, 8);
      cone.translate(ux, Y.paving + 2.38, uz);
      solid.add(tealMat, cone);
      solid.add(woodMat, placedBox(1.5, 0.06, 0.85, ux, Y.paving + 0.72, uz, ljRot));
      for (const s of [-1, 1]) {
        const [bxp, bzp] = ljPt(u, 7.4 + s * 0.78);
        solid.add(woodMat, placedBox(1.45, 0.06, 0.28, bxp, Y.paving + 0.44, bzp, ljRot));
        for (const lx of [-0.52, 0.52]) {
          const [lxp, lzp] = ljPt(u + lx, 7.4 + s * 0.78);
          solid.add(steelMat, placedBox(0.06, 0.44, 0.24, lxp, Y.paving + 0.22, lzp, ljRot));
        }
      }
      colliders.push(obb(ux, uz, 0.9, 0.9, ljRot, 2.4, '商学院庭院遮阳伞'));
      footprints.push({ cx: ux, cz: uz, hx: 1.5, hz: 1.5, rotY: ljRot });
    }
  }

  // ---------- 学思湖门口迎客石碑 + 湖畔双球欧式园灯（参考全景 64286） ----------
  {
    const lakeMarkers: Array<{ x: number; z: number; rot: number }> = [
      { x: 279.0, z: -51.5, rot: 0.25 },
      { x: 273.5, z: 54.0, rot: -1.35 },
    ];
    const lakeSignMat = createSignboardMaterial('学  思  湖', '#3a3531', '#e8c468', 512, 128);
    for (const m of lakeMarkers) {
      if (!pointFree(m.x, m.z)) continue;
      solid.add(darkStoneMat, placedBox(3.2, 0.26, 0.9, m.x, Y.paving + 0.13, m.z, m.rot));
      solid.add(stoneMat, placedBox(2.8, 1.35, 0.48, m.x, Y.paving + 0.92, m.z, m.rot));
      const nx = Math.sin(m.rot), nz = Math.cos(m.rot);
      addPlate(group, lakeSignMat, m.x + nx * 0.26, Y.paving + 0.96, m.z + nz * 0.26, 2.4, 0.62, m.rot);
      addPlate(group, lakeSignMat, m.x - nx * 0.26, Y.paving + 0.96, m.z - nz * 0.26, 2.4, 0.62, m.rot + Math.PI);
      colliders.push(obb(m.x, m.z, 1.6, 0.45, m.rot, 1.65, '学思湖景石'));
      footprints.push({ cx: m.x, cz: m.z, hx: 1.8, hz: 0.8, rotY: m.rot });
    }
    const parkLampCoords: Array<[number, number]> = [
      [276, -42], [274, -12], [273, 20], [285, 45], [306, 44], [322, 16], [295, -52], [302, -16],
    ];
    for (const [lx, lz] of parkLampCoords) {
      if (!pointFree(lx, lz)) continue;
      solid.add(steelMat, placedCylinder(0.055, 0.085, 3.2, lx, Y.paving, lz, 8));
      solid.add(steelMat, placedBox(0.68, 0.06, 0.06, lx, Y.paving + 3.18, lz, 0));
      for (const sx of [-0.30, 0.30]) {
        const g = new THREE.SphereGeometry(0.16, 10, 8);
        g.translate(lx + sx, Y.paving + 3.34, lz);
        lit.add(lampMat, g);
      }
      footprints.push({ cx: lx, cz: lz, hx: 0.45, hz: 0.45, rotY: 0 });
    }
  }

  // ---------- 桂林路公交站台 + 四校门内校园导览图牌 ----------
  {
    const busStops: Array<{ x: number; z: number; rot: number; label: string }> = [
      { x: 74.2, z: -98.0, rot: -1.44, label: '桂林路漕宝路 · 校门站' },
      { x: 96.5, z: -2.0, rot: 1.70, label: '桂林路钦州南路 · 东门站' },
    ];
    for (const bs of busStops) {
      if (!pointFree(bs.x, bs.z)) continue;
      solid.add(steelMat, placedBox(5.2, 0.10, 1.5, bs.x, Y.walk + 2.45, bs.z, bs.rot));
      for (const lx of [-2.3, 2.3]) {
        const [px, pz] = local(bs.x, bs.z, bs.rot, lx, -0.45);
        solid.add(steelMat, placedCylinder(0.06, 0.06, 2.45, px, Y.walk, pz, 8));
      }
      solid.add(glassMat, placedBox(4.4, 1.8, 0.08, bs.x, Y.walk + 1.25, bs.z, bs.rot));
      solid.add(woodMat, placedBox(2.4, 0.08, 0.42, bs.x, Y.walk + 0.46, bs.z, bs.rot));
      addPlate(group, createSignboardMaterial(bs.label, '#1c4480', '#ffffff', 512, 96), bs.x, Y.walk + 2.28, bs.z, 2.4, 0.36, bs.rot);
      colliders.push(obb(bs.x, bs.z, 2.6, 0.8, bs.rot, 2.5, '公交站台'));
      footprints.push({ cx: bs.x, cz: bs.z, hx: 2.8, hz: 1.0, rotY: bs.rot });
    }
    const mapBoardMat = createSignboardMaterial('上海师范大学徐汇校区导览图', '#7c2f25', '#f5e6c8', 512, 160);
    for (const [mx, mz, mrot] of [
      [58.0, -34.5, 0.2],
      [142.0, -45.5, -0.2],
      [-482.0, 206.5, 0.1],
      [334.0, 226.0, 0.35],
    ] as Array<[number, number, number]>) {
      if (!pointFree(mx, mz)) continue;
      for (const lx of [-1.0, 1.0]) {
        const [px, pz] = local(mx, mz, mrot, lx, 0);
        solid.add(steelMat, placedBox(0.10, 2.1, 0.10, px, Y.walk + 1.05, pz, mrot));
      }
      solid.add(darkStoneMat, placedBox(2.2, 1.25, 0.14, mx, Y.walk + 1.45, mz, mrot));
      const nx = Math.sin(mrot), nz = Math.cos(mrot);
      addPlate(group, mapBoardMat, mx + nx * 0.08, Y.walk + 1.45, mz + nz * 0.08, 2.0, 1.08, mrot);
      colliders.push(obb(mx, mz, 1.15, 0.25, mrot, 2.1, '校园导览图'));
      footprints.push({ cx: mx, cz: mz, hx: 1.3, hz: 0.5, rotY: mrot });
    }
  }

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
    const binMat=createMetalMaterial(0x305448,.61,.28);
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
      // 正向岸线的局部 +z 朝水，靠背后倾并由腿架向上连续支撑。
      const slat=(mat:THREE.Material,u:number,y:number,v:number,w:number,h:number,d:number,lean=0)=>{
        const [px,pz]=local(x,z,rot,u,v);
        solid.add(mat,new THREE.BoxGeometry(w,h,d).rotateX(lean).rotateY(rot).translate(px,Y.paving+y,pz));
      };
      for(let j=0;j<5;j++) slat(woodMat,0,.444,j*.102-.2,1.84,.046,.091);
      for(let j=0;j<3;j++) slat(woodMat,0,.59+j*.126,-.218-j*.023,1.84,.111,.04,-.18);
      for(const u of [-.69,.69]){
        slat(steelMat,u,.39,0,.062,.066,.53);
        slat(steelMat,u,.04,0,.113,.072,.54);
        slat(steelMat,u,.22,.15,.065,.35,.07);
        slat(steelMat,u,.46,-.235,.059,.91,.06,-.18);
        slat(steelMat,u,.56,.16,.04,.21,.046);
        slat(steelMat,u,.675,-.036,.061,.041,.46);
        for(let j=0;j<3;j++)slat(lightSteelMat,u,.59+j*.126,-.195-j*.023,.016,.016,.009,-.18);
      }
      colliders.push(obb(x, z, 0.95, 0.35, rot, 1.1, '长椅'));
      footprints.push({ cx: x, cz: z, hx: 1.1, hz: 0.5, rotY: rot });
      if (n % 2 === 0) {
        const [tx, tz] = local(x, z, rot, 1.35, 0);
        solid.add(binMat,placedCylinder(.244,.22,.68,tx,Y.paving,tz,16));
        solid.add(steelMat,placedCylinder(.195,.22,.16,tx,Y.paving+.68,tz,16));
        solid.add(binMat,placedCylinder(.22,.265,.066,tx,Y.paving+.84,tz,16));
        for(const h of [.04,.64])solid.add(lightSteelMat,placedCylinder(.25,.25,.027,tx,Y.paving+h,tz,16));
        for(const u of [-.218,.218]){
          const [px,pz]=local(tx,tz,rot,u,0);
          solid.add(binMat,placedBox(.048,.19,.16,px,Y.paving+.76,pz,rot));
        }
        footprints.push({ cx: tx, cz: tz, hx: 0.4, hz: 0.4, rotY: 0 });
      }
    }
  }

  // ---------- v1.6 实景庭院微景观：五教花台与停车位标线、四教停车牌与雪松花槽、紫薇苑铁丝围栏 ----------
  {
    const wjRot = 0.173; // 平行五教南翼墙面
    // 五教前坪西南角白瓷砖阶梯花台（参考 63519）
    const fx = -187.5, fz = -241.0;
    if (pointFree(fx, fz)) {
      solid.add(whiteMat, placedBox(4.8, 0.36, 2.6, fx, Y.paving + 0.18, fz, wjRot));
      solid.add(stoneMat, placedBox(4.96, 0.08, 2.76, fx, Y.paving + 0.36, fz, wjRot));
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x3b6e32, roughness: 0.9 });
      const flowerY = new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.7 });
      const flowerR = new THREE.MeshStandardMaterial({ color: 0xc94246, roughness: 0.7 });
      solid.add(leafMat, placedBox(4.3, 0.18, 2.1, fx, Y.paving + 0.42, fz, wjRot));
      for (let k = -4; k <= 4; k++) {
        const [bx, bz] = local(fx, fz, wjRot, k * 0.46, (k % 2 === 0 ? 0.32 : -0.32));
        const g = new THREE.IcosahedronGeometry(0.18, 0);
        g.translate(bx, Y.paving + 0.56, bz);
        solid.add(k % 2 === 0 ? flowerY : flowerR, g);
      }
      colliders.push(obb(fx, fz, 2.5, 1.4, wjRot, 0.7, '五教门前花台'));
      footprints.push({ cx: fx, cz: fz, hx: 2.8, hz: 1.7, rotY: wjRot });
    }
    // 四教文馨路北侧蓝色 P 停车场标志牌 + 低矮砖砌花槽（参考 61851）
    const psx = 194.2, psz = 143.4;
    if (pointFree(psx, psz)) {
      solid.add(lightSteelMat, placedCylinder(0.04, 0.05, 2.5, psx, Y.paving, psz, 6));
      addPlate(group, createSignboardMaterial('P 文馨路停车场', '#1e50a2', '#ffffff', 512, 160), psx, Y.paving + 2.25, psz + 0.04, 0.95, 0.34, 0);
      addPlate(group, createSignboardMaterial('P 文馨路停车场', '#1e50a2', '#ffffff', 512, 160), psx, Y.paving + 2.25, psz - 0.04, 0.95, 0.34, Math.PI);
      colliders.push(obb(psx, psz, 0.15, 0.15, 0, 2.5, '停车场标志牌'));
      footprints.push({ cx: psx, cz: psz, hx: 0.4, hz: 0.4, rotY: 0 });
    }
    const sjPlanterX = 223.8, sjPlanterZ = 143.6;
    if (pointFree(sjPlanterX, sjPlanterZ)) {
      solid.add(brickMat, placedBox(5.2, 0.32, 1.6, sjPlanterX, Y.paving + 0.16, sjPlanterZ, 0));
      solid.add(stoneMat, placedBox(5.32, 0.06, 1.72, sjPlanterX, Y.paving + 0.32, sjPlanterZ, 0));
      const shrubM = new THREE.MeshStandardMaterial({ color: 0x386631, roughness: 0.9 });
      for (let k = -2; k <= 2; k++) {
        const g = new THREE.IcosahedronGeometry(0.42, 0);
        g.scale(1.15, 0.65, 1.0).translate(sjPlanterX + k * 0.95, Y.paving + 0.50, sjPlanterZ);
        solid.add(shrubM, g);
      }
      colliders.push(obb(sjPlanterX, sjPlanterZ, 2.65, 0.85, 0, 0.8, '四教门前花槽'));
      footprints.push({ cx: sjPlanterX, cz: sjPlanterZ, hx: 2.8, hz: 1.0, rotY: 0 });
    }
    // 紫薇苑西侧绿灰钢丝围栏（分隔食堂庭院与东操场，参考 61895，留出 z=-11..+7 入口净空）
    const fenceMat = createMetalMaterial(0x3a5248, 0.55, 0.5);
    for (const [zStart, zEnd] of [[-28, -11.5], [7.5, 26]] as Array<[number, number]>) {
      const fxZ = 433.6;
      const len = zEnd - zStart;
      const midZ = (zStart + zEnd) * 0.5;
      solid.add(fenceMat, placedBox(0.06, 0.06, len, fxZ, Y.paving + 1.55, midZ, 0));
      solid.add(fenceMat, placedBox(0.06, 0.06, len, fxZ, Y.paving + 0.85, midZ, 0));
      solid.add(fenceMat, placedBox(0.06, 0.06, len, fxZ, Y.paving + 0.25, midZ, 0));
      for (let z = zStart; z <= zEnd + 0.01; z += 3.2) {
        solid.add(fenceMat, placedBox(0.08, 1.65, 0.08, fxZ, Y.paving + 0.825, Math.min(z, zEnd), 0));
      }
      colliders.push(obb(fxZ, midZ, 0.14, len * 0.5, 0, 1.65, '紫薇苑围栏'));
      footprints.push({ cx: fxZ, cz: midZ, hx: 0.3, hz: len * 0.5, rotY: 0 });
    }
    // 停车位标线（五教前坪）
    const stallLineMat = new THREE.MeshBasicMaterial({ color: 0xebe8dc, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    for (const [sx, sz] of [[-168.5, -242.5], [-164.0, -243.3], [-159.5, -244.1], [-150.0, -245.8], [-145.5, -246.6]] as Array<[number, number]>) {
      const lineG = placedBox(0.10, 0.02, 4.8, sx - Math.cos(wjRot) * 1.4, Y.paving + 0.015, sz + Math.sin(wjRot) * 1.4, wjRot);
      const lm = new THREE.Mesh(lineG, stallLineMat);
      lm.matrixAutoUpdate = false;
      group.add(lm);
    }
    // 博文楼前木条花箱与分层景观灌木（参考全景 64289/left.jpg，使用 alpha 镂空枝叶材质）
    const planterWood = new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.85 });
    const bonsaiMat = createFoliageMaterial();
    bonsaiMat.vertexColors = false;
    bonsaiMat.alphaTest = 0.22;
    bonsaiMat.color.setHex(0x3b7332);
    bonsaiMat.map!.repeat.set(1.2, 1.2);
    bonsaiMat.bumpMap!.repeat.set(1.2, 1.2);
    const bowenRot = 0.186;
    for (const [px, pz] of [[-318.0, 0.2], [-309.5, -1.4], [-298.0, -3.5], [-289.0, -5.2]] as Array<[number, number]>) {
      if (!pointFree(px, pz)) continue;
      solid.add(planterWood, placedBox(1.32, 0.82, 1.32, px, Y.paving + 0.41, pz, bowenRot));
      solid.add(darkStoneMat, placedBox(1.40, 0.08, 1.40, px, Y.paving + 0.84, pz, bowenRot));
      solid.add(woodMat, placedCylinder(0.08, 0.10, 0.85, px, Y.paving + 0.84, pz, 6));
      for (const [yy, rr] of [[1.15, 0.56], [1.48, 0.44], [1.74, 0.30]]) {
        const g = new THREE.IcosahedronGeometry(rr, 1);
        g.scale(1.22, 0.52, 1.22).translate(px, Y.paving + yy, pz);
        solid.add(bonsaiMat, g);
      }
      colliders.push(obb(px, pz, 0.72, 0.72, bowenRot, 1.9, '博文楼花箱'));
      footprints.push({ cx: px, cz: pz, hx: 0.9, hz: 0.9, rotY: bowenRot });
    }
  }

  solid.flush(group, true);
  lit.flush(group, false);

  // ---------- 校内静态停放车辆（复用 carBodyGeometry / carDarkGeometry，避开道路与门厅） ----------
  const parkedSpots: Array<[number, number, number, number]> = [
    // 五教前坪停车位（64279 / 63519）
    [-168.5, -242.5, 1.74, 0xd8d9db],
    [-164.0, -243.3, 1.74, 0x2a2f36],
    [-159.5, -244.1, 1.74, 0x8f2222],
    [-150.0, -245.8, 1.74, 0xe6e4dd],
    [-145.5, -246.6, 1.74, 0x4b5c6e],
    // 四教文馨路北侧车位（61851）
    [198.2, 140.4, 0.0, 0xedece6],
    [203.2, 140.4, 0.0, 0x992828],
    [226.4, 140.4, 0.0, 0x323842],
    [231.4, 140.4, 0.0, 0x8d9399],
    // 教苑楼庭院车位（64287）
    [215.0, 38.0, Math.PI * 0.5, 0xc7cacf],
    [219.5, 38.0, Math.PI * 0.5, 0x28384c],
  ].filter(([x, z]) => pointFree(x, z)) as Array<[number, number, number, number]>;
  if (parkedSpots.length > 0) {
    const pBody = new THREE.InstancedMesh(
      carBodyGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.45 }),
      parkedSpots.length
    );
    const pDark = new THREE.InstancedMesh(
      carDarkGeometry(),
      new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.6, metalness: 0.3 }),
      parkedSpots.length
    );
    const pm = new THREE.Matrix4(), pq = new THREE.Quaternion(), pp = new THREE.Vector3(), ps = new THREE.Vector3(1, 1, 1), pUp = new THREE.Vector3(0, 1, 0);
    parkedSpots.forEach(([x, z, rot, hex], i) => {
      pp.set(x, Y.paving, z);
      pq.setFromAxisAngle(pUp, rot);
      pm.compose(pp, pq, ps);
      pBody.setMatrixAt(i, pm);
      pDark.setMatrixAt(i, pm);
      pBody.setColorAt(i, new THREE.Color(hex));
      colliders.push(obb(x, z, 2.15, 0.95, rot, 1.55, '停放车辆'));
      footprints.push({ cx: x, cz: z, hx: 2.35, hz: 1.2, rotY: rot });
    });
    if (pBody.instanceColor) pBody.instanceColor.needsUpdate = true;
    pBody.castShadow = true;
    pBody.receiveShadow = true;
    pBody.name = '校内停放车辆';
    group.add(pBody, pDark);
  }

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
  carBody.name='道路车流';
  if (carBody.instanceColor) carBody.instanceColor.needsUpdate = true;
  carBody.castShadow = true;
  carBody.frustumCulled = false;
  carDark.frustumCulled = false;
  group.add(carBody, carDark);
  // 车灯沿用车身的实例矩阵，转弯时不用另算位置。
  for(const front of [true,false]){
    const lamp=new THREE.MeshStandardMaterial({color:front?0xe2e8df:0x97181a,
      emissive:front?0xfff4d4:0xff1608,emissiveIntensity:0,roughness:.22});
    nightEmissive.push({mat:lamp,nightIntensity:front?2.3:1.08});
    const lenses=mergeAll([-1,1].map(s=>placedBox(.09,.127,.43,front?2.145:-2.14,.738,s*.516,
      (front?1:-1)*s*.135)))!;
    const lights=new THREE.InstancedMesh(lenses,lamp,CAR_COUNT);
    lights.instanceMatrix=carBody.instanceMatrix;
    lights.frustumCulled=false;
    group.add(lights);
  }
  const carMatrix = new THREE.Matrix4();
  const carQuat = new THREE.Quaternion();
  const carPos = new THREE.Vector3();
  const carScale = new THREE.Vector3(1, 1, 1);
  const upAxis = new THREE.Vector3(0, 1, 0);
  const update = (dt: number): void => {
    cars.forEach((car, i) => {
      car.s = (car.s + car.dir * car.speed * dt + car.road.length) % car.road.length;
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

/** 沿车高叠放倒角截面。每层参数为标高、尾部、车头、半宽。 */
function shell(rows:number[][]):THREE.BufferGeometry {
  const verts:number[]=[],faces:number[]=[];
  rows.forEach(([y,a,b,w],j)=>{
    const ring=[[a+.2,-w],[b-.25,-w],[b,-w+.21],[b,w-.21],[b-.25,w],[a+.2,w],[a,w-.2],[a,-w+.2]];
    for(const [x,z] of ring) verts.push(x,y,z);
    if(j)for(let i=0;i<8;i++){
      const k=(j-1)*8+i,next=(j-1)*8+(i+1)%8;
      faces.push(k,k+8,next,next,k+8,next+8);
    }
  });
  const h=(rows.length-1)*8;
  for(let i=1;i<7;i++)faces.push(0,i,i+1,h,h+i+1,h+i);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  geo.setIndex(faces);
  const flat=geo.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** 车身（车漆，使用实例颜色） */
function carBodyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    shell([[.26,-2.02,2.04,.811],[.4,-2.18,2.2,.893],[.72,-2.16,2.17,.905],
      [.86,-2.09,2.05,.866],[.94,-1.63,1.34,.834]]),
    shell([[1.405,-1.08,.655,.69],[1.47,-.98,.54,.648],[1.498,-.82,.39,.59]]),
  ];
  for(const s of [-1,1]){
    parts.push(placedBox(.19,.111,.155,.995,1.041,s*.89));
    for(const [x,w] of [[-.349,.096],[.668,.076]]){
      parts.push(placedBox(w,.035,.03,x,.846,s*.879));
    }
    for(const x of [-1.373,1.37]){
      const hub=new THREE.CylinderGeometry(.203,.203,.03,14).rotateX(Math.PI/2);
      parts.push(hub.translate(x,.327,.93*s));
    }
  }
  return mergeAll(parts)!;
}

/** 座舱玻璃与车轮（深色件） */
function carDarkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    shell([[.91,-1.68,1.41,.829],[1.405,-1.08,.655,.679]]),
    placedBox(.09,.157,1.15,2.172,.495,0),
    placedBox(.071,.115,.512,2.161,.733,0),
    placedBox(.08,.118,1.27,-2.155,.441,0),
    placedBox(.072,.15,.45,-2.15,.667,0),
    placedBox(3.75,.19,1.56,0,.267,0)
  ];
  for (const wx of [-1.373, 1.37]) {
    for (const wz of [-.819,.819]) {
      const wheel = new THREE.CylinderGeometry(.328,.328,.215,16);
      wheel.rotateX(Math.PI / 2);
      wheel.translate(wx,.328,wz);
      parts.push(wheel);
      parts.push(new THREE.CylinderGeometry(.082,.082,.023,8).rotateX(Math.PI/2)
        .translate(wx,.327,Math.sign(wz)*.95));
    }
  }
  for(const s of [-1,1]){
    parts.push(new THREE.BoxGeometry(.094,.53,.048).rotateX(-s*.29).translate(-.19,1.161,s*.759));
    parts.push(placedBox(.17,.071,.14,.974,1.015,s*.82));
  }
  return mergeAll(parts)!;
}

function bikeGeometry(simple=false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  type P=[number,number,number];
  const paint=(g:THREE.BufferGeometry,c:number)=>{
    const rgb=new THREE.Color(c);
    const a=new Float32Array(g.getAttribute('position').count*3);
    for(let i=0;i<a.length;i+=3)rgb.toArray(a,i);
    g.setAttribute('color',new THREE.BufferAttribute(a,3));
    parts.push(g);
  };
  const rod=(a:P,b:P,w=.033,color=0xf4fcff)=>{
    const v=new THREE.Vector3(...a),d=new THREE.Vector3(...b).sub(v);
    const g=new THREE.BoxGeometry(w,d.length(),w);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()));
    paint(g.translate((a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2),color);
  };
  const rubber=0x303334, chrome=0xbbbdbe;
  for (const wx of [-0.52, 0.52]) {
    paint(new THREE.TorusGeometry(.315,.026,simple?3:5,simple?9:20).translate(wx,.341,0),rubber);
    if(simple)continue;
    paint(new THREE.TorusGeometry(.286,.012,4,20).translate(wx,.341,0),chrome);
    for(let k=0;k<6;k++){
      const x=.29*Math.cos(k*Math.PI/6),y=.29*Math.sin(k*Math.PI/6);
      rod([wx-x,.341-y,0],[wx+x,.341+y,0],.008,chrome);
    }
  }
  const crank:P=[-.08,.312,0],seat:P=[-.238,.907,0],head:P=[.398,.823,0];
  rod(crank,seat,.045); rod(crank,head,.051); rod([-.19,.728,0],head,.038);
  if(simple){
    rod([-.52,.341,0],crank);
    rod([.52,.341,0],[.35,1.05,0]);
    return mergeAll(parts)!;
  }
  for(const s of [-1,1]){
    rod([-.52,.341,s*.036],crank,.023);
    rod([-.52,.341,s*.036],[-.2,.749,0],.024);
    rod([.52,.341,s*.041],head,.027);
    rod([-.08,.31,s*.063],[-.08,.31+.144*s,s*.063],.019,chrome);
    paint(placedBox(.082,.024,.096,-.08,.31+.144*s,s*.095),rubber);
    rod([.35,1.052,s*.167],[.305,1.044,s*.264],.036,rubber);
  }
  paint(new THREE.TorusGeometry(.092,.014,4,12).translate(-.08,.31,.055),chrome);
  paint(placedBox(.241,.063,.152,-.226,.917,0),rubber);
  rod(head,[.35,1.052,0],.031,chrome);
  rod([.35,1.052,-.175],[.35,1.052,.175],.025,chrome);
  paint(placedBox(.32,.034,.129,-.57,.726,0),rubber);
  rod([-.52,.341,.035],[-.667,.73,.057],.016,chrome);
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
