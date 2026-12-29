// 仅从本地原始快照和运行时场景数据生成报告。不会访问学校服务器。
import {readFile, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {build} from 'esbuild';
import {buildingLinks,serviceLinks,caveats} from './scene-links.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const dir=path.join(root,'official-data');
const json=async file=>JSON.parse(await readFile(path.join(dir,file),'utf8'));
const write=async(file,data)=>writeFile(path.join(dir,file),typeof data==='string'?data:JSON.stringify(data,null,2)+'\n','utf8');
const {outputFiles}=await build({
  stdin:{resolveDir:root,loader:'ts',contents:`
    export {OSM_CAMPUS as campus,CAMPUS_BUILDINGS as destinations} from './src/data/campusData';
    export {getRoadNetwork} from './src/data/roadNetwork';
    export {pointInPolygon,polygonCentroid,signedArea,bboxOf,polylineNearest} from './src/utils/geo';
  `},bundle:true,platform:'node',format:'esm',write:false,
});
const {campus,destinations,getRoadNetwork,pointInPolygon,polygonCentroid,signedArea,bboxOf,polylineNearest}
  =await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const official=(await json('xuhui-buildings.json')).buildings;
const pois=await json('xuhui-pois.json');
const photos = p=>p && !/\/default\.[a-z]+$/i.test(p) && existsSync(path.join(dir,p)) ? p : null;
const one=n=>Math.round(n*10)/10;
const places=new Map(destinations.map(p=>[p.id,p]));
const models=new Map(campus.buildings.map(b=>[b.id,b]));
const lon0=121.414, lat0=31.1631;
const project=([lon,lat])=>[(lon-lon0)*111320*Math.cos(lat0*Math.PI/180),(lat0-lat)*111320];
function checkCoordinates(wgs,local,id) {
  if (!wgs || !local || Math.hypot(project(wgs)[0]-local[0],project(wgs)[1]-local[1])>.015) {
    throw Error('坐标文件不一致 '+id);
  }
}
function destination(id,map){
  if(!Object.hasOwn(map,id))throw Error('目录新增记录，需核对 '+id);
  const sceneId=map[id];
  if(sceneId!==null && !places.has(sceneId))throw Error('无对应目的地 '+id+' → '+sceneId);
  return sceneId;
}
// 将每个主体及附楼按并集比较。0.25 m 方格中心采样，同一位置只计一次，可处理带重叠的校方投影。
function compare(poly,members){
  if (!poly || !members.length) return null;
  const polys=members.map(m=>m.polygon);
  const [minX,minZ,maxX,maxZ]=bboxOf([...poly,...polys.flat()]);
  let a=0,b=0,common=0,sx=0,sz=0;
  const step=.25;
  for(let z=minZ+step/2;z<maxZ;z+=step){
    for(let x=minX+step/2;x<maxX;x+=step){
      const inA=pointInPolygon(x,z,poly);
      if(inA)a++;
      if(polys.some(p=>pointInPolygon(x,z,p))){
        b++;sx+=x;sz+=z;
        if(inA)common++;
      }
    }
  }
  if(!b || !a)throw Error('空轮廓，检查 '+members[0].id);
  const [x,z]=polygonCentroid(poly);
  return {
    officialAreaM2:one(Math.abs(signedArea(poly))),sceneAreaM2:one(b*step*step),
    intersectionM2:one(common*step*step),iouPercent:one(100*common/(a+b-common)),
    modelCoveredPercent:one(100*common/b),centroidOffsetM:one(Math.hypot(sx/b-x,sz/b-z)),
  };
}
const records=official.map(b=>{
  const id=b.id;
  const sceneId=destination(id,buildingLinks);
  const scene=places.get(sceneId);
  const parts=sceneId?campus.buildings.filter(m=>m.id===sceneId||m.partOf===sceneId):[];
  const kind=[63575,63579,63581].includes(id)?'范围外':!scene?'待核'
    :[64201,64202].includes(id)?'看台':id===64080?'共址'
    :!models.has(sceneId)?'出入口':!b.footprintLocal?'点位估绘':'楼体';
  if(b.local) checkCoordinates(b.wgs84,b.local,id);
  b.footprintLocal?.forEach((p,i)=>checkCoordinates(b.footprintWgs84[i],p,id));
  const geometry=compare(b.footprintLocal,parts);
  const note=caveats[id] || (kind==='点位估绘'?'无轮廓，按目录位置和周边留空估绘。':'');
  return {id,name:b.name,code:b.code,local:b.local,wgs84:b.wgs84,footprintLocal:b.footprintLocal,
    photo:photos(b.localPhoto),kind,sceneId,sceneName:scene?.name??null,sceneCenter:scene?.position??null,
    parts:parts.map(m=>m.id),geometry,note,
    review: !geometry || geometry.iouPercent<25 || geometry.centroidOffsetM>15 || !!note};
});
const serviceNames = {
  aedmachine:'AED 急救',restaurant:'餐饮',amusement:'文化休闲',medical:'医疗',traffic:'交通',
  bank:'银行',communication:'通信',accommodation:'住宿',shop:'购物',logistics:'快递邮政',
  sports:'运动场馆',bathroom:'浴室',itService:'校园卡与网络',other:'其他服务',
};
const services=Object.entries(pois).flatMap(([type,list])=>list.map(p=>{
  const sceneId=destination(p.id,serviceLinks);
  const spot=places.get(sceneId);
  return {id:p.id,type,group:serviceNames[type],name:p.name,detail:p.description||'',
    sceneId,local:p.local,photo:photos(p.localPhoto),offsetToCenterM:one(Math.hypot(p.local[0]-spot.position[0],p.local[1]-spot.position[1]))};
}));
if(new Set(records.map(r=>r.id)).size!==Object.keys(buildingLinks).length ||
   new Set(services.map(r=>r.id)).size!==Object.keys(serviceLinks).length)throw Error('存在重复或缺失的目录记录');
const net=getRoadNetwork();
const surroundings = await json('../src/data/cityFootprints.json');
const raw = await json('../src/data/osmCampus.json');
const correspondence={
  100323282:['east-avenue-w'],100323293:['xuesi-west','gate-avenue'],
  100323298:['xueqin'],100323311:['xuefu'],1071346826:['xueren'],
  1337294815:['gate-avenue'],1337294816:['gate-avenue'],
};
// 在 OSM 线段内均匀取不超过一米的子段中点，按子段长度加权，剔除校界外的采样点。
const roadComparison=[];
for(const r of raw.roads.filter(r=>r.kind==='campus')) {
  const sceneIds=correspondence[r.id];
  let samples=0, length=0, weighted=0, max=0;
  for(let i=1;i<r.points.length;i++){
    const [x,z]=r.points[i-1],dx=r.points[i][0]-x,dz=r.points[i][1]-z;
    const len=Math.hypot(dx,dz), n=Math.ceil(len);
    for(let j=0;j<n;j++){
      const a=x+dx*(j+.5)/n, b=z+dz*(j+.5)/n;
      if(!Object.values(campus.campusPolygons).some(poly=>pointInPolygon(a,b,poly))) continue;
      if(!sceneIds)throw Error('待匹配校内 OSM 道路 '+r.id);
      const d=Math.min(...sceneIds.map(id=>polylineNearest(net.byId.get(id).center,a,b).d));
      samples++;
      length+=len/n;
      weighted+=d*len/n;
      max=Math.max(max,d);
    }
  }
  if(samples)roadComparison.push({wayId:r.id,osmName:r.name,sceneIds,samples,lengthM:one(length),
    meanOffsetM:one(weighted/length),maxOffsetM:one(max)});
}
const roadSources=new Map(net.roads.map(r=>[r.def.id,roadComparison
  .filter(row=>row.sceneIds.includes(r.def.id)).map(row=>row.wayId)]));
const counts=Object.fromEntries(['楼体','点位估绘','共址','看台','出入口','范围外','待核'].map(k=>[k,records.filter(r=>r.kind===k).length]));
const bounds=records.filter(r=>r.footprintLocal).length;
const numPhotos=records.filter(r=>r.photo).length;
const withGeometry=records.filter(r=>r.geometry);
const flagged=withGeometry.filter(r=>r.geometry.iouPercent<25||r.geometry.centroidOffsetM>15);
const meta={source:'ditu.shnu.edu.cn / 2026-12-21，© OpenStreetMap contributors ODbL 1.0',
  coordinateSystem:{originWgs84:[lon0,lat0],units:'m',x:'east',z:'south',raw:'GCJ-02',local:'GCJ-02 → WGS84 → local，勿二次逆偏移'},
  scope:'徐汇校区东西部。导航到室外入口，非测绘。楼层、外观及补绘道路为示意。',
  official:records.length,withBounds:bounds,withNonDefaultPhoto:numPhotos,links:counts,
  surroundingVolumes:surroundings.length,serviceCount:services.length,destinations:places.size,sceneVolumes:models.size,roads:net.roads.length,junctions:net.junctions.filter(j=>j.roadIds.length>1).length};
await write('xuhui-scene-index.json',{meta,records,services,roadComparison,surroundings,
  campusPolygons:campus.campusPolygons,
  volumes:campus.buildings.map(({id,wayId,name,partOf,polygon,levels,height,style})=>({id,wayId,name,partOf:partOf??null,polygon,levelsApprox:levels,wallHeightM:one(height),style})),
  roads:net.roads.map(({def,center})=>({id:def.id,zone:def.zone,kind:def.kind,name:def.name,widthM:def.width,referenceWayIds:roadSources.get(def.id),center})),
  places:destinations.map(({id,name,aliases,position,zone,category})=>({id,name,aliases,position,zone,category}))});
// 只向前端提供必要的文字，不打包照片、原始响应、外部链接或整份大索引。
await write('../src/data/campusServices.json',services.map(({id,group,name,detail,sceneId})=>({id,group,name,detail,sceneId})));
const lines=[
  '# 徐汇校区 · 校方目录与当前三维场景对照',
  '',
  '使用离线快照和运行时校准数据生成。执行 `npm run report` 可刷新此报告与相邻的 `xuhui-scene-index.json`。',
  '',
  '## 核对范围',
  '',
  '- 校方徐汇目录 '+records.length+' 条，其中 '+bounds+' 条有轮廓，'+numPhotos+' 条有本地非占位照片。',
  '- 对应关系为 '+Object.entries(counts).map(([k,n])=>k+' '+n).join('、')+'。',
  '- 当前场景 '+models.size+' 个楼体（含附楼），'+places.size+' 个可搜索目的地，'+services.length+' 条生活设施记录。设施导航止于建筑入口或邻近通道。',
  '- 路网含 '+net.roads.length+' 条中心线（校内与连接道路 '+net.roads.filter(r=>r.def.zone!=='city').length+' 条），路口 '+meta.junctions+' 处。九曲桥另用独立木桥中心线。',
  '- 另有 '+surroundings.length+' 个校外围景轮廓，来自本地 OSM 快照。缺少层数时估绘，不计入校园楼栋或目的地。',
  '- 楼名和对应关系由目录号、照片、校图及楼群位置综合核对。同一地标可含附楼，校方同址条目可共享入口。',
  '- 学校原始坐标按 GCJ-02 逆算为 WGS84，再投影到 x 东、z 南的米制平面，原点为 (121.414, 31.1631)。已检查本地坐标与转换后经纬度的一致性。',
  '',
  '## 如何理解误差',
  '',
  '共 '+withGeometry.length+' 项可比较楼体轮廓。交并比按 0.25 米网格估算，用主体与附楼并集计算。中心偏差是两个轮廓质心的平面距离。无楼体或无轮廓时留空。',
  '其中 '+flagged.length+' 项交并比低于 25% 或中心偏差超过 15 米，标为「复核」。校方轮廓可含整组楼宇、侧立面投影或相邻道路，现场占地无法单凭此指标确认。补绘路段、出入口和楼层均供导览参考。',
  '',
  '## OSM 校内道路与场景中心线',
  '',
  '统计原始快照 kind=campus 且落在东西校界内的中心线。每段等分为不超过 1 米的小段，取中点到对应场景中心线的最近距离，平均值按长度加权。短段的校内长度为采样估计，最大值是样本最大偏移。这里比较两份数据，不代表测绘精度。',
  '',
  '|OSM way|原名|对应场景道路|校内约长|样本数|平均偏移|最大偏移|',
  '|---|---|---|---:|---:|---:|---:|',
  ...roadComparison.map(r=>'|'+[r.wayId,r.osmName||'未命名',r.sceneIds.map(id=>net.byId.get(id).def.name+' ('+id+')').join('、'),r.lengthM+' m',r.samples,r.meanOffsetM+' m',r.maxOffsetM+' m'].join('|')+'|'),
  '',
  '学思西路和学府路的部分折点为避开楼体及台基作过局部校正。其余校内支路、园路、路幅与入口连接按校图和场景净距补绘。校外主路、路口过街线及九曲桥不计入本表。索引中的 referenceWayIds 仅表示这些直接参照关系，不能用作整条线精确复测的证明。',
  '',
  '## 逐条对应',
  '',
  '|校方 ID|官方名称|类型|场景名称 / 标识|交并比|中心偏差|依据与疑点|',
  '|---|---|---|---|---:|---:|---|',
];
for (const r of records) {
  const g=r.geometry, detail=[flagged.includes(r)?'复核':'',r.note].filter(Boolean).join(' · ');
  lines.push('|'+[r.id,r.name,r.kind,r.sceneId?r.sceneName+' · `'+r.sceneId+'`':'—',
    g?g.iouPercent+'%':'—',g?g.centroidOffsetM+' m':'—',detail].join('|')+'|');
}
lines.push('','## 无独立校方楼号映射的场景体量','',
  '下列建筑来自 OSM、设施目录或补绘，未按相近距离强配楼宇编号。','');
for (const b of campus.buildings) {
  if(!b.partOf && !records.some(r=>r.sceneId===b.id)) lines.push('- '+b.name+' `'+b.id+'`');
}
lines.push('','## 生活设施与导航目的地','',
  '设施楼层或相对位置沿用目录文字。位置名称比距离更明确时按名称关联。目录可能过时，尤其是 AED、班车、营业点与在建楼，使用前请核对现场标识。','',
  '|设施 ID|类别|名称|校方位置说明|导航至|','|---|---|---|---|---|');
for(const p of services)lines.push('|'+[p.id,p.group,p.name,p.detail,places.get(p.sceneId).name].join('|')+'|');
lines.push('','数据来源为学校校园地图本地快照及 [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，OSM 数据按 ODbL 1.0 使用。','');
await write('xuhui-vs-scene-report.md',lines.join('\n'));
console.log(JSON.stringify({...meta,compare:withGeometry.length,review:flagged.length},null,2));
