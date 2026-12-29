import { calibrateCampus } from './layout';
import rawOsm from './osmCampus.json';
import type { OsmCampusData } from '../types/campus';

// 建筑、道路和地标在同一校准副本上工作，避免初始化时互相依赖。
export const OSM_CAMPUS = calibrateCampus(rawOsm as unknown as OsmCampusData);
