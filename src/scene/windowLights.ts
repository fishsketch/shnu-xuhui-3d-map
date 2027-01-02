import * as THREE from 'three';
import { makeRng } from '../utils/geo';

const ROOMS = 64;

/** 一条可重复的小贴图。窗上部透出灯带，底部因窗台、桌椅遮挡逐渐变暗。 */
export function windowLightStrip(): THREE.DataTexture {
  const rng = makeRng(64287);
  const size = 32, width = ROOMS*size;
  const data = new Uint8Array(width*size*4);
  for (let room=0;room<ROOMS;room++){
    const power = rng()<.43 ? .015 : .44+rng()*.49;
    const blue = .65+rng()*.6;
    const shade = rng()*.37;
    for(let y=0;y<size;y++) for(let x=0;x<size;x++){
      const u=x/size, v=y/size;
      const lamp = v>.72 && v<.8 && u>.22 && u<.78;
      const glow = power*(lamp ? 1.23 : (.26+.69*v)*(u<shade ? .52 : 1));
      const i=4*(y*width+room*size+x);
      data[i]=Math.min(255,255*glow);
      data[i+1]=Math.min(255,240*glow);
      data[i+2]=Math.min(255,241*glow*blue);
      data[i+3]=255;
    }
  }
  const tex=new THREE.DataTexture(data,width,size);
  tex.channel=2;
  tex.wrapS=THREE.RepeatWrapping;
  tex.minFilter=THREE.LinearMipmapLinearFilter;
  tex.magFilter=THREE.LinearFilter;
  tex.generateMipmaps=true;
  tex.needsUpdate=true;
  return tex;
}

/** 按每块矩形玻璃的对角线找中心。压缩后的面索引不一定相邻，同窗的两三角形仍共用中心。 */
export function assignWindowLights(mesh:THREE.Mesh,material:THREE.MeshStandardMaterial,strip:THREE.Texture):void {
  const geo=mesh.geometry, pos=geo.getAttribute('position'), indices=geo.index;
  if(!pos || geo.hasAttribute('uv2')) return;
  const uv=new THREE.BufferAttribute(new Float32Array(pos.count*2),2);
  const pts=[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()];
  const ids=[0,0,0];
  const count=indices?.count ?? pos.count;
  for(let i=0;i<count;i+=3){
    for(let k=0;k<3;k++){
      ids[k]=indices ? indices.getX(i+k) : i+k;
      pts[k].fromBufferAttribute(pos,ids[k]).applyMatrix4(mesh.matrixWorld);
    }
    let longest=-1, diagonal=0;
    for(let k=0;k<3;k++){
      const d=pts[k].distanceToSquared(pts[(k+1)%3]);
      if(d>longest){diagonal=k;longest=d;}
    }
    const a=pts[diagonal],b=pts[(diagonal+1)%3];
    const width=Math.hypot(a.x-b.x,a.z-b.z);
    const rooms=Math.max(1,Math.round(width/4.2));
    const axis=Math.abs(a.x-b.x)>Math.abs(a.z-b.z)?'x':'z';
    const mid=(a[axis]+b[axis])/2, height=(a.y+b.y)/2;
    // 对齐相同楼层和开间，视角、帧率和加载次序不会改变开灯状态。
    const start=(Math.round(mid*2)*17+Math.round(height*2)*23+Math.round(a.x+b.x+a.z+b.z)*3)&(ROOMS-1);
    for(let k=0;k<3;k++){
      const u=pts[k][axis]<mid ? .018 : rooms-.018;
      uv.setXY(ids[k],(start+u)/ROOMS,pts[k].y<height ? .02 : .98);
    }
  }
  geo.setAttribute('uv2',uv);
  material.emissiveMap=strip;
}
