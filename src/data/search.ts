import type { BuildingData } from '../types/campus';
import directory from './campusServices.json';

type Service=(typeof directory)[number];
const byPlace = new Map<string, Service[]>();
for(const entry of directory) {
  const items = byPlace.get(entry.sceneId) ?? [];
  items.push(entry);
  byPlace.set(entry.sceneId,items);
}
export function servicesAt(id: string):Service[] {return byPlace.get(id) ?? []}

const numerals=['','一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五','十六'];
function normalize(text:string):string {
  return text.normalize('NFKC').toLowerCase().replace(/西区|东区/g,s=>s[0])
    .replace(/([东西])部?第?(1[0-6]|[1-9])(?!\d)/g,(_,zone,n)=>zone+numerals[Number(n)])
    .replace(/学生宿舍|宿舍楼/g,'宿舍').replace(/[\s·()号\-]/g,'');
}

export interface SearchResult { place:BuildingData; score:number; service?:Service }
/** 同一栋楼只出现一次，保留匹配到的具体楼层或角落，入口按校方名称关联。 */
export function findPlaces(places:BuildingData[],text:string):SearchResult[] {
  const terms=text.trim().split(/\s+/).map(normalize).filter(Boolean);
  const found:SearchResult[]=[];
  for(const place of places) {
    const keys=[place.name,place.shortName,...place.aliases,place.englishName,place.id].map(normalize);
    const general=keys.join(' ');
    const items=servicesAt(place.id);
    const matches=(s:string)=>terms.every(t=>s.includes(t));
    if(!terms.length) {
      found.push({place,score:place.isPrimaryLabel?2:items.length?1:0});
      continue;
    }
    const exact=terms.length===1 && keys.includes(terms[0]);
    const contained=matches(general);
    // 单独查楼名时不能把楼内第一条服务误当成匹配项。
    const service = contained ? items.find(item=>normalize(item.name)===terms.join('')) : (
      items.find(item=>matches(normalize(item.name+item.detail))) ??
      items.find(item=>matches(general+' '+normalize(item.group+item.name+item.detail)
        +(item.group==='餐饮'?' 食堂 餐厅':'')))
    );
    if (!contained && !service)continue;
    const score=exact?10:terms.length===1 && service && normalize(service.name)===terms[0]?9:
      contained && keys[0].startsWith(terms[0])?8:contained?6:4;
    found.push({place,score,service});
  }
  return found.sort((a,b)=>b.score-a.score);
}
