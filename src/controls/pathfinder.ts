import { LAKE_BRIDGE } from '../data/lakeBridge';
import * as THREE from 'three';
import { ZEBRA_CROSSING_Z } from '../data/campusRoads';
import { getRoadNetwork } from '../data/roadNetwork';
import type { Pt } from '../utils/geo';
import { ribbonGeometry } from '../scene/meshUtils';

/** 步行可走全部道路（含步行桥）；骑行 / 驾车不能上步行桥 */
export type RouteProfile = 'walk' | 'vehicle';

interface Path {
  points: Pt[];
  totalMeters: number;
}
export interface RouteResult extends Path {
  legs: Array<Path & { profile: RouteProfile }>;
}

interface GraphNode {
  x: number;
  z: number;
  /** [目标节点, 距离] */
  edges: Array<[number, number]>;
  walkOnly: boolean;
}

/**
 * 基于真实路网（平滑中心线 + 路口连通关系）的 A* 导航。
 * 路口处把各条道路最近的节点两两相连，桂林路斑马线处补充两幅路之间的人行连接。
 */
export class CampusPathfinder {
  public readonly group = new THREE.Group();
  private readonly nodes: GraphNode[] = [];
  private readonly motorLane = new Set<number>();
  private readonly roadNodes: number[][] = [];
  private navMesh: THREE.Mesh | null = null;
  private marker: THREE.Group | null = null;
  private readonly navTexture: THREE.CanvasTexture;
  private readonly navMaterial: THREE.MeshBasicMaterial;
  private markerRing: THREE.Mesh | null = null;
  private elapsed = 0;

  private gate = 0;
  private readonly reachable = new Map<boolean, Uint8Array>();
  private readonly edgePassable = new Map<number, boolean>();

  constructor(private readonly free: (x: number, z: number, vehicle: boolean) => boolean) {
    this.buildGraph();
    this.navTexture = createFlowTexture();
    this.navMaterial = new THREE.MeshBasicMaterial({
      map: this.navTexture,
      color: 0x22e3ff,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -60,
    });
  }

  private buildGraph(): void {
    const net = getRoadNetwork();
    net.roads.forEach((road) => {
      // 直接复用渲染中心线的每个折点，窄弯处不再用长弦截断转角。
      const ids = road.center.map(([x,z]) => this.addNode(x,z,road.def.kind === 'walk'));
      for (let k = 0; k < ids.length - 1; k++) this.addEdge(ids[k], ids[k + 1]);
      this.roadNodes.push(ids);
      if (road.def.id === 'gate-avenue') {
        this.gate = ids[0];
        // 学思西路至东上澳塘港桥之间，步行走北侧斑马线，车辆沿大道直行。
        for (const id of ids) {
          if (this.nodes[id].x > 73 && this.nodes[id].x < 95) this.motorLane.add(id);
        }
        const crossing = ZEBRA_CROSSING_Z.find(z => z < -40 && z > -60)!;
        const a = this.addNode(73, crossing + 0.6, true);
        const b = this.addNode(94, crossing - 0.6, true);
        this.addEdge(this.gate, a);
        this.addEdge(a, b);
        this.addEdge(b, ids.find(id => this.nodes[id].x >= 95)!);
      }
    });

    // 木桥仅允许步行，与西岸环湖路相接，不生成重复沥青面。
    const shore=net.roads.findIndex(r=>r.def.id==='lake-west');
    let prev = this.nearestOnRoad(shore,...LAKE_BRIDGE[0]);
    for(const [x,z] of LAKE_BRIDGE) {
      const id=this.addNode(x,z,true);
      this.addEdge(prev,id);
      prev=id;
    }

    // 路口：各道路离路口最近的节点互相连通
    for (const junction of net.junctions) {
      const near: number[] = [];
      for (const id of junction.roadIds) {
        const ri = net.roads.findIndex((r) => r.def.id === id);
        if (ri < 0) continue;
        const node = this.nearestOnRoad(ri, junction.x, junction.z);
        if (node >= 0 && !near.includes(node)) near.push(node);
      }
      for (let a = 0; a < near.length; a++) {
        for (let b = a + 1; b < near.length; b++) {
          const d = Math.hypot(this.nodes[near[a]].x - this.nodes[near[b]].x, this.nodes[near[a]].z - this.nodes[near[b]].z);
          if (d <= 60) this.addEdge(near[a], near[b]);
        }
      }
    }

    // 桂林路斑马线：连接东西两幅路
    const west = net.roads.findIndex((r) => r.def.id === 'guilin-w');
    const east = net.roads.findIndex((r) => r.def.id === 'guilin-e');
    if (west >= 0 && east >= 0) {
      for (const z of ZEBRA_CROSSING_Z) {
        const a = this.nearestOnRoad(west, 100, z);
        const b = this.nearestOnRoad(east, 100, z);
        if (a >= 0 && b >= 0) this.addEdge(a, b);
      }
    }
  }

  private addNode(x: number, z: number, walkOnly: boolean): number {
    this.nodes.push({ x, z, edges: [], walkOnly });
    return this.nodes.length - 1;
  }

  private addEdge(a: number, b: number): void {
    if (a === b) return;
    const d = Math.hypot(this.nodes[a].x - this.nodes[b].x, this.nodes[a].z - this.nodes[b].z);
    if (!this.nodes[a].edges.some((e) => e[0] === b)) this.nodes[a].edges.push([b, d]);
    if (!this.nodes[b].edges.some((e) => e[0] === a)) this.nodes[b].edges.push([a, d]);
  }

  private nearestOnRoad(ri: number, x: number, z: number): number {
    let best = -1;
    let bestD = Infinity;
    for (const id of this.roadNodes[ri] ?? []) {
      const d = Math.hypot(this.nodes[id].x - x, this.nodes[id].z - z);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  // 检查接入路网的实际线段，避免最近的节点恰好在河对岸或围墙外。
  private clearSegment(x: number, z: number, end: GraphNode, vehicle: boolean): boolean {
    const dx = end.x - x, dz = end.z - z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.20));
    for (let i = 0; i <= steps; i++) {
      if (!this.free(x + dx * i / steps, z + dz * i / steps, vehicle)) return false;
    }
    return true;
  }

  /** 每种通行规则各查一次与正门同一连通分量的节点。避免吸附到断路或校外围路。 */
  private connected(walk: boolean): Uint8Array {
    const cached = this.reachable.get(walk);
    if (cached) return cached;
    const valid = new Uint8Array(this.nodes.length);
    const queue = [this.gate];
    valid[this.gate] = 1;
    for (let i = 0; i < queue.length; i++) {
      const from = queue[i];
      for (const [id] of this.nodes[from].edges) {
        if (valid[id] || (walk ? this.motorLane.has(id) : this.nodes[id].walkOnly)) continue;
        if (!this.canTraverse(from,id,!walk)) continue;
        valid[id]=1;
        queue.push(id);
      }
    }
    this.reachable.set(walk, valid);
    return valid;
  }

  private nearestNode(x: number, z: number, allowWalk: boolean, range = 64): number {
    const valid = this.connected(allowWalk);
    const candidates: { id: number; d: number }[] = [];
    this.nodes.forEach((node, id) => {
      if (!valid[id]) return;
      const d = Math.hypot(node.x - x, node.z - z);
      if (d <= range) candidates.push({ id, d });
    });
    candidates.sort((a, b) => a.d - b.d);
    return candidates.find(({ id }) => this.clearSegment(x, z, this.nodes[id], !allowWalk))?.id ?? -1;
  }

  // 从门前的步道向外搜索最近的车行路交点，保留末段步行距离。
  private transferAt(x: number, z: number): { stop: number; meters: number } | null {
    const start = this.nearestNode(x,z,true);
    if (start < 0) return null;
    const drive = this.connected(false);
    const walk = this.connected(true);
    const dist = new Float64Array(this.nodes.length).fill(Infinity);
    dist[start] = Math.hypot(this.nodes[start].x - x, this.nodes[start].z - z);
    const open = [start];
    while (open.length) {
      let index = 0;
      for (let k=1;k<open.length;k++) if (dist[open[k]] < dist[open[index]]) index=k;
      const from = open.splice(index,1)[0];
      if (drive[from]) return { stop:from, meters:Math.round(dist[from]) };
      for (const [id, cost] of this.nodes[from].edges) {
        if (!walk[id] || dist[from]+cost >= dist[id] || !this.canTraverse(from,id,false)) continue;
        dist[id]=dist[from]+cost;
        if (!open.includes(id)) open.push(id);
      }
    }
    return null;
  }

  private canTraverse(a: number, b: number, vehicle: boolean): boolean {
    const key = (Math.min(a,b) * this.nodes.length + Math.max(a,b)) * 2 + Number(vehicle);
    let ok = this.edgePassable.get(key);
    if (ok === undefined) {
      const node = this.nodes[a];
      ok = this.clearSegment(node.x, node.z, this.nodes[b], vehicle);
      this.edgePassable.set(key, ok);
    }
    return ok;
  }

  public findRoute(startX: number, startZ: number, endX: number, endZ: number, profile: RouteProfile = 'walk'): RouteResult {
    const startPoint: Pt = [startX, startZ], endPoint: Pt = [endX, endZ];
    const walk = (a: Pt,b: Pt) => this.pathBetween(a,b,true);
    const walkingRoute = (): RouteResult => {
      const path = walk(startPoint,endPoint);
      return { ...path, legs: path.points.length > 1 ? [{ ...path, profile: 'walk' }] : [] };
    };
    if (Math.hypot(startX-endX,startZ-endZ) < 2) return { points:[endPoint],totalMeters:0,legs:[] };
    if (profile === 'walk') return walkingRoute();

    // 两端都按同一规则接入车行路。岛上、宿舍内院等位置必须先沿步道出入。
    const access = (p: Pt): Pt | null => {
      if (this.nearestNode(...p,false,13) !== -1) return p;
      const link = this.transferAt(...p);
      if (!link) return null;
      const node = this.nodes[link.stop];
      return [node.x,node.z];
    };
    const pickup = access(startPoint), dropoff = access(endPoint);
    if (!pickup || !dropoff || Math.hypot(pickup[0]-dropoff[0],pickup[1]-dropoff[1]) < 2) return walkingRoute();
    const legs: RouteResult['legs'] = [];
    if (pickup !== startPoint) legs.push({ ...walk(startPoint,pickup), profile:'walk' });
    legs.push({ ...this.pathBetween(pickup,dropoff,false), profile:'vehicle' });
    if (dropoff !== endPoint) legs.push({ ...walk(dropoff,endPoint), profile:'walk' });
    if (legs.some(leg=>leg.points.length < 2)) return walkingRoute();
    return {
      legs,
      points: legs.flatMap((leg,i)=>i ? leg.points.slice(1) : leg.points),
      totalMeters: legs.reduce((sum,leg)=>sum+leg.totalMeters,0),
    };
  }

  private pathBetween([startX,startZ]: Pt, [endX,endZ]: Pt, allowWalk: boolean): Path {
    const start = this.nearestNode(startX,startZ,allowWalk);
    const goal = this.nearestNode(endX,endZ,allowWalk);
    const n = this.nodes.length;
    const points: Pt[] = [[startX, startZ]];
    let total = 0;

    if (start >= 0 && goal >= 0) {
      const g = new Float64Array(n).fill(Infinity);
      const f = new Float64Array(n).fill(Infinity);
      const came = new Int32Array(n).fill(-1);
      const closed = new Uint8Array(n);
      const open: number[] = [start];
      g[start] = 0;
      f[start] = Math.hypot(this.nodes[goal].x - this.nodes[start].x, this.nodes[goal].z - this.nodes[start].z);
      while (open.length > 0) {
        let bestPos = 0;
        for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bestPos]]) bestPos = i;
        const cur = open.splice(bestPos, 1)[0];
        if (cur === goal) break;
        if (closed[cur]) continue;
        closed[cur] = 1;
        for (const [to, dist] of this.nodes[cur].edges) {
          if (closed[to] || (allowWalk ? this.motorLane.has(to) : this.nodes[to].walkOnly)) continue;
          const tentative = g[cur] + dist;
          if (tentative < g[to] && this.canTraverse(cur, to, !allowWalk)) {
            came[to] = cur;
            g[to] = tentative;
            f[to] = tentative + Math.hypot(this.nodes[goal].x - this.nodes[to].x, this.nodes[goal].z - this.nodes[to].z);
            if (!open.includes(to)) open.push(to);
          }
        }
      }
      if (came[goal] !== -1 || goal === start) {
        const chain: number[] = [];
        for (let trace = goal; trace !== -1; trace = came[trace]) chain.push(trace);
        chain.reverse();
        for (const id of chain) points.push([this.nodes[id].x, this.nodes[id].z]);
      }
    }
    if (points.length === 1) return { points: [], totalMeters: 0 };
    points.push([endX, endZ]);

    // 去掉重合点，避免零长度线段
    const cleaned: Pt[] = [];
    for (const p of points) {
      const last = cleaned[cleaned.length - 1];
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.001) cleaned.push(p);
    }
    for (let i = 1; i < cleaned.length; i++) total += Math.hypot(cleaned[i][0] - cleaned[i - 1][0], cleaned[i][1] - cleaned[i - 1][1]);
    return { points: cleaned, totalMeters: Math.round(total) };
  }

  /** 青色流光导航带：贴着路面 / 桥面高度铺设，终点带脉冲标记 */
  public showRoute3D(points: Pt[], heightAt: (x: number, z: number) => number): void {
    this.clearRoute3D();
    if (points.length < 2) return;
    const geo = ribbonGeometry(points, 1.36, 0, 0, 6);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)) + 0.1);
    pos.needsUpdate = true;
    this.navMesh = new THREE.Mesh(geo, this.navMaterial);
    this.navMesh.renderOrder = 6;
    this.navMesh.raycast = () => {};
    this.group.add(this.navMesh);

    const end = points[points.length - 1];
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.6, 2.4, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x22e3ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.position.set(end[0], heightAt(end[0], end[1]) + 0.16, end[1]);
    ring.renderOrder = 7;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 26, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x22e3ff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide })
    );
    beam.position.set(end[0], heightAt(end[0], end[1]) + 13, end[1]);
    beam.renderOrder = 7;
    this.marker = new THREE.Group();
    this.markerRing = ring;
    this.marker.add(ring, beam);
    this.group.add(this.marker);
  }

  public clearRoute3D(): void {
    if (this.navMesh) {
      this.navMesh.geometry.dispose();
      this.group.remove(this.navMesh);
      this.navMesh = null;
    }
    if (this.marker) {
      this.marker.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          (o as THREE.Mesh).geometry.dispose();
          ((o as THREE.Mesh).material as THREE.Material).dispose();
        }
      });
      this.group.remove(this.marker);
      this.marker = null;
      this.markerRing = null;
    }
  }

  public update(dt: number): void {
    if (!this.navMesh) return;
    this.elapsed += dt;
    this.navTexture.offset.y -= dt * 0.9;
    if (this.markerRing) {
      const ring = this.markerRing;
      const s = 1 + Math.sin(this.elapsed * 3.2) * 0.18;
      ring.scale.set(s, 1, s);
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.6 + Math.sin(this.elapsed * 3.2) * 0.25;
    }
  }
}

function createFlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = 'rgba(34, 227, 255, 0.32)';
    ctx.fillRect(14, 0, 100, 128);
    // 指向 +v 的白色箭头
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.moveTo(64, 22);
    ctx.lineTo(104, 74);
    ctx.lineTo(82, 74);
    ctx.lineTo(82, 112);
    ctx.lineTo(46, 112);
    ctx.lineTo(46, 74);
    ctx.lineTo(24, 74);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
