import type * as THREE from 'three';

export type ZoneId = 'west' | 'east' | 'road';

export type CategoryId =
  | 'landmark'
  | 'academic'
  | 'culture'
  | 'nature'
  | 'life'
  | 'gate';

export type BuildingStyle =
  | 'yijiao'
  | 'wenyuan'
  | 'xiafei'
  | 'jiaoyuan'
  | 'library-main'
  | 'library-old'
  | 'ball-gym'
  | 'music-hall'
  | 'classic-brick'
  | 'modern-academic'
  | 'canteen'
  | 'garden'
  | 'utility'
  | 'tower-ivory'
  | 'tower-brick'
  | 'dorm';

export interface OsmBuildingRaw {
  /** 作为同一建筑群内的从属体量，拾取时关联到主楼。 */
  partOf?: string;
  wayId: number | null;
  id: string;
  name: string;
  shortName: string;
  englishName: string;
  aliases: string[];
  zone: 'west' | 'east';
  category: CategoryId;
  style: BuildingStyle;
  height: number;
  levels: number;
  center: [number, number];
  bbox: [number, number];
  polygon: Array<[number, number]>;
  isPrimaryLabel: boolean;
  description: string;
  highlights: string[];
  named: boolean;
}

export interface OsmRoadRaw {
  id: number;
  name: string;
  kind: 'major' | 'campus' | 'footway';
  points: Array<[number, number]>;
}

export interface OsmPitchRaw {
  wayId: number | null;
  id: string;
  name: string;
  center: [number, number];
  bbox: [number, number];
  polygon: Array<[number, number]>;
}

export interface OsmCampusData {
  meta: { lat0: number; lon0: number; buildingCount: number };
  campusPolygons: {
    west: Array<[number, number]>;
    east: Array<[number, number]>;
  };
  buildings: OsmBuildingRaw[];
  roads: OsmRoadRaw[];
  waters: {
    xuesiLake: Array<[number, number]>;
    eastCanal: Array<[number, number]>;
    northRiver: Array<[number, number]>;
  };
  pitches: OsmPitchRaw[];
}

export interface BuildingData {
  id: string;
  name: string;
  shortName: string;
  englishName: string;
  aliases: string[];
  zone: ZoneId;
  category: CategoryId;
  position: [number, number];
  size: [number, number, number];
  isPrimaryLabel?: boolean;
  description: string;
  highlights: string[];
  roamSpawn: [number, number, number];
  cameraOffset?: [number, number, number];
}

export interface ViewPreset {
  id: string;
  label: string;
  target: [number, number, number];
  position: [number, number, number];
}

/** 轴对齐碰撞盒 */
export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
  label?: string;
}

/** 带朝向的碰撞盒（中心、半宽、绕 Y 轴角），用于围墙段、桥栏杆等斜向细长物体 */
export interface ColliderObb {
  /** 高架构件的下沿，地面角色可以从下方通过。 */
  minY?: number;
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  rotY: number;
  maxY: number;
  label?: string;
}

/** 多边形碰撞体（建筑真实轮廓、水面等）。tag 为 water 时，站在桥面 / 岛屿平台上不参与碰撞 */
export interface ColliderPoly {
  poly: Array<[number, number]>;
  maxY: number;
  label?: string;
  tag?: 'water';
}

export type Collider = ColliderBox | ColliderObb | ColliderPoly;

/** 可站立的平台（湖心岛等），进入其多边形内时脚下高度取 top */
export interface WalkPlatform {
  poly: Array<[number, number]>;
  top: number;
}

export interface BuiltLandmark {
  id: string;
  data: BuildingData;
  group: THREE.Group;
  hitMeshes: THREE.Object3D[];
  colliders: Collider[];
  labelAnchor: THREE.Vector3;
  highlightRing: THREE.Mesh;
  /** 漫游出生点（入口门前的空地），[x, z] */
  spawn: [number, number];
  /** 主入口墙边中点，[x, z]；校门 / 湖泊 / 操场类 POI 为 null */
  entrance: [number, number] | null;
  update?: (elapsed: number, dt: number) => void;
}

export type AppMode = 'orbit' | 'roam';
export type RoamPerspective = 'third' | 'first';
export type TimeOfDay = 'day' | 'sunset' | 'rain' | 'night';
export type TravelMode = 'walk' | 'bike' | 'fly' | 'car';
export type QualityLevel = 'low' | 'mid' | 'high';

export interface TravelLeg {
  mode: TravelMode;
  points: Array<[number, number]>;
  totalMeters: number;
}

export interface NavRoute {
  targetId: string;
  targetName: string;
  points: Array<[number, number]>;
  totalMeters: number;
  /** 只让控制器行驶当前路段，其余路段用于换乘、地图预览和总耗时。 */
  onward: TravelLeg[];
}
