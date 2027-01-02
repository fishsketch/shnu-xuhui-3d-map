import type { Pt } from '../utils/geo';

export const ISLAND_TOP = 0.42;

// 西岸至湖心岛。渲染、步行平台、扶手和寻路都取用此中心线。
// 最后一段深入岛岸，避免曲桥与岛屿之间残留不可站立的水隙。
export const LAKE_BRIDGE: Pt[] = [
  [275.2,31],[285,31],[285,25],[291,25],[291,19],
  [286.2,19],[286.2,13],[297.5,13],[297.5,-4.7],
];

// 直角转弯处两侧的边线在拐角相交，内侧缩短，外侧补齐。
export function bridgeEdge(offset: number): Pt[] {
  const normals = LAKE_BRIDGE.slice(1).map(([x,z],i)=>{
    const [u,v]=LAKE_BRIDGE[i];
    const d=Math.hypot(x-u,z-v);
    return [(v-z)/d,(x-u)/d];
  });
  return LAKE_BRIDGE.map(([x,z],i)=>{
    const a=normals[i-1]??normals[0], b=normals[i]??a;
    const t=offset/(1+a[0]*b[0]+a[1]*b[1]);
    return [x+(a[0]+b[0])*t,z+(a[1]+b[1])*t];
  });
}
