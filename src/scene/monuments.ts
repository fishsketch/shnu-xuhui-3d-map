import * as THREE from 'three';
import { CAMPUS_BUILDINGS } from '../data/campusData';
import type { Collider } from '../types/campus';
import { makeRng } from '../utils/geo';
import { Collector, Y } from './ground';
import { inscription } from './materials';

type V = [number,number,number];

/** 以校方 64281、64286、64288 全景辨认形态。拍摄点并非基座中心，坐标取自对应地标。 */
export function buildMonuments(shared:Collector, blocks:Collider[]):void {
  const rng=makeRng(64281);
  const surface=(color:number)=>new THREE.MeshStandardMaterial({color,roughness:.89});
  const marble=surface(0xf0ecde), stone=surface(0xc4a57c), plinth=surface(0x4f4c46);
  const granite=surface(0xaaa393), leaf=surface(0x355728), grass=surface(0x63823b), fresh=surface(0x426b31);
  const blossom=[surface(0xe6ad37),surface(0xf6efc6),surface(0x95ae48)];

  function at(id:string, rot:number) {
    const [cx,cz]=CAMPUS_BUILDINGS.find(p=>p.id===id)!.position;
    const c=Math.cos(rot),s=Math.sin(rot);
    const add=(m:THREE.Material,g:THREE.BufferGeometry)=>{
      g.rotateY(rot).translate(cx,Y.grass,cz);
      shared.add(m,g);
    };
    const block=(label:string,x:number,z:number,w:number,d:number,h:number)=>{
      blocks.push({cx:cx+c*x+s*z,cz:cz-s*x+c*z,hx:w/2,hz:d/2,rotY:rot,maxY:Y.grass+h,label});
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
    box(leaf,[9.3,.48,.84],[0,.24,1.52]);
    flowers(9.3,2.38);
    block('校训花坛',0,1.95,9.35,1.83,.58);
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
}
