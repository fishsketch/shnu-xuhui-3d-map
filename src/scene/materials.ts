import * as THREE from 'three';

/**
 * 程序化 PBR 材质工厂。所有贴图均由 Canvas 实时绘制，不依赖任何外部素材。
 *
 * 地面分层约定：所有贴地的面（草地、铺装、人行道、路面、路口）按“层号”使用 polygonOffset，
 * 层号越大越靠上绘制。这样即使两层高度只差 2 厘米，在远景也不会深度冲突闪烁。
 * 铺装类贴图使用“世界坐标 UV”，互相重叠时颜色完全一致，因此同层重叠不可见。
 */

export const LAYER = {
  ground: 1,
  grass: 3,
  planting: 5,
  pitch: 7,
  paving: 8,
  aoRing: 12,
  sidewalk: 14,
  footway: 16,
  asphalt: 20,
  junction: 24,
  marking: 28,
} as const;

const managedTextures: THREE.Texture[] = [];
const wettableMaterials: Array<{ mat: THREE.MeshStandardMaterial; dryRoughness: number; dryColor: THREE.Color }> = [];

export function setTextureAnisotropy(level: number): void {
  for (const tex of managedTextures) {
    if (tex.anisotropy===level) continue;
    tex.anisotropy = level;
    tex.needsUpdate = true;
  }
}

/** 雨天：沥青与铺装变暗、变光滑，呈现湿反光 */
export function setWetSurface(isWet: boolean): void {
  for (const item of wettableMaterials) {
    item.mat.roughness = isWet ? Math.min(item.dryRoughness, 0.28) : item.dryRoughness;
    item.mat.color.copy(item.dryColor).multiplyScalar(isWet ? 0.72 : 1);
  }
}

function registerWettable(mat: THREE.MeshStandardMaterial, dryRoughness: number): THREE.MeshStandardMaterial {
  wettableMaterials.push({ mat, dryRoughness, dryColor: mat.color.clone() });
  return mat;
}

type Ctx = CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

interface TextureOptions {
  /** 为 true 时贴图是颜色图（sRGB），否则是数据图（凹凸等） */
  color?: boolean;
  /** UV 平铺周期（米）。贴图自身表示 repeat[0] × repeat[1] 米 */
  repeat?: [number, number];
  clamp?: boolean;
}

function toTexture(canvas: HTMLCanvasElement, opts: TextureOptions = {}): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = opts.color === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (opts.clamp) {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  } else {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeat?.[0] ?? 1, opts.repeat?.[1] ?? 1);
  }
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  managedTextures.push(tex);
  return tex;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** 可平铺的双线性值噪声：格点随机数按 period 取模，保证四周无缝 */
function makeTileableNoise(size: number, period: number, seed: number): Float32Array {
  const rand = seededRandom(seed);
  const lattice = new Float32Array(period * period);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
  const out = new Float32Array(size * size);
  const cell = size / period;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const gy = y / cell;
    const y0 = Math.floor(gy) % period;
    const y1 = (y0 + 1) % period;
    const ty = smooth(gy - Math.floor(gy));
    for (let x = 0; x < size; x++) {
      const gx = x / cell;
      const x0 = Math.floor(gx) % period;
      const x1 = (x0 + 1) % period;
      const tx = smooth(gx - Math.floor(gx));
      const a = lattice[y0 * period + x0] * (1 - tx) + lattice[y0 * period + x1] * tx;
      const b = lattice[y1 * period + x0] * (1 - tx) + lattice[y1 * period + x1] * tx;
      out[y * size + x] = a * (1 - ty) + b * ty;
    }
  }
  return out;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

// ---------------------------------------------------------------------------
// 地面类
// ---------------------------------------------------------------------------

/** 校园草坪：两个倍频的值噪声叠加细碎草叶噪点，呈现明快饱满的 2.5D 校园绿地 */
export function createGrassMaterial(): THREE.MeshStandardMaterial {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bctx] = makeCanvas(size, size);
  const low = makeTileableNoise(size, 4, 11);
  const mid = makeTileableNoise(size, 13, 23);
  const fine = makeTileableNoise(size, 96, 37);
  const img = ctx.createImageData(size, size);
  const bimg = bctx.createImageData(size, size);
  const dark = [44, 106, 40];
  const light = [104, 160, 56];
  const sunPatch = [124, 170, 62];
  for (let i = 0; i < size * size; i++) {
    const n = low[i] * 0.5 + mid[i] * 0.3 + fine[i] * 0.2;
    const warmMix = Math.max(0, (low[i] - 0.58) / 0.42) * 0.45;
    const d = fine[i] > 0.82 ? 1 : fine[i] < 0.16 ? -1 : 0;
    for (let c = 0; c < 3; c++) {
      const base = dark[c] + (light[c] - dark[c]) * n;
      const v = base * (1 - warmMix) + sunPatch[c] * warmMix + d * 18;
      img.data[i * 4 + c] = clamp255(v);
    }
    img.data[i * 4 + 3] = 255;
    const bv = clamp255(100 + fine[i] * 110 + d * 24);
    bimg.data[i * 4] = bv;
    bimg.data[i * 4 + 1] = bv;
    bimg.data[i * 4 + 2] = bv;
    bimg.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  bctx.putImageData(bimg, 0, 0);
  const map = toTexture(canvas, { repeat: [1 / 26, 1 / 26] });
  const bumpMap = toTexture(bumpCanvas, { color: false, repeat: [1 / 26, 1 / 26] });
  return new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.035,
    roughness: 0.94,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -LAYER.grass,
  });
}

/** 校外城市基底：浅暖灰混凝土，带大尺度色斑 */
export function createCityGroundMaterial(): THREE.MeshStandardMaterial {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const low = makeTileableNoise(size, 3, 5);
  const fine = makeTileableNoise(size, 128, 91);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const n = (low[i] - 0.5) * 8 + (fine[i] - 0.5) * 10;
    img.data[i * 4] = clamp255(181 + n);
    img.data[i * 4 + 1] = clamp255(178 + n);
    img.data[i * 4 + 2] = clamp255(170 + n);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const map = toTexture(canvas, { repeat: [1 / 52, 1 / 52] });
  return registerWettable(
    new THREE.MeshStandardMaterial({
      map,
      roughness: 0.93,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -LAYER.ground,
    }),
    0.93
  );
}

/** 树池的石质边框、四片排水篦和树干根部的裸土。 */
export function createSoilMaterial(): THREE.MeshStandardMaterial {
  const [canvas,c]=makeCanvas(256,256);
  c.fillStyle='#a9a397';
  c.fillRect(0,0,256,256);
  c.fillStyle='#343834';
  c.fillRect(12,12,232,232);
  c.translate(128,128);
  for(let i=0;i<4;i++){
    c.fillStyle='#636960';
    c.fillRect(2,2,111,111);
    c.fillStyle='#262b26';
    for(let x=9;x<111;x+=9)for(let y=7;y<100;y+=26)c.fillRect(x,y,4,21);
    c.rotate(Math.PI/2);
  }
  c.beginPath(); c.arc(0,0,57,0,Math.PI*2);
  c.fillStyle='#433a30'; c.fill();
  c.strokeStyle='#77796f'; c.lineWidth=5; c.stroke();
  return new THREE.MeshStandardMaterial({
    map:toTexture(canvas,{clamp:true}),
    roughness: 0.98,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -LAYER.planting,
  });
}

export type AsphaltKind = 'main' | 'city' | 'arterial' | 'plain';

/**
 * 沥青路面。贴图横向铺满整条路宽，纵向一个 tileLength 米。
 * main / city：白色虚线中线 + 实线边线；arterial：双黄线 + 车道虚线；plain：无标线。
 */
export function createAsphaltMaterial(
  kind: AsphaltKind,
  roadWidth: number,
  tileLength = 12,
  baseHexOverride?: string
): THREE.MeshStandardMaterial {
  const pxPerM = 36;
  const W = Math.round(roadWidth * pxPerM);
  const H = Math.round(tileLength * pxPerM);
  const [canvas, ctx] = makeCanvas(W, H);
  const [bumpCanvas, bctx] = makeCanvas(W, H);
  const rand = seededRandom(17 + kind.length * 7);
  const isCity = kind === 'city' || kind === 'arterial';
  const defaultHex = isCity ? '#383d44' : kind === 'main' ? '#40454d' : '#474c54';
  const baseHex = baseHexOverride ?? defaultHex;
  const grainMin = baseHex === '#383d44' ? 48 : baseHex === '#40454d' ? 54 : 62;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, W, H);
  // 沥青骨料颗粒
  for (let i = 0; i < W * H * 0.22; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const v = grainMin + rand() * 40;
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},${0.24 + rand() * 0.34})`;
    ctx.fillRect(x, y, 1 + rand() * 1.6, 1 + rand() * 1.6);
    bctx.fillStyle = rand() > 0.5 ? 'rgba(180,180,180,0.5)' : 'rgba(70,70,70,0.5)';
    bctx.fillRect(x, y, 1.4, 1.4);
  }
  // 车辙处略微压暗
  const track = (u: number) => {
    const g = ctx.createLinearGradient((u - 0.08) * W, 0, (u + 0.08) * W, 0);
    g.addColorStop(0, 'rgba(16,18,22,0)');
    g.addColorStop(0.5, 'rgba(16,18,22,0.18)');
    g.addColorStop(1, 'rgba(16,18,22,0)');
    ctx.fillStyle = g;
    ctx.fillRect((u - 0.08) * W, 0, 0.16 * W, H);
  };
  track(0.3);
  track(0.7);
  const lineW = (m: number) => (m / roadWidth) * W;
  const white = 'rgba(246,246,242,0.95)';
  const yellow = 'rgba(242,192,46,0.96)';
  const solid = (u: number, m: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(u * W - lineW(m) * 0.5, 0, lineW(m), H);
  };
  // 虚线：一个纵向周期内先画 dash 米，其余留空
  const dashed = (u: number, m: number, dash: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(u * W - lineW(m) * 0.5, 0, lineW(m), (dash / tileLength) * H);
  };
  if (kind === 'main') {
    // 校内主干道采用黄色虚线中线（参考全景 64288/right.jpg），避免与叠加标线重叠
    solid(0.045, 0.15, white);
    solid(0.955, 0.15, white);
    dashed(0.5, 0.15, 4, yellow);
  } else if (kind === 'city') {
    dashed(0.5, 0.15, 4, white);
    solid(0.045, 0.15, white);
    solid(0.955, 0.15, white);
  } else if (kind === 'arterial') {
    solid(0.5 - 0.22 / roadWidth, 0.15, yellow);
    solid(0.5 + 0.22 / roadWidth, 0.15, yellow);
    dashed(0.5 - 3.15 / roadWidth, 0.15, 4, white);
    dashed(0.5 + 3.15 / roadWidth, 0.15, 4, white);
    solid(0.045, 0.18, white);
    solid(0.955, 0.18, white);
  }
  const mat = new THREE.MeshStandardMaterial({
    map: toTexture(canvas),
    bumpMap: toTexture(bumpCanvas, { color: false }),
    bumpScale: 0.05,
    roughness: 0.85,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -LAYER.asphalt,
  });
  return registerWettable(mat, 0.85);
}

/** 路口 / 道路尽端的素沥青圆面：与对应道路沥青同色调，贴图周期 6 米与圆面 UV 一致 */
export function createJunctionMaterial(kind: AsphaltKind): THREE.MeshStandardMaterial {
  const baseHex = kind === 'city' || kind === 'arterial' ? '#383d44' : kind === 'main' ? '#40454d' : '#474c54';
  const mat = createAsphaltMaterial('plain', 6, 6, baseHex);
  mat.polygonOffsetUnits = -LAYER.junction;
  return mat;
}

export function createCurbMaterial(): THREE.MeshStandardMaterial {
  return registerWettable(
    new THREE.MeshStandardMaterial({ color: 0xb7b3aa, roughness: 0.82, side: THREE.DoubleSide }),
    0.82
  );
}

/**
 * 人行道砖。tileMeters 为贴图边长对应的米数；tactile 为 true 时中间加黄色盲道。
 * 贴图 u 方向横跨人行道宽度 0..1。
 */
export function createSidewalkMaterial(kind: 'campus' | 'city' | 'footway', width: number): THREE.MeshStandardMaterial {
  const pxPerM = 64;
  const tile = 2.0;
  const W = Math.round(width * pxPerM);
  const H = Math.round(tile * pxPerM);
  const [canvas, ctx] = makeCanvas(W, H);
  const [bump, bctx] = makeCanvas(W, H);
  const rand = seededRandom(kind === 'city' ? 41 : kind === 'campus' ? 43 : 47);
  const [br, bg, bb] = kind === 'footway' ? [194, 188, 175] : [197, 193, 183];
  ctx.fillStyle = `rgb(${br},${bg},${bb})`;
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#c8c8c8';
  bctx.fillRect(0, 0, W, H);
  // 0.5 米方砖
  const n = Math.round(tile / 0.5);
  const cellH = H / n;
  for (let r = 0; r < n; r++) {
    const offset = (r % 2) * 0.25;
    for (let x = -0.5 + offset; x < width / 0.5; x += 1) {
      const shade = (rand() - 0.5) * 16;
      ctx.fillStyle = `rgb(${clamp255(br + shade)},${clamp255(bg + shade)},${clamp255(bb + shade)})`;
      ctx.fillRect(x * cellH + 1, r * cellH + 1, cellH - 2, cellH - 2);
    }
  }
  // 砖缝
  ctx.strokeStyle = kind === 'footway' ? 'rgba(98,92,82,0.62)' : 'rgba(112,108,100,0.55)';
  ctx.lineWidth = 2;
  bctx.strokeStyle = '#707070';
  bctx.lineWidth = 2;
  for (let r = 0; r <= n; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * cellH);
    ctx.lineTo(W, r * cellH);
    ctx.stroke();
  }
  if (kind === 'city') {
    // 盲道
    const cx = W / 2;
    const sw = 0.32 * pxPerM;
    ctx.fillStyle = '#e2b42e';
    ctx.fillRect(cx - sw / 2, 0, sw, H);
    ctx.fillStyle = 'rgba(120,90,20,0.5)';
    for (let y = 6; y < H; y += 16) ctx.fillRect(cx - 2, y, 4, 9);
  } else {
    // 两侧深色镶边
    ctx.fillStyle = kind === 'footway' ? 'rgba(162,102,82,0.68)' : 'rgba(150,96,82,0.55)';
    ctx.fillRect(0, 0, 0.14 * pxPerM, H);
    ctx.fillRect(W - 0.14 * pxPerM, 0, 0.14 * pxPerM, H);
  }
  const mat = new THREE.MeshStandardMaterial({
    map: toTexture(canvas),
    bumpMap: toTexture(bump, { color: false }),
    bumpScale: 0.04,
    roughness: 0.84,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: kind === 'footway' ? -LAYER.footway : -LAYER.sidewalk,
  });
  return registerWettable(mat, 0.84);
}

/** 广场 / 散水 / 湖滨步道：世界坐标 UV（米） */
export function createPavingMaterial(kind: 'stone-grid' | 'brick-paver' | 'court' | 'apron' | 'walkway'): THREE.MeshStandardMaterial {
  const tile = kind === 'brick-paver' ? 1.6 : 2.4;
  const size = 512;
  const pxPerM = size / tile;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bump, bctx] = makeCanvas(size, size);
  const rand = seededRandom(kind.length * 31 + 7);
  if (kind === 'court') {
    // 教苑楼 64287 右侧地坪，灰褐方砖中嵌一砖宽的米色线带。
    ctx.fillStyle='#716a5e';
    ctx.fillRect(0,0,size,size);
    for(let r=0;r<8;r++) for(let c=0;c<8;c++){
      const light=!r || !c;
      const base=light?[201,188,159]:[155,136,121];
      const shade=(rand()-.5)*20;
      ctx.fillStyle='rgb('+base.map(v=>v+shade).join(',')+')';
      ctx.fillRect(c*64+1,r*64+1,62,62);
      bctx.fillStyle='#bbbbbb';
      bctx.fillRect(c*64+1,r*64+1,62,62);
    }
  } else if (kind === 'brick-paver') {
    ctx.fillStyle = '#9e4c3b';
    ctx.fillRect(0, 0, size, size);
    const bw = 0.4 * pxPerM;
    const bh = 0.2 * pxPerM;
    for (let y = 0, row = 0; y < size; y += bh, row++) {
      for (let x = -bw / 2 + (row % 2) * (bw / 2); x < size; x += bw) {
        const s = (rand() - 0.5) * 30;
        ctx.fillStyle = `rgb(${clamp255(176 + s)},${clamp255(92 + s * 0.6)},${clamp255(74 + s * 0.5)})`;
        ctx.fillRect(x + 1, y + 1, bw - 2, bh - 2);
      }
    }
  } else {
    const base = kind === 'walkway' ? [208, 202, 190] : kind === 'apron' ? [204, 200, 192] : [214, 210, 202];
    ctx.fillStyle = '#9f9b92';
    ctx.fillRect(0, 0, size, size);
    const n = 4;
    const cell = size / n;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const s = (rand() - 0.5) * 18;
        ctx.fillStyle = `rgb(${clamp255(base[0] + s)},${clamp255(base[1] + s)},${clamp255(base[2] + s)})`;
        ctx.fillRect(c * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
        bctx.fillStyle = `rgb(${170 + s},170,170)`;
        bctx.fillRect(c * cell + 1.5, r * cell + 1.5, cell - 3, cell - 3);
      }
    }
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(60,58,54,0.08)';
      ctx.fillRect(rand() * size, rand() * size, 1.5, 1.5);
    }
  }
  const mat = new THREE.MeshStandardMaterial({
    map: toTexture(canvas, { repeat: [1 / tile, 1 / tile] }),
    bumpMap: toTexture(bump, { color: false, repeat: [1 / tile, 1 / tile] }),
    bumpScale: 0.04,
    roughness: 0.84,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -LAYER.paving,
  });
  return registerWettable(mat, 0.84);
}

/** 路面标线漆（斑马线、停止线、导向箭头等） */
export function createPaintMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xf7f7f3,
    roughness: 0.56,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -LAYER.marking,
  });
}

/** 路面黄色标线漆（中央隔离带边缘黄线） */
export function createYellowPaintMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xf2be2e,
    roughness: 0.58,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -LAYER.marking,
  });
}

// ---------------------------------------------------------------------------
// 水岸与围护
// ---------------------------------------------------------------------------

/** 河道 / 湖岸的石砌驳岸墙：错缝花岗岩块石 + 灰缝凹凸 + 底部水渍 */
export function createQuayStoneMaterial(): THREE.MeshStandardMaterial {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bump, bctx] = makeCanvas(size, size);
  const rand = seededRandom(61);
  ctx.fillStyle = '#757168';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#505050';
  bctx.fillRect(0, 0, size, size);
  const bh = 64;
  const bw = 128;
  for (let y = 0, row = 0; y < size; y += bh, row++) {
    for (let x = -bw / 2 + (row % 2) * (bw / 2); x < size; x += bw) {
      const s = (rand() - 0.5) * 32;
      ctx.fillStyle = `rgb(${clamp255(166 + s)},${clamp255(162 + s)},${clamp255(152 + s)})`;
      ctx.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      const bv = clamp255(180 + s * 1.4);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x + 3, y + 3, bw - 6, bh - 6);
    }
  }
  for (let i = 0; i < 3200; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(40,40,36,0.08)';
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }
  const g = ctx.createLinearGradient(0, size * 0.68, 0, size);
  g.addColorStop(0, 'rgba(22,52,58,0)');
  g.addColorStop(1, 'rgba(22,52,58,0.48)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return registerWettable(
    new THREE.MeshStandardMaterial({
      map: toTexture(canvas, { repeat: [1 / 4, 1 / 2] }),
      bumpMap: toTexture(bump, { color: false, repeat: [1 / 4, 1 / 2] }),
      bumpScale: 0.06,
      roughness: 0.88,
      side: THREE.DoubleSide,
    }),
    0.88
  );
}

/** 花岗岩压顶石 */
export function createCopingMaterial(): THREE.MeshStandardMaterial {
  const [canvas, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#c9c5bb';
  ctx.fillRect(0, 0, 128, 128);
  const rand = seededRandom(71);
  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(70,66,60,0.12)';
    ctx.fillRect(rand() * 128, rand() * 128, 1.4, 1.4);
  }
  return registerWettable(new THREE.MeshStandardMaterial({ map: toTexture(canvas, { repeat: [1 / 2, 1 / 2] }), roughness: 0.7 }), 0.7);
}

/** 围墙矮墙：红色清水砖 */
export function createBoundaryBrickMaterial(): THREE.MeshStandardMaterial {
  const size = 256;
  const pxPerM = 64;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#8c4638';
  ctx.fillRect(0, 0, size, size);
  const rand = seededRandom(83);
  const bw = 0.24 * pxPerM;
  const bh = 0.0625 * pxPerM;
  for (let y = 0, row = 0; y < size; y += bh, row++) {
    for (let x = -bw / 2 + (row % 2) * (bw / 2); x < size; x += bw) {
      const s = (rand() - 0.5) * 26;
      ctx.fillStyle = `rgb(${clamp255(166 + s)},${clamp255(78 + s * 0.5)},${clamp255(62 + s * 0.4)})`;
      ctx.fillRect(x + 0.8, y + 0.8, bw - 1.6, bh - 1.6);
    }
  }
  return new THREE.MeshStandardMaterial({ map: toTexture(canvas, { repeat: [1 / 4, 1 / 4] }), roughness: 0.88 });
}

export function createMetalMaterial(color = 0x2c3034, roughness = 0.42, metalness = 0.7): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

/** GLSL 写实动态水面：多层波纹法线 + 菲涅尔天空反射 + 太阳高光 + 雾 */
export function createWaterMaterial(): THREE.ShaderMaterial {
  // 两级可平铺噪声给出局部水面坡度。mipmap 会在远处滤去密集的细波。
  const [tile,ctx] = makeCanvas(256,256);
  const pixels = ctx.createImageData(256,256);
  const broad = makeTileableNoise(256, 12, 231);
  const fine = makeTileableNoise(256, 61, 457);
  const height = (x:number,z:number) => {
    const i=(x&255)+((z&255)<<8);
    return broad[i]*.76+fine[i]*.24;
  };
  for(let z=0;z<256;z++) for(let x=0;x<256;x++) {
    const i=z*256+x;
    pixels.data[4*i] = 128+540*(height(x+1,z)-height(x-1,z));
    pixels.data[4*i+1] = 128+540*(height(x,z+1)-height(x,z-1));
    pixels.data[4*i+2] = broad[i]*255;
    pixels.data[4*i+3] = 255;
  }
  ctx.putImageData(pixels,0,0);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uMirror: { value: null },
        uMirrorMix: { value: 0 },
        uMirrorMatrix: { value: new THREE.Matrix4() },
        uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.42).normalize() },
        uDeepColor: { value: new THREE.Color(0x1d5560) },
        uShallowColor: { value: new THREE.Color(0x3f8f8c) },
        uSkyLow: { value: new THREE.Color(0xcfe6f2) },
        uSkyHigh: { value: new THREE.Color(0x5a9bd6) },
        uSunColor: { value: new THREE.Color(0xfff1c9) },
        uWaveStrength: { value: 0.22 },
        uSpecStrength: { value: 1.0 },
        uOpacity: { value: 0.92 },
      },
    ]),
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uWaves;
      uniform sampler2D uMirror;
      uniform float uMirrorMix;
      uniform mat4 uMirrorMatrix;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyLow;
      uniform vec3 uSkyHigh;
      uniform vec3 uSunColor;
      uniform float uWaveStrength;
      uniform float uSpecStrength;
      uniform float uOpacity;
      varying vec3 vWorldPos;
      #include <fog_pars_fragment>

      void main() {
        vec2 p = vWorldPos.xz;
        vec3 a = texture2D(uWaves, p*vec2(.049,.082) + uTime*vec2(.014,.006)).rgb;
        vec3 b = texture2D(uWaves, mat2(.79,-.61,.61,.79)*p*.137 - uTime*vec2(.012,.023)).rgb;
        vec2 grad = (a.xy - .5) + .68 * (b.yx - .5);
        vec3 n = normalize(vec3(-grad.x * uWaveStrength, 1.0, -grad.y * uWaveStrength));
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float cosTheta = clamp(dot(n,viewDir),0.,1.);
        float fresnel = .02+.98*pow(1.-cosTheta,5.);
        vec3 base = mix(uDeepColor, uShallowColor, .28+.34*a.b+.14*b.b);
        vec3 reflected = reflect(-viewDir, n);
        vec3 sky = mix(uSkyLow, uSkyHigh, pow(clamp(reflected.y, 0.0, 1.0), 0.6));
        vec3 col = mix(base, sky, .09+.83*fresnel);
        if (uMirrorMix > .0) {
          vec4 clip = uMirrorMatrix*vec4(vWorldPos,1.);
          vec2 uv = .5 + .5*clip.xy/max(.001,clip.w);
          uv += n.xz*vec2(.075,.19);
          vec2 edge = min(uv,1.-uv);
          float mask = uMirrorMix*smoothstep(.0,.048,min(edge.x,edge.y));
          vec3 reflection = texture2D(uMirror, clamp(uv,0.,1.)).rgb;
          float visibility = .14 + .35*(1.-cosTheta) + .46*fresnel;
          col = mix(col, mix(base,reflection,visibility), mask);
        }

        float spec = pow(max(dot(reflected, uSunDir), 0.0), 260.0);
        float glitter = pow(max(dot(reflected, uSunDir), 0.0), 40.0) * 0.08;
        col += uSunColor * (spec * 2.2 + glitter) * uSpecStrength;

        gl_FragColor = vec4(col, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  material.uniforms.uWaves = {value:toTexture(tile,{color:false})};
  return material;
}

/** 大气渐变天空球：随相机移动，地平线以下渐变为地面雾色 */
export function createSkyMaterial(): THREE.ShaderMaterial {
  // 预合成多尺度云纹。天空与云共用一个球面，低角度看向地平线时逐渐隐入薄雾。
  const size = 512;
  const data = new Uint8Array(size*size);
  const layers = [5,11,23,49,97].map((freq,k)=>makeTileableNoise(size,freq,417+k*61));
  for(let i=0;i<data.length;i++) {
    data[i] = Math.round(255*(.44*layers[0][i]+.26*layers[1][i]+.16*layers[2][i]+.09*layers[3][i]+.05*layers[4][i]));
  }
  const cloud = new THREE.DataTexture(data,size,size,THREE.RedFormat);
  cloud.wrapS=cloud.wrapT=THREE.RepeatWrapping;
  cloud.generateMipmaps=true;
  cloud.magFilter=THREE.LinearFilter;
  cloud.minFilter=THREE.LinearMipmapLinearFilter;
  cloud.needsUpdate=true;
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0x3f86d4) },
      uHorizon: { value: new THREE.Color(0xd6e6f2) },
      uGround: { value: new THREE.Color(0xb4b1a9) },
      uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.42).normalize() },
      uSunColor: { value: new THREE.Color(0xfff3d6) },
      uSunGlow: { value: 1.0 },
      uCloud: { value: cloud },
      uCloudColor: { value: new THREE.Color(0xffffff) },
      uCloudTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunGlow;
      uniform sampler2D uCloud;
      uniform vec3 uCloudColor;
      uniform float uCloudTime;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = dir.y;
        vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.5));
        if (h < 0.0) {
          col = mix(uHorizon, uGround, clamp(-h * 5.0, 0.0, 1.0));
        }
        float sd = max(dot(dir, uSunDir), 0.0);
        if (h > 0.02) {
          vec2 p = dir.xz / (h + .04) * vec2(.19,.24) + vec2(uCloudTime*.00065, .12);
          float density = .71*texture2D(uCloud,p).r + .29*texture2D(uCloud,p*3.47+.24).r;
          float mask = smoothstep(.49,.69,density)*smoothstep(.02,.33,h);
          col = mix(col, uCloudColor*(.83+.37*density+.24*sd), mask*.83);
        }
        col += uSunColor * (pow(sd, 420.0) * 1.4 + pow(sd, 10.0) * 0.16 * uSunGlow);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** 建筑底脚的环境光遮蔽渐变环（aT: 0 贴墙 → 1 外缘） */
export function createAoRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -LAYER.aoRing,
    uniforms: {
      uColor: { value: new THREE.Color(0.09, 0.1, 0.11) },
      uStrength: { value: 0.5 },
    },
    vertexShader: /* glsl */ `
      attribute float aT;
      varying float vT;
      void main() {
        vT = aT;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      varying float vT;
      void main() {
        float a = pow(1.0 - clamp(vT, 0.0, 1.0), 1.8) * uStrength;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// 建筑立面
// ---------------------------------------------------------------------------

export interface FacadeSpec {
  id: string;
  wall: string;
  trim: string;
  glass: [string, string, string];
  /** 开间（相邻窗列间距）与层高，米 */
  bay: number;
  floor: number;
  cols: number;
  rows: number;
  /** 窗占开间 / 层高的比例 */
  windowWidth: number;
  windowHeight: number;
  brick?: boolean;
  bands?: boolean;
  balconies?: boolean;
  sills?: boolean;
  /** 夜间亮灯比例 0..1 */
  lit: number;
  litWarmth?: string;
  roughness?: number;
}

export interface PbrFacadeBundle {
  material: THREE.MeshStandardMaterial;
  nightEmissiveIntensity: number;
  /** 贴图一个周期对应的真实尺寸（宽, 高），单位米 */
  tileW: number;
  tileH: number;
}

const PX_PER_M = 26;

function drawBrick(ctx: Ctx, W: number, H: number, base: string, rand: () => number) {
  const [r, g, b] = hexToRgb(base);
  const bw = 0.225 * PX_PER_M;
  const bh = 0.075 * PX_PER_M;
  for (let y = 0, row = 0; y < H + bh; y += bh, row++) {
    for (let x = -bw + (row % 2) * (bw / 2); x < W + bw; x += bw) {
      const s = (rand() - 0.5) * 34;
      ctx.fillStyle = `rgb(${clamp255(r + s)},${clamp255(g + s * 0.55)},${clamp255(b + s * 0.45)})`;
      ctx.fillRect(x + 0.7, y + 0.7, bw - 1.2, bh - 1.2);
    }
  }
}

function drawWindow(
  ctx: Ctx,
  bctx: Ctx,
  ectx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  spec: FacadeSpec,
  lit: boolean
) {
  const [c0, c1, c2] = spec.glass.map(hexToRgb);
  // 窗框
  const frame = Math.max(2, 0.09 * PX_PER_M);
  ctx.fillStyle = spec.trim;
  ctx.fillRect(x - frame, y - frame, w + frame * 2, h + frame * 2 + (spec.sills ? 2 : 0));
  // 玻璃：上浅下深的渐变 + 中间一道反光
  const g = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
  g.addColorStop(0, `rgb(${c0[0]},${c0[1]},${c0[2]})`);
  g.addColorStop(0.5, `rgb(${c1[0]},${c1[1]},${c1[2]})`);
  g.addColorStop(1, `rgb(${c2[0]},${c2[1]},${c2[2]})`);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.beginPath();
  ctx.moveTo(x, y + h * 0.15);
  ctx.lineTo(x + w * 0.55, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x, y + h * 0.6);
  ctx.closePath();
  ctx.fill();
  // 中挺
  ctx.fillStyle = spec.trim;
  ctx.fillRect(x + w * 0.5 - 1, y, 2, h);
  ctx.fillRect(x, y + h * 0.38, w, 1.6);
  bctx.fillStyle = '#3a3a3a';
  bctx.fillRect(x, y, w, h);
  if (lit) {
    const warm = hexToRgb(spec.litWarmth ?? '#ffd98a');
    ectx.fillStyle = `rgb(${warm[0]},${warm[1]},${warm[2]})`;
    const inset = Math.max(1, w * 0.06);
    ectx.fillRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
  }
}

/** 按“一个贴图周期 = cols 个开间 × rows 层”的真实尺寸绘制立面 */
export function createFacadeMaterial(spec: FacadeSpec): PbrFacadeBundle {
  const W = Math.round(spec.cols * spec.bay * PX_PER_M);
  const H = Math.round(spec.rows * spec.floor * PX_PER_M);
  const [canvas, ctx] = makeCanvas(W, H);
  const [bump, bctx] = makeCanvas(W, H);
  const [emis, ectx] = makeCanvas(W, H);
  const rand = seededRandom(spec.id.length * 97 + spec.id.charCodeAt(0) * 13 + spec.cols * 7 + spec.rows);

  ctx.fillStyle = spec.wall;
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#b0b0b0';
  bctx.fillRect(0, 0, W, H);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, H);
  if (spec.brick) drawBrick(ctx, W, H, spec.wall, rand);
  else {
    // 涂料墙面的细微斑驳
    for (let i = 0; i < W * H * 0.03; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.035)';
      ctx.fillRect(rand() * W, rand() * H, 2, 2);
    }
  }
  const bayPx = W / spec.cols;
  const floorPx = H / spec.rows;
  for (let r = 0; r < spec.rows; r++) {
    const top = r * floorPx;
    if (spec.bands) {
      ctx.fillStyle = spec.trim;
      ctx.fillRect(0, top, W, Math.max(3, 0.28 * PX_PER_M));
      bctx.fillStyle = '#ffffff';
      bctx.fillRect(0, top, W, Math.max(3, 0.28 * PX_PER_M));
    }
    for (let c = 0; c < spec.cols; c++) {
      const left = c * bayPx;
      const w = bayPx * spec.windowWidth;
      const h = floorPx * spec.windowHeight;
      const x = left + (bayPx - w) * 0.5;
      const y = top + (floorPx - h) * (spec.balconies ? 0.22 : 0.3);
      if (spec.id==='yijiao') {
        // 一教两翼的窗间墙为赭黄色，砖壁柱由同一开间决定，避免错层。
        ctx.fillStyle='#c39b56';
        ctx.fillRect(x,top,w,floorPx);
        ctx.fillStyle='rgba(70,44,28,.28)';
        ctx.fillRect(x,top,w,3);
      }
      if (spec.balconies) {
        // 阳台栏板
        const railTop = top + floorPx * 0.58;
        ctx.fillStyle = spec.trim;
        ctx.fillRect(left + bayPx * 0.08, railTop, bayPx * 0.84, floorPx * 0.3);
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(left + bayPx * 0.08, railTop + floorPx * 0.3 - 3, bayPx * 0.84, 3);
        bctx.fillStyle = '#e0e0e0';
        bctx.fillRect(left + bayPx * 0.08, railTop, bayPx * 0.84, floorPx * 0.3);
      }
      drawWindow(ctx, bctx, ectx, x, y, w, h, spec, rand() < spec.lit);
    }
  }

  const material = new THREE.MeshStandardMaterial({
    map: toTexture(canvas),
    bumpMap: toTexture(bump, { color: false }),
    bumpScale: 0.18,
    roughness: spec.roughness ?? 0.72,
    metalness: 0.06,
    emissive: new THREE.Color(0xffd08a),
    emissiveMap: toTexture(emis),
    emissiveIntensity: 0,
  });
  return { material, nightEmissiveIntensity: 0.9, tileW: spec.cols * spec.bay, tileH: spec.rows * spec.floor };
}

/** 平屋顶：灰色防水卷材带拼缝（世界坐标 UV，米） */
export function createFlatRoofMaterial(): THREE.MeshStandardMaterial {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = seededRandom(131);
  ctx.fillStyle = '#9d9c97';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 5200; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(rand() * size, rand() * size, 1.6, 1.6);
  }
  ctx.strokeStyle = 'rgba(60,60,58,0.35)';
  ctx.lineWidth = 2;
  for (let k = 0; k <= size; k += size / 4) {
    ctx.beginPath();
    ctx.moveTo(k, 0);
    ctx.lineTo(k, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, k);
    ctx.lineTo(size, k);
    ctx.stroke();
  }
  return new THREE.MeshStandardMaterial({ map: toTexture(canvas, { repeat: [1 / 12, 1 / 12] }), roughness: 0.92 });
}

/** 坡屋顶陶土瓦 / 青灰瓦 */
export function createTileRoofMaterial(colorHex = '#7c342b', repeatX = 4, repeatY = 2): THREE.MeshStandardMaterial {
  const [cCol, ctxCol] = makeCanvas(256, 256);
  const [cBump, ctxBump] = makeCanvas(256, 256);
  ctxCol.fillStyle = colorHex;
  ctxCol.fillRect(0, 0, 256, 256);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    ctxCol.fillStyle = 'rgba(0,0,0,0.18)';
    ctxCol.fillRect(x, 0, 4, 256);
    ctxBump.fillStyle = '#ffffff';
    ctxBump.fillRect(x + 4, 0, 8, 256);
    ctxBump.fillStyle = '#303030';
    ctxBump.fillRect(x, 0, 4, 256);
  }
  for (let y = 0; y < 256; y += 24) {
    ctxCol.fillStyle = 'rgba(0,0,0,0.13)';
    ctxCol.fillRect(0, y, 256, 3);
    ctxBump.fillStyle = '#404040';
    ctxBump.fillRect(0, y, 256, 3);
  }
  return new THREE.MeshStandardMaterial({
    map: toTexture(cCol, { repeat: [repeatX, repeatY] }),
    bumpMap: toTexture(cBump, { color: false, repeat: [repeatX, repeatY] }),
    bumpScale: 0.25,
    roughness: 0.72,
    metalness: 0.04,
  });
}

/** 教苑楼三层镂空白色方形混凝土花格装饰板 */
export function createHollowLatticeMaterial(): THREE.MeshStandardMaterial {
  const [cCol, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#f2efe9';
  ctx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 6; c++) {
      ctx.fillStyle = '#3a4654';
      ctx.fillRect(c * 42 + 8, r * 42 + 8, 26, 26);
    }
  }
  return new THREE.MeshStandardMaterial({ map: toTexture(cCol), roughness: 0.72 });
}

/** 直接贴在石材、砖墙上的字，不附加牌框。 */
export function inscription(text:string, color:string): THREE.MeshStandardMaterial {
  const [canvas,ctx] = makeCanvas(1024,192);
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.font='bold 148px "STKaiti", "KaiTi", "Microsoft YaHei", serif';
  ctx.fillStyle=color;
  ctx.fillText(text,512,100,982);
  return new THREE.MeshStandardMaterial({map:toTexture(canvas,{clamp:true}),alphaTest:.4,roughness:.56,metalness:.12});
}

/** 清晰汉字铭牌 */
export function createSignboardMaterial(
  text: string,
  bgColor = '#1c1d21',
  textColor = '#f4cb66',
  widthPx = 512,
  heightPx = 128
): THREE.MeshStandardMaterial {
  const [canvas, ctx] = makeCanvas(widthPx, heightPx);
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.strokeStyle = textColor;
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, widthPx - 12, heightPx - 12);
  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontSize = Math.min(heightPx * 0.56, (widthPx * 0.86) / Math.max(1, text.length));
  ctx.font = `bold ${Math.round(fontSize)}px "STKaiti", "KaiTi", "PingFang SC", "Microsoft YaHei", serif`;
  ctx.fillText(text, widthPx / 2, heightPx / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  managedTextures.push(tex);
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.4 });
}

/** 400 米标准塑胶跑道与足球场（贴到真实操场多边形上，UV 按包围盒展开） */
export function createStadiumMaterial(): THREE.MeshStandardMaterial {
  const [canvas, ctx] = makeCanvas(512, 768);
  ctx.fillStyle = '#569047';
  ctx.fillRect(0, 0, 512, 768);
  const cx = 256;
  const topY = 192;
  const botY = 576;
  const outerR = 212;
  const innerR = 132;
  ctx.fillStyle = '#b94a3c';
  ctx.beginPath();
  ctx.arc(cx, topY, outerR, Math.PI, 0);
  ctx.arc(cx, botY, outerR, 0, Math.PI);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.82)';
  ctx.lineWidth = 2.5;
  for (let r = innerR + 10; r < outerR - 4; r += 13) {
    ctx.beginPath();
    ctx.arc(cx, topY, r, Math.PI, 0);
    ctx.arc(cx, botY, r, 0, Math.PI);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.fillStyle = '#4c8e43';
  ctx.beginPath();
  ctx.arc(cx, topY, innerR, Math.PI, 0);
  ctx.arc(cx, botY, innerR, 0, Math.PI);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  for (let y = 130; y < 640; y += 36) ctx.fillRect(cx - innerR + 8, y, (innerR - 8) * 2, 18);
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(cx - 98, 175, 196, 418);
  ctx.beginPath();
  ctx.moveTo(cx - 98, 384);
  ctx.lineTo(cx + 98, 384);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, 384, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(cx - 52, 175, 104, 56);
  ctx.strokeRect(cx - 52, 537, 104, 56);
  const tex = toTexture(canvas, { clamp: true });
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.02 });
}

/** 篮球场：蓝底红线，按真实多边形包围盒展开 */
export function createBasketballCourtMaterial(): THREE.MeshStandardMaterial {
  const [canvas, ctx] = makeCanvas(256, 384);
  ctx.fillStyle = '#2f6a93';
  ctx.fillRect(0, 0, 256, 384);
  ctx.fillStyle = '#c45b42';
  ctx.fillRect(14, 14, 228, 356);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, 228, 356);
  ctx.beginPath();
  ctx.moveTo(14, 192);
  ctx.lineTo(242, 192);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(128, 192, 28, 0, Math.PI * 2);
  ctx.stroke();
  // 两端三分线与罚球圈
  for (const y0 of [14, 370]) {
    const dir = y0 === 14 ? 1 : -1;
    ctx.beginPath();
    ctx.arc(128, y0, 62, dir > 0 ? 0 : Math.PI, dir > 0 ? Math.PI : 0);
    ctx.stroke();
    ctx.strokeRect(88, y0, 80, dir * 58);
  }
  const tex = toTexture(canvas, { clamp: true });
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82 });
}

/** 城市周边建筑立面：灰度窗格，与顶点色相乘得到不同色调 */
export function createCityFacadeMaterial(): THREE.MeshStandardMaterial {
  const W = 256;
  const H = 256;
  const [canvas, ctx] = makeCanvas(W, H);
  const [emis, ectx] = makeCanvas(W, H);
  const rand = seededRandom(211);
  ctx.fillStyle = '#e9e6e0';
  ctx.fillRect(0, 0, W, H);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, H);
  const n = 4;
  const cell = W / n;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const x = c * cell + cell * 0.2;
      const y = r * cell + cell * 0.24;
      const w = cell * 0.6;
      const h = cell * 0.46;
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#5b6f80');
      g.addColorStop(1, '#2c3844');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#c9c5bd';
      ctx.fillRect(x, y + h + 2, w, 3);
      if (rand() < 0.38) {
        ectx.fillStyle = '#ffd98a';
        ectx.fillRect(x + 2, y + 2, w - 4, h - 4);
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, r * cell, W, 2);
  }
  return new THREE.MeshStandardMaterial({
    map: toTexture(canvas),
    emissive: new THREE.Color(0xffd08a),
    emissiveMap: toTexture(emis),
    emissiveIntensity: 0,
    roughness: 0.6,
    metalness: 0.12,
    vertexColors: true,
  });
}

/** 夜晚需要点亮的自发光材质：白天 emissiveIntensity 保持原值，夜晚过渡到 nightIntensity */
export interface NightEmissive {
  mat: THREE.MeshStandardMaterial;
  nightIntensity: number;
}

/** 灯具发光面与地面光斑 */
export function createLampHeadMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xfff6d8,
    emissive: new THREE.Color(0xffe2a0),
    emissiveIntensity: 0.05,
    roughness: 0.3,
  });
}

export function createLightPoolTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,226,160,0.55)');
  g.addColorStop(0.45, 'rgba(255,210,130,0.22)');
  g.addColorStop(1, 'rgba(255,200,110,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// 植被材质（叶片团簇 / 树皮 / 地面投影）
// ---------------------------------------------------------------------------

/** 树梢透明贴片，枝条、叶片主脉和间隙使用带覆盖率的纹理。 */
export function createTwigMaterial(): THREE.MeshStandardMaterial {
  const [canvas,ctx]=makeCanvas(256,256);
  const rand=seededRandom(64278);
  ctx.lineCap='round';
  for (let i=-3;i<=3;i++){
    const length=174+rand()*65-Math.abs(i)*14;
    const angle=i*.32;
    const sx=128+i*5, sy=241;
    const dx=Math.sin(angle)*length*.68,dy=-Math.cos(angle)*length;
    ctx.strokeStyle='#69654a';
    ctx.lineWidth=2;
    ctx.beginPath(); ctx.moveTo(sx,sy); ctx.lineTo(sx+dx,sy+dy); ctx.stroke();
    for(let j=0;j<20;j++){
      const t=.19+.81*j/20;
      const a=angle+(j%2?1:-1)*(.64+rand()*.73);
      const l=10+rand()*11;
      const shade=Math.floor(131+rand()*109);
      ctx.fillStyle='rgb('+shade+','+(shade+12)+','+(shade-15)+')';
      ctx.beginPath();
      ctx.ellipse(sx+t*dx+Math.sin(a)*l*.82,sy+t*dy-Math.cos(a)*l*.82,l*.45,l,a,0,Math.PI*2);
      ctx.fill();
    }
  }
  return new THREE.MeshStandardMaterial({map:toTexture(canvas,{clamp:true}),alphaTest:.36,
    side:THREE.DoubleSide,roughness:.88,metalness:0});
}

/** 无缝平铺叶片团簇贴图与凹凸图，与实例色和顶点 AO 相乘呈现柔和茂密树冠 */
export function createFoliageMaterial(): THREE.MeshStandardMaterial {
  const size = 512;
  const [canvas, ctx] = makeCanvas(size, size);
  const [bump, bctx] = makeCanvas(size, size);
  const rand = seededRandom(307);
  // 叶簇的间隙留给天空和后层枝叶。缩小时 mipmap 将细小空隙混合成连续远景。
  ctx.fillStyle = 'rgba(108,120,98,0.16)';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#484848';
  bctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1800; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const shade = rand();
    const r = Math.round(142 + shade * 100);
    const g = Math.round(156 + shade * 91);
    const b = Math.round(128 + shade * 100);
    const bv = Math.round(115 + shade * 125);
    const rot = rand() * Math.PI * 2;
    const spray = 3 + Math.floor(rand() * 3);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    for (let dx = -size; dx <= size; dx += size) {
      for (let dy = -size; dy <= size; dy += size) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < -24 || px > size + 24 || py < -24 || py > size + 24) continue;
        for (let k = 0; k < spray; k++) {
          const a = rot + (k - spray * 0.5) * 0.55;
          const dist = 3 + (k % 2) * 4;
          const lx = px + Math.cos(a) * dist;
          const ly = py + Math.sin(a) * dist;
          ctx.beginPath();
          ctx.ellipse(lx, ly, 6.2, 3.6, a, 0, Math.PI * 2);
          ctx.fill();
          bctx.beginPath();
          bctx.ellipse(lx, ly, 6.2, 3.6, a, 0, Math.PI * 2);
          bctx.fill();
        }
      }
    }
  }
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: toTexture(canvas, { repeat: [3, 2] }),
    bumpMap: toTexture(bump, { color: false, repeat: [3, 2] }),
    bumpScale: 0.055,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
    flatShading: false,
  });
}

/** 三股下垂的小枝共用一张透明裁切贴图，沿曲面展开。 */
export function createWillowMaterial(): THREE.MeshStandardMaterial {
  const [canvas,ctx]=makeCanvas(128,512);
  const rng=seededRandom(64286);
  for (const x of [34,64,94]) {
    const length=410+rng()*100;
    const stem=(y:number)=>x+Math.sin(y*0.026+x)*6;
    ctx.strokeStyle='#52602e';
    ctx.lineWidth=2.8;
    ctx.beginPath();
    for(let y=0;y<length;y+=4) ctx.lineTo(stem(y),y);
    ctx.stroke();
    for(let y=2;y<length-18;y+=7+rng()*6) {
      const side=rng()<0.5?-1:1, w=side*(9+rng()*16), h=15+rng()*24;
      const u=stem(y);
      ctx.fillStyle=`hsl(${79+rng()*18} 42% ${32+rng()*27}%)`;
      ctx.beginPath();
      ctx.moveTo(u,y);
      ctx.quadraticCurveTo(u+w*1.1,y+h*0.24,u+w,y+h);
      ctx.quadraticCurveTo(u+w*0.43,y+h*0.59,u,y);
      ctx.fill();
    }
  }
  return new THREE.MeshStandardMaterial({
    map:toTexture(canvas,{clamp:true}), alphaTest:0.36, side:THREE.DoubleSide, roughness:0.93,
  });
}

/** 无缝垂直斑驳树皮贴图（中性明度，与刷白/褐色顶点色相乘） */
export function createBarkMaterial(): THREE.MeshStandardMaterial {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = seededRandom(419);
  ctx.fillStyle = '#b8b2a8';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 2 + rand() * 5;
    const h = 14 + rand() * 34;
    ctx.fillStyle = rand() > 0.35 ? 'rgba(65,54,44,0.28)' : 'rgba(235,228,216,0.24)';
    ctx.fillRect(x, y, w, h);
    if (y + h > size) ctx.fillRect(x, y - size, w, h);
  }
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: toTexture(canvas, { repeat: [2, 2] }),
    vertexColors: true,
    roughness: 0.94,
  });
}

/** 树冠地面柔和接触阴影贴图 */
export function createTreeShadowMaterial(): THREE.MeshBasicMaterial {
  const [canvas, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(18,32,16,0.34)');
  g.addColorStop(0.55, 'rgba(18,32,16,0.16)');
  g.addColorStop(1, 'rgba(18,32,16,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.MeshBasicMaterial({
    map: toTexture(canvas, { clamp: true }),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -LAYER.aoRing,
  });
}
