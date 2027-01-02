import * as THREE from 'three';
import { CAMPUS_BUILDINGS } from '../data/campusData';
import { ISLAND_TOP } from '../data/lakeBridge';
import { placedBox, placedCylinder, polygonGeometry } from './meshUtils';
import type { Collider } from '../types/campus';
import { makeRng } from '../utils/geo';
import { Collector, Y } from './ground';
import { createFoliageMaterial, inscription } from './materials';

type V = [number,number,number];

/** 以校方 64281、64286、64288 全景辨认形态。拍摄点并非基座中心，坐标取自对应地标。 */
export function buildMonuments(shared:Collector, blocks:Collider[]):void {
  const rng=makeRng(64281);
  const surface=(color:number)=>new THREE.MeshStandardMaterial({color,roughness:.89});
  const marble=surface(0xf0ecde), stone=surface(0xc4a57c), plinth=surface(0x4f4c46);
  const granite=surface(0xaaa393), leaf=surface(0x355728), grass=surface(0x63823b), fresh=surface(0x426b31);
  const blossom=[surface(0xe6ad37),surface(0xf6efc6),surface(0x95ae48)];
  const gardenLeafBase=createFoliageMaterial();
  gardenLeafBase.vertexColors=false;
  gardenLeafBase.alphaTest=.22;
  gardenLeafBase.map!.repeat.set(1.2,1.2);
  gardenLeafBase.bumpMap!.repeat.set(1.2,1.2);
  const tintedFoliage=(hex:number)=>{
    const m=gardenLeafBase.clone();
    m.color.setHex(hex);
    return m;
  };

  // 全景 64285 中轴花坛、石径。按 61733 照片估算方鼎尺度，西侧点位待实测。
  {
    const x = 235.16, z = -105.16, garden = makeRng(64285);
    const circle = (r:number): [number,number][] => Array.from({length:48}, (_,i) => {
      const a = i*Math.PI/24;
      return [x+Math.cos(a)*r, z+Math.sin(a)*r];
    });
    const paving = Y.grass+0.03;
    shared.add(granite,polygonGeometry(circle(4.58), [circle(3.20)], paving));
    for (const sign of [-1,1]) {
      const end = sign < 0 ? -110.55 : -98.8;
      const start = z+sign*4.45;
      shared.add(granite, placedBox(1.65,0.05,Math.abs(end-start),x,paving-0.03,(start+end)/2));
    }
    shared.add(stone,placedCylinder(3.27,3.33,0.18,x,Y.grass,z,48));
    shared.add(leaf,placedCylinder(3.12,3.12,0.21,x,Y.grass,z,48));
    for (let i=0;i<148;i++) {
      const a = i*2.4, r = 1.05 + garden()*1.82;
      const px=x+r*Math.cos(a), pz=z+r*Math.sin(a);
      shared.add(fresh,new THREE.IcosahedronGeometry(0.24,0).scale(1.5,0.8,1.5).translate(px,0.29,pz));
      shared.add(blossom[i%5===0?1:0],new THREE.IcosahedronGeometry(0.11,0).translate(px,0.45+garden()*0.09,pz));
    }
    for (let i=0;i<10;i++) {
      shared.add(leaf,new THREE.IcosahedronGeometry(0.67,1).scale(1,1.2,1)
        .translate(x+0.65*Math.sin(i*2.4),0.61+garden()*0.32,z+0.65*Math.cos(i*2.4)));
    }
    blocks.push({cx:x,cz:z,hx:3.25,hz:3.25,rotY:0,maxY:1.7,label:'文苑楼前花坛'});

    const dx=x-8.6, dz=z+0.5;
    const bronze=new THREE.MeshStandardMaterial({color:0x405a50,roughness:0.69,metalness:0.42});
    const part = (mat:THREE.Material, w:number,h:number,d:number, u:number,y:number,v:number) =>
      shared.add(mat,placedBox(w,h,d,dx+u,y,dz+v));
    for (let i=0;i<10;i++) {
      const width = 2.18-i*0.052;
      part(granite,width,0.159,width-0.16,0,0.10+i*0.16,0);
      part(plinth,width-0.032,0.025,width-0.19,0,0.18+i*0.16,0);
    }
    part(plinth,0.97,0.63,0.14,0,1,0.88);
    part(bronze,1.54,0.76,1.18,0,2.55,0);
    part(bronze,1.69,0.09,1.33,0,2.95,0);
    part(bronze,1.57,0.08,1.19,0,2.21,0);
    for (const side of [-1,1]) {
      for (const end of [-1,1]) {
        shared.add(bronze,placedCylinder(0.146,0.093,0.63,dx+side*0.59,1.60,dz+end*0.44,8));
        part(bronze,0.10,0.37,0.10,side*0.68,3.15,end*0.29);
        part(bronze,0.075,0.68,0.065,side*0.62,2.57,end*0.60);
      }
      part(bronze,0.10,0.10,0.68,side*0.68,3.34,0);
      for (let i=-2;i<=2;i++) {
        const motif = new THREE.TorusGeometry(0.109,0.025,4,8);
        shared.add(bronze,motif.translate(dx+i*0.234,2.63,dz+side*0.59));
      }
    }
    blocks.push({cx:dx,cz:dz,hx:1.1,hz:1.03,rotY:0,maxY:3.4,label:'文苑楼草坪方鼎'});
  }

  // 64277 的斜面题名石和红砖花台、64287 的椭圆绿篱。沿边分段，转弯时不会撞到空角。
  {
    const garden=makeRng(64277);
    const brick=surface(0xaa654a);
    const shrub=createFoliageMaterial();
    shrub.vertexColors=false;
    shrub.alphaTest=.22;
    shrub.map!.repeat.set(1,.55);
    shrub.bumpMap!.repeat.set(1,.55);
    const leaves=(tint:number)=>{
      const m=shrub.clone();
      m.color.setHex(tint);
      return m;
    };
    const wine=leaves(0xa64e59), lime=leaves(0xc3d338), boxwood=leaves(0x518536);
    const ovalBed=(x:number,z:number,a:number,b:number,base:THREE.Material,top:THREE.Material,
                   h:number,limit:number,label:string)=>{
      const disc=(mat:THREE.Material,r:number,y:number,depth:number)=>{
        const g=new THREE.CylinderGeometry(1,1,depth,56).scale(a-r,1,b-r).translate(x,y+depth/2,z);
        shared.add(mat,g);
      };
      disc(base,0,Y.paving,h);
      disc(top,.14,Y.paving+h-.01,.055);
      for(let i=-2;i<=2;i++) {
        const hx=a*Math.sqrt(1-(Math.max(0,Math.abs(i)*.4-.2))**2);
        blocks.push({cx:x,cz:z+i*b*.4,hx,hz:b*.2,rotY:0,maxY:limit,label});
      }
    };
    const x=-296, z=-131.2, angle=1.12, lean=-.4;
    ovalBed(x,z,3.92,6.05,brick,grass,.28,1.94,'图书馆题名石花台');
    for(let i=0;i<102;i++){
      const t=i*2*Math.PI/102;
      const cx=x+3.89*Math.cos(t), cz=z+6.03*Math.sin(t);
      const rotation=Math.atan2(-6.03*Math.cos(t),-3.89*Math.sin(t));
      const width=Math.hypot(6.03*Math.cos(t),3.89*Math.sin(t))*2*Math.PI/102;
      shared.add(i%3?brick:stone,placedBox(width-.014,.258,.13,cx,.175,cz,rotation));
    }
    for(let i=0;i<48;i++){
      const a=i*2.4, r=Math.sqrt(garden()), h=.67+garden()*.78;
      const dx=-1.06+1.73*r*Math.sin(a), dz=-.88+4.1*r*Math.cos(a);
      if (dx*Math.sin(angle)+dz*Math.cos(angle)>.38) continue;
      shared.add(boxwood,new THREE.IcosahedronGeometry(1,1).scale(.87,h,.86)
        .rotateY(a).translate(x+dx,.64,z+dz));
    }
    const basalt=new THREE.MeshStandardMaterial({color:0x34393d,roughness:.32,metalness:.22});
    const stonePart=(mat:THREE.Material,g:THREE.BufferGeometry,u:number,v:number)=>{
      shared.add(mat,g.translate(u,0,v).rotateX(lean).rotateY(angle).translate(x+1.73,1.07,z+.96));
    };
    stonePart(basalt,new THREE.BoxGeometry(5.62,1.62,.46),0,0);
    for(const u of [-.94,.94]) stonePart(granite,new THREE.PlaneGeometry(.018,1.58),u,.237);
    stonePart(inscription('图    书    馆','#e3dfd2'),new THREE.PlaneGeometry(5.66,1.1),0,.248);

    const cx=205.2, cz=20.65;
    ovalBed(cx,cz,6.9,4.2,granite,wine,.19,1.43,'教苑楼庭院花台');
    for(let i=0;i<260;i++){
      const a=2.39996*i, r=Math.sqrt((i+.5)/260);
      const magenta=r>.82;
      const y=.52+.54*(1-r*r)+garden()*.13;
      shared.add(magenta?wine:lime,
        new THREE.SphereGeometry(.56,7,5).scale(1.27,.79,1).rotateY(a)
        .translate(cx+6.19*r*Math.cos(a),y,cz+3.56*r*Math.sin(a)));
    }
  }

  function at(id:string, rot:number) {
    const [cx,cz]=CAMPUS_BUILDINGS.find(p=>p.id===id)!.position;
    const base = id === 'tao' ? ISLAND_TOP : Y.grass;
    const c=Math.cos(rot),s=Math.sin(rot);
    const add=(m:THREE.Material,g:THREE.BufferGeometry)=>{
      g.rotateY(rot).translate(cx,base,cz);
      shared.add(m,g);
    };
    const block=(label:string,x:number,z:number,w:number,d:number,h:number)=>{
      blocks.push({cx:cx+c*x+s*z,cz:cz-s*x+c*z,hx:w/2,hz:d/2,rotY:rot,maxY:base+h,label});
    };
    const box=(m:THREE.Material,dim:V,center:V,pitch=0,roll=0)=>{
      add(m,new THREE.BoxGeometry(...dim).rotateX(pitch).rotateZ(roll).translate(...center));
    };
    const oval=(m:THREE.Material,dim:V,center:V)=>{
      add(m,new THREE.SphereGeometry(1,10,8).scale(...dim).translate(...center));
    };
    const link=(m:THREE.Material,a:V,b:V,r:number,r2=r)=>{
      const p=new THREE.Vector3(...a), q=new THREE.Vector3(...b);
      const aim=q.clone().sub(p);
      const geometry=new THREE.CylinderGeometry(r2,r,aim.length(),10);
      geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),aim.normalize()));
      const mid=p.lerp(q,.5);
      add(m,geometry.translate(mid.x,mid.y,mid.z));
    };
    const letters=(text:string,dim:[number,number],center:V)=>{
      add(inscription(text,'#cd9b49'),new THREE.PlaneGeometry(...dim).translate(...center));
    };
    const flowers=(width:number,z:number)=>{
      for(let i=0;i<width*14;i++){
        const x=(rng()-.5)*width;
        const dz=z+(rng()-.5)*.58;
        add(fresh,new THREE.IcosahedronGeometry(.14+rng()*.11,0).scale(1.35,.8,1.2).translate(x,.13,dz));
        add(blossom[i%3],new THREE.IcosahedronGeometry(.065+rng()*.046,0).translate(x,.27+rng()*.06,dz));
      }
    };
    return {add,block,box,oval,link,letters,flowers};
  }

  // 学思西路南侧，校训刻在浅色群雕的基座上。
  {
    const {block,box,oval,link,letters,flowers}=at('teachers',-Math.PI+.16);
    box(granite,[5.5,.91,1.78],[0,.47,0]);
    box(marble,[4.55,.18,1.48],[0,1,0]);
    letters('厚德 博学 求是 笃行',[5.16,.81],[0,.49,.901]);
    for(const [x,z,h,lean,spread] of [[-1.14,0,3.36,0,.33],[.04,.47,2.8,-.22,.53],[.81,-.28,3.01,-.06,.31]]){
      const p=(dx:number,y:number,dz=0):V=>[x+dx*h+lean*y,1.08+h*y,z+dz*h];
      for(const side of [-1,1]){
        const foot=side*spread*.46;
        link(marble,p(foot,.02),p(.055*side,.48),.14,.2);
        oval(marble,[.146,.113,.234],p(foot,.02,.036));
        const shoulder=p(side*.117,.79);
        const elbow=p(side*.182,x<0?.67:.68,.075);
        const hand=x<0?p(side*.29,.58,.16):p(side*.17,.72,.22);
        link(marble,shoulder,elbow,.163,.132);
        link(marble,elbow,hand,.144,.094);
        oval(marble,[.122,.086,.145],hand);
      }
      link(marble,p(0,.44),p(0,.79),.3,.395);
      oval(marble,[.45,.18,.345],p(0,.78));
      link(marble,p(0,.79),p(0,.9),.135,.12);
      oval(marble,[.18,.235,.192],p(0,.932));
      if (x>0) box(marble,[.89,.097,.54],p(0,.72,.196),-.18,-.15);
    }
    block('教师群雕',0,0,5.5,1.78,4.55);
    box(leaf,[11.6,.34,.92],[0,.17,1.88]);
    flowers(12.4,2.82);
    block('校训花坛',0,2.28,12.2,2.1,.45);
  }

  // ---------- 二教门前圆形雪松环岛花坛 + 两侧弧端粉花花带（参考全景 64278/back,left,right.jpg） ----------
  {
    const ex = -164.8, ez = -151.8, rOut = 3.15;
    const tileMat = surface(0xc98367);
    const tileSeam = surface(0x8e563f);
    const soilMat = surface(0x3a3026);
    const barkMat = surface(0x4c3a2c);
    const stakeMat = surface(0x7c5a3c);
    const cedarMat = tintedFoliage(0x285430);
    const shrubDark = tintedFoliage(0x335c2a);
    const shrubWine = tintedFoliage(0x7a343e);
    const pinkBed = surface(0xd96aa3);
    const gr = makeRng(64278);

    // 竖贴橘陶小砖圆台墙 + 浅灰花岗岩压顶圈 + 竖向砖缝 + 泄水孔
    shared.add(tileMat, placedCylinder(rOut, rOut, 0.58, ex, Y.paving, ez, 48));
    const capRing = new THREE.TorusGeometry(rOut - 0.06, 0.14, 8, 48);
    capRing.rotateX(Math.PI / 2).scale(1, 0.36, 1).translate(ex, Y.paving + 0.61, ez);
    shared.add(granite, capRing);
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const sx = ex + Math.cos(a) * (rOut + 0.008);
      const sz = ez + Math.sin(a) * (rOut + 0.008);
      shared.add(tileSeam, placedBox(0.014, 0.56, 0.014, sx, Y.paving + 0.28, sz, -a));
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const hx = ex + Math.cos(a) * (rOut + 0.012);
      const hz = ez + Math.sin(a) * (rOut + 0.012);
      shared.add(plinth, placedBox(0.08, 0.08, 0.06, hx, Y.paving + 0.24, hz, -a));
    }
    // 隆起暗土与红檵木/小灌木覆盖（alpha 镂空自然枝叶）
    shared.add(soilMat, new THREE.SphereGeometry(rOut - 0.18, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.45).scale(1, 0.26, 1).translate(ex, Y.paving + 0.46, ez));
    for (let i = 0; i < 56; i++) {
      const a = i * 2.39996;
      const rr = 0.55 + Math.sqrt((i + 0.5) / 56) * (rOut - 0.85);
      const px = ex + Math.cos(a) * rr, pz = ez + Math.sin(a) * rr;
      const py = Y.paving + 0.64 + 0.34 * (1 - (rr / rOut) ** 2);
      shared.add(i % 4 === 0 ? shrubWine : shrubDark, new THREE.IcosahedronGeometry(0.46 + gr() * 0.22, 1).scale(1.25, 0.68, 1.25).rotateY(a).translate(px, py, pz));
    }
    // 中央雪松树干 + 三脚木支撑架 + 六层下垂针叶叶簇（底枝高于 3.4m 保证视野通透）
    shared.add(barkMat, placedCylinder(0.14, 0.26, 9.6, ex, Y.paving + 0.62, ez, 10));
    for (let s = 0; s < 3; s++) {
      const a = (s / 3) * Math.PI * 2 + 0.4;
      const p0 = new THREE.Vector3(ex + Math.cos(a) * 1.15, Y.paving + 0.64, ez + Math.sin(a) * 1.15);
      const p1 = new THREE.Vector3(ex + Math.cos(a) * 0.18, Y.paving + 2.55, ez + Math.sin(a) * 0.18);
      const dv = p1.clone().sub(p0);
      const g = new THREE.CylinderGeometry(0.045, 0.055, dv.length(), 6);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dv.normalize()));
      const mid = p0.lerp(p1, 0.5);
      shared.add(stakeMat, g.translate(mid.x, mid.y, mid.z));
    }
    for (const [yy, rr, cnt] of [
      [3.55, 2.95, 11], [4.70, 2.45, 9], [5.85, 1.98, 8],
      [6.95, 1.48, 7], [7.98, 1.02, 5], [8.95, 0.45, 3],
    ]) {
      for (let j = 0; j < cnt; j++) {
        const a = (j / cnt) * Math.PI * 2 + yy * 1.1;
        const rad = rr * (0.62 + gr() * 0.26);
        const puffR = 0.72 + (rr * 0.22);
        shared.add(
          cedarMat,
          new THREE.IcosahedronGeometry(puffR, 1)
            .scale(1.45, 0.42, 1.12)
            .rotateZ((gr() - 0.5) * 0.2)
            .rotateY(-a)
            .translate(ex + Math.cos(a) * rad, Y.paving + yy + (gr() - 0.5) * 0.22, ez + Math.sin(a) * rad)
        );
      }
      shared.add(cedarMat, new THREE.IcosahedronGeometry(0.65 + rr * 0.25, 1).scale(1.2, 0.48, 1.2).translate(ex, Y.paving + yy + 0.16, ez));
    }
    // 圆形实体碰撞（双正交方框近似圆台，hx*√2 = 3.22m）
    for (const rotY of [0, Math.PI / 4]) {
      blocks.push({ cx: ex, cz: ez, hx: 2.28, hz: 2.28, rotY, maxY: 3.4, label: '二教门前圆形花坛' });
    }

    // 二教南翼两侧弧端粉花花带（64278/left.jpg & right.jpg）
    for (const [fx, fz] of [[-181.5, -157.5], [-148.5, -159.5]]) {
      const frot = 0.157;
      shared.add(granite, placedBox(8.2, 0.22, 2.4, fx, Y.paving + 0.11, fz, frot));
      shared.add(fresh, placedBox(7.8, 0.26, 2.0, fx, Y.paving + 0.14, fz, frot));
      for (let k = -8; k <= 8; k++) {
        const dx = k * 0.44;
        const bx = fx + Math.cos(frot) * dx;
        const bz = fz - Math.sin(frot) * dx;
        shared.add(pinkBed, new THREE.IcosahedronGeometry(0.32 + gr() * 0.10, 0).scale(1.3, 0.55, 1.3).translate(bx, Y.paving + 0.36, bz));
      }
      blocks.push({ cx: fx, cz: fz, hx: 4.1, hz: 1.2, rotY: frot, maxY: 0.6, label: '二教门前花带' });
    }
  }

  // ---------- 中日友好园小园林（教师雕像背后：紫藤花架凉亭、石灯笼、水杉、樱花、红枫） ----------
  {
    const gr = makeRng(642815);
    const pergolaRed = surface(0xa24533);
    const timber = surface(0x6e4f35);
    const vineGreen = tintedFoliage(0x417a34);
    const redwoodGreen = tintedFoliage(0x316630);
    const cherryPink = tintedFoliage(0xf4adc0);
    const mapleRed = tintedFoliage(0x9a2f2d);
    const bark = surface(0x523e2e);

    // 1. 红柱紫藤花架凉亭（64281/right.jpg）
    const px = -66.5, pz = 25.0, prot = 0.18;
    const pPt = (u: number, v: number): [number, number] => [px + Math.cos(prot) * u + Math.sin(prot) * v, pz - Math.sin(prot) * u + Math.cos(prot) * v];
    shared.add(granite, placedBox(5.2, 0.08, 4.2, px, Y.grass + 0.04, pz, prot));
    for (const su of [-2.1, 2.1]) for (const sv of [-1.6, 1.6]) {
      const [cx, cz] = pPt(su, sv);
      shared.add(pergolaRed, placedBox(0.26, 2.85, 0.26, cx, Y.grass + 1.46, cz, prot));
      blocks.push({ cx, cz, hx: 0.18, hz: 0.18, rotY: prot, maxY: 3.1, label: '友好园花架柱' });
    }
    for (const sv of [-1.6, 1.6]) {
      const [cx, cz] = pPt(0, sv);
      shared.add(timber, placedBox(5.0, 0.22, 0.22, cx, Y.grass + 2.95, cz, prot));
    }
    for (let k = -4; k <= 4; k++) {
      const [cx, cz] = pPt(k * 0.56, 0);
      shared.add(timber, placedBox(0.12, 0.14, 4.2, cx, Y.grass + 3.12, cz, prot));
    }
    // 茂密爬藤顶棚与垂蔓
    for (let i = 0; i < 28; i++) {
      const [vx, vz] = pPt((gr() - 0.5) * 4.8, (gr() - 0.5) * 3.8);
      shared.add(vineGreen, new THREE.IcosahedronGeometry(0.68 + gr() * 0.34, 0).scale(1.35, 0.58, 1.2).translate(vx, Y.grass + 3.36 + gr() * 0.28, vz));
    }
    for (const sv of [-1.45, 1.45]) {
      const [bx, bz] = pPt(0, sv);
      shared.add(timber, placedBox(3.4, 0.08, 0.42, bx, Y.grass + 0.46, bz, prot));
      for (const lx of [-1.4, 1.4]) {
        const [llx, llz] = pPt(lx, sv);
        shared.add(plinth, placedBox(0.14, 0.44, 0.38, llx, Y.grass + 0.22, llz, prot));
      }
    }

    // 2. 日式石灯笼（小湖东北太湖石旁）
    const lx = -46.5, lz = 48.0;
    shared.add(granite, placedCylinder(0.42, 0.48, 0.22, lx, Y.grass, lz, 6));
    shared.add(granite, placedCylinder(0.18, 0.22, 1.15, lx, Y.grass + 0.22, lz, 6));
    shared.add(granite, placedCylinder(0.36, 0.26, 0.18, lx, Y.grass + 1.37, lz, 6));
    shared.add(marble, placedCylinder(0.24, 0.24, 0.36, lx, Y.grass + 1.55, lz, 6));
    shared.add(granite, new THREE.ConeGeometry(0.56, 0.34, 6).translate(lx, Y.grass + 2.08, lz));
    blocks.push({ cx: lx, cz: lz, hx: 0.45, hz: 0.45, rotY: 0, maxY: 2.3, label: '友好园石灯笼' });

    // 3. 湖畔观景木长椅（面向小湖，让开 garden-loop 步道）
    for (const [bx, bz, brot] of [[-44.2, 52.0, Math.PI * 0.5], [-46.2, 66.8, Math.PI * 0.42]]) {
      shared.add(timber, placedBox(1.8, 0.08, 0.44, bx, Y.grass + 0.46, bz, brot));
      shared.add(timber, placedBox(1.8, 0.38, 0.08, bx + Math.sin(brot) * -0.18, Y.grass + 0.72, bz + Math.cos(brot) * -0.18, brot));
      blocks.push({ cx: bx, cz: bz, hx: 0.9, hz: 0.3, rotY: brot, maxY: 0.95, label: '友好园长椅' });
    }

    // 4. 三棵高耸水杉（64281/right.jpg，避开 west-track-n 步道，alpha 叶簇分层锥冠）
    for (const [tx, tz, th] of [[-71.5, 20.5, 13.5], [-74.5, 23.5, 11.8], [-68.0, 20.0, 12.6]]) {
      shared.add(bark, placedCylinder(0.14, 0.32, th * 0.85, tx, Y.grass, tz, 8));
      for (let t = 0; t < 7; t++) {
        const rr = 2.05 * (1 - t / 7.8);
        const yy = 2.8 + t * (th - 3.6) / 6.2;
        const cnt = Math.max(3, 8 - t);
        for (let j = 0; j < cnt; j++) {
          const a = (j / cnt) * Math.PI * 2 + t * 0.9;
          shared.add(
            redwoodGreen,
            new THREE.IcosahedronGeometry(0.68 + rr * 0.28, 1)
              .scale(1.18, 0.65, 1.05)
              .rotateY(a)
              .translate(tx + Math.cos(a) * rr * 0.56, Y.grass + yy + (gr() - 0.5) * 0.25, tz + Math.sin(a) * rr * 0.56)
          );
        }
      }
      shared.add(redwoodGreen, new THREE.IcosahedronGeometry(0.75, 1).scale(0.85, 1.35, 0.85).translate(tx, Y.grass + th - 0.2, tz));
      blocks.push({ cx: tx, cz: tz, hx: 0.35, hz: 0.35, rotY: 0, maxY: th, label: '水杉' });
    }

    // 5. 湖畔樱花树与红枫（64281/front.jpg 左侧红叶呼应）
    for (const [tx, tz, colMat, r] of [
      [-65.5, 46.5, cherryPink, 2.55],
      [-45.0, 74.5, cherryPink, 2.40],
      [-46.5, 10.5, mapleRed, 2.35],
    ] as Array<[number, number, THREE.Material, number]>) {
      shared.add(bark, placedCylinder(0.13, 0.24, 2.9, tx, Y.grass, tz, 8));
      for (let j = 0; j < 5; j++) {
        const a = j * 1.25;
        shared.add(colMat, new THREE.IcosahedronGeometry(r * (0.55 + gr() * 0.22), 1).scale(1.15, 0.85, 1.15)
          .translate(tx + Math.cos(a) * r * 0.38, Y.grass + 3.8 + gr() * 0.9, tz + Math.sin(a) * r * 0.38));
      }
      blocks.push({ cx: tx, cz: tz, hx: 0.28, hz: 0.28, rotY: 0, maxY: 5.5, label: '园林景观树' });
    }
  }

  // 全景中的坐像穿长袍，双手放在膝上，题字为“人民教育家陶行知”。
  {
    const {block,box,oval,link,letters}=at('tao',0);
    box(granite,[4.3,.11,5.65],[0,.055,.61]);
    box(plinth,[1.95,1.39,1.78],[0,.8,0]);
    letters('人民教育家陶行知',[1.66,.35],[0,.82,.9]);
    box(stone,[1.79,.21,1.61],[0,1.6,0]);
    box(stone,[1.27,1.15,.84],[0,2.24,-.22]);
    link(stone,[0,2.78,-.14],[0,3.62,-.2],.51,.425);
    oval(stone,[.5,.22,.36],[0,3.56,-.17]);
    link(stone,[0,3.68,-.16],[0,3.9,-.11],.15,.146);
    oval(stone,[.197,.27,.205],[0,4.05,-.09]);
    oval(stone,[.05,.066,.055],[0,4.04,.107]);
    for(const side of [-1,1]){
      const x=side*.334;
      oval(stone,[.156,.113,.27],[x,1.8,.57]);
      link(stone,[x,1.82,.43],[x*1.18,2.63,.52],.152,.212);
      link(stone,[x*.64,2.78,-.26],[x*1.19,2.67,.55],.31,.292);
      link(stone,[x*1.07,2.73,.49],[x*1.2,2.38,.69],.277,.327);
      link(stone,[x*1.16,3.65,-.18],[x*1.48,3.13,-.06],.148,.173);
      link(stone,[x*1.48,3.13,-.06],[x*.96,3.01,.479],.164,.112);
      oval(stone,[.139,.09,.145],[x*.96,2.993,.505]);
      link(stone,[x*.69,3.74,.05],[0,3.36,.27],.065,.032);
      box(leaf,[.72,.72,6.1],[side*2.18,.36,.6]);
      block('陶像侧篱',side*2.18,.6,.72,6.1,.8);
    }
    box(leaf,[4.26,.72,.62],[0,.36,-2.15]);
    block('陶像后篱',0,-2.15,4.26,.62,.8);
    block('陶行知坐像',0,0,1.95,1.78,4.36);
  }

  // 学思园两翼之间的坡地绿篱。由本机字体采样字形，逐行合并连续笔画生成有厚度的枝叶。
  {
    const {box,block,flowers}=at('role-model',Math.PI/2+.186);
    const width=11.2, depth=3.38, angle=.375;
    box(grass,[width+1.15,.68,depth+.65],[0,.97,0],angle);
    box(leaf,[width+1.1,1.52,.35],[0,.76,-1.75]);
    box(leaf,[width+1.25,.57,.69],[0,.285,1.93]);
    flowers(width+.8,2.72);
    const canvas=document.createElement('canvas');
    canvas.width=208;canvas.height=52;
    const ctx=canvas.getContext('2d')!;
    ctx.font='900 48px "Microsoft YaHei",sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';
    Array.from('为人师表').forEach((t,i)=>ctx.fillText(t,26+52*i,27));
    const data=ctx.getImageData(0,0,208,52).data;
    const solid=(x:number,y:number)=>x<208 && data[4*(208*y+x)+3]>80;
    for(let row=0;row<52;row++){
      for(let x=0;x<208;){
        if(!solid(x,row)){x++;continue;}
        const begin=x;
        while(solid(x,row))x++;
        const v=((row+.5)/52-.5)*depth;
        box(rng()>.8?fresh:leaf,[width*(x-begin)/208,.36+rng()*.04,depth/52+.005],
          [((x+begin)/416-.5)*width,1.435-v*Math.sin(angle),v*Math.cos(angle)+.18],angle);
      }
    }
    block('为人师表绿篱',0,.55,12.5,5.1,2.32);
  }

  // ---------- v2.0 街景实证标志性路侧景观岛（64282/left, 64284/left, 64283/left,back） ----------
  {
    const gr = makeRng(2027020);
    const tileBeige = surface(0xc8ad86);
    const seamDark = surface(0x8c7050);
    const capPink = surface(0xc6aba0);
    const boxGreen = tintedFoliage(0x3a6e2d);
    const cedarMat = tintedFoliage(0x285430);
    const palmMat = tintedFoliage(0x3e7a2e);
    const palmTrunk = surface(0x6e543b);
    const bollardGreen = surface(0x2c6452);
    const marigold = [surface(0xefc02d), surface(0xf6f2df), surface(0xbd3a2c)];

    // Helper: multi-segment arching tapered palm fronds (organic sago & Canary date palms)
    const addPalm = (px: number, pz: number, baseY: number, trunkH: number, trunkR: number, frondLen: number, nFronds: number) => {
      if (trunkH > 0.2) {
        // Segmented textured trunk with subtle pineapple-like ring ridges
        shared.add(palmTrunk, placedCylinder(trunkR * 0.86, trunkR * 1.04, trunkH, px, baseY, pz, 10));
        const rings = Math.max(2, Math.floor(trunkH / 0.32));
        for (let r = 0; r < rings; r++) {
          const ry = baseY + (r + 0.5) * (trunkH / rings);
          shared.add(seamDark, placedCylinder(trunkR * 0.94, trunkR * 1.02, 0.06, px, ry, pz, 8));
        }
      }
      const crownY = baseY + trunkH;
      for (let i = 0; i < nFronds; i++) {
        const a = (i / nFronds) * Math.PI * 2 + gr() * 0.22;
        const elev0 = (i % 3 === 0) ? 0.65 : (i % 3 === 1 ? 0.36 : 0.12);
        let cy = crownY, cz = 0, elev = elev0;
        for (let s = 0; s < 3; s++) {
          const slen = frondLen * (s === 0 ? 0.36 : s === 1 ? 0.36 : 0.30);
          const sw = (s === 0 ? 0.30 : s === 1 ? 0.42 : 0.18) * (frondLen / 1.8);
          const seg = new THREE.BoxGeometry(sw, 0.04, slen);
          seg.translate(0, 0, slen * 0.5);
          seg.rotateX(-elev);
          seg.translate(0, cy - crownY, cz);
          seg.rotateY(a);
          seg.translate(px, crownY, pz);
          shared.add(palmMat, seg);
          cy += Math.sin(elev) * slen;
          cz += Math.cos(elev) * slen;
          elev -= 0.34;
        }
      }
    };

    // 1. 综合办公楼东侧大圆形花坛环岛（64282/left.jpg: [42.0, 81.0], r=4.0m）
    const ax = 42.0, az = 81.0, ar = 4.0;
    shared.add(tileBeige, placedCylinder(ar, ar, 0.44, ax, Y.paving, az, 48));
    const aCap = new THREE.TorusGeometry(ar - 0.08, 0.14, 8, 48);
    aCap.rotateX(Math.PI / 2).scale(1, 0.36, 1).translate(ax, Y.paving + 0.47, az);
    shared.add(capPink, aCap);
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      shared.add(seamDark, placedBox(0.016, 0.42, 0.016, ax + Math.cos(a) * (ar + 0.008), Y.paving + 0.21, az + Math.sin(a) * (ar + 0.008), -a));
    }
    // 外圈郁郁葱葱绿叶垫 + 密集万寿菊/三色花带 + 内圈隆起黄杨灌木 + 中央苏铁 + 双绿庭院灯柱
    const flowerGround = tintedFoliage(0x3a6428);
    shared.add(flowerGround, placedCylinder(ar - 0.16, ar - 0.16, 0.14, ax, Y.paving + 0.36, az, 40));
    for (let i = 0; i < 240; i++) {
      const a = i * 2.39996;
      const rr = 1.98 + Math.sqrt((i % 24) / 24) * 1.72;
      shared.add(marigold[i % 3], new THREE.IcosahedronGeometry(0.14 + gr() * 0.06, 0).scale(1.3, 0.55, 1.3)
        .translate(ax + Math.cos(a) * rr, Y.paving + 0.51 + gr() * 0.06, az + Math.sin(a) * rr));
    }
    for (let i = 0; i < 44; i++) {
      const a = i * 2.39996;
      const rr = Math.sqrt((i + 0.5) / 44) * 1.85;
      const h = 0.72 + 0.36 * (1 - rr / 2.0);
      shared.add(boxGreen, new THREE.IcosahedronGeometry(0.54 + gr() * 0.14, 1).scale(1.25, 0.68, 1.25)
        .rotateY(a).translate(ax + Math.cos(a) * rr, Y.paving + h, az + Math.sin(a) * rr));
    }
    addPalm(ax, az, Y.paving + 0.85, 0.45, 0.28, 1.55, 14);
    for (const side of [-1, 1]) {
      shared.add(bollardGreen, placedCylinder(0.09, 0.10, 0.62, ax + side * 2.55, Y.paving + 0.42, az, 10));
    }
    for (const rotY of [0, Math.PI / 4]) {
      blocks.push({ cx: ax, cz: az, hx: 2.85, hz: 2.85, rotY, maxY: 2.2, label: '综合办公楼圆形花坛' });
    }

    // 2. 桂林路正门东侧河滨花坛岛（64284/left.jpg: guilin-e 东人行道与 canalWest 之间）
    const gx = 103.5, gz = -24.0;
    shared.add(granite, new THREE.CylinderGeometry(1, 1, 0.34, 36).scale(3.1, 1, 6.0).translate(gx, Y.grass + 0.17, gz));
    shared.add(capPink, new THREE.CylinderGeometry(1, 1, 0.08, 36).scale(3.18, 1, 6.08).translate(gx, Y.grass + 0.36, gz));
    for (let i = 0; i < 64; i++) {
      const a = i * 2.39996;
      const rx = Math.sqrt((i + 0.5) / 64) * 2.55;
      const rz = Math.sqrt((i + 0.5) / 64) * 5.2;
      shared.add(marigold[i % 2], new THREE.IcosahedronGeometry(0.20 + gr() * 0.06, 0).scale(1.3, 0.6, 1.3)
        .translate(gx + Math.cos(a) * rx, Y.grass + 0.42, gz + Math.sin(a) * rz));
    }
    addPalm(gx, gz + 0.4, Y.grass + 0.38, 0.35, 0.24, 1.4, 12);
    for (const [cx, cz, ch] of [[gx + 0.4, gz - 3.2, 6.4], [gx - 0.6, gz - 1.2, 5.2], [gx + 0.3, gz + 3.0, 5.8]]) {
      shared.add(palmTrunk, placedCylinder(0.11, 0.20, ch * 0.8, cx, Y.grass + 0.36, cz, 8));
      for (let t = 0; t < 4; t++) {
        const rr = 1.65 * (1 - t / 4.8);
        const yy = 2.0 + t * (ch - 2.4) / 3.2;
        for (let j = 0; j < 5; j++) {
          const a = j * 1.25 + t * 0.8;
          shared.add(cedarMat, new THREE.IcosahedronGeometry(0.55 + rr * 0.26, 1).scale(1.35, 0.48, 1.15)
            .translate(cx + Math.cos(a) * rr * 0.5, Y.grass + 0.36 + yy, cz + Math.sin(a) * rr * 0.5));
        }
      }
    }
    blocks.push({ cx: gx, cz: gz, hx: 3.1, hz: 5.9, rotY: 0, maxY: 6.5, label: '东侧河滨花坛' });

    // 3. 六教商学院南庭院双海枣树池（64283/left,back.jpg: 夹木栈道两侧，避开遮阳伞 u=±6）
    const ljPt = (u: number, v: number): [number, number] => [28.955 - 0.988 * u + 0.155 * v, -53.485 + 0.155 * u + 0.988 * v];
    for (const u of [-3.8, 3.8]) {
      for (const v of [5.4, 10.6]) {
        const [px, pz] = ljPt(u, v);
        shared.add(granite, placedBox(2.2, 0.26, 2.2, px, Y.paving + 0.13, pz, 0.155));
        shared.add(grass, placedBox(1.9, 0.28, 1.9, px, Y.paving + 0.15, pz, 0.155));
        addPalm(px, pz, Y.paving + 0.28, 1.45 + gr() * 0.35, 0.34, 2.05, 16);
        blocks.push({ cx: px, cz: pz, hx: 1.15, hz: 1.15, rotY: 0.155, maxY: 2.8, label: '商学院海枣树池' });
      }
    }
  }
}
