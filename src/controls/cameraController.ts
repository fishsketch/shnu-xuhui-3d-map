import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

interface FlyState {
  startPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endPos: THREE.Vector3;
  endTarget: THREE.Vector3;
  lift: number;
  duration: number;
  elapsed: number;
}

export class OrbitCameraController {
  public readonly controls: OrbitControls;
  private flyState: FlyState | null = null;
  private enabled = true;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement,
    private readonly clearanceAt: (x:number,z:number)=>number) {
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.72;
    this.controls.panSpeed = 1.05;
    this.controls.zoomSpeed = 1.15;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 1250;
    this.controls.minPolarAngle = 0.16;
    this.controls.maxPolarAngle = Math.PI * 0.45;
    this.controls.screenSpacePanning = false;

    this.controls.addEventListener('start', () => {
      this.flyState = null;
    });
  }

  public setEnabled(val: boolean): void {
    this.enabled = val;
    this.controls.enabled = val;
    if (!val) this.flyState = null;
  }

  public flyTo(target: THREE.Vector3, cameraPos: THREE.Vector3, duration = 0.85): void {
    // 预采样飞行走廊，沿抛物线抬升镜头。起终点仍保留用户选定的观察角度。
    const startPos=this.controls.object.position.clone();
    const endPos=cameraPos.clone();
    endPos.y=Math.max(endPos.y,this.clearanceAt(endPos.x,endPos.z));
    const steps=Math.ceil(Math.hypot(endPos.x-startPos.x,endPos.z-startPos.z)/2);
    let lift=0;
    const sample = new THREE.Vector3();
    for(let i=1;i<steps;i++) {
      const t=i/steps;
      sample.lerpVectors(startPos,endPos,t);
      if (sample.y>110) continue;
      const gap=this.clearanceAt(sample.x,sample.z)-sample.y;
      lift=Math.max(lift,Math.min(70,gap/(4*t*(1-t))));
    }
    this.flyState = {
      startPos, lift,
      startTarget: this.controls.target.clone(),
      endPos,
      endTarget: target.clone(),
      duration,
      elapsed: 0,
    };
  }

  public update(dt: number): void {
    if (!this.enabled) return;

    if (this.flyState) {
      this.flyState.elapsed += dt;
      const t = Math.min(1, this.flyState.elapsed / this.flyState.duration);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      this.controls.object.position.lerpVectors(this.flyState.startPos, this.flyState.endPos, ease);
      this.controls.object.position.y += 4*ease*(1-ease)*this.flyState.lift;
      this.controls.target.lerpVectors(this.flyState.startTarget, this.flyState.endTarget, ease);
      if (t >= 1) this.flyState = null;
    }

    this.controls.target.x = THREE.MathUtils.clamp(this.controls.target.x, -510, 500);
    this.controls.target.z = THREE.MathUtils.clamp(this.controls.target.z, -320, 320);
    this.controls.target.y = THREE.MathUtils.clamp(this.controls.target.y, 0, 55);

    this.controls.update();
    // 手动拖拽、中途打断飞行和缩放也要检查最终相机位置。
    const camera=this.controls.object, p=camera.position;
    const minY=this.clearanceAt(p.x,p.z);
    if (p.y<minY) {
      p.y=minY;
      camera.lookAt(this.controls.target);
    }
  }
}
