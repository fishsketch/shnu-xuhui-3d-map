import { CAMPUS_ROADS, CITY_ROADS, type RoadDef } from './campusRoads';
import { bboxOf, closestOnSegment, polylineNearest, type Pt } from '../utils/geo';

export interface PreparedRoad {
  def: RoadDef;
  /** 保留折点的中心线采样点（间距约 3 米） */
  center: Pt[];
  half: number;
  walk: number;
  bbox: [number, number, number, number];
  /** center[i] → center[i+1] 是否为桥面 */
  bridge: boolean[];
  length: number;
}

export interface Junction {
  x: number;
  z: number;
  radius: number;
  /** 只有一条道路时表示道路尽端的圆形收口 */
  roadIds: string[];
}

export interface SegmentHit {
  road: number;
  seg: number;
  d: number;
  x: number;
  z: number;
  t: number;
}

/** 路缘石宽度 */
export const CURB_WIDTH = 0.32;

/** 均匀网格空间索引：加速“点附近有哪些路段”的查询 */
class SegmentIndex {
  private readonly cell = 40;
  private readonly cells = new Map<string, Array<[number, number]>>();

  constructor(private readonly roads: PreparedRoad[]) {
    roads.forEach((r, ri) => {
      for (let i = 0; i < r.center.length - 1; i++) {
        const a = r.center[i];
        const b = r.center[i + 1];
        for (let cx = this.key(Math.min(a[0], b[0])); cx <= this.key(Math.max(a[0], b[0])); cx++) {
          for (let cz = this.key(Math.min(a[1], b[1])); cz <= this.key(Math.max(a[1], b[1])); cz++) {
            const k = `${cx},${cz}`;
            let list = this.cells.get(k);
            if (!list) {
              list = [];
              this.cells.set(k, list);
            }
            list.push([ri, i]);
          }
        }
      }
    });
  }

  private key(v: number): number {
    return Math.floor(v / this.cell);
  }

  /** 点附近 radius 内的所有路段；只检索点所在格及其相邻 8 格 */
  query(x: number, z: number, radius: number): SegmentHit[] {
    const out: SegmentHit[] = [];
    const cx = this.key(x);
    const cz = this.key(z);
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const list = this.cells.get(`${ix},${iz}`);
        if (!list) continue;
        for (const [ri, si] of list) {
          const a = this.roads[ri].center[si];
          const b = this.roads[ri].center[si + 1];
          const c = closestOnSegment(x, z, a[0], a[1], b[0], b[1]);
          if (c.d <= radius) out.push({ road: ri, seg: si, d: c.d, x: c.x, z: c.z, t: c.t });
        }
      }
    }
    return out;
  }

  /** 点附近最近的路段；40 米内没有道路时返回 null */
  nearest(x: number, z: number): SegmentHit | null {
    let best: SegmentHit | null = null;
    for (const h of this.query(x, z, Infinity)) {
      if (!best || h.d < best.d) best = h;
    }
    return best;
  }
}

export interface RoadNetwork {
  roads: PreparedRoad[];
  junctions: Junction[];
  byId: Map<string, PreparedRoad>;
  index: SegmentIndex;
  /** 点是否落在某条道路的沥青路面（外扩 margin）内 */
  onAsphalt: (x: number, z: number, margin?: number, exclude?: string) => boolean;
  /** 点是否落在道路整体走廊（沥青 + 路缘石 + 人行道，外扩 margin）内 */
  onCorridor: (x: number, z: number, margin?: number, exclude?: string) => boolean;
  /** 点到最近沥青路面的净距（在路面内为负） */
  asphaltDistance: (x: number, z: number) => number;
}

function prepareRoad(def: RoadDef): PreparedRoad {
  // 分段等分，保留每个测绘折点和桥头。复制坐标，避免吸附时改写源数据。
  const center: Pt[] = [[...def.points[0]]];
  const bridge: boolean[] = [];
  let length = 0;
  for (let i = 0; i < def.points.length - 1; i++) {
    const [x, z] = def.points[i];
    const dx = def.points[i + 1][0] - x;
    const dz = def.points[i + 1][1] - z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    length += len;
    const n = Math.ceil(len / 3);
    for (let k = 1; k <= n; k++) {
      center.push([x + dx * k / n, z + dz * k / n]);
      bridge.push(def.bridges?.includes(i) ?? false);
    }
  }
  return { def, center, half: def.width * 0.5, walk: def.walk, bbox: bboxOf(center), bridge, length };
}

let cached: RoadNetwork | null = null;

export function getRoadNetwork(): RoadNetwork {
  if (cached) return cached;

  // 先在原折线上找最近接点，再采样。限制吸附距离，防止巷口被拉到隔壁道路。
  const defs = [...CITY_ROADS, ...CAMPUS_ROADS];
  const roads = defs.map((def) => {
    const points = def.points.slice();
    for (const i of [0, points.length - 1]) {
      const [x, z] = points[i];
      let best = def.kind === 'walk' ? 1 : 1.8;
      for (const q of defs) {
        if (q === def || (q.kind === 'walk' && def.kind !== 'walk')) continue;
        const hit = polylineNearest(q.points, x, z);
        if (!hit || hit.d >= best) continue;
        best = hit.d;
        points[i] = [hit.x, hit.z];
      }
    }
    return prepareRoad({ ...def, points });
  });
  const byId = new Map(roads.map((r) => [r.def.id, r]));
  const index = new SegmentIndex(roads);

  const raw: Array<{ x: number; z: number; ids: string[]; width: number }> = [];
  const push = (x: number, z: number, a: RoadDef, b: RoadDef | null) =>
    raw.push({ x, z, ids: b ? [a.id, b.id] : [a.id], width: Math.max(a.width, b?.width ?? 0) });

  for (const r of roads) {
    for (const end of [0, 1] as const) {
      const p = end === 0 ? r.center[0] : r.center[r.center.length - 1];
      let best: SegmentHit | null = null;
      for (const h of index.query(p[0], p[1], Infinity)) {
        const q = roads[h.road];
        if (q === r) continue;
        if (h.d <= q.half + 0.1) {
          if (!best || h.d < best.d) best = h;
        }
      }
      push(p[0], p[1], r.def, best ? roads[best.road].def : null);
    }
  }

  // 交叉口：两条道路中心线真正相交（端点落在对方路面内的 T 字口已在上面处理）
  for (let ri = 0; ri < roads.length; ri++) {
    const r = roads[ri];
    for (let qi = ri + 1; qi < roads.length; qi++) {
      const q = roads[qi];
      const [ax, az, bx, bz] = r.bbox;
      const [cx, cz, dx, dz] = q.bbox;
      if (ax > dx || bx < cx || az > dz || bz < cz) continue;
      for (let i = 0; i < r.center.length - 1; i++) {
        const p0 = r.center[i];
        const p1 = r.center[i + 1];
        const rx = p1[0] - p0[0];
        const rz = p1[1] - p0[1];
        for (let j = 0; j < q.center.length - 1; j++) {
          const s0 = q.center[j];
          const s1 = q.center[j + 1];
          if (Math.min(p0[0], p1[0]) > Math.max(s0[0], s1[0]) || Math.max(p0[0], p1[0]) < Math.min(s0[0], s1[0])) continue;
          if (Math.min(p0[1], p1[1]) > Math.max(s0[1], s1[1]) || Math.max(p0[1], p1[1]) < Math.min(s0[1], s1[1])) continue;
          const sx = s1[0] - s0[0];
          const sz = s1[1] - s0[1];
          const denom = rx * sz - rz * sx;
          if (Math.abs(denom) < 1e-9) continue;
          const t = ((s0[0] - p0[0]) * sz - (s0[1] - p0[1]) * sx) / denom;
          const u = ((s0[0] - p0[0]) * rz - (s0[1] - p0[1]) * rx) / denom;
          // 十字路口可能恰在两条路的内部采样点，重复命中交给下方合并。
          if (t < -1e-7 || t > 1.0000001 || u < -1e-7 || u > 1.0000001) continue;
          push(p0[0] + rx * t, p0[1] + rz * t, r.def, q.def);
        }
      }
    }
  }

  // 城市道路之间的路口（两幅路、立交）合并范围更大，用一个沥青面盖住接缝；
  // 仅合并真正的交叉口（至少一端 >= 2 条道路），避免把平行双幅路尽头硬拼成超大圆盘，并以质心重算半径。
  type MergedJ = Junction & { pts: Array<{ x: number; z: number; half: number }> };
  const merged: MergedJ[] = [];
  for (const j of raw) {
    const cityOnly = j.ids.every((id) => byId.get(id)?.def.zone === 'city');
    const mergeRadius = cityOnly ? 10 : 0.25;
    const near = merged.find((o) => {
      if (o.roadIds.every((id) => byId.get(id)?.def.zone === 'city') !== cityOnly) return false;
      if (cityOnly && o.roadIds.length < 2 && j.ids.length < 2) return false;
      return Math.hypot(o.x - j.x, o.z - j.z) <= mergeRadius;
    });
    if (near) {
      near.roadIds = [...new Set([...near.roadIds, ...j.ids])];
      near.pts.push({ x: j.x, z: j.z, half: j.width * 0.5 + 0.04 });
      const cx = near.pts.reduce((s, p) => s + p.x, 0) / near.pts.length;
      const cz = near.pts.reduce((s, p) => s + p.z, 0) / near.pts.length;
      near.x = cx;
      near.z = cz;
      const rFromCentroid = near.pts.reduce((m, p) => Math.max(m, Math.hypot(cx - p.x, cz - p.z) + p.half), 0);
      near.radius = Math.min(10.5, rFromCentroid);
    } else {
      merged.push({
        x: j.x,
        z: j.z,
        radius: j.width * 0.5 + 0.04,
        roadIds: [...j.ids],
        pts: [{ x: j.x, z: j.z, half: j.width * 0.5 + 0.04 }],
      });
    }
  }
  const junctions: Junction[] = merged.map(({ x, z, radius, roadIds }) => ({ x, z, radius, roadIds }));

  // 路口只覆盖实际路幅。锐角相接时扩大圆盘会把附近的楼角、河岸铺成沥青。
  const onAsphalt = (x: number, z: number, margin = 0, exclude = '') =>
    index.query(x, z, 16 + margin).some(
      (h) => roads[h.road].def.id !== exclude && h.d <= roads[h.road].half + margin
    );
  const onCorridor = (x: number, z: number, margin = 0, exclude = '') =>
    index.query(x, z, 16 + margin).some((h) => {
      const road = roads[h.road];
      return road.def.id !== exclude && h.d <= road.half + (road.walk > 0 ? road.walk + CURB_WIDTH : 0) + margin;
    });
  const asphaltDistance = (x: number, z: number) => {
    let best = Infinity;
    for (const h of index.query(x, z, 80)) best = Math.min(best, h.d - roads[h.road].half);
    return best;
  };

  cached = { roads, junctions, byId, index, onAsphalt, onCorridor, asphaltDistance };
  return cached;
}
