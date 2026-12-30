import * as THREE from 'three';
import footprints from '../data/cityFootprints.json';
import type { ColliderPoly } from '../types/campus';
import { makeRng, signedDistToPolygon, polygonCentroid, type Poly } from '../utils/geo';
import { createCityFacadeMaterial } from './materials';
import { mergeAll, placedBox, polygonGeometry, wallGeometry } from './meshUtils';

export interface CityContextResult {
  group: THREE.Group;
  colliders: ColliderPoly[];
  /** 夜晚亮灯的立面材质 */
  facadeMaterial: THREE.MeshStandardMaterial;
  setLegacyCityVisible: (id: string, visible: boolean) => void;
}

/** 校外街区采用本地 OSM 楼体轮廓。缺层数的住宅按相邻小区等高估绘。 */
export function createCityContext(): CityContextResult {
  const group = new THREE.Group();
  const colliders: ColliderPoly[] = [];
  group.name='周边街区 · OSM';

  // 城市立面贴图：一个周期 = 4 开间 × 4 层
  const TILE_W = 14.4;
  const TILE_H = 12;
  const facadeMaterial = createCityFacadeMaterial();
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9 });
  const podiumMat = new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.85 });
  // 逐栋外立面 / 屋面色调：米白、暖沙、浅灰、砖红、青灰穿插，避免整片街区一个颜色
  const FACADE_TINTS = [0xf4f1ea, 0xe9e2d6, 0xdcd5c8, 0xd2d6d9, 0xe6ddd2, 0xd9c9b6, 0xc7ccd1, 0xe2d6c8, 0xcfbfae, 0xbfc6ca, 0xd8c2b4];
  const ROOF_TINTS = [0x706e6a, 0x8c4c3e, 0x5b6067, 0x7b6b59, 0x606c5b, 0x9b9993, 0x4d5056, 0x6b5548];

  const paint = (geo: THREE.BufferGeometry, color: THREE.Color): void => {
    const count = geo.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  };

  const westGroup = new THREE.Group();
  westGroup.name = 'legacy-l3-city-west';
  const eastGroup = new THREE.Group();
  eastGroup.name = 'legacy-l3-city-east';
  group.add(westGroup, eastGroup);

  const facadesW: THREE.BufferGeometry[] = [];
  const roofsW: THREE.BufferGeometry[] = [];
  const podiumsW: THREE.BufferGeometry[] = [];
  const facadesE: THREE.BufferGeometry[] = [];
  const roofsE: THREE.BufferGeometry[] = [];
  const podiumsE: THREE.BufferGeometry[] = [];

  for(const source of footprints) {
    const poly=source.poly as Poly;
    const [x,z]=polygonCentroid(poly);
    const isWest = x < 95;
    const facades = isWest ? facadesW : facadesE;
    const roofs = isWest ? roofsW : roofsE;
    const podiums = isWest ? podiumsW : podiumsE;
    const tile=Math.floor(x/130)*89+Math.floor(z/130);
    const rand=makeRng(77031+tile);
    const facadeColor=FACADE_TINTS[Math.floor(rand()*FACADE_TINTS.length)];
    const roofColor=ROOF_TINTS[Math.floor(rand()*ROOF_TINTS.length)];
    const levels=source.levels ?? (source.type==='apartments'?6:3+Math.floor(rand()*4));
    const h=levels*3;
    const wall=wallGeometry(poly,.54,h,TILE_W,TILE_H,3.6);
    paint(wall,new THREE.Color(facadeColor).multiplyScalar(.78+(source.wayId%9)*.018));
    facades.push(wall);
    const edge=wallGeometry(poly,h,h+.48);
    const top=polygonGeometry(poly,[],h+.48);
    const tint=new THREE.Color(roofColor);
    paint(edge,tint);
    paint(top,tint);
    roofs.push(top,edge);
    if(signedDistToPolygon(x,z,poly)<-3.2){
      const box=placedBox(3.8,1.7,3,x,h+1.33,z);
      paint(box,tint);
      roofs.push(box);
    }
    podiums.push(wallGeometry(poly,-.12,.54));
    colliders.push({poly,maxY:h+2.25,label:'周边建筑'});
  }

  addMerged(westGroup, facadesW, facadeMaterial);
  addMerged(westGroup, roofsW, roofMat);
  addMerged(westGroup, podiumsW, podiumMat);
  addMerged(eastGroup, facadesE, facadeMaterial);
  addMerged(eastGroup, roofsE, roofMat);
  addMerged(eastGroup, podiumsE, podiumMat);

  const setLegacyCityVisible = (id: string, visible: boolean): void => {
    if (id === 'l3-city-west') westGroup.visible = visible;
    else if (id === 'l3-city-east') eastGroup.visible = visible;
  };

  return { group, facadeMaterial, colliders, setLegacyCityVisible };
}

function addMerged(group: THREE.Group, list: THREE.BufferGeometry[], material: THREE.Material): void {
  const merged = mergeAll(list);
  if (!merged) return;
  const mesh = new THREE.Mesh(merged, material);
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  group.add(mesh);
}
