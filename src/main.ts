import * as THREE from 'three';
import { OrbitCameraController } from './controls/cameraController';
import { CampusPathfinder, type RouteProfile } from './controls/pathfinder';
import { RoamController } from './controls/roamController';
import { CAMPUS_BUILDINGS, OSM_CAMPUS, VIEW_PRESETS } from './data/campusData';
import { StudentAvatar } from './scene/avatar';
import { buildAllCampusBuildings, type BuildingsBuildResult } from './scene/buildings';
import { loadCampusGlbOverrides } from './scene/glbLoader';
import { applyTimeOfDay, createCampusEnvironment, nightLevel, SkyEnvironmentBaker, type EnvironmentResult, type LightingRig } from './scene/environment';
import { setTextureAnisotropy, setWetSurface } from './scene/materials';
import { createWaterReflection } from './scene/waterReflection';
import { createCampusTerrain, type TerrainResult } from './scene/terrain';
import './styles/main.css';
import type { AppMode, BuildingData, QualityLevel, TimeOfDay, TravelMode, NavRoute, TravelLeg } from './types/campus';
import { CampusHud } from './ui/hud';
import { CampusMinimap } from './ui/minimap';
import { findPlaces } from './data/search';
import { signedDistToPolygon, pointInPolygon } from './utils/geo';

const container = document.getElementById('app')!;
const params = new URLSearchParams(window.location.search);

function readQuality(): QualityLevel {
  const query = params.get('quality');
  if (query === 'low' || query === 'mid' || query === 'high') return query;
  try {
    const stored = localStorage.getItem('shnu-campus-quality');
    if (stored === 'low' || stored === 'mid' || stored === 'high') return stored;
  } catch {
    // 隐私模式下忽略本地存储失败
  }
  return 'mid';
}

function readTime(): TimeOfDay | null {
  const query = params.get('time');
  return query === 'day' || query === 'sunset' || query === 'rain' || query === 'night' ? query : null;
}

/** 运行时统计（浏览器控制台查看：window.__campusStats）；bootMs 为首帧完成时刻，相对页面导航开始 */
const stats = { frameMs: 0, calls: 0, triangles: 0, bootMs: 0 };
/** 调试句柄（浏览器控制台：window.__campusDebug.scene） */
const debug: {
  scene?: THREE.Scene;
  camera?: THREE.Camera;
  renderer?: THREE.WebGLRenderer;
  sun?: THREE.DirectionalLight;
  THREE?: typeof THREE;
  /** 手动推进一帧（自动化测试用） */
  frame?: () => void;
  orbit?: OrbitCameraController;
  glbReady?: Promise<void>;
  vegetation?: EnvironmentResult['vegetationSpots'];
} = {};
declare global {
  interface Window {
    __campusStats?: typeof stats;
    __campusDebug?: { scene?: THREE.Scene; camera?: THREE.Camera; renderer?: THREE.WebGLRenderer; sun?: THREE.DirectionalLight; THREE?: typeof THREE; frame?: () => void; orbit?: OrbitCameraController; glbReady?: Promise<void>; vegetation?: EnvironmentResult['vegetationSpots'] };
  }
}
window.__campusStats = stats;
window.__campusDebug = debug;

function showLoadingMask(): HTMLElement {
  const mask = document.createElement('div');
  mask.className = 'loading-mask';
  mask.innerHTML = `
    <div class="loading-card">
      <div class="loading-crest">师大</div>
      <div class="loading-title">上海师范大学 · 徐汇校区</div>
      <div class="loading-sub">正在载入徐汇校区楼宇与路网…</div>
      <div class="loading-bar"><span></span></div>
    </div>
  `;
  document.body.appendChild(mask);
  return mask;
}

async function boot(): Promise<void> {
  const mask = showLoadingMask();
  // 先让浏览器把加载画面画出来，再开始同步构建场景（不用 rAF：部分内嵌 webview 不触发 rAF）
  await new Promise((resolve) => setTimeout(resolve, 40));

  // 1. 场景与相机
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd9e6ef);
  scene.fog = new THREE.FogExp2(0xd9e6ef, 0.00042);

  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.4, 2400);
  const overviewPosition = () => new THREE.Vector3(-10, 710, 685);
  camera.position.copy(overviewPosition());

  // 2. PBR 渲染器（环境反射在天空创建后用 SkyEnvironmentBaker 烘焙）
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  // 3. 光照：太阳（投影）+ 天光 + 冷色补光
  const hemiLight = new THREE.HemisphereLight(0xdff0ff, 0x8d8372, 0.72);
  scene.add(hemiLight);
  const sunLight = new THREE.DirectionalLight(0xfff6e5, 2.0);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.3;
  scene.add(sunLight, sunLight.target);
  const fillLight = new THREE.DirectionalLight(0xbbe0ff, 0.4);
  fillLight.position.set(-280, 180, -240);
  scene.add(fillLight);

  /** 阴影相机对准关注区域：鸟瞰覆盖全校，漫游时收紧到角色附近以获得清晰阴影 */
  const sunDirection = new THREE.Vector3(240, 320, 210).normalize();
  let shadowKey = '';
  const focusShadows = (cx: number, cz: number, extent: number): void => {
    const key = `${cx},${cz},${extent}`;
    if (key === shadowKey) return;
    shadowKey = key;
    const shadowCam = sunLight.shadow.camera;
    shadowCam.left = -extent;
    shadowCam.right = extent;
    shadowCam.top = extent * 0.75;
    shadowCam.bottom = -extent * 0.75;
    shadowCam.near = 10;
    shadowCam.far = 1500;
    shadowCam.updateProjectionMatrix();
    sunLight.shadow.normalBias = Math.min(0.30, extent / 1500);
    sunLight.shadow.bias = -Math.min(0.0004, extent / 1800000);
    sunLight.target.position.set(cx, 0, cz);
    sunLight.target.updateMatrixWorld();
    sunLight.position.set(cx + sunDirection.x * 620, sunDirection.y * 620, cz + sunDirection.z * 620);
  };
  focusShadows(-10, 20, 620);

  // 4. 装配校准后的地面路网、水系、建筑、植被与天空
  const terrain: TerrainResult = createCampusTerrain();
  scene.add(terrain.group);
  const reflectWater = createWaterReflection(terrain.waterMaterial);
  const built: BuildingsBuildResult = buildAllCampusBuildings();
  scene.add(built.group);
  const environment: EnvironmentResult = createCampusEnvironment(camera, {
    entrances: built.entrances,
    footprints: [...terrain.footprints, ...built.colliders.filter(c=>'cx' in c)],
    islandTrees: terrain.islandTrees,
    pitches: terrain.pitches,
  });
  scene.add(environment.group);
  // 户外环境反射：跟随天空与太阳方向，时段切换时在 setTimeOfDay 里重烘
  const skyEnv = new SkyEnvironmentBaker(renderer, environment.skyMaterial);
  // 首次烘焙等到实际时段确定，避免启动阶段连续生成两份环境贴图。

  const hitTargets: THREE.Object3D[] = [];
  for (const lm of built.landmarks) hitTargets.push(...lm.hitMeshes);
  const landmarkById = new Map(built.landmarks.map((lm) => [lm.id, lm]));

  const pathfinder = new CampusPathfinder((x, z, vehicle) => roamCtrl.canStandAt(x, z, vehicle ? 1 : 0.4));
  scene.add(pathfinder.group);
  debug.scene = scene;
  debug.camera = camera;
  debug.renderer = renderer;
  debug.sun = sunLight;
  debug.THREE = THREE;
  debug.vegetation = environment.vegetationSpots;

  const avatar = new StudentAvatar();
  avatar.group.visible = false;
  scene.add(avatar.group);

  const allColliders = [...terrain.colliders, ...built.colliders, ...environment.colliders];
  const nightEmissive = [...terrain.nightEmissive, ...built.nightEmissive, ...avatar.nightEmissiveMaterials];

  let qualityLevel = readQuality();
  let currentTime: TimeOfDay = readTime() ?? 'day';
  const glbCtrl = loadCampusGlbOverrides({
    scene,
    renderer,
    camera,
    quality: qualityLevel,
    getNightLevel: () => nightLevel(currentTime),
    onBuildingReady: (id) => {
      if (id === 'xuesi-pavilion') terrain.setLegacyPavilionVisible(false);
      else if (id.startsWith('gate-')) terrain.setLegacyGateVisible(id, false);
      else if (id === 'l3-city-west' || id === 'l3-city-east') terrain.setLegacyCityVisible(id, false);
      else built.setLegacyVisible(id, false);
    },
    nightEmissive,
  });
  debug.glbReady = glbCtrl.readyPromise;

  // 5. 交互状态
  let currentMode: AppMode = 'orbit';
  let selectedBuildingId: string | null = null;
  let activeRoute: NavRoute | null = null;

  const rig: LightingRig = {
    scene,
    hemiLight,
    sunLight,
    fillLight,
    skyMaterial: environment.skyMaterial,
    waterMaterial: terrain.waterMaterial,
    nightEmissive,
    poolMaterial: terrain.poolMaterial,
    starMaterial: environment.starMaterial,
    renderer,
    sunDirection,
  };

  const orbitCtrl = new OrbitCameraController(camera, renderer.domElement, (x,z)=>roamCtrl.clearanceAt(x,z));
  orbitCtrl.controls.target.set(...VIEW_PRESETS[0].target);
  debug.orbit = orbitCtrl;

  let hud: CampusHud;
  let minimap: CampusMinimap;

  const roamCtrl = new RoamController(camera, renderer.domElement, avatar, allColliders, terrain.platforms, terrain.heightAt, {
    landmarks: built.landmarks,
    onPerspectiveChange: (p) => hud.setPerspective(p),
    onLocationUpdate: (text) => hud.setRoamLocation(text),
    onTravelModeChange: (mode) => hud.setTravelMode(mode),
    onRouteArrived: () => {
      const name = activeRoute?.targetName ?? '目的地';
      if (activeRoute?.onward.length) {
        const { targetId, onward } = activeRoute;
        const nextMode = onward[0].mode;
        installRoute(targetId, name, onward);
        const verb = nextMode === 'car' ? '驾车' : nextMode === 'bike' ? '骑行' : '步行';
        hud.showToast(`已到换乘点，按 P 继续${verb}前往${name}`);
        return;
      }
      clearRoute();
      hud.showToast(`已到达 ${name}`);
    },
    onCruiseBlocked: () => hud.showToast('前方受阻，已暂停自动巡航'),
  });

  function selectAndHighlight(building: BuildingData | null): void {
    const prev = selectedBuildingId && landmarkById.get(selectedBuildingId);
    if (prev) prev.highlightRing.visible = false;
    selectedBuildingId = building?.id ?? null;
    const next = selectedBuildingId && landmarkById.get(selectedBuildingId);
    if (next) next.highlightRing.visible = true;
    hud.selectBuilding(building);
    minimap.focus(selectedBuildingId);
    // 鸟瞰模式下点选地标即飞过去看；漫游中只弹信息卡，不打断漫游
    if (building && currentMode === 'orbit') focusOnBuilding(building);
  }

  function focusOnBuilding(building: BuildingData): void {
    const offset = building.cameraOffset ?? [65, 55, 80];
    const height = Math.min(22, Math.max(2, building.size[1] * .38));
    const target = new THREE.Vector3(building.position[0], height, building.position[1]);
    const eye = new THREE.Vector3(target.x + offset[0],offset[1],target.z + offset[2]);
    // 紧邻较高宿舍或教学楼时，适当抬高视点，使目的楼外立面可见。
    const sample = new THREE.Vector3();
    const owner = landmarkById.get(building.id);
    const shell = owner?.colliders.flatMap(c=>'poly' in c ? [c.poly] : []) ?? [];
    for(let i=12;i<=40;i++) {
      const t=i/40;
      sample.lerpVectors(target,eye,t);
      if (shell.some(poly=>signedDistToPolygon(sample.x,sample.z,poly)<2)) continue;
      const top = roamCtrl.clearanceAt(sample.x,sample.z);
      if (sample.y < top) eye.y=Math.min(Math.max(offset[1],110),target.y+(top-target.y)/t);
    }
    orbitCtrl.flyTo(target, eye, 0.85);
  }

  function switchMode(mode: AppMode, spawnBuilding?: BuildingData): void {
    if (mode === currentMode && !spawnBuilding) return;
    currentMode = mode;
    hud.setMode(mode);
    shadowKey = '';
    if (mode === 'roam') {
      orbitCtrl.setEnabled(false);
      if (spawnBuilding) {
        const lm = landmarkById.get(spawnBuilding.id);
        const spawn = lm?.spawn ?? [spawnBuilding.roamSpawn[0], spawnBuilding.roamSpawn[2]];
        const lookAt = lm?.entrance ?? [spawnBuilding.position[0], spawnBuilding.position[1]];
        roamCtrl.start([spawn[0], 0, spawn[1]], lookAt);
      } else if (roamCtrl.hasRoamed()) {
        // 回到漫游：从上次的位置继续，而不是把角色传回选中建筑门口
        roamCtrl.resume();
      } else {
        const target = CAMPUS_BUILDINGS.find((b) => b.id === selectedBuildingId) ?? CAMPUS_BUILDINGS[0];
        const lm = landmarkById.get(target.id);
        const spawn = lm?.spawn ?? [target.roamSpawn[0], target.roamSpawn[2]];
        const lookAt = lm?.entrance ?? [target.position[0], target.position[1]];
        roamCtrl.start([spawn[0], 0, spawn[1]], lookAt);
      }
      selectAndHighlight(null);
      minimap.setRoute(activeRoute);
    } else {
      clearRoute();
      roamCtrl.stop();
      orbitCtrl.setEnabled(true);
      const b = CAMPUS_BUILDINGS.find((item) => item.id === selectedBuildingId);
      if (b) focusOnBuilding(b);
      else orbitCtrl.flyTo(new THREE.Vector3(...VIEW_PRESETS[0].target), overviewPosition(), 0.75);
    }
  }

  function clearRoute(): void {
    activeRoute = null;
    pathfinder.clearRoute3D();
    roamCtrl.setRoute(null);
    minimap.clearRoute();
    hud.setRouteStatus(null);
  }

  function installRoute(targetId: string, targetName: string, legs: TravelLeg[]): void {
    const [first, ...onward] = legs;
    if (roamCtrl.getTravelMode() !== first.mode) roamCtrl.setTravelMode(first.mode);
    const points = legs.flatMap((leg,i)=>i ? leg.points.slice(1) : leg.points);
    const totalMeters = legs.reduce((sum,leg)=>sum+leg.totalMeters,0);
    activeRoute = { targetId, targetName, points, totalMeters, onward };
    // 地图显示全程，控制器仅执行本段，换乘时先停车。
    pathfinder.showRoute3D(points, roamHeight);
    roamCtrl.setRoute({ ...activeRoute, points:first.points, totalMeters:first.totalMeters });
    minimap.setRoute(activeRoute);
    hud.setRouteStatus(activeRoute);
    selectAndHighlight(null);
  }

  /** 路网导航：从当前位置沿真实道路规划到目标门口；步行可走步行桥，骑行 / 驾车只走车行路 */
  function navigateToBuilding(building: BuildingData): void {
    if (currentMode !== 'roam') {
      // 已选另一地标时可直接用作起点，详情卡导航自己时回到当前位置或正门。
      const from = selectedBuildingId && selectedBuildingId!==building.id
        ? landmarkById.get(selectedBuildingId)?.data : undefined;
      const gate = landmarkById.get('gate-west')!.data;
      switchMode('roam', from ?? (roamCtrl.hasRoamed() ? undefined : gate));
    }
    const lm = landmarkById.get(building.id);
    const goal = lm?.spawn ?? [building.roamSpawn[0], building.roamSpawn[2]];
    const current = roamCtrl.getPosition();
    const travel = roamCtrl.getTravelMode();
    const profile: RouteProfile = travel === 'walk' || travel === 'fly' ? 'walk' : 'vehicle';
    const result = pathfinder.findRoute(current.x, current.z, goal[0], goal[1], profile);
    if (!result.legs.length) {
      clearRoute();
      hud.showToast(result.points.length ? '已在目的地附近' : '未找到可通行的连接，请靠近道路或换用步行');
      return;
    }
    const legs: TravelLeg[] = result.legs.map(leg=>({
      points: leg.points, totalMeters: leg.totalMeters,
      mode: leg.profile === 'vehicle' || travel === 'fly' ? travel : 'walk',
    }));
    installRoute(building.id, building.shortName || building.name, legs);
    const note = legs[0].mode !== travel
      ? legs.length > 1 ? `先步行 ${legs[0].totalMeters} m 到路口` : '此路段请步行'
      : legs.length > 1 ? `末段步行 ${legs[1].totalMeters} m` : '按 P 开始自动巡航';
    hud.showToast(`已规划 ${result.totalMeters} m 路线 · ${note}`);
  }

  /** 导航带贴地高度（含曲桥 / 湖心岛平台） */
  function roamHeight(x: number, z: number): number {
    let h = terrain.heightAt(x, z);
    for (const p of terrain.platforms) if (pointInPolygon(x, z, p.poly)) h = Math.max(h, p.top);
    return h;
  }

  function applyQuality(level: QualityLevel): void {
    qualityLevel = level;
    glbCtrl.setQuality(level);
    const settings = {
      low: { dpr: 1.0, anisotropy: 1, shadows: false, shadowSize: 1024, far: 2000 },
      mid: { dpr: 1.5, anisotropy: 4, shadows: true, shadowSize: 2048, far: 2400 },
      high: { dpr: 2.0, anisotropy: 8, shadows: true, shadowSize: 2048, far: 3000 },
    }[level];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.dpr));
    const shadowsChanged = renderer.shadowMap.enabled !== settings.shadows;
    renderer.shadowMap.enabled = settings.shadows;
    sunLight.castShadow = settings.shadows;
    if (sunLight.shadow.mapSize.x !== settings.shadowSize) {
      sunLight.shadow.mapSize.set(settings.shadowSize, settings.shadowSize);
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
    }
    if (shadowsChanged) {
      scene.traverse((o) => {
        const material = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((m) => (m.needsUpdate = true));
        else if (material) material.needsUpdate = true;
      });
    }
    camera.far = settings.far;
    camera.updateProjectionMatrix();
    setTextureAnisotropy(Math.min(settings.anisotropy, renderer.capabilities.getMaxAnisotropy()));
    environment.setQuality(level);
    hud?.setQuality(level);
    try {
      localStorage.setItem('shnu-campus-quality', level);
    } catch {
      // 无法写入存储时仍保留本次运行的设置
    }
  }

  function setTimeOfDay(mode: TimeOfDay): void {
    if (currentTime===mode && scene.environment) return;
    currentTime = mode;
    hud.setTimeOfDay(mode);
    applyTimeOfDay(mode, { ...rig, setRainEnabled: environment.setRainEnabled });
    scene.environment = skyEnv.update();
    shadowKey = '';
    setWetSurface(mode === 'rain');
  }

  function shareCurrentView(): void {
    const url = new URL(window.location.href);
    const target = orbitCtrl.controls.target;
    url.searchParams.set('view', [camera.position.x, camera.position.y, camera.position.z, target.x, target.z, target.y].map((v) => v.toFixed(1)).join(','));
    url.searchParams.set('quality', qualityLevel);
    url.searchParams.set('time', currentTime);
    url.searchParams.delete('target');
    url.searchParams.delete('roam');
    if (currentMode === 'roam') {
      const t = roamCtrl.getTelemetry();
      url.searchParams.delete('view');
      url.searchParams.set('roam', [t.mode, t.x, t.y, t.z, t.yaw, ...roamCtrl.viewState()].join(','));
    }
    if (selectedBuildingId) url.searchParams.set('target', selectedBuildingId);
    const link = url.toString();
    const success = () => hud.showToast(url.protocol==='file:' ? '本地视角链接已复制，需在相同文件路径打开' : '视角链接已复制');
    const fallback = () => {
      const field=document.createElement('input');
      field.value=link;
      field.readOnly=true;
      field.className='copy-link';
      field.setAttribute('aria-label','视角链接，按 Ctrl + C 复制');
      document.body.append(field);
      field.focus();
      field.select();
      try {
        if(document.execCommand('copy')) {field.remove();success();return;}
      } catch { /* 浏览器限制自动复制时，保留已全选的链接。 */ }
      field.addEventListener('blur',()=>field.remove(),{once:true});
      field.onkeydown=e=>{if(e.code==='Escape'||e.code==='Enter')field.remove();};
      hud.showToast('链接已选中，按 Ctrl + C 复制');
    };
    if(navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(success,fallback);
    else fallback();
  }

  hud = new CampusHud(container, {
    pinOccluded: (target) => roamCtrl.pinOccluded(target),
    onSearchOpen: () => roamCtrl.resetInput(),
    onSelectBuilding: (b) => selectAndHighlight(b),
    onFocusBuilding: (b) => {
      // 只有详情卡的“环绕聚焦”按钮会走到这里：切回鸟瞰并飞过去
      if (currentMode !== 'orbit') switchMode('orbit');
      focusOnBuilding(b);
    },
    onStartRoamFromBuilding: (b) => {
      clearRoute();
      switchMode('roam', b);
    },
    onModeChange: (m) => {
      switchMode(m);
    },
    onTogglePerspective: () => roamCtrl.togglePerspective(),
    onNavigateToBuilding: (b) => navigateToBuilding(b),
    onTravelModeChange: (mode) => {
      if (currentMode !== 'roam') switchMode('roam');
      // 步行路线不能给骑行 / 驾车用：切换出行方式时按新的通行规则重新规划
      const keep = activeRoute;
      if (keep && mode !== roamCtrl.getTravelMode()) {
        const target = CAMPUS_BUILDINGS.find((b) => b.id === keep.targetId);
        roamCtrl.setTravelMode(mode);
        if (target) navigateToBuilding(target);
        return;
      }
      roamCtrl.setTravelMode(mode);
    },
    onToggleAutoCruise: () => {
      if (!roamCtrl.hasRoute()) {
        hud.showToast('请先用地标卡片里的「路网导航」规划路线');
        return;
      }
      // 手动偏离过远或绕到别的街区后，从当前位置重新接入路网。
      if (!roamCtrl.getTelemetry().autoCruise && activeRoute && roamCtrl.offRoute()) {
        const target = CAMPUS_BUILDINGS.find(b=>b.id===activeRoute?.targetId);
        const vehicle = activeRoute.onward.find(leg=>leg.mode==='bike'||leg.mode==='car');
        if (vehicle) roamCtrl.setTravelMode(vehicle.mode);
        if (target) navigateToBuilding(target);
      }
      roamCtrl.toggleAutoCruise();
    },
    onClearRoute: () => clearRoute(),
    onQualityChange: (level) => applyQuality(level),
    onVirtualInput: (forward, strafe) => roamCtrl.setVirtualInput(forward, strafe),
    onShareView: () => shareCurrentView(),
    onSelectPreset: (preset) => {
      if (currentMode !== 'orbit') switchMode('orbit');
      selectAndHighlight(null);
      orbitCtrl.flyTo(new THREE.Vector3(...preset.target), preset.id === 'overview' ? overviewPosition() : new THREE.Vector3(...preset.position), 0.9);
    },
    onTimeOfDayChange: (mode) => setTimeOfDay(mode),
  });

  hud.setRouteStatus(null);
  minimap = new CampusMinimap(container, (wx, wz) => {
    if (currentMode === 'roam') {
      const inside = pointInPolygon(wx, wz, OSM_CAMPUS.campusPolygons.west) || pointInPolygon(wx, wz, OSM_CAMPUS.campusPolygons.east);
      if (inside && roamCtrl.canStandAt(wx, wz)) {
        clearRoute();
        roamCtrl.start([wx, 0, wz]);
      } else {
        hud.showToast('该位置无法到达');
      }
      return;
    }
    const footprint = OSM_CAMPUS.buildings.find(b=>pointInPolygon(wx,wz,b.polygon));
    const place = footprint && landmarkById.get(footprint.partOf ?? footprint.id);
    if (place) {
      selectAndHighlight(place.data);
      return;
    }
    selectAndHighlight(null);
    orbitCtrl.flyTo(new THREE.Vector3(wx, 6, wz), new THREE.Vector3(wx + 45, 95, wz + 115), 0.75);
  });

  applyQuality(qualityLevel);
  setTimeOfDay(currentTime);

  // 分享链接：直接打开指定地标 / 时光 / 视角
  const oldTarget = params.get('target');
  const initialTarget = oldTarget === 'no13' ? 'erjiao' : oldTarget === 'env-geo' ? 'wujiao' : oldTarget;
  const initialRoam = params.get('roam')?.split(',');
  if (initialRoam && initialRoam.length === 8 && ['walk','bike','fly','car'].includes(initialRoam[0]) && initialRoam.slice(1).map(Number).every(Number.isFinite)) {
    const [x,y,z,yaw,pitch,distance,first] = initialRoam.slice(1).map(Number);
    switchMode('roam');
    roamCtrl.setTravelMode(initialRoam[0] as TravelMode);
    roamCtrl.start([THREE.MathUtils.clamp(x,-700,700), THREE.MathUtils.clamp(y,0,260), THREE.MathUtils.clamp(z,-430,430)]);
    roamCtrl.restoreView(yaw,pitch,distance,first);
  } else if (initialTarget) {
    const target = CAMPUS_BUILDINGS.find(b => b.id === initialTarget) ?? findPlaces(CAMPUS_BUILDINGS,initialTarget)[0]?.place;
    if (target) {
      selectAndHighlight(target);
    }
  }
  const initialView = params.get('view')?.split(',').map(Number);
  if (currentMode === 'orbit' && initialView && [5,6].includes(initialView.length) && initialView.every(n => Number.isFinite(n) && Math.abs(n)<4000)) {
    orbitCtrl.flyTo(new THREE.Vector3(initialView[3], initialView[5] ?? 6, initialView[4]), new THREE.Vector3(initialView[0], initialView[1], initialView[2]), 0.01);
  }

  // 6. 鼠标拾取（地标代理网格）
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  let downX = 0;
  let downY = 0;
  renderer.domElement.addEventListener('pointerdown', (e) => {
    downX = e.clientX;
    downY = e.clientY;
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (currentMode !== 'orbit' || e.button!==0 || !e.isPrimary) return;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(hitTargets, false);
    const id = hits[0]?.object.userData.buildingId as string | undefined;
    const found = CAMPUS_BUILDINGS.find((b) => b.id === id) ?? null;
    selectAndHighlight(found);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // 7. 主循环：requestAnimationFrame 驱动；定时器兜底，保证在合成被暂停的 webview 里也能出画面
  const clock = new THREE.Clock();
  let telemetryTimer = 0;
  let firstFrame = true;
  let lastFrameAt = performance.now();
  function render(): void {
    lastFrameAt = performance.now();
    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;

    terrain.update(elapsed, dt);
    built.update(elapsed, dt);
    glbCtrl.update(camera);
    environment.update(elapsed, dt);
    pathfinder.update(dt);

    const ring = selectedBuildingId && landmarkById.get(selectedBuildingId)?.highlightRing;
    if (ring) {
      const pulse = Math.sin(elapsed * 4.5);
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.72 + pulse * 0.22;
      ring.scale.set(1 + pulse * .006, 1, 1 + pulse * .006);
    }

    if (currentMode === 'orbit') {
      orbitCtrl.update(dt);
      const target = orbitCtrl.controls.target;
      minimap.updateMarker(target.x, target.z, Math.atan2(camera.position.x - target.x, camera.position.z - target.z));
      const radius = camera.position.distanceTo(target);
      if (radius < 260) {
        // 固定几档阴影范围，避免连续缩放时阴影纹理在窗框和栏杆上爬动。
        focusShadows(Math.round(target.x / 8)*8, Math.round(target.z / 8)*8,
          radius < 85 ? 112 : radius < 160 ? 200 : 340);
      } else {
        focusShadows(-10, 20, 620);
      }
    } else {
      roamCtrl.update(elapsed, dt);
      const rp = roamCtrl.getPosition();
      const telemetry = roamCtrl.getTelemetry();
      telemetryTimer += dt;
      if (telemetryTimer > 0.1) {
        telemetryTimer = 0;
        hud.updateRoamTelemetry(telemetry);
      }
      minimap.updateMarker(rp.x, rp.z, telemetry.yaw);
      // 阴影范围按 8 米网格移动，避免边缘抖动
      focusShadows(Math.round(rp.x / 8) * 8, Math.round(rp.z / 8) * 8, 150);
    }

    const distance = currentMode === 'orbit' ? camera.position.distanceTo(orbitCtrl.controls.target) : 0;
    const coverage = .70;
    const wide = THREE.MathUtils.clamp(2 * THREE.MathUtils.radToDeg(Math.atan(coverage / camera.aspect)),45,86);
    const fov = THREE.MathUtils.lerp(45, wide, THREE.MathUtils.smoothstep(distance, 340, 940));
    // 高空俯视时扩大近裁面，提高深度精度，防止城市基底盖住跑道和校道。
    // 降至楼顶附近及漫游时恢复近景，避免裁掉建筑立面。
    const near = currentMode === 'orbit' ? THREE.MathUtils.clamp((camera.position.y-65)*.04, .35, 28) : .25;
    if (Math.abs(fov-camera.fov) > 0.02 || Math.abs(near-camera.near) > .005) {
      camera.near = near;
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    hud.updatePins(built.landmarks, camera, window.innerWidth, window.innerHeight);
    const renderStart = performance.now();
    reflectWater(renderer,scene,camera,qualityLevel);
    renderer.render(scene, camera);
    // 调试统计：window.__campusStats 可查看帧耗时、绘制调用数与三角形数
    stats.frameMs = Math.round(performance.now() - renderStart);
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    if (firstFrame) {
      firstFrame = false;
      stats.bootMs = Math.round(performance.now());
      mask.classList.add('done');
      window.setTimeout(() => mask.remove(), 700);
    }
  }
  debug.frame = render;
  const tick = (): void => {
    render();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // 仅在首帧或前台 rAF 暂停时兜底。
  const fallbackRender = (): void => {
    const idle = performance.now() - lastFrameAt;
    if (firstFrame || (idle > 500 && !document.hidden)) render();
  };
  window.setInterval(fallbackRender, 150);
}

boot().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const app = document.getElementById('app');
  if (app) {
    app.innerHTML = `<div style="position:fixed;inset:0;display:grid;place-items:center;font-family:sans-serif;color:#1e242b;background:#eef1f4;padding:24px;text-align:center">
      <div><div style="font-size:18px;font-weight:700;margin-bottom:8px">3D 校园地图加载失败</div>
      <div style="font-size:13px;opacity:.75">${message.replace(/</g, '&lt;')}</div>
      <div style="font-size:12px;opacity:.6;margin-top:8px">请使用支持 WebGL 的现代浏览器（Chrome / Edge / Firefox）打开</div></div>
    </div>`;
  }
  console.error(error);
});
