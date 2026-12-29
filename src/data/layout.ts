import { applySurvey } from './survey';
import type { OsmBuildingRaw, OsmCampusData, CategoryId, BuildingStyle } from '../types/campus';
import type { Pt } from '../utils/geo';

/**
 * 校准依据为项目内的徐汇校区楼宇索引、全景点和手绘导览图。校方数据已投影，
 * 不重复作经纬度偏移。保留 OSM 的 wayId 与原文件，名称随校准后的楼位走。
 * 缺轮廓处采用简化占地，不能代替实测。
 */
export function calibrateCampus(raw: OsmCampusData): OsmCampusData {
  const buildings = raw.buildings.map((b) => ({ ...b }));
  const original = new Map(buildings.map((b) => [b.id, b]));
  function name(key: string, id: string, title: string, englishName: string, aliases: string[],
    description: string, category: CategoryId = 'academic', primary = false) {
    const b = original.get(key)!;
    Object.assign(b, { id, name: title, shortName: title, englishName, aliases, named: true, category,
      description, highlights: aliases.slice(0, 2), isPrimaryLabel: primary });
    return b;
  }
  function footprint(b: OsmBuildingRaw, points: Pt[]) {
    const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
    const x = Math.min(...xs), z = Math.min(...zs);
    const w = Math.max(...xs) - x, d = Math.max(...zs) - z;
    b.polygon = points;
    b.bbox = [w, d];
    b.center = [x + w / 2, z + d / 2];
  }
  function extra(id: string, title: string, english: string, aliases: string[], description: string,
    zone: 'west' | 'east', levels: number, style: BuildingStyle, points: Pt[], category: CategoryId = 'academic') {
    const b: OsmBuildingRaw = { id, name: title, shortName: title, englishName: english, aliases, category, zone,
      description, highlights: aliases.slice(0, 2), isPrimaryLabel: id === 'admin', named: true, wayId: null,
      center: [0, 0], bbox: [0, 0], height: levels * 3.6, levels, style, polygon: [] };
    footprint(b, points);
    buildings.push(b);
  }

  // 校方“第二教学大楼”及全景点在原 13 号楼一带，五教位于计算中心东侧。
  name('no13', 'erjiao', '第二教学大楼', 'Teaching Building 2', ['二教','第二教学楼','数理学院','10号楼'],
    '位于西部校区北侧，沿二教南侧通道可到达数理学院教学区。', 'academic', true);
  name('erjiao', 'tihua-hall', '体化楼', 'Tihua Building', ['体化楼','9号楼'], '位于西部二教西南侧，学府路以北。');
  name('tihua-hall', 'tihua-annex', '体化楼北侧附楼', 'Tihua Annex', ['体化楼附楼'], '位于体化楼与二教之间，楼名为方位标注。');
  name('env-geo','wujiao','第五教学大楼','Teaching Building 5',['五教','第五教学楼'], '位于西部教学区北端，计算中心东侧。','academic',true);
  name('wujiao','north-academic','北部教学楼群','North Academic Complex',['北部教学区'], '西部校区北侧的教学建筑群，名称按所在方位标注。');
  name('math-building','math-building','化学实验楼','Chemistry Laboratory',['化学楼','8号楼'],'位于学府路北侧，靠近数学楼。');
  name('math-east','math-east','数学楼','Mathematics Building',['数学楼','3号楼'],'位于西部校区东北侧，六教以北。');
  name('west-art','west-art','乒乓馆','Table Tennis Hall',['乒乓球馆','乒乓球'],'位于西部大操场西南侧。','culture');
  name('no9','no9','学术交流中心','Academic Exchange Center',['博文楼','学术交流中心'],'位于学勤路以西，香樟苑以北。');
  name('osm-863132706','west-conference','会议中心 · 校史馆','Conference Center & University History Museum',
    ['会议中心','校史馆','西部会议中心','报告厅'],'位于西部校区东南侧，靠近桂林路，综合办公楼以东。','culture',true);
  name('west-conference','waibin-north','外宾楼北楼','Guest House North',['外宾楼北楼'],'位于外宾楼北侧，靠近西部大操场。','life');
  name('waibinlou','guest-annex','外宾楼西侧附楼','Guest House Annex',['外宾楼附楼'],'位于外宾楼建筑群西侧。','life');
  name('osm-863132712','waibinlou','外宾楼','University Guest House',['外宾楼','宾馆'],'位于西部南环路北侧，外宾楼北楼以南。','life');
  name('ball-gym','ball-gym','球类馆','Ball Games Hall',['球类馆','体育馆'],'位于西部校区东侧，综合办公楼以北。','culture');
  name('osm-863132692','foreign-south','外语南大楼','Foreign Languages South',['外语南楼','外国语学院'],'位于文苑大道南侧，学思湖北侧。');
  name('osm-863132700','humanities-lab','人文学院综合实验室','Humanities Laboratory',['人文实验室'],'位于文苑楼西北侧。');
  const dorms: [number, string, number][] = [[641,'二',2],[651,'三',3],[649,'五',5],[691,'六',6],[643,'七',7],[642,'八',8],[648,'九',9]];
  for (const [suffix, cn, num] of dorms) {
    const dorm = name('osm-863132'+suffix, 'east-dorm-'+num, '东'+cn+'学生宿舍', 'East Dormitory '+num,
      ['东'+cn, '东'+cn+'宿舍', '东'+num+'宿舍'], num === 6 ? '位于东部校区北端，外语楼以北。' : '东部学生生活区宿舍，可从东部校区前往。', 'life');
    dorm.style = 'dorm';
  }
  // 东二南侧与跑道北弯道有小块重叠，按校图缩进南墙。
  const east2 = original.get('osm-863132641')!;
  footprint(east2, east2.polygon.map(([x,z]) => [x, Math.min(z, 38)]));
  for (const [suffix, cn] of [[761,'七'],[763,'八'],[764,'九']] as const) {
    name('osm-863132'+suffix, 'osm-863132'+suffix, '西'+cn+'学生宿舍','West Campus Dormitory',
      ['西'+cn, '西'+cn+'宿舍'],'西部校区学生生活区，位于香樟苑以北。','life').style = 'dorm';
  }
  const piano = name('qinfang','qinfang','音乐学院第一琴房','Conservatory Practice Rooms',
    ['琴房','第一琴房','音乐学院琴房'],'位于学思湖南岸、美术楼北侧，沿湖滨步道可达。','culture');
  footprint(piano, [[278,50.5],[323,50.5],[323,61.5],[278,61.5]]);
  footprint(original.get('east-guard')!, [[133,-59],[139,-59],[139,-56],[133,-56]]);
  footprint(original.get('post-office')!, [[54,-25],[70,-25],[72,-5],[54,-5]]);
  extra('admin','综合办公楼','Administration Building',['行政楼','校办','综合办公楼'],'位于球类馆以南、会议中心以西，靠近西部东侧纵路。','west',6,'modern-academic',
    [[1,83],[6,81],[6,89],[29,85],[44,100],[45,114],[6,120],[6,107],[3,108]]);
  extra('international-center','留学生中心','International Student Center',['国际学生','留学生中心'],'位于西部校门内，球类馆以北。','west',4,'modern-academic',[[11,11],[35,8],[38,22],[13,26]]);
  extra('graduate-school','研究生院 · 研工部','Graduate School',['研究生院','研工部'],'从三教北侧向东，沿紫薇苑西侧通道可达。','east',4,'modern-academic',[[389,-51],[419,-51],[420,-38],[389,-38]]);
  extra('west-dorm-15','西十五学生宿舍','West Dormitory 15',['西十五','西十五宿舍'],'西部校区西南生活区，与西十一宿舍相邻。','west',6,'dorm',[[-409,219],[-391,216],[-387,237],[-405,240]],'life');
  // 西十六所在的宿舍地块在原关系边界外，沿实际楼位补足围墙和绿地，保留学人路出口。
  const west = raw.campusPolygons.west.map<Pt>((pt) => pt[0] === -436.86 ? [-491,146] : pt[0] === -429.23 ? [-493,192] : pt);
  applySurvey(buildings,footprint);
  // 校方生活服务目录另标有两处篮球场（西部操场西侧、丹桂苑南面）。
  const pitches: OsmCampusData['pitches'] = [...raw.pitches,
    {id:'west-track-basketball',name:'西操场西侧篮球场',wayId:null, center:[-201,98],bbox:[28,65],
      polygon:[[-215,69],[-197,66],[-187,127],[-205,130]]},
    {id:'west-court-dorm',name:'丹桂苑南面篮球场',wayId:null,center:[-385,225],bbox:[17,33],
      polygon:[[-394,211],[-380,209],[-376,240],[-390,242]]},
  ];
  return { ...raw, buildings, pitches, campusPolygons: { ...raw.campusPolygons, west }, meta: { ...raw.meta, buildingCount: buildings.length } };
}
