import * as THREE from 'three';
import type { QualityLevel } from '../types/campus';
import { getWaterShapes } from './waterShapes';

/**
 * 近水时以倒置相机绘制真实场景。在倒影相机的裁剪空间内将近裁面移到河面，
 * 从而只保留水面以上的建筑、树木、桥梁。远景和流畅档只计算天空反射。
 */
export function createWaterReflection(material: THREE.ShaderMaterial) {
  const u = material.uniforms;
  const mirror = new THREE.PerspectiveCamera();
  const view = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const plane = new THREE.Plane();
  const normal = new THREE.Vector3(0,1,0);
  const target = new THREE.Vector3();
  const lastPos = new THREE.Vector3();
  const lastRotation = new THREE.Quaternion();
  const bounds = getWaterShapes().bodies.flatMap(poly => {
    // 河道很长，按岸边分段判定是否真实进入画面，避免在其它校区也绘制一遍场景。
    const boxes: THREE.Box3[] = [];
    for (let i=0; i<poly.length; i++) {
      const a=poly[i], b=poly[(i+1)%poly.length];
      boxes.push(new THREE.Box3(
        new THREE.Vector3(Math.min(a[0],b[0])-2,-.45,Math.min(a[1],b[1])-2),
        new THREE.Vector3(Math.max(a[0],b[0])+2,-.25,Math.max(a[1],b[1])+2)
      ));
    }
    return boxes;
  });
  let buffer: THREE.WebGLRenderTarget | undefined;
  let last = -Infinity;
  let lastEnv: THREE.Texture | null = null;
  const hide = () => { u.uMirrorMix.value=0; last=-Infinity; };

  return (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, quality: QualityLevel) => {
    const pos = camera.position;
    if (quality==='low' || pos.y>85 || pos.y<.2) return hide();
    view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(view);
    if (!bounds.some(b=>b.distanceToPoint(pos)<150 && frustum.intersectsBox(b))) return hide();
    const time = performance.now();
    const width = quality==='high' ? 768 : 448;
    const height = Math.max(128,Math.round(width/camera.aspect));
    const moved = lastPos.distanceToSquared(pos);
    const turned = lastRotation.angleTo(camera.quaternion);
    u.uMirrorMix.value=1-THREE.MathUtils.smoothstep(pos.y,42,85);
    if (lastEnv===scene.environment && buffer?.width===width && buffer.height===height &&
        camera.fov===mirror.fov && moved<2 && turned<.09 &&
        time-last < (moved<.0004 && turned<.001 ? 500 : quality==='high' ? 62 : 100)) return;

    // 各水面高差 10 cm，倒影视点取其均值，避免额外的多遍全场绘制。
    const y=-.35;
    mirror.copy(camera,false);
    mirror.position.y=2*y-pos.y;
    camera.getWorldDirection(target);
    target.y=-target.y;
    mirror.up.setFromMatrixColumn(camera.matrixWorld,1);
    mirror.up.y=-mirror.up.y;
    mirror.lookAt(target.add(mirror.position));
    mirror.updateMatrixWorld();
    plane.set(normal,-y).applyMatrix4(mirror.matrixWorldInverse);
    const n=plane.normal, m=mirror.projectionMatrix.elements;
    const farCorner = n.x*Math.sign(n.x)/m[0]+n.y*Math.sign(n.y)/m[5]-n.z+plane.constant*(1+m[10])/m[14];
    if (farCorner < .001) return hide();
    const scale = 2/farCorner;
    m[2]=n.x*scale; m[6]=n.y*scale; m[10]=n.z*scale+1; m[14]=plane.constant*scale;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    u.uMirrorMatrix.value.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);

    buffer ??= new THREE.WebGLRenderTarget(width,height,{minFilter:THREE.LinearFilter});
    buffer.setSize(width,height);
    const previous=renderer.getRenderTarget();
    const shadows=renderer.shadowMap.autoUpdate;
    const visible=material.visible;
    const background=scene.background;
    try {
      material.visible=false;
      renderer.shadowMap.autoUpdate=false;
      scene.background=u.uSkyLow.value;
      renderer.setRenderTarget(buffer);
      renderer.render(scene,mirror);
    } finally {
      renderer.setRenderTarget(previous);
      renderer.shadowMap.autoUpdate=shadows;
      material.visible=visible;
      scene.background=background;
    }
    u.uMirror.value=buffer.texture;
    lastPos.copy(pos);
    lastRotation.copy(camera.quaternion);
    last=time;
    lastEnv=scene.environment;
  };
}
