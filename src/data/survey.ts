import { FLOOR_HEIGHT } from './floorHeights';
import type { BuildingStyle, CategoryId, OsmBuildingRaw } from '../types/campus';
import type { Pt } from '../utils/geo';

/**
 * 徐汇楼群的第二轮校准。位置以米为单位，参照项目内校方平面、楼宇目录与全景点。
 * 学校的部分轮廓含立面投影，不能将其直接挤出。这里优先保留 OSM 地面占地，
 * 合并/拆分只改渲染副本。新增体量、外观、楼层均为导览近似，不作测绘数据。
 */
export function applySurvey(buildings: OsmBuildingRaw[], footprint: (b: OsmBuildingRaw, points: Pt[]) => void): void {
  const byId = new Map(buildings.map(b => [b.id,b]));
  function set(id: string, props: Partial<OsmBuildingRaw>, poly?: Pt[]): OsmBuildingRaw {
    const b = byId.get(id);
    if (!b) throw new Error('缺少校准楼体 ' + id);
    Object.assign(b,props);
    if (poly) footprint(b,poly);
    return b;
  }
  function title(id: string, name: string, englishName: string, category: CategoryId,
      aliases: string[], description: string, levels: number, style: BuildingStyle, poly?: Pt[]): OsmBuildingRaw {
    if (!byId.has(id)) {
      if (!poly) throw new Error('缺少补绘轮廓 ' + id);
      const b: OsmBuildingRaw = { id, name, shortName:name, aliases, category, englishName, description, levels, style,
        named:true, zone:poly[0][0] > 100 ? 'east' : 'west', center:[0,0], polygon:[], height:levels*3.5,
        wayId:null, bbox:[0,0], highlights:[], isPrimaryLabel:false };
      byId.set(id,b);
      buildings.push(b);
    }
    return set(id, {named:true,name,shortName:name,englishName,category,aliases,description,
      highlights:aliases.slice(0,2),levels,style},poly);
  }
  function part(id: string, partOf: string, levels: number, style: BuildingStyle): void {
    const parent=byId.get(partOf)!;
    set(id,{partOf,named:false,levels,style,isPrimaryLabel:false,name:parent.name+'附属楼',
      shortName:parent.shortName+'附楼',highlights:[],category:parent.category});
  }
  const osm = (suffix:number) => 'osm-863132' + suffix;
  const cn = ['','一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五','十六'];
  const westDorms: [number,string,number,BuildingStyle][] = [
    [1,osm(788),6,'dorm'], [4,osm(794),12,'tower-ivory'], [5,osm(795),12,'tower-ivory'],
    [6,osm(793),12,'tower-ivory'], [7,osm(761),13,'tower-brick'], [8,osm(763),13,'tower-brick'],
    [9,osm(764),13,'tower-brick'], [10,'west-dorm-10',5,'dorm'],
    [11,osm(789),6,'dorm'], [12,osm(790),6,'dorm'], [13,osm(791),6,'dorm'],
    [14,osm(792),6,'dorm'], [15,'west-dorm-15',6,'dorm'], [16,'west-dorm-16',6,'dorm'],
  ];
  for (const [n,id,levels,style] of westDorms) {
    const place = n===1 ? '校医院西侧' : n<=6 ? '篮球场西侧的生活区' : n===7 ? '学府路与学思园之间' :
      n<=10 ? '羽毛球馆东侧、桃李居以北' : n===16 ? '学人路北侧、西门附近' : '学人路南侧的宿舍区';
    const key = '西' + cn[n];
    const b = title(id, key+'学生宿舍', 'West Residence Hall '+n,'life',
      [key+'宿舍', '西'+n+'宿舍',key,'西部第'+cn[n]+'学生宿舍', ...(n===7?['博文楼','信息办','西七宿舍楼']:[])],
      '位于西部校区'+place+'。'+(n===7?'博文楼与校园服务终端可在此查找。':''), levels,style);
    b.shortName=key+'宿舍';
  }
  // 西二由南北两翼与中部连廊组成。保留外墙控制点，入口各自面向通道。
  const w2 = byId.get('west-dorm-2s')!;
  const p=w2.polygon;
  title('west-dorm-2n','西二北学生宿舍','West Residence Hall 2 North','life',
    ['西二北','西二北宿舍','西2北','西二宿舍'],'位于香樟苑南侧篮球场东北角，靠近香樟苑路。',3,'garden',
    [p[14],p[15],p[0],p[1],p[2],p[3],p[12],p[13]]);
  title('west-dorm-2s','西二南学生宿舍','West Residence Hall 2 South','life',
    ['西二南','西二南宿舍','西2南','西二宿舍'],'位于西二北宿舍南侧，南面为宿舍大道和校医院。',3,'garden',
    [p[10],p[11],p[4],p[5],p[6],p[7],p[8],p[9]]);
  // 北翼南墙的内角与南翼之间保留低层连廊。
  title('west-2-link','西二连廊','West Hall 2 Link','life',[],'连接西二南、北两翼。',1,'garden',
    [[-264.8,155.4],[-253.7,153.4],[-251.2,169],[-261.8,171]]);
  part('west-2-link','west-dorm-2s',1,'garden');
  set('west-dorm-16',{},[[-481,163],[-440,156],[-437,166],[-430,165],[-427,182],[-477,191]]);
  set('west-dorm-15',{},[[-416,219],[-397,216],[-393,237],[-412,240]]);
  // 丹桂苑旧地名仍可检索。校方餐饮目录没有对应餐厅，不把整片宿舍区标成一座食堂。
  set('danguiyuan',{name:'丹桂苑片区',shortName:'丹桂苑',aliases:['丹桂苑','丹桂苑生活区'],highlights:['学人路北侧','西四宿舍西侧'],
    description:'西部生活区的传统地名，位于学人路北侧、西四学生宿舍以西。',levels:2,style:'modern-academic'},
    [[-420,155],[-393,151],[-388,189],[-414,193]]);
  title('west-bath','西部浴室','West Campus Bathhouse','life',['西浴室','西部浴室'],'桃李居南侧，邻近学人路公寓和西四宿舍。',1,'utility',
    [[-387,132],[-364,132],[-363,140],[-386,144]]);
  title(osm(768),'后勤车队楼','Campus Fleet Office','life',['后勤车队','校车队'],'西部羽毛球馆南侧，后勤实业中心以西。',2,'modern-academic');
  title('west-podium','西部宿舍裙房','West Residence Annex','life',['裙房','西区裙房'],'沿西十一至西十三宿舍西侧布置的附属用房。',2,'modern-academic',
    [[-489,219],[-481,218],[-466,306],[-474,307]]);
  title('west-refuse','西部垃圾房','West Waste Station','life',['垃圾房','西区垃圾分类'],'西十四学生宿舍东侧。',1,'utility',
    [[-372.5,272],[-366.5,271],[-365.5,280],[-371.5,281]]);
  title('life-gate','生活区门卫','Residence Gatehouse','gate',['门卫','西部生活区门卫'],'西四宿舍北侧，篮球场西边的门卫室。',1,'utility',
    [[-340,154],[-335,153],[-334,159],[-339,160]]);
  title('west-power','变电所（西）','West Substation','life',['西变电所'],'西十六宿舍北侧配套设施。',1,'utility',
    [[-456,150],[-447,149],[-446,155],[-455,156]]);
  // 学思园与学术交流中心原先共用一个名字，手绘图把前者标为留学生公寓。
  title('no9','学思园 · 留学生公寓','Xuesi Garden Residence','life',['学思园','学思园餐厅','留学生公寓','国际学生公寓'],
    '位于香樟苑以北、学勤路西侧。校方住宿与餐饮目录均在此标注学思园。',5,'dorm');
  title(osm(759),'学术交流中心','Academic Exchange Center','academic',['学术交流中心','交流中心'],
    '位于学思园西侧、西八宿舍以东，由数栋浅色坡屋顶建筑围合。',3,'garden');
  for (const i of [758,760]) part(osm(i),osm(759),3,'garden');
  set('xueren-apartment',{aliases:['学人路公寓','教育超市','学人路公寓、教育超市'],levels:3});
  set('taoliju',{levels:2,aliases:['桃李居','桃李居餐厅','生乐餐厅']});
  set('xiangzhang',{levels:3,aliases:['香樟苑','香樟苑餐厅','清真食堂','西部食堂']});
  set('badminton-hall',{levels:2,style:'ball-gym'});
  set('houqin-center',{levels:1,style:'utility'});
  set('hospital',{levels:4,style:'modern-academic'});
  // 旧版把实验中心、六教 C 座分别挂在了同一楼群的西侧附楼上。
  const lab = byId.get(osm(741))!, labWest = byId.get('exp-center')!;
  labWest.id='exp-west'; lab.id='exp-center';
  byId.set('exp-west',labWest); byId.set('exp-center',lab);
  byId.delete(osm(741));
  title('exp-center','实验中心楼','Experimental Center','academic',['实验中心','测试中心','实验楼'],
    '位于计算中心西南侧，南接二教北侧通道。',8,'modern-academic');
  part('exp-west','exp-center',3,'modern-academic');
  set('av-center',{levels:3,style:'modern-academic'});
  set('tihua-hall',{levels:3,style:'classic-brick'});
  set('zhihui-hall',{levels:2,style:'xiafei'});
  set('wujiao',{levels:6,style:'modern-academic'});
  set('erjiao',{levels:5,style:'classic-brick'});
  set('north-academic',{name:'上海市教师教育学院片区', shortName:'教师教育学院片区',
    aliases:['上海市教师教育学院','北部教学区'],highlights:['西部北侧','五教以东'],
    description:'位于五教以东。校方手绘图标注为上海市教师教育学院片区，楼栋边界取自 OSM。'});
  title('innovation-lab','科创实验楼','Innovation Laboratories','academic',
    ['科创楼','科创实验楼（在建）'],'位于新图书馆北侧。校方索引标注为在建，当前开放情况请以现场为准。',5,'modern-academic',
    [[-365,-197],[-329,-203],[-332,-218],[-300,-223],[-295,-192],[-321,-188],[-320,-183],[-363,-176]]);
  title('power-north','变电所（北）','North Substation','life',['北变电所'],'计算中心楼西北侧配套设施。',1,'utility',
    [[-249,-255],[-236,-257],[-234,-246],[-247,-244]]);
  title('pump-house','修建科水泵房','Pump House','life',['水泵房'],'位于计算中心楼北侧。',1,'utility',
    [[-224.9,-259.6],[-217.7,-261.4],[-217.8,-258.3],[-223.6,-257.5]]);
  title(osm(736),'变电所（中）','Central Substation','life',['中变电所'],'体化楼北侧的配套设施。',1,'utility');
  title('power-lab','北区变电站','North Power Station','life',['变电站（在建）'],'图书馆路东侧，官方地图标注为在建，位置仅供定位。',1,'utility',
    [[-276,-161],[-265,-162],[-264,-153],[-274,-151]]);
  title('stem-lab','干细胞实验室','Stem Cell Laboratory','academic',['上海师范大学干细胞实验室','干细胞实验室'],
    '位于化学实验楼北侧。',2,'classic-brick',[[-80,-146],[-53,-149],[-52,-143],[-79,-140]]);
  // 两个同名资产经营公司条目分别对应办公用房与东侧附房。
  title('asset-office','资产经营有限责任公司','Asset Management Office','academic',['资产经营公司','资产公司'],
    '位于老图书馆西北侧。',2,'modern-academic',[[-374,-100],[-348,-104],[-347,-94],[-373,-90]]);
  title('asset-annex','资产公司附房','Asset Management Annex','academic',['资产经营有限责任公司附楼'],
    '位于老图书馆西侧，以方位区分同名条目。',1,'utility',[[-365,-86],[-359,-87],[-358,-78],[-364,-77]]);
  title('west-computing','高创电脑公司','Gaochuang Computer Services','life',['高创电脑'],'新图书馆西侧的服务用房。',2,'modern-academic',
    [[-385,-157],[-380,-158],[-379,-138],[-384,-137]]);
  set('yijiao',{description:'西部校区第一教学大楼，南向入口面向广场和大操场。红砖墙、浅色窗框与深色坡屋顶是辨认一教的主要特征。',
    highlights:['红砖坡屋顶','学思西路','西部大操场北侧']});
  for(const i of [723,724]) part(osm(i),'yijiao',2,'yijiao');
  set('liujiao',{style:'classic-brick',levels:4});
  const wing=byId.get('liujiao-c')!;
  wing.id='liujiao-wing';byId.delete('liujiao-c');byId.set(wing.id,wing);
  part('liujiao-wing','liujiao',3,'classic-brick');
  title('liujiao-c','六教C座','Teaching Building 6, Block C','academic',['第六教学大楼C座','商学院C座'],
    '位于六教北侧、数学楼以南。',3,'classic-brick',[[22,-87],[44,-91],[46,-80],[24,-77]]);
  title('security','保卫处','Campus Security Office','life',['保卫处','保卫部'],'桂林路100号正门内北侧。',2,'classic-brick',
    [[50,-48],[58,-49],[59,-43],[51,-42]]);
  set('ball-gym',{levels:2,style:'ball-gym'});
  set('admin',{levels:11,style:'jiaoyuan'});
  part(osm(711),'admin',3,'jiaoyuan');
  set('waibinlou',{style:'music-hall',levels:2});
  set('waibin-north',{style:'garden',levels:4});
  // 锅炉房与南环路之间留净距。
  title('boiler-house','外宾楼锅炉房','Guest House Boiler Room','life',['锅炉房'],'位于外宾楼南侧的配套用房。',1,'utility',
    [[-40,150.7],[-27,149.2],[-26.5,153],[-39.5,154]]);
  set('stadium-stand-w',{name:'西部体育场司令台',shortName:'体育场司令台',description:'位于西部大操场东侧、南北两段看台之间。',levels:2,style:'modern-academic'},
    [[-98,73],[-87,71],[-83,96],[-94,98]]);
  set('west-conference',{style:'xiafei',levels:3});
  set('international-center',{levels:3,style:'garden'});

  // 东部：拆开音乐厅与音乐学院，分别提供西、北入口，保留原转折轮廓。
  const hall=byId.get('concert-hall')!;
  const h=hall.polygon;
  title('concert-hall','音乐厅','Concert Hall','culture',['音乐厅','东部礼堂','小音乐厅'],
    '位于东门过桥后沿河路东侧。西入口面向沿河路，音乐学院楼在其东侧。',2,'garden',[h[3],h[4],h[5],h[6]]);
  title('music-school','音乐学院楼','College of Music','culture',['音乐学院','音乐学院楼'],
    '与东部音乐厅相邻，入口朝向音乐厅北侧通道。',3,'music-hall',
    [h[0],h[1],[204,-28.81],[203.7,-37.72],...h.slice(8)]);
  set('liberal-arts-lab',{levels:8,style:'xiafei'},[[121,-138],[145,-138],[145,-112],[123,-112]]);
  set('foreign-lang-north',{levels:3,style:'classic-brick',description:'位于文苑楼东侧、外语新大楼西侧。沿文苑大道向北可前往。'});
  set('foreign-lang',{levels:5,style:'wenyuan'});
  set('foreign-south',{levels:3,style:'classic-brick'});
  part(osm(694),'foreign-lang',3,'wenyuan');
  title(osm(696),'变电站（东）','East Substation','life',['东部变电站','变电站'],'外语北大楼西北侧的配套设施。',2,'utility');
  title(osm(695),'外语楼北侧门卫室','North Guardhouse','gate',['门卫室','北侧门卫室'],'外语北大楼北侧，靠近校界。',1,'utility');
  title('motor-house','电机房','Machine Room','life',['电机房'],'外语新大楼东北侧的设备用房。',1,'utility',
    [[383,-154],[391,-155],[391,-137],[384,-137]]);
  title('foreign-office','外语学院办公楼','School of Foreign Languages Office','academic',['外语学院办公室'],
    '校方楼宇目录标在外语北大楼北侧。位置按楼宇点位估算。',2,'classic-brick',[[316,-171],[336,-173],[337,-162],[317,-160]]);
  title('sculpture-studio','雕塑棚','Sculpture Studio','culture',['雕塑大棚','雕塑教室'],
    '外语南大楼南侧、三教北侧，位置按校方点位估算。',1,'utility',
    [[357,-85],[375,-85],[375,-76],[357,-76]]);
  set('qinfang',{levels:2,style:'music-hall'});
  part(osm(645),'jiaoyuan',4,'jiaoyuan');
  part(osm(647),'jiaoyuan',5,'jiaoyuan');
  set('sijiao',{levels:5,style:'classic-brick'});
  part(osm(654),'sijiao',3,'modern-academic');
  for (const i of [657,658,659]) part(osm(i),'intl-teacher-edu',i===659?4:3,'modern-academic');
  set('east-art',{name:'美术楼',shortName:'美术楼',aliases:['美术楼','美术学院','美院','东部美院'],levels:4});
  set('east-guard',{levels:2,style:'modern-academic'});
  set('ziweiyuan',{levels:2,style:'xiafei',aliases:['紫薇苑','紫薇苑餐厅','东部食堂','紫薇苑食堂','紫薇苑超市']});
  // 校方生活设施 65031 在紫薇苑北侧，有点位和两层楼照片，没有建筑轮廓。
  title('east-bath','东部浴室','East Bathhouse','life',['东浴室','东校区浴室','东部浴室'],
    '紫薇苑北侧。依据校方设施点和照片估绘，两层轮廓仅作导览参考。',2,'utility',
    [[448,-68],[468,-68],[468,-57.4],[448,-57.4]]);
  set('graduate-school',{levels:3,style:'classic-brick'});
  // 湖滨步道宽约三米，三教西南角与东二宿舍西墙按驳岸留出净空。
  for (const [id, x0] of [['sanjiao',327.6],['east-dorm-2',380]] as const) {
    set(id,{},byId.get(id)!.polygon.map(([x,z]) => [Math.max(x0,x),z]));
  }
  set('sanjiao',{levels:5,style:'modern-academic'});
  set('xiafei-theater',{levels:5,aliases:['霞棐剧院','艺苑楼','文科实训楼','艺术教育中心','霞斐剧院']});
  title('east-gym','东部体操房','East Gymnastics Room','culture',['东部体操房','体操房'],
    '东二宿舍南侧，东部操场西北角。',1,'ball-gym',[[382,40.5],[395,40.5],[395,47],[382,47]]);
  title('east-waste','东部垃圾分类点','East Waste Station','life',['垃圾箱','东区垃圾分类'],'东七宿舍与东九宿舍之间的配套设施。',1,'utility',
    [[335,173],[337.3,173],[337.3,178],[335,178]]);
  for (let i=2;i<=9;i++) {
    const key='东'+cn[i];
    const where=i===6?'外语新大楼北侧':i===2?'三教南侧、东操场北面':i===7||i===8?'美术楼以南、四教以东':'东操场西侧';
    const b=title('east-dorm-'+i,key+'学生宿舍','East Residence Hall '+i,'life',
      [key+'宿舍','东'+i+'宿舍',key,'东部第'+cn[i]+'学生宿舍'],'位于东部校区'+where+'。',i===7||i===8?5:6,'dorm');
    b.shortName=key+'宿舍';
  }
  for (const b of buildings) {
    // 尺寸供相机与地标使用。实际层数按照片外观近似，非建筑档案。
    b.height = Math.max(1, b.levels) * FLOOR_HEIGHT[b.style];
  }
}
