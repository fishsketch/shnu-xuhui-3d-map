import type { BuildingStyle } from '../types/campus';

/** 模型层高估值（米）。楼体、门窗、地图相机和离线索引共享。 */
export const FLOOR_HEIGHT: Record<BuildingStyle, number> = {
  'yijiao': 4.2,
  'wenyuan': 3.3,
  'xiafei': 4.2,
  'jiaoyuan': 3.7,
  'library-main': 4.4,
  'library-old': 3.8,
  'ball-gym': 6.0,
  'music-hall': 4.0,
  'classic-brick': 3.6,
  'modern-academic': 3.7,
  'canteen': 4.2,
  'garden': 3.75,
  'utility': 4.2,
  'tower-ivory': 3.05,
  'tower-brick': 3.05,
  'dorm': 3.0,
};
