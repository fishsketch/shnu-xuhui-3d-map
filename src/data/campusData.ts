import { polygonCentroid, type Pt } from '../utils/geo';
import { GATE_OPENINGS } from './campusRoads';
import type { BuildingData, CategoryId, ViewPreset, ZoneId } from '../types/campus';
import { OSM_CAMPUS } from './campusModel';
export { OSM_CAMPUS };

export const ZONE_LABELS: Record<ZoneId, string> = {
  west: '西部校区 · 桂林路100号',
  east: '东部校区 · 桂林路81号',
  road: '桂林路中轴',
};

export const CATEGORY_LABELS: Record<CategoryId, string> = {
  landmark: '历史地标',
  academic: '教学科研',
  culture: '文体艺术',
  nature: '湖光操场',
  life: '餐饮住宿',
  gate: '校门出入口',
};

export const CATEGORY_COLORS: Record<CategoryId, string> = {
  landmark: '#B84336',
  academic: '#2D6A9F',
  culture: '#7C4DFF',
  nature: '#2E8B57',
  life: '#D97B29',
  gate: '#C59B43',
};

// 校准后的楼体、校门和室外目的地
const buildingPois: BuildingData[] = OSM_CAMPUS.buildings
  .filter((b) => b.named)
  .map((b) => {
    const [cx, cz] = b.center;
    const [bw, bd] = b.bbox;
    // 在建筑南侧或东侧留出安全漫游出生点
    const spawnOffsetZ = bd * 0.5 + 14;
    const camDist = Math.max(70, Math.max(bw, bd) * 1.15 + b.height * 1.4);
    const customSpawn: [number, number, number] | null =
      b.id === 'west-lib-old'
        ? [-276, 0, -83]
        : b.id === 'west-lib-main'
          ? [-272, 0, -135]
          : null;
    return {
      id: b.id,
      name: b.name,
      shortName: b.shortName || b.name,
      englishName: b.englishName,
      aliases: b.aliases,
      zone: b.zone,
      category: b.category,
      position: [cx, cz],
      size: [bw, b.height, bd],
      isPrimaryLabel: b.isPrimaryLabel,
      description: b.description,
      highlights: b.highlights,
      roamSpawn: customSpawn ?? [cx, 0, cz + spawnOffsetZ],
      cameraOffset: b.id === 'wenyuan' ? [22,31,89] : b.id === 'yijiao' ? [22,16,102]
        : b.id === 'jiaoyuan' ? [-91,49,59] : b.id === 'west-lib-main' ? [78,44,48]
        : b.id === 'concert-hall' ? [-64,22,22] : [camDist * 0.55, camDist * 0.65, camDist * 0.78],
    };
  });

const extraPois: BuildingData[] = [
  {
    id: 'gate-west',
    name: '桂林路100号正门（西部东门）',
    shortName: '桂林路100号正门',
    englishName: 'Guilin Rd No.100 Main Gate',
    aliases: ['正门', '100号', '西区大门', '校门'],
    zone: 'west',
    category: 'gate',
    position: [69.8, -38.8],
    size: [2.4, 10.66, 34.8],
    isPrimaryLabel: true,
    description:
      '上海师范大学徐汇校区标志性正门（桂林路100号）。浅色门梁横跨中央通道，两侧是透空花格。沿学思西路向西可到一教和大操场。',
    highlights: ['桂林路100号', '石质门梁', '透空花格'],
    roamSpawn: [63, 0, -38.1],
    cameraOffset: [44, 13, 9],
  },
  {
    id: 'gate-east',
    name: '桂林路81号东门（东部西门）',
    shortName: '桂林路81号东门',
    englishName: 'Guilin Rd No.81 East Gate',
    aliases: ['东门', '81号', '东部大门'],
    zone: 'east',
    category: 'gate',
    position: [129.6, -48.35],
    size: [6, 5.4, 36],
    isPrimaryLabel: true,
    description:
      '位于桂林路东侧，与100号正门隔桂林路及东上澳塘港石桥正对，入校即见音乐厅与教苑楼。',
    highlights: ['桂林路81号', '跨东上澳塘港桥'],
    roamSpawn: [135.5, 0, -49.2],
    cameraOffset: [-48, 34, 58],
  },
  {
    id: 'xuesi-lake',
    name: '学思湖（含音乐岛湖心亭与九曲桥）',
    shortName: '学思湖',
    englishName: 'Xuesi Lake & Pavilion',
    aliases: ['学思湖', '音乐岛', '假山', '清晨学思'],
    zone: 'east',
    category: 'nature',
    position: [300, -6],
    size: [48, 1, 107],
    isPrimaryLabel: true,
    description:
      '位于东部校区腹心。湖水清澈倒映天光，湖心生态小岛配有太湖石假山、飞檐翘角双层六角亭与木质曲桥，岸边垂柳依依、荷叶田田。',
    highlights: ['约 50m×105m 真实湖面', '湖心亭与假山', '木质曲桥'],
    roamSpawn: [272.5, 0, 2],
    cameraOffset: [65, 58, 92],
  },
  {
    id: 'west-stadium',
    name: '西部大操场',
    shortName: '西部大操场',
    englishName: 'West Campus Stadium',
    aliases: ['西部操场', '操场', '田径场', '足球场'],
    zone: 'west',
    category: 'nature',
    position: [-145.3, 82.9],
    size: [83, 5, 114],
    isPrimaryLabel: true,
    description:
      '紧邻第一教学大楼（一教）正南侧的标准塑胶田径场与绿茵足球场，是西部校区师生晨练与体育赛事的核心场地。',
    highlights: ['一教正南侧', '标准塑胶跑道', '可自由进入漫游'],
    roamSpawn: [-143, 0, 38.35],
    cameraOffset: [75, 72, 105],
  },
  {
    id: 'east-stadium',
    name: '东部大操场',
    shortName: '东部大操场',
    englishName: 'East Campus Stadium',
    aliases: ['东部操场', '操场', '紫薇苑南操场'],
    zone: 'east',
    category: 'nature',
    position: [449.9, 110.1],
    size: [94, 5, 139],
    isPrimaryLabel: true,
    description:
      '位于东部校区东侧、紫薇苑食堂正南侧的大型塑胶田径运动场，服务东部文史与艺术院系师生。',
    highlights: ['紫薇苑正南', '标准田径场'],
    roamSpawn: [431, 0, 35.7],
    cameraOffset: [78, 74, 105],
  },
];

// 室外目的地使用独立的可站立位置。地标中心用于相机与标签，不能直接作为导航终点。
const outdoorPois: BuildingData[] = [];
function destination(id:string, name:string, englishName:string, category:CategoryId, position:Pt, spawn:Pt,
                     aliases:string[], description:string, width=4):void {
  outdoorPois.push({id,name,shortName:name,englishName,aliases,category,zone:position[0]<100?'west':'east',
    position,size:[width,3.5,width],roamSpawn:[spawn[0],0,spawn[1]],
    description,highlights:aliases.slice(0,2),
    cameraOffset:id==='teachers'?[-2,4,-13]:id==='tao'?[2.5,4.4,9.5]:id==='role-model'?[14,4.6,-2.6]:width>16?[39,60,73]:[13,15,26]});
}
const gateApproaches:Record<string,Pt> = {
  'gate-life':[-486,214], 'gate-hospital':[-209,211], 'gate-west-ne':[52,-145],
  'gate-east-n':[125,-95.5], 'gate-east-s':[160,129], 'gate-east-south':[340,231],
};
for(const g of GATE_OPENINGS){
  const spawn=gateApproaches[g.id];
  if(!spawn)continue;
  destination(g.id,g.name,'Campus entrance','gate',[g.x,g.z],spawn,[g.name.replace('家属',''),'出入口'],
    '导航至校内一侧。通行时间和开放对象以门岗现场提示为准。',g.width);
}
destination('clinic-entry','校医院大门','Clinic entrance','gate',[-216.6,199.9],[-216,198],['校医院入口','医院门口'],
  '学勤路南段、校医院北侧。请与东南方的师大新村家属南门区分。');
destination('teachers','校训 · 教师塑像','Teachers and students','landmark',[-54,4],[-55,-2.8],
  ['教师塑像','校训','师生像'],'学思西路南侧的白色师生群雕与校训基座，朝向及位置依校方全景估绘。');
destination('tao','陶行知雕像','Tao Xingzhi','landmark',[299.97,-14.56],[296.8,-10.6],
  ['陶行知','陶行知先生'],'校方 2013 年全景可见长袍坐像、深色石基和园路，拍摄标点位于学思湖岛内。现按标点附近的岛上空间还原，并保留历史影像可能与现状有变化的说明。');
destination('role-model','为人师表绿篱','Topiary motto','landmark',[-259.2,24.5],[-252.5,23.4],
  ['为人师表','绿篱'],'学勤路西侧、学思园两翼之间的绿篱造字景观，位置依校方全景估绘。');
destination('lake-bridge','学思湖九曲桥','Zigzag bridge','nature',[275.2,31],[272.8,31],
  ['九曲桥','湖心岛入口','曲桥'],'导航至西岸桥头。上岛请沿木桥步行。');
destination('lake-island','学思湖心岛','Lake island','nature',[300.2,-11],[297.5,-5.5],
  ['湖心岛','湖心亭','休憩亭'],'由九曲桥步行上岛。岛上石园路、坐像与小型休憩廊亭按校方历史全景逐项辨认，现状和具体构筑物形态仍需现场校核。');
destination('parcel','快递服务中心','Parcel service','life',[-495.7,61.84],[-496,55],
  ['快递','取件','驿站'],'西部生活区西侧、后勤车队楼附近。仅标示校方设施点的邻近通道。');
const courts:Record<string,[string,Pt]> = {
  'west-basketball':['香樟苑南篮球场',[-328,178]],
  'west-track-basketball':['西操场西侧篮球场',[-214,91]],
  'west-court-dorm':['丹桂苑南篮球场',[-384,200]],
};
for (const pitch of OSM_CAMPUS.pitches) {
  if(!courts[pitch.id])continue;
  const [name,spawn]=courts[pitch.id];
  destination(pitch.id,name,'Basketball courts','nature',polygonCentroid(pitch.polygon),spawn,
    ['篮球场','篮球'],name+'，导航到球场外侧通道。',30);
}

export const CAMPUS_BUILDINGS: BuildingData[] = [...extraPois, ...buildingPois, ...outdoorPois];

export const VIEW_PRESETS: ViewPreset[] = [
  {
    id: 'overview',
    label: '全校鸟瞰',
    target: [-10, 0, 20],
    position: [-10, 640, 760],
  },
  {
    id: 'west-yijiao',
    label: '西部 · 一教与大操场',
    target: [-150, 8, 28],
    position: [-45, 165, 225],
  },
  {
    id: 'guilin-gates',
    label: '桂林路 · 两校门',
    target: [100, 6, -43],
    position: [38, 85, 73],
  },
  {
    id: 'east-lake',
    label: '东部 · 学思湖与文苑楼',
    target: [315, 12, -35],
    position: [215, 165, 185],
  },
  {
    id: 'east-arts',
    label: '东部 · 教苑与霞棐剧院',
    target: [222, 8, 65],
    position: [115, 135, 215],
  },
  {
    id: 'west-life',
    label: '西部 · 新图与香樟苑',
    target: [-325, 8, 12],
    position: [-200, 175, 220],
  },
];
