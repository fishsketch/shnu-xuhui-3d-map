import * as THREE from 'three';
import { getRoadNetwork } from '../data/roadNetwork';
import { OSM_CAMPUS } from '../data/campusData';
import type { StudentAvatar } from '../scene/avatar';
import type { BuiltLandmark, Collider, NavRoute, RoamPerspective, TravelMode, WalkPlatform } from '../types/campus';
import { pointInPolygon, signedDistToPolygon, type Poly } from '../utils/geo';

export interface RoamTelemetry {
  mode: TravelMode;
  speedKmh: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  autoCruise: boolean;
  remainingMeters: number;
}

/** 统一后的碰撞体：预先算好包围盒，逐帧先粗筛再精测 */
interface Prepared {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
  minY?: number;
  obb?: { cx: number; cz: number; hx: number; hz: number; cos: number; sin: number };
  poly?: Poly;
  water?: boolean;
}

/** 地面模式下允许活动的范围（校园 + 门口城市道路） */
const GROUND_BOUNDS = { minX: -520, maxX: 560, minZ: -330, maxZ: 340 };
const FLY_BOUNDS = { minX: -700, maxX: 700, minZ: -430, maxZ: 430 };

function prepare(c: Collider): Prepared {
  if ('poly' in c) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of c.poly) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    return { minX, maxX, minZ, maxZ, maxY: c.maxY, poly: c.poly, water: c.tag === 'water' };
  }
  if ('cx' in c) {
    const cos = Math.cos(c.rotY);
    const sin = Math.sin(c.rotY);
    const ex = Math.abs(c.hx * cos) + Math.abs(c.hz * sin);
    const ez = Math.abs(c.hx * sin) + Math.abs(c.hz * cos);
    return { minX: c.cx - ex, maxX: c.cx + ex, minZ: c.cz - ez, maxZ: c.cz + ez, maxY: c.maxY, minY:c.minY, obb: { cx: c.cx, cz: c.cz, hx: c.hx, hz: c.hz, cos, sin } };
  }
  return { minX: c.minX, maxX: c.maxX, minZ: c.minZ, maxZ: c.maxZ, maxY: c.maxY };
}

export class RoamController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly domElement: HTMLElement;
  private readonly avatar: StudentAvatar;
  // 场景碰撞体在启动时固定。每格仅索引相邻轮廓，校门、围墙和树干无需遍历全校。
  private readonly grid = new Map<number, Prepared[]>();
  private readonly emptyCell: Prepared[] = [];
  private readonly platforms: WalkPlatform[];
  private readonly heightAt: (x: number, z: number) => number;

  private active = false;
  private perspective: RoamPerspective = 'third';
  private travelMode: TravelMode = 'walk';

  private readonly pos = new THREE.Vector3();
  private velY = 0;
  private forwardSpeed = 0;
  private isGrounded = true;
  private yaw = 0;
  private pitch = 0.24;
  private thirdDistance = 8.5;
  private stuckTime = 0;

  private activeRoute: NavRoute | null = null;
  private routeIdx = 0;
  private autoCruise = false;

  private readonly keys = new Set<string>();
  private virtualForward = 0;
  private virtualStrafe = 0;
  private dragId: number | null = null;
  private readonly cameraStep = new THREE.Vector3();
  private lastPointerX = 0;
  private lastPointerY = 0;

  private onPerspectiveChange?: (p: RoamPerspective) => void;
  private onLocationUpdate?: (text: string) => void;
  private onTravelModeChange?: (m: TravelMode) => void;
  private readonly landmarks: BuiltLandmark[];
  private onRouteArrived?: () => void;
  private onCruiseBlocked?: () => void;
  private lastLocationReport = 0;
  private readonly lookTarget = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    avatar: StudentAvatar,
    colliders: Collider[],
    platforms: WalkPlatform[],
    heightAt: (x: number, z: number) => number,
    callbacks?: {
      landmarks?: BuiltLandmark[];
      onPerspectiveChange?: (p: RoamPerspective) => void;
      onLocationUpdate?: (text: string) => void;
      onTravelModeChange?: (m: TravelMode) => void;
      onRouteArrived?: () => void;
      onCruiseBlocked?: () => void;
    }
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.avatar = avatar;
    for (const shape of colliders) {
      const c = prepare(shape);
      // 覆盖车身、步行和相机检查中的最大半径。
      for (let x = Math.floor((c.minX-2)/16); x <= Math.floor((c.maxX+2)/16); x++) {
        for (let z = Math.floor((c.minZ-2)/16); z <= Math.floor((c.maxZ+2)/16); z++) {
          const key = x * 1024 + z;
          if (!this.grid.has(key)) this.grid.set(key, []);
          this.grid.get(key)!.push(c);
        }
      }
    }
    this.platforms = platforms;
    this.heightAt = heightAt;
    this.onPerspectiveChange = callbacks?.onPerspectiveChange;
    this.landmarks = callbacks?.landmarks ?? [];
    this.onLocationUpdate = callbacks?.onLocationUpdate;
    this.onTravelModeChange = callbacks?.onTravelModeChange;
    this.onRouteArrived = callbacks?.onRouteArrived;
    this.onCruiseBlocked = callbacks?.onCruiseBlocked;
    this.bindEvents();
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.isComposing) return;
      this.keys.add(e.code);
      if (e.code === 'Space') {
        e.preventDefault();
        if (this.travelMode === 'walk' && this.isGrounded) {
          this.velY = 7.5;
          this.isGrounded = false;
        }
      } else if (e.code === 'KeyV') {
        this.togglePerspective();

      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => this.resetInput());
    this.domElement.addEventListener('pointerdown', (e) => {
      if (!this.active || this.dragId !== null) return;
      this.dragId = e.pointerId;
      this.domElement.setPointerCapture(e.pointerId);
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.active || this.dragId !== e.pointerId) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.turnTo(this.yaw-dx*.0055);
      if (this.perspective === 'first') {
        // 拖拽向下 = 低头
        this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.0045, -1.15, 1.15);
      } else {
        this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0045, 0.06, 1.05);
      }
    });

    this.domElement.addEventListener('lostpointercapture', (e) => {
      if (this.dragId === e.pointerId) this.dragId = null;
    });

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        if (!this.active || this.perspective !== 'third') return;
        this.thirdDistance = THREE.MathUtils.clamp(this.thirdDistance + e.deltaY * 0.01, 4.5, 28);
      },
      { passive: true }
    );
  }

  /** 脚下的地面高度：路面 / 人行道 / 草地，叠加上曲桥与湖心岛平台 */
  private groundAt(x: number, z: number): number {
    let h = this.heightAt(x, z);
    for (const p of this.platforms) {
      if (pointInPolygon(x, z, p.poly)) h = Math.max(h, p.top);
    }
    return h;
  }

  private nearby(x: number, z: number): Prepared[] {
    return this.grid.get(Math.floor(x/16) * 1024 + Math.floor(z/16)) ?? this.emptyCell;
  }

  /** 位置 (x, z) 以半径 r 是否与碰撞体相交；站在平台上时忽略水面碰撞 */
  private blocked(x: number, z: number, r: number, y = this.pos.y): boolean {
    for (const c of this.nearby(x,z)) {
      if (x + r < c.minX || x - r > c.maxX || z + r < c.minZ || z - r > c.maxZ) continue;
      if (y >= c.maxY || (c.minY !== undefined && y < c.minY)) continue;
      if (c.obb) {
        const dx = x - c.obb.cx;
        const dz = z - c.obb.cz;
        if (Math.abs(dx * c.obb.cos - dz * c.obb.sin) <= c.obb.hx + r && Math.abs(dx * c.obb.sin + dz * c.obb.cos) <= c.obb.hz + r) return true;
        continue;
      }
      if (c.poly) {
        if (c.water && this.platforms.some((p) => pointInPolygon(x,z,p.poly))) continue;
        if (signedDistToPolygon(x, z, c.poly) < r) return true;
        continue;
      }
      return true;
    }
    return false;
  }

  /** 漫游标签沿视线检查附近网格，允许从门洞内看穿，避免远处楼名贴在面前的墙上。 */
  public pinOccluded(target:THREE.Vector3):boolean {
    const eye=this.camera.position;
    const dx=target.x-eye.x, dy=target.y-eye.y, dz=target.z-eye.z;
    const steps=Math.ceil(Math.hypot(dx,dy,dz)/.65);
    for(let i=1;i<steps-1;i++) {
      const t=i/steps;
      if (this.blocked(eye.x+t*dx,eye.z+t*dz,.035,eye.y+t*dy)) return true;
    }
    return false;
  }

  /** 该点是否可以站立（小地图跳转用） */
  public canStandAt(x: number, z: number, radius = this.radius()): boolean {
    return x >= GROUND_BOUNDS.minX && x <= GROUND_BOUNDS.maxX
      && z >= GROUND_BOUNDS.minZ && z <= GROUND_BOUNDS.maxZ
      && !this.blocked(x, z, radius, 0.1);
  }

  public resetInput(): void {
    this.keys.clear();
    this.dragId = null;
    this.setVirtualInput(0, 0);
    this.autoCruise = false;
    this.forwardSpeed = 0;
  }

  /** 飞行和鸟瞰共享同一份楼体、屋顶和看台净空。 */
  public clearanceAt(x:number,z:number):number {
    let height=2;
    for (const c of this.nearby(x,z)) {
      if (c.maxY+2<=height || x < c.minX-1 || x > c.maxX+1 || z < c.minZ-1 || z > c.maxZ+1) continue;
      if (c.poly && signedDistToPolygon(x,z,c.poly) > 1) continue;
      if (c.obb) {
        const {cx,cz,cos,sin,hx,hz} = c.obb;
        if (Math.abs((x-cx)*cos-(z-cz)*sin)>hx+1 || Math.abs((x-cx)*sin+(z-cz)*cos)>hz+1) continue;
      }
      height=c.maxY+2;
    }
    return height;
  }

  // 飞行时保持屋顶净空，落地时按同心环寻找可站立的位置。
  private settle(): void {
    if (this.travelMode === 'fly') {
      this.pos.y=Math.max(this.pos.y,this.clearanceAt(this.pos.x,this.pos.z));
      return;
    }
    const x = THREE.MathUtils.clamp(this.pos.x, GROUND_BOUNDS.minX, GROUND_BOUNDS.maxX);
    const z = THREE.MathUtils.clamp(this.pos.z, GROUND_BOUNDS.minZ, GROUND_BOUNDS.maxZ);
    for (let r = 0; r <= 90; r++) {
      const steps = Math.max(1, 4 * r);
      for (let i = 0; i < steps; i++) {
        const a = i * 2 * Math.PI / steps;
        const px = x + r * Math.cos(a), pz = z + r * Math.sin(a);
        if (px < GROUND_BOUNDS.minX || px > GROUND_BOUNDS.maxX || pz < GROUND_BOUNDS.minZ || pz > GROUND_BOUNDS.maxZ) continue;
        if (!this.canStandAt(px,pz) || (this.travelMode==='car' && this.carEndsBlocked(px,pz,this.yaw))) continue;
        this.pos.set(px, this.groundAt(px,pz), pz);
        return;
      }
    }
    this.pos.set(63, this.groundAt(63,-38), -38);
  }

  // 车体长 4.3 米，单个半径只会挡住中心。前、后轴各加一个探测点。
  private carEndsBlocked(x:number,z:number,yaw:number):boolean {
    const dx=1.15*Math.sin(yaw), dz=1.15*Math.cos(yaw);
    return this.blocked(x+dx,z+dz,.98) || this.blocked(x-dx,z-dz,.98);
  }

  private turnTo(yaw:number):void {
    if (this.travelMode!=='car' || !this.carEndsBlocked(this.pos.x,this.pos.z,yaw)) this.yaw=yaw;
  }

  private bodyBlocked(x:number,z:number,r:number):boolean {
    return this.blocked(x,z,r) || (this.travelMode==='car' && this.carEndsBlocked(x,z,this.yaw));
  }

  /** 分轴移动：撞墙时沿墙滑动 */
  private tryMove(mx: number, mz: number, r: number): boolean {
    const bounds = this.travelMode === 'fly' ? FLY_BOUNDS : GROUND_BOUNDS;
    let moved = false;
    const nx = THREE.MathUtils.clamp(this.pos.x + mx, bounds.minX, bounds.maxX);
    const nz = THREE.MathUtils.clamp(this.pos.z + mz, bounds.minZ, bounds.maxZ);
    if (this.travelMode === 'fly' || !this.bodyBlocked(nx, nz, r)) {
      moved = nx !== this.pos.x || nz !== this.pos.z;
      this.pos.x = nx;
      this.pos.z = nz;
      return moved;
    }
    if (nx !== this.pos.x && !this.bodyBlocked(nx, this.pos.z, r)) {
      this.pos.x = nx;
      moved = true;
    }
    if (nz !== this.pos.z && !this.bodyBlocked(this.pos.x, nz, r)) {
      this.pos.z = nz;
      moved = true;
    }
    return moved;
  }

  private radius(): number {
    return this.travelMode === 'car' ? 1.0 : this.travelMode === 'bike' ? 0.5 : 0.4;
  }

  private everStarted = false;

  public start(spawn: [number, number, number], lookAtTarget?: [number, number]): void {
    this.active = true;
    this.resetInput();
    this.forwardSpeed = 0;
    this.stuckTime = 0;
    this.pos.set(spawn[0], this.travelMode === 'fly' ? Math.max(18, spawn[1]) : this.groundAt(spawn[0], spawn[2]), spawn[2]);
    this.velY = 0;
    this.isGrounded = this.travelMode !== 'fly';
    if (lookAtTarget) {
      this.yaw = Math.atan2(-(lookAtTarget[0] - spawn[0]), -(lookAtTarget[1] - spawn[2]));
    }
    this.pitch = this.perspective === 'first' ? 0 : 0.24;
    this.settle();
    this.avatar.setTravelMode(this.travelMode);
    this.avatar.group.position.copy(this.pos);
    this.avatar.group.rotation.y = this.yaw + Math.PI;
    this.avatar.group.visible = this.perspective === 'third';
    this.reportLocation(true);
    this.syncCamera(1);
    this.everStarted = true;
  }

  /** 是否漫游过（用于返回漫游模式时决定“原地继续”还是“首次出生”） */
  public hasRoamed(): boolean {
    return this.everStarted;
  }

  /** 从上次位置继续漫游（不传送），返回漫游模式 / 导航切入漫游时使用 */
  public resume(): void {
    if (!this.everStarted) return;
    this.active = true;
    this.resetInput();
    this.forwardSpeed = 0;
    this.stuckTime = 0;
    this.isGrounded = this.travelMode !== 'fly';
    if (this.travelMode !== 'fly') {
      this.pos.y = this.groundAt(this.pos.x, this.pos.z);
      this.velY = 0;
    }
    this.settle();
    this.avatar.setTravelMode(this.travelMode);
    this.avatar.group.position.copy(this.pos);
    this.avatar.group.rotation.y = this.yaw + Math.PI;
    this.avatar.group.visible = this.perspective === 'third';
    this.reportLocation(true);
    this.syncCamera(1);
  }

  public stop(): void {
    this.active = false;
    this.autoCruise = false;
    this.resetInput();
    this.avatar.group.visible = false;
    this.setVirtualInput(0, 0);
  }

  public setVirtualInput(forward: number, strafe: number): void {
    this.virtualForward = THREE.MathUtils.clamp(forward, -1, 1);
    this.virtualStrafe = THREE.MathUtils.clamp(strafe, -1, 1);
  }

  public getPosition(): THREE.Vector3 {
    return this.pos;
  }

  public setTravelMode(mode: TravelMode): void {
    this.travelMode = mode;
    this.forwardSpeed = 0;
    this.avatar.setTravelMode(mode);
    if (mode === 'fly') {
      this.pos.y = Math.max(this.pos.y, 14);
      this.isGrounded = false;
      this.thirdDistance = Math.max(this.thirdDistance, 14);
    } else {
      this.velY = 0;
      this.isGrounded = true;
      this.thirdDistance = mode === 'car' ? 11.5 : 8.5;
      if (this.active) this.pos.y = this.groundAt(this.pos.x, this.pos.z);
    }
    if (this.active) this.settle();
    this.onTravelModeChange?.(mode);
  }

  public viewState(): number[] {
    return [this.pitch, this.thirdDistance, Number(this.perspective === 'first')];
  }

  public restoreView(yaw:number, pitch:number, distance:number, first:number): void {
    if (!!first !== (this.perspective === 'first')) this.togglePerspective();
    this.turnTo(yaw % (Math.PI*2));
    this.pitch = THREE.MathUtils.clamp(pitch, -1.15, 1.15);
    this.thirdDistance = THREE.MathUtils.clamp(distance, 4.5, 28);
    this.syncCamera(1);
  }

  public getTravelMode(): TravelMode {
    return this.travelMode;
  }

  public setRoute(route: NavRoute | null): void {
    if (this.autoCruise) this.forwardSpeed = 0;
    this.activeRoute = route;
    this.routeIdx = 1;
    this.autoCruise = false;
    if (route) {
      const ahead = route.points.find(([x,z])=>Math.hypot(x-this.pos.x,z-this.pos.z)>2) ?? route.points[1];
      if (ahead) {
        this.turnTo(Math.atan2(this.pos.x-ahead[0], this.pos.z-ahead[1]));
        this.avatar.group.rotation.y = this.yaw + Math.PI;
        this.syncCamera(1);
      }
    }
  }

  public offRoute(): boolean {
    const pts = this.activeRoute?.points;
    if (!pts) return false;
    const a = pts[Math.max(0,this.routeIdx - 1)], b = pts[this.routeIdx];
    if (!a || !b) return true;
    const dx=b[0]-a[0], dz=b[1]-a[1];
    const k = THREE.MathUtils.clamp(((this.pos.x-a[0])*dx+(this.pos.z-a[1])*dz)/(dx*dx+dz*dz || 1),0,1);
    return Math.hypot(a[0]+dx*k-this.pos.x,a[1]+dz*k-this.pos.z)>3.5;
  }

  public hasRoute(): boolean {
    return !!this.activeRoute;
  }

  public toggleAutoCruise(): boolean {
    if (!this.activeRoute || this.activeRoute.points.length < 2) {
      this.autoCruise = false;
      return false;
    }
    this.autoCruise = !this.autoCruise;
    this.stuckTime = 0;
    // 暂停和继续都从静止开始，避免停在路口时继续滑行。
    this.forwardSpeed = 0;
    return this.autoCruise;
  }

  public togglePerspective(): RoamPerspective {
    this.perspective = this.perspective === 'third' ? 'first' : 'third';
    this.avatar.group.visible = this.active && this.perspective === 'third';
    if (this.perspective === 'first') this.pitch = THREE.MathUtils.clamp(this.pitch, -0.5, 0.5);
    else this.pitch = Math.max(0.16, this.pitch);
    this.onPerspectiveChange?.(this.perspective);
    return this.perspective;
  }

  private computeRemainingMeters(): number {
    if (!this.activeRoute || this.routeIdx >= this.activeRoute.points.length) return 0;
    const pts = this.activeRoute.points;
    let rem = Math.hypot(pts[this.routeIdx][0] - this.pos.x, pts[this.routeIdx][1] - this.pos.z);
    for (let i = this.routeIdx; i < pts.length - 1; i++) rem += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    return Math.round(rem);
  }

  public getTelemetry(): RoamTelemetry {
    return {
      mode: this.travelMode,
      speedKmh: Math.round(Math.abs(this.forwardSpeed) * 3.6),
      x: this.pos.x,
      y: this.pos.y,
      z: this.pos.z,
      yaw: this.yaw,
      autoCruise: this.autoCruise,
      remainingMeters: this.computeRemainingMeters(),
    };
  }

  public update(elapsed: number, dt: number): void {
    if (!this.active) return;

    const wDown = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const sDown = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const aDown = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const dDown = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const shiftDown = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const spaceDown = this.keys.has('Space');
    const manual = wDown || sDown || aDown || dDown || Math.abs(this.virtualForward) > 0.01 || Math.abs(this.virtualStrafe) > 0.01;
    if (this.autoCruise && (manual || spaceDown || this.keys.has('KeyE') || this.keys.has('KeyQ'))) {
      this.autoCruise = false;
      if (spaceDown) this.forwardSpeed = 0;
    }
    if (!this.autoCruise && this.activeRoute) {
      const pts = this.activeRoute.points;
      let best = 4;
      for (let i = this.routeIdx; i < pts.length; i++) {
        const d = Math.hypot(pts[i][0] - this.pos.x, pts[i][1] - this.pos.z);
        if (d < best) {
          best = d;
          this.routeIdx = Math.min(i + 1, pts.length - 1);
        }
      }
      if (this.routeIdx === pts.length - 1 && Math.hypot(pts[this.routeIdx][0]-this.pos.x, pts[this.routeIdx][1]-this.pos.z) < 1.8) {
        this.onRouteArrived?.();
      }
    }

    let steerAngle = 0;
    let braking = spaceDown || sDown;

    if (this.autoCruise && this.activeRoute && this.routeIdx < this.activeRoute.points.length) {
      braking = false;
      const target = this.activeRoute.points[this.routeIdx];
      const dx = target[0] - this.pos.x;
      const dz = target[1] - this.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < (this.routeIdx === this.activeRoute.points.length - 1 ? 0.75 : 0.16)) {
        this.routeIdx++;
        this.stuckTime = 0;
        if (this.routeIdx >= this.activeRoute.points.length) {
          this.autoCruise = false;
          this.forwardSpeed = 0;
          this.onRouteArrived?.();
        }
      } else {
        const isLast = this.routeIdx >= this.activeRoute.points.length - 1;
        // 前方要急转弯时提前减速，避免切弯冲上路口
        let cruise = this.travelMode === 'car' ? 8.0 : this.travelMode === 'bike' ? 6.0 : this.travelMode === 'fly' ? 24.0 : 4.2;
        if (this.travelMode === 'car' || this.travelMode === 'bike') {
          const next = this.activeRoute.points[this.routeIdx + 1];
          if (next) {
            const turn = Math.abs(angleDiff(Math.atan2(-(next[0] - target[0]), -(next[1] - target[1])), Math.atan2(-dx, -dz)));
            if (turn > 0.45 && dist < 16) cruise = Math.min(cruise, 3.8);
          }
        }
        const desiredYaw = Math.atan2(-dx, -dz);
        if (this.travelMode === 'walk' || this.travelMode === 'fly') {
          // 步行 / 飞行：朝向平滑转向，沿路线方向前进
          this.yaw = approachAngle(this.yaw, desiredYaw, dt * (this.travelMode === 'fly' ? 1.6 : 3.2));
          const fx = dx / dist;
          const fz = dz / dist;
          const speed = isLast && dist < 6 ? Math.max(1.2, cruise * (dist / 6)) : cruise;
          this.forwardSpeed = speed;
          const step = Math.min(speed * dt, dist);
          if (!this.tryMove(fx * step, fz * step, this.radius())) this.stuckTime += dt;
          else this.stuckTime = 0;
          if (this.travelMode === 'fly') {
            const targetY = Math.max(30, this.pos.y);
            this.pos.y += (targetY - this.pos.y) * Math.min(1, dt * 1.2);
          }
          this.avatar.group.rotation.y = this.yaw + Math.PI;
        } else {
          // 骑行 / 驾车：按车速转向，和手动驾驶同一套物理与碰撞
          const isCar = this.travelMode === 'car';
          this.forwardSpeed = Math.min(cruise, this.forwardSpeed + (isCar ? 4.8 : 5.2) * dt);
          // 近距离接入路口时让前轴朝下一段转向，不能让车头横扫路边的台阶或雕像。
          const ahead = this.activeRoute.points[this.routeIdx + 1];
          const heading = isCar && dist < 2.2 && ahead
            ? Math.atan2(this.pos.x-ahead[0], this.pos.z-ahead[1]) : desiredYaw;
          this.turnTo(approachAngle(this.yaw, heading, (isCar ? 1.5 : 2.2)*dt));
          steerAngle = THREE.MathUtils.clamp(angleDiff(heading, this.yaw) * 1.5, -1, 1);
          const step = Math.min(dist, this.forwardSpeed * dt);
          if (!this.tryMove(dx * step / dist, dz * step / dist, this.radius())) {
            this.stuckTime += dt;
            this.forwardSpeed *= 0.3;
          } else {
            this.stuckTime = 0;
          }
          this.avatar.group.rotation.y = this.yaw + Math.PI;
        }
        if (this.stuckTime > 2.5) {
          this.autoCruise = false;
          this.forwardSpeed = 0;
          this.onCruiseBlocked?.();
        }
      }
    } else if (this.travelMode === 'fly') {
      const fInput = THREE.MathUtils.clamp((wDown ? 1 : 0) - (sDown ? 1 : 0) + this.virtualForward, -1, 1);
      const sInput = THREE.MathUtils.clamp((dDown ? 1 : 0) - (aDown ? 1 : 0) + this.virtualStrafe, -1, 1);
      const upInput = (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);
      const flySpeed = shiftDown ? 48 : 26;
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);
      let mx = fx * fInput + rx * sInput;
      let mz = fz * fInput + rz * sInput;
      const len = Math.hypot(mx, mz);
      if (len > 0.001) {
        mx = (mx / len) * flySpeed * dt;
        mz = (mz / len) * flySpeed * dt;
        this.tryMove(mx, mz, 0);
        this.forwardSpeed = flySpeed;
        this.avatar.group.rotation.y = Math.atan2(mx, mz);
      } else {
        this.forwardSpeed = 0;
      }
      this.pos.y = THREE.MathUtils.clamp(this.pos.y + upInput * 20 * dt, 3, 260);
    } else if (this.travelMode === 'bike' || this.travelMode === 'car') {
      const isCar = this.travelMode === 'car';
      // 校内汽车严格限速 30 km/h (8.33 m/s)；自行车最高 22 km/h (6.1 m/s)
      const maxFwd = isCar ? 8.33 : 6.1;
      const maxRev = isCar ? -3.5 : -2.0;
      const accel = isCar ? (shiftDown ? 7.5 : 4.8) : 5.2;
      steerAngle = THREE.MathUtils.clamp((aDown ? 1 : 0) - (dDown ? 1 : 0) - this.virtualStrafe, -1, 1);
      const forwardInput = THREE.MathUtils.clamp((wDown ? 1 : 0) - (sDown ? 1 : 0) + this.virtualForward, -1, 1);
      if (spaceDown) {
        this.forwardSpeed *= Math.max(0, 1 - dt * 6.5);
      } else if (forwardInput > 0.05) {
        this.forwardSpeed = Math.min(maxFwd, this.forwardSpeed + accel * dt);
      } else if (forwardInput < -0.05) {
        this.forwardSpeed = Math.max(maxRev, this.forwardSpeed - accel * 1.15 * dt);
      } else {
        this.forwardSpeed *= Math.max(0, 1 - dt * 1.8);
      }
      if (Math.abs(this.forwardSpeed) < 0.06 && !wDown && !sDown) this.forwardSpeed = 0;
      const turnFactor = isCar ? Math.min(1, Math.abs(this.forwardSpeed) / 2.0) : 1;
      const turnRate = (isCar ? 1.85 : 2.3) * turnFactor * (this.forwardSpeed >= -0.05 ? 1 : -1);
      this.turnTo(this.yaw+steerAngle*turnRate*dt);
      const step = this.forwardSpeed * dt;
      if (!this.tryMove(-Math.sin(this.yaw) * step, -Math.cos(this.yaw) * step, this.radius())) this.forwardSpeed *= 0.2;
      this.avatar.group.rotation.y = this.yaw + Math.PI;
    } else {
      // 步行
      const fInput = THREE.MathUtils.clamp((wDown ? 1 : 0) - (sDown ? 1 : 0) + this.virtualForward, -1, 1);
      const sInput = THREE.MathUtils.clamp((dDown ? 1 : 0) - (aDown ? 1 : 0) + this.virtualStrafe, -1, 1);
      const walkSpeed = shiftDown ? 9.5 : 5.2;
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);
      let mx = fx * fInput + rx * sInput;
      let mz = fz * fInput + rz * sInput;
      const len = Math.hypot(mx, mz);
      if (len > 0.001) {
        mx = (mx / len) * walkSpeed * dt;
        mz = (mz / len) * walkSpeed * dt;
        this.tryMove(mx, mz, this.radius());
        this.forwardSpeed = walkSpeed;
        const targetRot = Math.atan2(mx, mz);
        this.avatar.group.rotation.y += angleDiff(targetRot, this.avatar.group.rotation.y) * Math.min(1, dt * 12);
      } else {
        this.forwardSpeed = 0;
      }
    }

    if (this.travelMode === 'fly') this.settle();
    // 贴地：跳跃后落回脚下地面；上下台阶平滑过渡
    if (this.travelMode !== 'fly') {
      const ground = this.groundAt(this.pos.x, this.pos.z);
      if (!this.isGrounded || this.pos.y > ground + 0.02) {
        this.velY -= 24 * dt;
        this.pos.y += this.velY * dt;
        if (this.pos.y <= ground) {
          this.pos.y = ground;
          this.velY = 0;
          this.isGrounded = true;
        }
      } else {
        this.pos.y += (ground - this.pos.y) * Math.min(1, dt * 16);
      }
    }

    this.avatar.group.position.copy(this.pos);
    this.avatar.updateMotion(dt, this.travelMode, this.forwardSpeed, steerAngle, braking, this.isGrounded);
    this.syncCamera(dt);

    if (elapsed - this.lastLocationReport > 0.25) {
      this.lastLocationReport = elapsed;
      this.reportLocation(false);
    }
  }

  private syncCamera(dt: number): void {
    const cosPitch = Math.cos(this.pitch);
    const forwardX = -Math.sin(this.yaw) * cosPitch;
    const forwardY = Math.sin(this.pitch);
    const forwardZ = -Math.cos(this.yaw) * cosPitch;

    if (this.perspective === 'first') {
      const eyeH = this.travelMode === 'car' ? 1.45 : 1.68;
      this.eye.set(this.pos.x, this.pos.y + eyeH, this.pos.z);
      this.camera.position.copy(this.eye);
      // 视线方向 = yaw / pitch 决定的朝向：拖拽向上抬头，向下低头
      this.lookTarget.set(this.eye.x + forwardX * 20, this.eye.y + forwardY * 20, this.eye.z + forwardZ * 20);
      this.camera.lookAt(this.lookTarget);
      return;
    }

    this.lookTarget.set(this.pos.x, this.pos.y + 1.65, this.pos.z);
    const camX = this.lookTarget.x - forwardX * this.thirdDistance;
    const camZ = this.lookTarget.z - forwardZ * this.thirdDistance;
    // 相机不钻进地面 / 桥面
    const camY = Math.max(this.groundAt(camX, camZ) + 0.9, this.lookTarget.y + Math.sin(this.pitch) * this.thirdDistance + 1.2);
    const k = dt >= 1 ? 1 : Math.min(1, dt * 18);
    this.camera.position.x += (camX - this.camera.position.x) * k;
    this.camera.position.y += (camY - this.camera.position.y) * k;
    this.camera.position.z += (camZ - this.camera.position.z) * k;
    // 沿角色到插值后镜头的线段回缩，在墙面之前停下。
    const delta = this.cameraStep.subVectors(this.camera.position, this.lookTarget);
    const steps = Math.max(1, Math.ceil(delta.length() / 0.45));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (this.blocked(this.lookTarget.x + delta.x*t, this.lookTarget.z + delta.z*t, .32, this.lookTarget.y + delta.y*t - .2)) {
        this.camera.position.copy(this.lookTarget).addScaledVector(delta, Math.max(.01, (i-1)/steps));
        break;
      }
    }
    this.camera.lookAt(this.lookTarget);
  }

  private reportLocation(force: boolean): void {
    if (!this.onLocationUpdate && !force) return;
    const x = this.pos.x;
    const z = this.pos.z;
    let zoneText = '桂林路中轴';
    if (pointInPolygon(x, z, OSM_CAMPUS.campusPolygons.west)) zoneText = '西部校区 · 桂林路100号';
    else if (pointInPolygon(x, z, OSM_CAMPUS.campusPolygons.east)) zoneText = '东部校区 · 桂林路81号';
    let nearest = '';
    let minDist = 42;
    for (const {data,spawn} of this.landmarks) {
      const d = Math.min(Math.hypot(x-spawn[0],z-spawn[1]), 8+Math.hypot(x-data.position[0],z-data.position[1]));
      if (d < minDist) {
        minDist = d;
        nearest = data.shortName;
      }
    }
    const net = getRoadNetwork();
    const hit = net.index.nearest(x,z);
    const road = hit && net.roads[hit.road];
    if (hit && road && hit.d <= road.half + road.walk + 1) {
      zoneText = (road.def.zone === 'west' ? '西部 · ' : road.def.zone === 'east' ? '东部 · ' : '') + road.def.name;
    }
    this.onLocationUpdate?.(nearest ? `${zoneText} · ${nearest}附近` : zoneText);
  }
}

/** 把 a 以最大角速度 maxStep 逼近 b（处理角度环绕） */
function approachAngle(a: number, b: number, maxStep: number): number {
  const diff = angleDiff(b, a);
  if (Math.abs(diff) <= maxStep) return b;
  return a + Math.sign(diff) * maxStep;
}

/** b − a 归一化到 (−π, π] */
function angleDiff(b: number, a: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}
