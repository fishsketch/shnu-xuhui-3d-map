// 只保留本地 OSM 快照中位于校外、与校道和水系无冲突的轮廓。
// 输入为 OpenStreetMap contributors 的 ODbL 1.0 数据。无网络请求。
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import path from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const {outputFiles}=await build({
  stdin:{resolveDir:root,loader:'ts',contents:`
    export {OSM_CAMPUS as campus} from './src/data/campusModel';
    export {getRoadNetwork} from './src/data/roadNetwork';
    export {signedDistToPolygon as gap, polygonCentroid as center, signedArea} from './src/utils/geo';
    export {getWaterShapes} from './src/scene/waterShapes';
  `},bundle:true,platform:'node',format:'esm',write:false,
});
const {campus,getRoadNetwork,center,signedArea,gap,getWaterShapes}=
  await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const {elements}=JSON.parse(await readFile(path.join(root,'scripts/shnu_xuhui_osm.json'),'utf8'));
const {lat0,lon0}=campus.meta;
const round=x=>Math.round(x*100)/100;
const nodes=new Map(elements.filter(e=>e.type==='node').map(e=>[e.id,
  [round((e.lon-lon0)*111320*Math.cos(lat0*Math.PI/180)),round((lat0-e.lat)*111320)]]));
const roads=getRoadNetwork();
const water=getWaterShapes();
const avoid=[...Object.values(campus.campusPolygons),...water.bodies];
const unsafe=([x,z])=>avoid.some(p=>gap(x,z,p)<.66)||roads.onCorridor(x,z,.85);
const list=[];
for(const e of elements) {
  if(e.type!=='way'||!e.tags?.building||e.tags.building==='roof'||e.nodes[0]!==e.nodes.at(-1))continue;
  const poly=e.nodes.slice(0,-1).map(id=>nodes.get(id));
  if(poly.some(p=>!p)||poly.length<3||Math.abs(signedArea(poly))<20)continue;
  const [x,z]=center(poly);
  if(Math.abs(x)>720||Math.abs(z)>460||unsafe([x,z]))continue;
  if(poly.some(([u,v],i)=>{
    const [a,b]=poly[(i+1)%poly.length];
    const count=Math.ceil(Math.hypot(a-u,b-v));
    for(let k=0;k<count;k++)if(unsafe([u+(a-u)*k/count,v+(b-v)*k/count]))return true;
    return false;
  }))continue;
  list.push({wayId:e.id,poly,type:e.tags.building,levels:Number(e.tags['building:levels'])||null});
}
console.log('校外 OSM 轮廓',list.length);
await writeFile(path.join(root,'src/data/cityFootprints.json'),JSON.stringify(list)+'\n','utf8');
