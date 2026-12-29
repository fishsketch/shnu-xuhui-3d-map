/**
 * 纯二维几何工具（x-z 平面，单位米）。不依赖 three，供场景搭建与布局校验脚本共用。
 *
 * 约定：多边形“正向”指鞋带公式面积 > 0；此时边 (p_i → p_{i+1}) 的外法线为 (dz, -dx)。
 */

export type Pt = [number, number];
export type Poly = Pt[];

export function signedArea(poly: Poly): number {
  let s = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s * 0.5;
}

/** 返回面积 > 0 的顶点序列（不改原数组） */
export function positiveWinding(poly: Poly): Poly {
  return signedArea(poly) < 0 ? poly.slice().reverse() : poly.slice();
}

export function polygonCentroid(poly: Poly): Pt {
  const p = positiveWinding(poly);
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0, n = p.length; i < n; i++) {
    const [x0, z0] = p[i];
    const [x1, z1] = p[(i + 1) % n];
    const f = x0 * z1 - x1 * z0;
    a += f;
    cx += (x0 + x1) * f;
    cz += (z0 + z1) * f;
  }
  if (Math.abs(a) < 1e-9) {
    let sx = 0;
    let sz = 0;
    for (const [x, z] of poly) {
      sx += x;
      sz += z;
    }
    return [sx / poly.length, sz / poly.length];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

export function bboxOf(pts: Pt[]): [number, number, number, number] {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return [minX, minZ, maxX, maxZ];
}

export function bboxOverlap(
  a: [number, number, number, number],
  b: [number, number, number, number],
  margin = 0
): boolean {
  return a[0] - margin <= b[2] && a[2] + margin >= b[0] && a[1] - margin <= b[3] && a[3] + margin >= b[1];
}

export function pointInPolygon(x: number, z: number, poly: Poly): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function closestOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { x: number; z: number; t: number; d: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = ax + dx * t;
  const z = az + dz * t;
  return { x, z, t, d: Math.hypot(px - x, pz - z) };
}

export function distPointSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  return closestOnSegment(px, pz, ax, az, bx, bz).d;
}

/** 点到多边形边界的最短距离 */
export function distToPolygonEdge(x: number, z: number, poly: Poly): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const d = distPointSeg(x, z, poly[j][0], poly[j][1], poly[i][0], poly[i][1]);
    if (d < best) best = d;
  }
  return best;
}

/** 带符号距离：多边形内部为负，外部为正 */
export function signedDistToPolygon(x: number, z: number, poly: Poly): number {
  const d = distToPolygonEdge(x, z, poly);
  return pointInPolygon(x, z, poly) ? -d : d;
}

export interface PolylineHit {
  d: number;
  x: number;
  z: number;
  /** 命中线段索引 */
  index: number;
  /** 命中点所在线段的局部参数 0..1 */
  t: number;
  /** 命中点距折线起点的弧长 */
  s: number;
}

export function polylineNearest(pts: Pt[], x: number, z: number): PolylineHit | null {
  if (pts.length < 2) return null;
  let best: PolylineHit | null = null;
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const c = closestOnSegment(x, z, a[0], a[1], b[0], b[1]);
    if (!best || c.d < best.d) {
      best = { d: c.d, x: c.x, z: c.z, index: i, t: c.t, s: s + segLen * c.t };
    }
    s += segLen;
  }
  return best;
}

export function polylineLength(pts: Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) s += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  return s;
}

/** 按弧长等距重采样，保留首尾点 */
export function resample(pts: Pt[], step: number): Pt[] {
  if (pts.length < 2) return pts.slice();
  const out: Pt[] = [pts[0]];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    let s = step - carry;
    while (s < len - 1e-6) {
      const t = s / len;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      s += step;
    }
    carry = len - (s - step);
  }
  const last = pts[pts.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(tail[0] - last[0], tail[1] - last[1]) > 1e-6) out.push([last[0], last[1]]);
  return out;
}

/** Chaikin 切角平滑，端点保持不动 */
export function chaikin(pts: Pt[], iterations = 2): Pt[] {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    if (cur.length < 3) return cur;
    const out: Pt[] = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i];
      const b = cur[i + 1];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

/** 先按 step 重采样再切角，使转角半径约等于 step 而与线段长短无关 */
export function smoothPolyline(pts: Pt[], step = 6, iterations = 2): Pt[] {
  return chaikin(resample(pts, step), iterations);
}

/** 将折线整体向“右侧”(方向向量与 +Y 叉积方向，即 (-dz, dx)) 平移 */
export function offsetPolyline(pts: Pt[], offset: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = next[0] - prev[0];
    let dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    out.push([pts[i][0] - dz * offset, pts[i][1] + dx * offset]);
  }
  return out;
}

/**
 * 多边形外扩 distance（负值即内缩）。凸点用尖角接合，凹点与过尖的角用倒角接合，
 * 因此结果在 distance 小于最短边一半时不会自交。
 */
export function offsetPolygon(poly: Poly, distance: number): Poly {
  const p = positiveWinding(poly);
  const n = p.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const prev = p[(i + n - 1) % n];
    const cur = p[i];
    const next = p[(i + 1) % n];
    let e0x = cur[0] - prev[0];
    let e0z = cur[1] - prev[1];
    let l0 = Math.hypot(e0x, e0z) || 1;
    e0x /= l0;
    e0z /= l0;
    let e1x = next[0] - cur[0];
    let e1z = next[1] - cur[1];
    const l1 = Math.hypot(e1x, e1z) || 1;
    e1x /= l1;
    e1z /= l1;
    const n0x = e0z;
    const n0z = -e0x;
    const n1x = e1z;
    const n1z = -e1x;
    const cross = e0x * e1z - e0z * e1x;
    const a: Pt = [cur[0] + n0x * distance, cur[1] + n0z * distance];
    const b: Pt = [cur[0] + n1x * distance, cur[1] + n1z * distance];
    if (cross > 1e-6) {
      const s = (distance * ((n1x - n0x) * e1z - (n1z - n0z) * e1x)) / cross;
      if (Math.hypot(distance, s) <= Math.abs(distance) * 2.2 + 1e-6) {
        out.push([cur[0] + n0x * distance + e0x * s, cur[1] + n0z * distance + e0z * s]);
        continue;
      }
      out.push(a, b);
    } else if (cross > -1e-6) {
      out.push(a);
    } else {
      out.push(a, b);
    }
  }
  return out;
}

export function segIntersect(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number
): Pt | null {
  const rX = bx - ax;
  const rZ = bz - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((cx - ax) * sZ - (cz - az) * sX) / denom;
  const u = ((cx - ax) * rZ - (cz - az) * rX) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [ax + rX * t, az + rZ * t];
}

export function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  return segIntersect(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]) !== null;
}

/** 两条线段/多边形边的最小距离（相交时为 0） */
export function segSegDist(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (segmentsCross(a, b, c, d)) return 0;
  return Math.min(
    distPointSeg(a[0], a[1], c[0], c[1], d[0], d[1]),
    distPointSeg(b[0], b[1], c[0], c[1], d[0], d[1]),
    distPointSeg(c[0], c[1], a[0], a[1], b[0], b[1]),
    distPointSeg(d[0], d[1], a[0], a[1], b[0], b[1])
  );
}

export function polygonPolygonDist(a: Poly, b: Poly): number {
  const pa = positiveWinding(a);
  const pb = positiveWinding(b);
  if (pointInPolygon(pa[0][0], pa[0][1], pb) || pointInPolygon(pb[0][0], pb[0][1], pa)) return 0;
  let best = Infinity;
  for (let i = 0; i < pa.length; i++) {
    const a0 = pa[i];
    const a1 = pa[(i + 1) % pa.length];
    for (let j = 0; j < pb.length; j++) {
      const d = segSegDist(a0, a1, pb[j], pb[(j + 1) % pb.length]);
      if (d < best) best = d;
    }
  }
  return best;
}

export interface NearHit {
  x: number;
  z: number;
  t: number;
  blocked: boolean;
}

/**
 * 把折线切分为若干段，去掉落在 isBlocked 区域内的部分。
 * 过渡点用二分法精确定位。overshoot > 0 时保留段向被遮挡区域内多伸出一小段（用于藏到上层路面之下）。
 */
export function clipPolylineOutside(
  pts: Pt[],
  isBlocked: (x: number, z: number) => boolean,
  step = 1.0,
  overshoot = 0
): Pt[][] {
  if (pts.length < 2) return [];
  const out: Pt[][] = [];
  let run: Pt[] | null = null;

  const sample = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const segLen = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = segLen(a, b);
    if (len < 1e-6) continue;
    const n = Math.max(1, Math.ceil(len / step));
    let prevIn = isBlocked(a[0], a[1]);
    if (!prevIn && !run) run = [a];
    let tPrev = 0;
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const p = sample(a, b, t);
      const inB = isBlocked(p[0], p[1]);
      if (inB !== prevIn) {
        let lo = tPrev;
        let hi = t;
        for (let it = 0; it < 18; it++) {
          const mid = (lo + hi) * 0.5;
          if (isBlocked(a[0] + (b[0] - a[0]) * mid, a[1] + (b[1] - a[1]) * mid) === prevIn) lo = mid;
          else hi = mid;
        }
        const cutT = (lo + hi) * 0.5;
        const dirX = (b[0] - a[0]) / len;
        const dirZ = (b[1] - a[1]) / len;
        const c = sample(a, b, cutT);
        if (prevIn) {
          // 即将离开遮挡区：从此处开始新的一段
          run = [[c[0] + dirX * overshoot, c[1] + dirZ * overshoot]];
        } else {
          // 即将进入遮挡区：当前段到此结束
          if (run) {
            run.push([c[0] + dirX * overshoot, c[1] + dirZ * overshoot]);
            if (run.length >= 2) out.push(run);
          }
          run = null;
        }
      } else if (!inB && run) {
        if (run.length === 0) run.push(a);
        run.push(p);
      }
      prevIn = inB;
      tPrev = t;
    }
  }
  if (run && run.length >= 2) out.push(run);
  return out;
}

/** 伪随机数（确定性） */
export function makeRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** 旋转矩形（中心、宽深、绕 Y 轴角）的四角 */
export function rectCorners(cx: number, cz: number, w: number, d: number, rotY = 0): Poly {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  // three.js 中绕 Y 旋转角 rotY：local (x, z) → world (x*cos + z*sin, -x*sin + z*cos)
  const map = (lx: number, lz: number): Pt => [cx + lx * c + lz * s, cz - lx * s + lz * c];
  return [map(-hw, -hd), map(hw, -hd), map(hw, hd), map(-hw, hd)];
}

/** 最小面积外接矩形：a 为短边方向，halfShort / halfLong 为沿短边 / 长边的半长 */
export interface OrientedRect {
  cx: number;
  cz: number;
  ax: number;
  az: number;
  halfShort: number;
  halfLong: number;
}

export function orientedRect(poly: Poly): OrientedRect {
  const p = positiveWinding(poly);
  let best: { ex: number; ez: number; hx: number; hz: number; cx: number; cz: number } | null = null;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.5) continue;
    const ux = (b[0] - a[0]) / len;
    const uz = (b[1] - a[1]) / len;
    const vx = -uz;
    const vz = ux;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const q of p) {
      const u = q[0] * ux + q[1] * uz;
      const v = q[0] * vx + q[1] * vz;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const hx = (maxU - minU) / 2;
    const hz = (maxV - minV) / 2;
    if (best && hx * hz >= best.hx * best.hz) continue;
    const cu = (minU + maxU) / 2;
    const cv = (minV + maxV) / 2;
    best = { ex: ux, ez: uz, hx, hz, cx: cu * ux + cv * vx, cz: cu * uz + cv * vz };
  }
  if (!best) {
    const c = polygonCentroid(p);
    return { cx: c[0], cz: c[1], ax: 1, az: 0, halfShort: 0, halfLong: 0 };
  }
  if (best.hx <= best.hz) return { cx: best.cx, cz: best.cz, ax: best.ex, az: best.ez, halfShort: best.hx, halfLong: best.hz };
  return { cx: best.cx, cz: best.cz, ax: -best.ez, az: best.ex, halfShort: best.hz, halfLong: best.hx };
}

/** 多边形的边是否自交（内缩后判断轮廓是否塌陷） */
export function polygonSelfIntersects(poly: Poly): boolean {
  const n = poly.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if ((j + 1) % n === i || (i + 1) % n === j) continue;
      if (segmentsCross(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return true;
    }
  }
  return false;
}
