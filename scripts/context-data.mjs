// 徐汇四周的道路、公园和东上澳塘港两岸轮廓。只从随项目提供的 OSM 快照提取。
import { readFile, writeFile } from 'node:fs/promises';

const data = new URL('../src/data/',import.meta.url);
const {elements}=JSON.parse(await readFile(new URL('./shnu_xuhui_osm.json',import.meta.url),'utf8'));
const {meta:{lat0,lon0}}=JSON.parse(await readFile(new URL('osmCampus.json',data),'utf8'));
const round=v=>Math.round(v*100)/100;
const nodes=new Map(elements.filter(e=>e.type==='node').map(e=>[e.id,[
  round((e.lon-lon0)*111320*Math.cos(lat0*Math.PI/180)),round((lat0-e.lat)*111320),
]]));
function geometry(id) {
  const way=elements.find(e=>e.id===id && e.type==='way');
  if(!way || way.nodes.some(n=>!nodes.has(n)))throw Error('本地快照缺少完整 way '+id);
  const pts=way.nodes.map(n=>nodes.get(n));
  if(pts[0]===pts.at(-1))pts.pop();
  return pts;
}

// 652412723 还含校外下游长距离河段，按局部窗口取从北到南的两岸。
const water=geometry(652412723).filter(([x,z])=>x>55 && x<225 && z<435);
const north=water.findIndex(([,z])=>z===Math.min(...water.map(p=>p[1])));
const east=water.slice(0,north+1).reverse(),west=water.slice(north+1);
for (const bank of [east,west]) {
  if (bank.length<15 || bank.some((p,i)=>i>0&&p[1]<=bank[i-1][1]))throw Error('岸线顺序变化，请复核');
}
function xAt(line,z) {
  const j=line.findIndex(p=>p[1]>=z);
  const i=j<0?line.length-1:Math.max(1,j);
  const [x,a]=line[i-1],[u,b]=line[i];
  return round(x+(u-x)*(z-a)/(b-a));
}
// 桥下和各折点精确保留原岸线。北端接入漕河泾港附近的汇流口。
const zs=[...new Set([...east,...west].map(p=>p[1]).filter(z=>z>=west[0][1]&&z<400).concat([400]))].sort((a,b)=>a-b);
const banks=zs.map(z=>[xAt(west,z),z,xAt(east,z)]);
// 河口为斜边，北侧剩余东岸折点单独保留，避免外推河岸。
const mouth=east.filter(p=>p[1]<west[0][1]);
if(banks.some(([a,,b])=>b-a<10||b-a>26))throw Error('岸线宽度异常');

const ways = Object.fromEntries([
  135626762,230568343,230568344,1219916609,1219916612,1219916615,
  256182986,202758815,407109913,407109910,407109911,407109912,
  1237136555,492979888,1234889343,834095914,230239448,1225879535,
].map(id=>[id,geometry(id)]));
await writeFile(new URL('contextMap.json',data),JSON.stringify({ways,banks,mouth})+'\n');
console.log('已提取路网与公园',Object.keys(ways).length,'组，东上澳塘港',banks.length,'个双岸断面。');
