import {
  chaikin,
  offsetPolygon,
  offsetPolyline,
  signedDistToPolygon,
  positiveWinding,
  resample,
  type Pt,
} from '../utils/geo';
import context from '../data/contextMap.json';
import { CANAL_BANKS, NORTH_RIVER, NORTH_RIVER_WIDTH } from '../data/campusRoads';
import { OSM_CAMPUS } from '../data/campusData';

/** 水体几何的共享描述：地面开洞、驳岸、水面都从这里取形状，保证严丝合缝 */
export interface WaterShapes {
  /** 学思湖水面轮廓（真实 OSM 多边形） */
  lake: Pt[];
  /** 学思湖连同湖滨步道的外轮廓（草地 / 基底在这里开洞） */
  lakeOuter: Pt[];
  canalWest: Pt[];
  canalEast: Pt[];
  kangjianPark: Pt[];
  guilinPark: Pt[];
  parkLake: Pt[];
  /** 中日友好园小湖（教师雕像背后） */
  gardenPond: Pt[];
  /** 每处水面共用同一份轮廓，用于地面开孔、设施避让、碰撞和小地图。 */
  bodies: Pt[][];
  canalPoly: Pt[];
  riverNorth: Pt[];
  riverSouth: Pt[];
  riverPoly: Pt[];
}

let cachedShapes: WaterShapes | null = null;

export function getWaterShapes(): WaterShapes {
  if (cachedShapes) return cachedShapes;
  const lake = positiveWinding(OSM_CAMPUS.waters.xuesiLake as Pt[]);
  const canalWest: Pt[] = CANAL_BANKS.map(([x,z]) => [x,z]);
  const canalEast: Pt[] = [...context.mouth as Pt[], ...CANAL_BANKS.map(([,z,x]): Pt => [x,z])];
  const canalPoly = positiveWinding([...canalWest, ...canalEast.slice().reverse()]);
  const parkLake = positiveWinding(context.ways['407109913'] as Pt[]);
  // 中日友好园小湖（教师群雕南侧，参考全景 64281 与手绘导览图）
  const gardenPond = positiveWinding(
    chaikin([
      [-55.0, 48.2],
      [-49.5, 50.0],
      [-46.8, 54.8],
      [-46.2, 60.0],
      [-47.5, 66.2],
      [-50.8, 70.8],
      [-55.8, 72.4],
      [-60.8, 70.6],
      [-63.5, 65.8],
      [-62.6, 60.0],
      [-63.4, 54.2],
      [-60.2, 49.8],
    ], 1)
  );
  const riverLine = resample(chaikin(resample(NORTH_RIVER, 8), 2), 3);
  // 漕河泾港在快照中只有中心线。北校墙附近按净距收窄南岸，以免水面伸进围墙。
  const riverNorth = offsetPolyline(riverLine, -NORTH_RIVER_WIDTH / 2);
  const riverSouth = offsetPolyline(riverLine, NORTH_RIVER_WIDTH / 2);
  const west = OSM_CAMPUS.campusPolygons.west as Pt[];
  for (const p of riverSouth) {
    const gap = signedDistToPolygon(p[0],p[1],west);
    if (gap < 1.05) p[1] -= (1.05 - gap) * 1.1;
  }
  const riverPoly = positiveWinding([...riverNorth, ...riverSouth.slice().reverse()]);
  const shapes: WaterShapes = {
    lake,
    lakeOuter: offsetPolygon(lake, 3.3),
    canalWest, canalEast, canalPoly, riverNorth, riverSouth, riverPoly, parkLake, gardenPond,
    kangjianPark: positiveWinding(context.ways['256182986'] as Pt[]),
    guilinPark: positiveWinding(context.ways['202758815'] as Pt[]),
    bodies: [lake, canalPoly, riverPoly, parkLake, gardenPond],
  };
  cachedShapes = shapes;
  return shapes;
}

/** 所有可见水体的有符号距离，水内为负值。 */
export function waterDistance(x: number, z: number): number {
  let best = Infinity;
  for (const poly of getWaterShapes().bodies) best = Math.min(best, signedDistToPolygon(x,z,poly));
  return best;
}
