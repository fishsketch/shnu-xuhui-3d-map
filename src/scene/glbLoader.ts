import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { QualityLevel } from '../types/campus';
import type { NightEmissive } from './materials';

export interface GlbManifestEntry {
  id: string;
  name: string;
  tier: 'L1' | 'L2' | 'L3';
  center: [number, number];
  yOffset?: number;
  bbox?: [number, number];
  lodUrls: Partial<Record<'lod0' | 'lod1' | 'lod2', string>>;
  triangles?: Record<string, number>;
  bytes?: Record<string, number>;
}

interface GlbManifest {
  version: number;
  buildings: GlbManifestEntry[];
}

export interface GlbOverrideController {
  group: THREE.Group;
  readyPromise: Promise<void>;
  setQuality: (quality: QualityLevel) => void;
  update: (camera: THREE.Camera) => void;
  dispose: () => void;
}

interface LoadedBuildingRecord {
  entry: GlbManifestEntry;
  lod: THREE.LOD;
  loadedLods: Partial<Record<'lod0' | 'lod1' | 'lod2', THREE.Object3D>>;
  loadingLods: Set<'lod0' | 'lod1' | 'lod2'>;
  announced: boolean;
}

function desiredLodForQuality(quality: QualityLevel, dist: number, tier: 'L1' | 'L2' | 'L3'): 'lod0' | 'lod1' | 'lod2' {
  if (tier === 'L3') {
    if (quality === 'low') return 'lod1';
    if (quality === 'mid') return dist < 360 ? 'lod0' : 'lod1';
    return dist < 560 ? 'lod0' : 'lod1';
  }
  if (quality === 'low') {
    return dist < 180 && tier === 'L1' ? 'lod1' : 'lod2';
  }
  if (quality === 'mid') {
    if (dist < (tier === 'L2' ? 280 : 220)) return 'lod0';
    if (dist < (tier === 'L2' ? 560 : 520)) return 'lod1';
    return 'lod2';
  }
  // high
  if (dist < (tier === 'L2' ? 460 : 420)) return 'lod0';
  if (dist < 780) return 'lod1';
  return 'lod2';
}

const SHARED_PBR_KEYS = new Set([
  'red_brick',
  'ochre_stucco',
  'cream_plaster',
  'dorm_plaster',
  'slate_tile',
  'red_gable',
  'wenyuan_terracotta',
  'xiafei_rust_clad',
  'sandstone_tower',
  'travertine_stone',
  'dark_concrete',
  'plinth_stone',
  'dark_wood',
  'window_glass',
  'dark_brown_granite',
  'city_wall_cool',
]);

const CITY_MAT_ALIAS: Record<string, string> = {
  city_wall_warm: 'cream_plaster',
  city_wall_brick: 'red_brick',
  city_roof_dark: 'dark_concrete',
  city_roof_red: 'red_gable',
};

/**
 * 本地自托管 GLB 建筑资产流式加载器（支持 Meshopt / Draco / KTX2 本地解码器）。
 * 在 about:blank / file:// 离线回退模式下自动空操作，保证旧单文件与回归脚本零报错。
 */
export function loadCampusGlbOverrides(options: {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.Camera;
  quality: QualityLevel;
  onBuildingReady: (id: string) => void;
  nightEmissive: NightEmissive[];
}): GlbOverrideController {
  const group = new THREE.Group();
  group.name = 'campus-glb-buildings';
  options.scene.add(group);

  const proto = typeof window !== 'undefined' ? window.location.protocol : '';
  if (proto !== 'http:' && proto !== 'https:') {
    return {
      group,
      readyPromise: Promise.resolve(),
      setQuality: () => {},
      update: () => {},
      dispose: () => {},
    };
  }

  let currentQuality: QualityLevel = options.quality;
  let disposed = false;

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('./decoders/draco/gltf/');

  const ktx2Loader = new KTX2Loader();
  ktx2Loader.setTranscoderPath('./decoders/basis/');
  ktx2Loader.detectSupport(options.renderer);

  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  gltfLoader.setKTX2Loader(ktx2Loader);
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);

  const records: LoadedBuildingRecord[] = [];
  const texLoader = new THREE.TextureLoader();
  const sharedTexCache = new Map<string, THREE.Texture>();
  const getSharedTex = (url: string, color: boolean): THREE.Texture => {
    let tex = sharedTexCache.get(url);
    if (!tex) {
      tex = texLoader.load(url);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = 4;
      sharedTexCache.set(url, tex);
    }
    return tex;
  };

  const prepareLoadedScene = (root: THREE.Object3D): void => {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat) continue;
        const std = mat as THREE.MeshStandardMaterial;
        const baseName = (std.name || '').replace(/\.\d+$/, '');
        const texKey = SHARED_PBR_KEYS.has(baseName) ? baseName : CITY_MAT_ALIAS[baseName];
        if (texKey && !std.map) {
          std.map = getSharedTex(`./assets/textures/${texKey}_albedo.webp`, true);
          std.normalMap = getSharedTex(`./assets/textures/${texKey}_normal.webp`, false);
          std.color.setHex(0xffffff);
          std.needsUpdate = true;
        }
        if (baseName.startsWith('window_glass')) {
          std.emissive = new THREE.Color('#ffe0a0');
          std.emissiveIntensity = 0;
          options.nightEmissive.push({ mat: std, nightIntensity: 0.42 });
        }
      }
    });
  };

  const ensureLodLoaded = async (rec: LoadedBuildingRecord, lodKey: 'lod0' | 'lod1' | 'lod2'): Promise<void> => {
    if (disposed || rec.loadedLods[lodKey] || rec.loadingLods.has(lodKey)) return;
    const url = rec.entry.lodUrls[lodKey] ?? rec.entry.lodUrls.lod0;
    if (!url) return;
    rec.loadingLods.add(lodKey);
    try {
      const gltf = await gltfLoader.loadAsync(url);
      if (disposed) return;
      prepareLoadedScene(gltf.scene);
      rec.loadedLods[lodKey] = gltf.scene;
      const distThreshold =
        lodKey === 'lod0' ? 0 : lodKey === 'lod1' ? (rec.entry.tier === 'L3' ? 480 : 280) : 560;
      rec.lod.addLevel(gltf.scene, distThreshold);
      if (!rec.announced) {
        rec.announced = true;
        options.onBuildingReady(rec.entry.id);
      }
    } catch {
      // 若某个 LOD 文件缺失，保持现有几何不报错
    } finally {
      rec.loadingLods.delete(lodKey);
    }
  };

  const readyPromise = (async () => {
    try {
      const resp = await fetch('./assets/buildings/manifest.json');
      if (!resp.ok) return;
      const manifest = (await resp.json()) as GlbManifest;
      if (disposed || !Array.isArray(manifest.buildings)) return;

      const camPos = options.camera.position;
      const initialLoads: Promise<void>[] = [];

      for (const entry of manifest.buildings) {
        const lod = new THREE.LOD();
        lod.name = `glb-${entry.id}`;
        lod.position.set(entry.center[0], entry.yOffset ?? 0, entry.center[1]);
        group.add(lod);

        const rec: LoadedBuildingRecord = {
          entry,
          lod,
          loadedLods: {},
          loadingLods: new Set(),
          announced: false,
        };
        records.push(rec);

        const dist = Math.hypot(camPos.x - entry.center[0], camPos.z - entry.center[1]);
        const targetLod = desiredLodForQuality(currentQuality, dist, entry.tier);
        initialLoads.push(ensureLodLoaded(rec, targetLod));
      }

      await Promise.all(initialLoads);
    } catch {
      // 无 manifest 时静默回退到旧程序化建筑
    }
  })();

  const update = (camera: THREE.Camera): void => {
    if (disposed || records.length === 0) return;
    const camPos = camera.position;
    for (const rec of records) {
      rec.lod.update(camera);
      const dist = Math.hypot(camPos.x - rec.entry.center[0], camPos.z - rec.entry.center[1]);
      const wanted = desiredLodForQuality(currentQuality, dist, rec.entry.tier);
      if (!rec.loadedLods[wanted] && !rec.loadingLods.has(wanted)) {
        void ensureLodLoaded(rec, wanted);
      }
    }
  };

  const setQuality = (quality: QualityLevel): void => {
    currentQuality = quality;
    update(options.camera);
  };

  const dispose = (): void => {
    disposed = true;
    dracoLoader.dispose();
    ktx2Loader.dispose();
  };

  return { group, readyPromise, setQuality, update, dispose };
}
