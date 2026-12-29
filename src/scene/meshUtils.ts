import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  offsetPolygon,
  polygonSelfIntersects,
  positiveWinding,
  signedArea,
  type OrientedRect,
  type Poly,
  type Pt,
} from '../utils/geo';

/**
 * 把一批几何体合并成一个（要求都带 position / normal / uv 且都使用索引）。
 * 传入空数组或无效几何体时返回 null。
 */
/**
 * 合并同一材质下的几何体。BufferGeometryUtils.mergeGeometries 要求所有几何体要么都带索引、要么都不带，
 * 且属性集合一致，否则返回 null；盒子 / 圆柱 / 圆面带索引，墙面 / 带状面不带，混在一起时整个材质会静默消失。
 * 这里统一展开成非索引几何，并把属性集合收敛到公共的 position / normal / uv。
 */
export function mergeAll(geometries: Array<THREE.BufferGeometry | null>): THREE.BufferGeometry | null {
  const list: THREE.BufferGeometry[] = [];
  for (const g of geometries) {
    if (!g || g.getAttribute('position').count === 0) continue;
    // 盒子 / 圆柱 / 圆面带索引且带材质分组，墙面 / 带状面两者都没有：统一成非索引、无分组
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    flat.clearGroups();
    if (!flat.getAttribute('normal')) flat.computeVertexNormals();
    if (!flat.getAttribute('uv')) {
      flat.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(flat.getAttribute('position').count * 2), 2));
    }
    list.push(flat);
  }
  if (list.length === 0) return null;
  // 只保留所有几何体共有的属性（position / normal / uv，以及都带顶点色时的 color）
  const common = Object.keys(list[0].attributes).filter((name) => list.every((g) => g.getAttribute(name) !== undefined));
  for (const g of list) {
    for (const name of Object.keys(g.attributes)) {
      if (!common.includes(name)) g.deleteAttribute(name);
    }
    g.morphAttributes = {};
  }
  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  if (!merged) return null;
  merged.computeBoundingSphere();
  return merged;
}

/**
 * 沿折线生成一条朝上的带状面（三角形的几何法线朝 +y，单面材质从上方可见）。
 * lateral 把整条带向行进方向的“右侧”平移；UV 的 u 横跨带宽 0..1，v 为沿程距离 / tileLength。
 */
export function ribbonGeometry(
  center: Pt[],
  width: number,
  lateral = 0,
  y = 0,
  tileLength = 10,
  u0 = 0,
  u1 = 1
): THREE.BufferGeometry {
  const n = center.length;
  const geo = new THREE.BufferGeometry();
  if (n < 2) return geo;
  const half = width * 0.5;
  const pos = new Float32Array(n * 6);
  const nor = new Float32Array(n * 6);
  const uv = new Float32Array(n * 4);
  let s = 0;
  for (let i = 0; i < n; i++) {
    const prev = center[Math.max(0, i - 1)];
    const next = center[Math.min(n - 1, i + 1)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const rx = -tz;
    const rz = tx;
    const p = center[i];
    const v = s / tileLength;
    const base = i * 6;
    // 左侧点
    pos[base] = p[0] + rx * (lateral - half);
    pos[base + 1] = y;
    pos[base + 2] = p[1] + rz * (lateral - half);
    // 右侧点
    pos[base + 3] = p[0] + rx * (lateral + half);
    pos[base + 4] = y;
    pos[base + 5] = p[1] + rz * (lateral + half);
    nor[base + 1] = 1;
    nor[base + 4] = 1;
    uv[i * 4] = u0;
    uv[i * 4 + 1] = v;
    uv[i * 4 + 2] = u1;
    uv[i * 4 + 3] = v;
    if (i < n - 1) s += Math.hypot(center[i + 1][0] - p[0], center[i + 1][1] - p[1]);
  }
  const idx: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** 折线每一段允许单独指定宽度（用于中间带宽窄渐变），返回同 ribbonGeometry */
export function variableRibbonGeometry(
  center: Pt[],
  widths: number[],
  lateral: number[],
  y: number,
  tileLength = 10
): THREE.BufferGeometry {
  const n = center.length;
  const geo = new THREE.BufferGeometry();
  if (n < 2) return geo;
  const pos = new Float32Array(n * 6);
  const nor = new Float32Array(n * 6);
  const uv = new Float32Array(n * 4);
  let s = 0;
  for (let i = 0; i < n; i++) {
    const prev = center[Math.max(0, i - 1)];
    const next = center[Math.min(n - 1, i + 1)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const rx = -tz;
    const rz = tx;
    const p = center[i];
    const w = widths[Math.min(i, widths.length - 1)] * 0.5;
    const off = lateral[Math.min(i, lateral.length - 1)];
    const v = s / tileLength;
    pos[i * 6] = p[0] + rx * (off - w);
    pos[i * 6 + 1] = y;
    pos[i * 6 + 2] = p[1] + rz * (off - w);
    pos[i * 6 + 3] = p[0] + rx * (off + w);
    pos[i * 6 + 4] = y;
    pos[i * 6 + 5] = p[1] + rz * (off + w);
    nor[i * 6 + 1] = 1;
    nor[i * 6 + 4] = 1;
    uv[i * 4] = 0;
    uv[i * 4 + 1] = v;
    uv[i * 4 + 2] = 1;
    uv[i * 4 + 3] = v;
    if (i < n - 1) s += Math.hypot(center[i + 1][0] - p[0], center[i + 1][1] - p[1]);
  }
  const idx: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** 路缘石：内立面 + 顶面 + 外立面 组成的三维小台阶，沿已偏移好的 line 铺设。towardRoad 为 +1 / -1，表示路心在行进方向的右侧 / 左侧 */
export function curbGeometry(
  line: Pt[],
  width: number,
  yInner: number,
  yTop: number,
  yOuter: number,
  towardRoad: 1 | -1
): THREE.BufferGeometry {
  const n = line.length;
  const geo = new THREE.BufferGeometry();
  if (n < 2) return geo;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const half = width * 0.5;
  // 每个采样点 4 个顶点：内底、内顶、外顶、外底
  for (let i = 0; i < n; i++) {
    const prev = line[Math.max(0, i - 1)];
    const next = line[Math.min(n - 1, i + 1)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const rx = -tz * towardRoad;
    const rz = tx * towardRoad;
    const p = line[i];
    const li = -half;
    const lo = half;
    pos.push(p[0] + rx * li, yInner, p[1] + rz * li);
    nor.push(rx, 0, rz);
    pos.push(p[0] + rx * li, yTop, p[1] + rz * li);
    nor.push(rx, 0.3, rz);
    pos.push(p[0] + rx * lo, yTop, p[1] + rz * lo);
    nor.push(0, 1, 0);
    pos.push(p[0] + rx * lo, yOuter, p[1] + rz * lo);
    nor.push(-rx, 0, -rz);
    uv.push(0, i * 0.5, 0, i * 0.5, 1, i * 0.5, 1, i * 0.5);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 4;
    idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5);
    idx.push(a + 1, a + 5, a + 2, a + 2, a + 5, a + 6);
    idx.push(a + 2, a + 6, a + 3, a + 3, a + 6, a + 7);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** 平面多边形（可带洞），UV 以米为单位 */
export function polygonGeometry(outer: Pt[], holes: Pt[][] = [], y = 0): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  if (outer.length < 3) return geo;
  const shape = new THREE.Shape(outer.map((p) => new THREE.Vector2(p[0], -p[1])));
  for (const h of holes) {
    if (h.length < 3) continue;
    shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p[0], -p[1]))));
  }
  const g = new THREE.ShapeGeometry(shape, 4);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  g.computeVertexNormals();
  return g;
}

/** 水平圆面 */
export function discGeometry(x: number, z: number, radius: number, y: number, segments = 32, tile = 8): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(radius, segments);
  g.rotateX(-Math.PI / 2);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 2 * radius) / tile, (uv.getY(i) * 2 * radius) / tile);
  g.translate(x, y, z);
  return g;
}

/** 沿折线的竖直面（河岸、矮墙等），yBottom → yTop */
export function wallStripGeometry(line: Pt[], yBottom: number, yTop: number, vTile = 2): THREE.BufferGeometry {
  const n = line.length;
  const geo = new THREE.BufferGeometry();
  if (n < 2) return geo;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const prev = line[Math.max(0, i - 1)];
    const next = line[Math.min(n - 1, i + 1)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const p = line[i];
    pos.push(p[0], yBottom, p[1], p[0], yTop, p[1]);
    nor.push(-tz, 0, tx, -tz, 0, tx);
    uv.push(s / vTile, 0, s / vTile, (yTop - yBottom) / vTile);
    if (i < n - 1) s += Math.hypot(line[i + 1][0] - p[0], line[i + 1][1] - p[1]);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** 盒体的 UV 按真实尺寸映射：每个面一个窗口网格平铺 tileW × tileH 米 */
export function boxGeometryWorldUV(w: number, h: number, d: number, tileW: number, tileH: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  // BoxGeometry 面顺序：+x, -x, +y, -y, +z, -z，每面 4 个顶点
  const sizes: Array<[number, number]> = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [fw, fh] = sizes[f];
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, (uv.getX(i) * fw) / tileW, (uv.getY(i) * fh) / tileH);
    }
  }
  return g;
}

/** 带位置与朝向的盒子（用于合并） */
export function placedBox(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0,
  tileW?: number,
  tileH?: number
): THREE.BoxGeometry {
  const g = tileW && tileH ? boxGeometryWorldUV(w, h, d, tileW, tileH) : new THREE.BoxGeometry(w, h, d);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

/** 带位置/朝向/缩放的圆柱（用于合并） */
export function placedCylinder(rTop: number, rBottom: number, h: number, x: number, y: number, z: number, segments = 8): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, segments);
  g.translate(x, y + h * 0.5, z);
  return g;
}

/**
 * 沿多边形各边的竖直墙面，正面朝外。
 * UV 按周长弧长 / 高度（米）映射，窗户在转角处保持连续。
 */
export function wallGeometry(poly: Poly, y0: number, y1: number, tileW = 1, tileH = 1, bay = 0): THREE.BufferGeometry {
  const p = positiveWinding(poly);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  let arc = 0;
  const tri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    ua: number, va: number, ub: number, vb: number, uc: number, vc: number,
    nx: number, nz: number
  ) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    nor.push(nx, 0, nz, nx, 0, nz, nx, 0, nz);
    uv.push(ua, va, ub, vb, uc, vc);
  };
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const nx = dz / len;
    const nz = -dx / len;
    // 楼体每面墙独立取整开间，避免墙角半扇窗或勒脚吃掉首层窗框。
    const u0 = bay ? 0 : arc / tileW;
    const u1 = bay ? Math.max(1, Math.round(len / bay)) * bay / tileW : (arc + len) / tileW;
    const v0 = bay ? 0 : y0 / tileH;
    const v1 = v0 + (y1 - y0) / tileH;
    tri(a[0], y0, a[1], a[0], y1, a[1], b[0], y0, b[1], u0, v0, u0, v1, u1, v0, nx, nz);
    tri(b[0], y0, b[1], a[0], y1, a[1], b[0], y1, b[1], u1, v0, u0, v1, u1, v1, nx, nz);
    arc += len;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}

/** 多边形能内缩的最大距离（再大就会自交塌陷），不超过 cap */
export function insetLimit(poly: Poly, cap: number): number {
  const base = Math.abs(signedArea(poly));
  for (let d = cap; d > 0.5; d -= 0.5) {
    const inner = offsetPolygon(poly, -d);
    if (!polygonSelfIntersects(inner) && Math.abs(signedArea(inner)) > base * 0.03) return d;
  }
  return 0.5;
}

/**
 * 按轮廓逐圈内收并抬升生成的屋面（四坡顶、筒拱等）。
 * profile 为 [内缩距离, 相对高度] 序列，首圈在多边形外扩 overhang 处。
 */
export function sweptRoofGeometry(
  poly: Poly,
  profile: Array<[number, number]>,
  overhang = 0.35,
  tile = 4
): THREE.BufferGeometry | null {
  const rings: Array<{ pts: Poly; h: number }> = [];
  // 统一成正向绕序，下面的三角形顺序按正向多边形推导（法线朝上）
  const base = positiveWinding(poly);
  for (const [inset, h] of profile) {
    const pts = inset <= 0 ? offsetPolygon(base, overhang) : offsetPolygon(base, -inset);
    if (pts.length < 3) return null;
    rings.push({ pts, h });
  }
  if (rings.length < 2) return null;
  const pos: number[] = [];
  const uv: number[] = [];
  const ringArc = (pts: Poly): number[] => {
    const acc = [0];
    for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    acc.push(acc[pts.length - 1] + Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]));
    return acc;
  };
  let slope = 0;
  for (let k = 0; k < rings.length - 1; k++) {
    const lower = rings[k];
    const upper = rings[k + 1];
    const n = lower.pts.length;
    const arcL = ringArc(lower.pts);
    const arcU = ringArc(upper.pts);
    const stepLen = Math.hypot(upper.h - lower.h, profile[k + 1][0] - profile[k][0]);
    const v0 = slope / tile;
    const v1 = (slope + stepLen) / tile;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const A = lower.pts[i];
      const B = lower.pts[j];
      const C = upper.pts[j];
      const D = upper.pts[i];
      const uA = arcL[i] / tile;
      const uB = arcL[i + 1] / tile;
      const uC = arcU[i] / tile + (uB - uA);
      const uD = arcU[i] / tile;
      // 正向多边形的外法线是 (dz, -dx)，内缩点在边的左内侧；(A,D,B)/(D,C,B) 的叉积才朝上
      pos.push(A[0], lower.h, A[1], D[0], upper.h, D[1], B[0], lower.h, B[1]);
      uv.push(uA, v0, uD, v1, uB, v0);
      pos.push(D[0], upper.h, D[1], C[0], upper.h, C[1], B[0], lower.h, B[1]);
      uv.push(uD, v1, uC, v1, uB, v0);
    }
    slope += stepLen;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

/** 屋面最后一级的轮廓与高度（用于封顶） */
export function sweptRoofTop(poly: Poly, profile: Array<[number, number]>): { pts: Poly; h: number } {
  const last = profile[profile.length - 1];
  return { pts: offsetPolygon(poly, -last[0]), h: last[1] };
}

/** 把多边形 UV 按最小外接矩形展开（u 沿短边、v 沿长边），用于跑道 / 球场贴图 */
export function pitchGeometry(poly: Poly, rect: OrientedRect, repeatU = 1, repeatV = 1, y = 0): THREE.BufferGeometry {
  const geo = polygonGeometry(poly, [], y);
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = new Float32Array(posAttr.count * 2);
  const bx = -rect.az;
  const bz = rect.ax;
  for (let i = 0; i < posAttr.count; i++) {
    const dx = posAttr.getX(i) - rect.cx;
    const dz = posAttr.getZ(i) - rect.cz;
    const u = 0.5 + (dx * rect.ax + dz * rect.az) / (2 * Math.max(0.01, rect.halfShort));
    const v = 0.5 + (dx * bx + dz * bz) / (2 * Math.max(0.01, rect.halfLong));
    uv[i * 2] = u * repeatU;
    uv[i * 2 + 1] = v * repeatV;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}
