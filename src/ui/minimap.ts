import { LAKE_BRIDGE } from '../data/lakeBridge';
import { OSM_CAMPUS, CAMPUS_BUILDINGS } from '../data/campusData';
import { getRoadNetwork } from '../data/roadNetwork';
import { getWaterShapes } from '../scene/waterShapes';
import type { NavRoute } from '../types/campus';

export class CampusMinimap {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly offscreen: HTMLCanvasElement;
  private readonly overlay = document.createElement('canvas');
  private visible = true;
  private route: NavRoute | null = null;
  private expanded = false;
  private marker: [number,number,number] = [0,0,0];
  private dirty = true;
  private focused: string | null = null;

  private readonly minX = -560;
  private readonly maxX = 560;
  private readonly minZ = -350;
  private readonly maxZ = 350;
  /** 2 倍分辨率绘制，CSS 缩放显示，保证线条清晰 */
  private readonly width = 1120;
  private readonly height = 700;

  constructor(container: HTMLElement, onNavigate: (worldX: number, worldZ: number) => void) {
    this.root = document.createElement('div');
    this.root.className = 'minimap-box';
    this.root.innerHTML = `
      <div class="minimap-header">
        <span>徐汇校区 · 小地图</span>
        <button class="minimap-expand" type="button" title="放大或还原小地图" aria-pressed="false">放大</button>
        <button type="button" class="minimap-toggle" title="收起/展开 (M)">－</button>
      </div>
      <div class="minimap-north">N</div>
      <div class="minimap-scale"><span class="scale-line"></span><span class="scale-text">100 m</span></div>
    `;

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.canvas.className = 'minimap-canvas';
    this.root.appendChild(this.canvas);
    container.appendChild(this.root);

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持 2D 画布，无法显示小地图');
    this.ctx = ctx;

    this.offscreen = document.createElement('canvas');
    this.offscreen.width = this.width;
    this.offscreen.height = this.height;
    this.overlay.width = this.width;
    this.overlay.height = this.height;
    this.renderStaticBase();
    this.renderRoute();
    const expand=this.root.querySelector<HTMLButtonElement>('.minimap-expand')!;
    expand.addEventListener('click',()=>{
      this.expanded=!this.expanded;
      expand.textContent=this.expanded?'还原':'放大';
      expand.setAttribute('aria-pressed',String(this.expanded));
      this.root.classList.toggle('expanded',this.expanded);
      if(!this.visible)this.toggle();
      this.renderStaticBase();
      this.renderRoute();
    });

    new ResizeObserver(([entry]) => {
      const px = entry.contentRect.width / (this.maxX - this.minX);
      if (!px) return;
      const meters = [50,100,200,400].reduce((a,b) => Math.abs(a*px-40)<Math.abs(b*px-40)?a:b);
      this.root.querySelector('.scale-text')!.textContent = meters + ' m';
      this.root.querySelector<HTMLElement>('.scale-line')!.style.width = meters * px + 'px';
    }).observe(this.canvas);

    (this.root.querySelector('.minimap-toggle') as HTMLButtonElement).addEventListener('click', () => this.toggle());

    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const wx = this.minX + ((e.clientX - rect.left) / rect.width) * (this.maxX - this.minX);
      const wz = this.minZ + ((e.clientY - rect.top) / rect.height) * (this.maxZ - this.minZ);
      onNavigate(wx, wz);
    });

    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if(e.repeat||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||container.querySelector('.searching')) return;
      if(e.code==='KeyM') this.toggle();
      if(e.code==='Escape' && this.expanded && this.visible) expand.click();
    });
  }

  public toggle(): void {
    this.visible = !this.visible;
    this.root.classList.toggle('closed', !this.visible);
    this.canvas.style.display = this.visible ? 'block' : 'none';
    (this.root.querySelector('.minimap-toggle') as HTMLButtonElement).textContent = this.visible ? '－' : '＋';
    if (this.visible) this.renderRoute();
  }

  private toCanvas(x: number, z: number): [number, number] {
    return [((x - this.minX) / (this.maxX - this.minX)) * this.width, ((z - this.minZ) / (this.maxZ - this.minZ)) * this.height];
  }

  private trace(c: CanvasRenderingContext2D, pts: Array<[number, number]>, close: boolean): void {
    c.beginPath();
    pts.forEach(([x, z], idx) => {
      const [px, py] = this.toCanvas(x, z);
      if (idx === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    });
    if (close) c.closePath();
  }

  /** 底图：校园范围、水面、运动场、真实路网、校准建筑，只画一次缓存 */
  private renderStaticBase(): void {
    const c = this.offscreen.getContext('2d');
    if (!c) return;
    c.fillStyle = '#e8e7e1';
    c.fillRect(0, 0, this.width, this.height);

    c.fillStyle = '#c8e1c1';
    for (const poly of [OSM_CAMPUS.campusPolygons.west, OSM_CAMPUS.campusPolygons.east]) {
      this.trace(c, poly, true);
      c.fill();
    }

    const water = getWaterShapes();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.fillStyle = '#b9d9aa';
    for (const park of [water.kangjianPark,water.guilinPark]) {
      this.trace(c,park,true);
      c.fill();
    }
    c.fillStyle = '#7cbbd8';
    for (const body of water.bodies) {
      this.trace(c,body,true);
      c.fill();
    }

    c.fillStyle = '#cb876b';
    for (const p of OSM_CAMPUS.pitches) {
      this.trace(c, p.polygon, true);
      c.fill();
    }

    const net = getRoadNetwork();
    // 先画粗的城市道路，再画校内道路，路口处自然衔接
    const widthOf = (r: (typeof net.roads)[number]): number => {
      return Math.max(r.def.kind==='walk'?2.6:4, r.def.width*(this.expanded?1.25:1.65));
    };
    const ordered = [...net.roads].sort((a, b) => widthOf(b) - widthOf(a));
    for (const r of ordered) {
      if (r.def.kind === 'walk') {
        c.setLineDash([7, 3]);
      } else {
        c.setLineDash([]);
      }
      c.strokeStyle = r.def.zone === 'city' ? '#6a727c' : r.def.kind === 'walk' ? '#a9b4a4' : '#ffffff';
      c.lineWidth = widthOf(r);
      this.trace(c, r.center, false);
      c.stroke();
    }
    c.setLineDash([]);
    c.strokeStyle='#fdf9eb';
    c.lineWidth=3.2;
    this.trace(c,LAKE_BRIDGE,false);
    c.stroke();
    c.fillStyle='#89bb8c';
    c.beginPath();
    c.arc(...this.toCanvas(299,-12),10.5,0,Math.PI*2);
    c.fill();

    for (const b of OSM_CAMPUS.buildings) {
      c.fillStyle = b.isPrimaryLabel ? '#995948' : b.named||b.partOf ? '#bc9582' : '#b5afa5';
      this.trace(c, b.polygon, true);
      c.fill();
    }
  }

  public focus(id: string | null): void {
    this.focused = id;
    this.renderRoute();
  }

  private labels(c:CanvasRenderingContext2D):void {
    const target = this.route?.targetId ?? this.focused;
    if (!this.expanded && !target) return;
    const boxes:{x:number;y:number;w:number;h:number}[]=[];
    const free=(x:number,y:number,w:number,h:number)=> x>w && x<this.width-w && y>h && y<this.height-h &&
      !boxes.some(p=>Math.abs(x-p.x)<w+p.w && Math.abs(y-p.y)<h+p.h);
    const important = [target,'wenyuan','yijiao','west-lib-main','gate-west','xuesi-lake','gate-east',
      'concert-hall','jiaoyuan','xiangzhang','ziweiyuan','west-stadium','east-stadium'];
    const rank=(id:string)=>important.includes(id)?important.indexOf(id):100;
    const entries=CAMPUS_BUILDINGS.filter(b=>b.id===target||this.expanded&&
      (b.isPrimaryLabel||b.id.startsWith('gate-')||['west-bath','east-bath','east-dorm-8','west-dorm-2n','parcel','hospital','west-dorm-15'].includes(b.id)))
      .sort((a,b)=>rank(a.id)-rank(b.id));
    c.save();
    c.lineJoin='round';
    c.textAlign='center';
    c.textBaseline='middle';
    for (const b of entries){
      const selected=b.id===target;
      const name=b.shortName.split(/[（(·]/)[0].replace('第一教学楼','一教').replace('桂林路','').trim();
      c.font=(this.expanded?'bold 20px ':'bold 48px ')+'"Microsoft YaHei",sans-serif';
      const end = selected && this.route ? this.route.points.at(-1) : null;
      const [x,y]=this.toCanvas(...(end || b.position));
      const w=c.measureText(name).width/2+7;
      const px=Math.max(w+1,Math.min(this.width-w-1,x));
      const offsets=selected ? [this.expanded?-32:-59,this.expanded?32:59] : [0,-22,22];
      const dy=offsets.find(d=>free(px,y+d,w,14));
      if (dy===undefined && !selected) continue;
      if (selected && !end) {
        c.strokeStyle='#fff';
        c.lineWidth=this.expanded?5:10;
        c.fillStyle='#992b27';
        c.beginPath(); c.arc(x,y,this.expanded?9:18,0,Math.PI*2); c.fill(); c.stroke();
      }
      const py=Math.min(this.height-28,Math.max(28,y+(dy??0)));
      c.lineWidth=this.expanded?5:11;
      c.strokeStyle='#fffcf7';
      c.strokeText(name,px,py);
      c.fillStyle=selected?'#8d251f':'#253946';
      c.fillText(name,px,py);
      boxes.push({x:px,y:py,w,h:15});
    }
    if (this.expanded) {
      const net=getRoadNetwork();
      c.font='600 17px "Microsoft YaHei",sans-serif';
      c.lineWidth=4;
      c.strokeStyle='#f8f8f1';
      c.fillStyle='#446d72';
      for (const id of ['guilin-w','xuesi-west','wenyuan-ave','xuefu','xueqin','yanhe','xueren','guanshengyuan','qinzhou-w1']) {
        const road=net.byId.get(id);
        if(!road)continue;
        const {center:p,def:{name}}=road;
        const w=c.measureText(name).width/2+7;
        for (const t of [.5,.3,.7,.17,.83,.42,.58]) {
          const i=Math.floor(t*(p.length-1));
          const [x,y]=this.toCanvas(...p[i]);
          let angle=Math.atan2(p[i+1][1]-p[i][1],p[i+1][0]-p[i][0]);
          if (angle > Math.PI/2) angle-=Math.PI;
          if (angle < -Math.PI/2) angle+=Math.PI;
          const hw=w*Math.abs(Math.cos(angle))+10, hh=w*Math.abs(Math.sin(angle))+10;
          if (!free(x,y,hw,hh)) continue;
          boxes.push({x,y,w:hw,h:hh});
          c.save(); c.translate(x,y); c.rotate(angle);
          c.strokeText(name,0,0); c.fillText(name,0,0); c.restore();
          break;
        }
      }
    }
    c.restore();
  }

  public setRoute(route: NavRoute | null): void {
    this.route = route;
    this.renderRoute();
  }

  public clearRoute(): void {
    this.route = null;
    this.renderRoute();
  }

  /** 每帧合成：底图 + 红色路线 + 朝向箭头 */
  public updateMarker(worldX: number, worldZ: number, yaw = 0): void {
    if (!this.visible) return;
    const [x,z,a]=this.marker;
    if (!this.dirty && Math.abs(x-worldX)<.22 && Math.abs(z-worldZ)<.22 && Math.abs(a-yaw)<.005)return;
    this.marker=[worldX,worldZ,yaw];
    this.dirty=false;
    const c = this.ctx;
    const scale=this.expanded ? 1 : 2.1;
    c.drawImage(this.overlay,0,0);
    this.drawArrow(c,worldX,worldZ,yaw,scale);
  }

  /** 文字避让和路线只在选择、路线或地图尺寸变化时重画。 */
  private renderRoute(): void {
    const c = this.overlay.getContext('2d')!;
    const scale=this.expanded ? 1 : 2.1;
    c.drawImage(this.offscreen, 0, 0);
    if (this.route && this.route.points.length > 1) {
      c.save();
      c.strokeStyle = '#ffffffed';
      c.lineWidth = 9*scale;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      this.trace(c, this.route.points, false);
      c.stroke();
      c.strokeStyle='#d32d2d';
      c.lineWidth=5*scale;
      c.stroke();
      const first = this.route.points[0];
      const last = this.route.points[this.route.points.length - 1];
      const [sx, sy] = this.toCanvas(first[0], first[1]);
      const [ex, ey] = this.toCanvas(last[0], last[1]);
      c.fillStyle = '#ffffff';
      c.strokeStyle = '#b3261e';
      c.lineWidth = 3*scale;
      c.beginPath();
      c.arc(sx, sy, 7*scale, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.fillStyle = '#b3261e';
      c.beginPath();
      c.arc(ex, ey, 10*scale, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(ex, ey, 4*scale, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    this.labels(c);
    this.dirty=true;
    this.updateMarker(...this.marker);
  }

  private drawArrow(c:CanvasRenderingContext2D,worldX:number,worldZ:number,yaw:number,scale:number):void {
    const [px, py] = this.toCanvas(worldX, worldZ);
    c.save();
    c.translate(px, py);
    c.scale(scale,scale);
    c.rotate(-yaw);
    c.fillStyle = 'rgba(40, 123, 220, 0.22)';
    c.beginPath();
    c.arc(0, 0, 15, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#1f6fd0';
    c.strokeStyle = '#ffffff';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(0, -13);
    c.lineTo(8.5, 9);
    c.lineTo(0, 5.5);
    c.lineTo(-8.5, 9);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
  }

}
