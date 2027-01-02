import { findPlaces, servicesAt } from '../data/search';
import * as THREE from 'three';
import {
  CAMPUS_BUILDINGS,
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  VIEW_PRESETS,
  ZONE_LABELS,
} from '../data/campusData';
import type {
  AppMode,
  BuildingData,
  BuiltLandmark,
  NavRoute,
  CategoryId,
  RoamPerspective,
  TimeOfDay,
  ViewPreset,
  ZoneId,
  QualityLevel,
  TravelMode,
} from '../types/campus';
import type { RoamTelemetry } from '../controls/roamController';

export interface HudCallbacks {
  pinOccluded: (target:THREE.Vector3) => boolean;
  onSearchOpen: () => void;
  onSelectBuilding: (building: BuildingData | null) => void;
  onFocusBuilding: (building: BuildingData) => void;
  onStartRoamFromBuilding: (building: BuildingData) => void;
  onModeChange: (mode: AppMode) => void;
  onTogglePerspective: () => void;
  onSelectPreset: (preset: ViewPreset) => void;
  onTimeOfDayChange: (mode: TimeOfDay) => void;
  onNavigateToBuilding: (building: BuildingData) => void;
  onTravelModeChange: (mode: TravelMode) => void;
  onToggleAutoCruise: () => void;
  onClearRoute: () => void;
  onQualityChange: (level: QualityLevel) => void;
  onVirtualInput: (forward: number, strafe: number) => void;
  onShareView: () => void;
}

export class CampusHud {
  private readonly callbacks: HudCallbacks;
  private readonly container: HTMLElement;
  private readonly pinLayer: HTMLDivElement;
  private readonly pinElements = new Map<string, HTMLButtonElement>();

  private readonly sidebar: HTMLElement;
  private readonly listContainer: HTMLElement;
  private readonly searchInput: HTMLInputElement;
  private readonly detailCard: HTMLElement;
  private readonly presetBar: HTMLElement;
  private readonly roamBar: HTMLElement;
  private readonly roamLocationEl: HTMLElement;
  private readonly perspectiveBtn: HTMLButtonElement;
  private readonly modeOrbitBtn: HTMLButtonElement;
  private readonly modeRoamBtn: HTMLButtonElement;
  private readonly toggleSidebarBtn: HTMLButtonElement;
  private readonly menuLaunchBtn: HTMLButtonElement;
  private readonly toggleLabelsBtn: HTMLButtonElement;
  private readonly hudRoot: HTMLElement;
  private readonly roamTelemetryEl: HTMLElement;
  private onward: NavRoute['onward'] = [];
  private readonly routeStatusEl: HTMLElement;
  private readonly routePill: HTMLElement;
  private readonly cruiseBtn: HTMLButtonElement;

  private activeZone: ZoneId | 'all' = 'all';
  private activeCategory: CategoryId | 'all' = 'all';
  private results: BuildingData[] = [];
  private cursor = 0;
  private searchText = '';
  private selectedId: string | null = null;
  private showLabels = true;
  private sidebarCollapsed = true;
  private currentMode: AppMode = 'orbit';

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.container = container;

    this.pinLayer = document.createElement('div');
    this.pinLayer.className = 'pin-layer';
    container.appendChild(this.pinLayer);

    const hudRoot = document.createElement('div');
    this.hudRoot = hudRoot;
    hudRoot.className = 'hud-root';
    hudRoot.innerHTML = `
      <header class="top-bar">
        <div class="top-left-tools">
          <button type="button" class="menu-launch" id="btn-menu-launch"><svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><span>地标直达</span><kbd>G</kbd></button>
          <div class="brand-badge">
            <div class="brand-crest">师大</div>
            <div>
              <div class="brand-title">上海师范大学 · 徐汇校区</div>
              <div class="brand-sub">桂林路 100 号 · 81 号</div>
            </div>
          </div>
        </div>
        <div class="top-actions">
          <div class="time-switch">
            <button type="button" class="time-btn active" data-time="day">☀️ 晴日</button>
            <button type="button" class="time-btn" data-time="sunset">🌅 黄昏</button>
            <button type="button" class="time-btn" data-time="rain">🌧️ 细雨</button>
            <button type="button" class="time-btn" data-time="night">🌙 夜景</button>
          </div>
          <div class="quality-switch" title="渲染质量">
            <button type="button" class="quality-btn" data-quality="low">流畅</button>
            <button type="button" class="quality-btn active" data-quality="mid">均衡</button>
            <button type="button" class="quality-btn" data-quality="high">高清</button>
          </div>
          <div class="mode-switch">
            <button type="button" class="mode-btn active" data-mode="orbit">鸟瞰</button>
            <button type="button" class="mode-btn" data-mode="roam">漫游</button>
          </div>
          <button type="button" class="icon-btn active" id="btn-labels">标签</button>
          <button type="button" class="icon-btn" id="btn-sidebar">地标</button>
          <button type="button" class="icon-btn" id="btn-reset">全景</button>
          <button type="button" class="icon-btn" id="btn-share">分享</button>
        </div>
      </header>

      <div class="route-pill" id="route-pill" hidden>
        <span class="route-dot"></span><strong id="route-pill-title">导航中</strong><small id="route-pill-meta"></small>
      </div>

      <button class="search-mask" aria-label="关闭搜索"></button>
      <aside class="sidebar" id="campus-sidebar">
        <div class="sidebar-header">
          <div class="search-title">地标直达 <button class="close-btn" id="search-close" aria-label="关闭">×</button></div>
          <input autocomplete="off" aria-label="搜索地标" class="search-input" id="campus-search" type="text" placeholder="搜索楼名、食堂、快递、AED 或楼内位置" />
          <div class="zone-tabs">
            <button type="button" class="zone-tab active" data-zone="all">全部校区</button>
            <button type="button" class="zone-tab" data-zone="west">西部 100号</button>
            <button type="button" class="zone-tab" data-zone="east">东部 81号</button>
          </div>
          <div class="cat-chips">
            <button type="button" class="cat-chip active" data-cat="all">全部</button>
            <button type="button" class="cat-chip" data-cat="landmark">地标</button>
            <button type="button" class="cat-chip" data-cat="academic">教学</button>
            <button type="button" class="cat-chip" data-cat="culture">文体</button>
            <button type="button" class="cat-chip" data-cat="nature">湖景操场</button>
            <button type="button" class="cat-chip" data-cat="life">生活</button>
            <button type="button" class="cat-chip" data-cat="gate">校门</button>
          </div>
        </div>
        <div class="service-shortcuts"><span>常用</span>
          <button>食堂</button><button>宿舍</button><button>快递</button><button>校园卡</button><button>AED</button>
          <small id="result-count" aria-live="polite"></small>
        </div>
        <div class="building-list" id="building-list"></div>
        <div class="search-help">↑ ↓ 选择　回车直达　Shift + 回车导航　Esc 关闭</div>
      </aside>

      <section class="detail-card" id="detail-card">
        <div class="detail-top">
          <div>
            <h2 class="detail-title" id="detail-title"></h2>
            <div class="detail-en" id="detail-en"></div>
          </div>
          <button type="button" class="close-btn" id="detail-close">✕</button>
        </div>
        <div class="detail-badges" id="detail-badges"></div>
        <p class="detail-desc" id="detail-desc"></p>
        <div class="detail-highlights" id="detail-highlights"></div>
        <div class="place-services" hidden></div>
        <div class="detail-actions">
          <button type="button" class="action-primary" id="btn-roam-here">🚶 由此开始漫游</button>
          <button type="button" class="action-secondary" id="btn-focus-here">🔭 环绕聚焦</button>
          <button type="button" class="action-nav" id="btn-nav-here">🧭 路网导航</button>
        </div>
      </section>

      <nav class="preset-bar" id="preset-bar"></nav>

      <div class="roam-bar" id="roam-bar">
        <div class="roam-summary">
          <div class="roam-location" id="roam-location">西部校区 · 桂林路100号</div>
          <span class="route-status" id="route-status">未设置路线</span>
        </div>
        <div class="roam-controls">
          <div class="travel-switch" aria-label="出行方式">
            <button type="button" class="travel-btn active" data-travel="walk">1 步行</button>
            <button type="button" class="travel-btn" data-travel="bike">2 骑行</button>
            <button type="button" class="travel-btn" data-travel="fly">3 飞行</button>
            <button type="button" class="travel-btn" data-travel="car">4 驾车</button>
          </div>
          <span class="telemetry" id="roam-telemetry">0 km/h</span>
          <span class="drive-help">WASD 移动　拖拽转向　Space 跳跃或刹车　E/Q 升降</span>
          <button type="button" class="icon-btn" id="btn-perspective">V 第三人称</button>
          <button type="button" class="icon-btn" id="btn-cruise">P 自动巡航</button>
          <button type="button" class="icon-btn" id="btn-clear-route">清除路线</button>
          <button type="button" class="icon-btn" id="btn-exit-roam">返回鸟瞰</button>
        </div>
      </div>
      <div class="osm-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 贡献者 · ODbL 1.0</div>

      <div class="touch-controls" id="touch-controls" aria-label="触屏控制">
        <div class="virtual-joystick" id="virtual-joystick"><div class="joystick-knob"></div></div>
        <div class="touch-actions">
          <button type="button" class="touch-action" data-touch="jump">跳跃</button>
          <button type="button" class="touch-action" data-touch="brake">刹车</button>
          <button type="button" class="touch-action" data-touch="up">升</button>
          <button type="button" class="touch-action" data-touch="down">降</button>
          <button type="button" class="touch-action" data-touch="view">视角</button>
        </div>
      </div>
    `;
    container.appendChild(hudRoot);

    this.sidebar = hudRoot.querySelector('#campus-sidebar')!;
    this.listContainer = hudRoot.querySelector('#building-list')!;
    this.searchInput = hudRoot.querySelector('#campus-search')!;
    this.detailCard = hudRoot.querySelector('#detail-card')!;
    this.presetBar = hudRoot.querySelector('#preset-bar')!;
    this.roamBar = hudRoot.querySelector('#roam-bar')!;
    this.roamLocationEl = hudRoot.querySelector('#roam-location')!;
    this.perspectiveBtn = hudRoot.querySelector('#btn-perspective')!;
    this.modeOrbitBtn = hudRoot.querySelector('[data-mode="orbit"]')!;
    this.modeRoamBtn = hudRoot.querySelector('[data-mode="roam"]')!;
    this.toggleSidebarBtn = hudRoot.querySelector('#btn-sidebar')!;
    this.menuLaunchBtn = hudRoot.querySelector('#btn-menu-launch')!;
    this.toggleLabelsBtn = hudRoot.querySelector('#btn-labels')!;
    this.roamTelemetryEl = hudRoot.querySelector('#roam-telemetry')!;
    this.routeStatusEl = hudRoot.querySelector('#route-status')!;
    this.routePill = hudRoot.querySelector('#route-pill')!;
    this.cruiseBtn = hudRoot.querySelector('#btn-cruise')!;

    this.initPresets();
    this.initPins();
    this.bindEvents(hudRoot);
    this.renderList();
    this.sidebar.classList.add('collapsed');
    this.setTravelMode('walk');
  }

  private initPresets(): void {
    for (const preset of VIEW_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn' + (preset.id === 'overview' ? ' active' : '');
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        this.presetBar
          .querySelectorAll('.preset-btn')
          .forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        this.callbacks.onSelectPreset(preset);
      });
      this.presetBar.appendChild(btn);
    }
  }

  private initPins(): void {
    for (const b of CAMPUS_BUILDINGS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pin-label';
      btn.textContent = b.shortName;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onSelectBuilding(b);
      });
      this.pinLayer.appendChild(btn);
      this.pinElements.set(b.id, btn);
    }
  }

  private bindEvents(root: HTMLElement): void {
    root.querySelectorAll<HTMLButtonElement>('.service-shortcuts button').forEach(btn=>{
      btn.addEventListener('click',()=>{
        this.searchInput.value=btn.textContent??'';
        this.activeCategory='all';
        root.querySelectorAll<HTMLElement>('.cat-chip').forEach(el=>el.classList.toggle('active',el.dataset.cat==='all'));
        this.searchInput.dispatchEvent(new Event('input'));
        this.searchInput.focus();
        this.searchInput.select();
      });
    });
    this.searchInput.addEventListener('input', () => {
      this.searchText = this.searchInput.value.trim().toLowerCase();
      this.renderList();
    });

    root.querySelectorAll<HTMLButtonElement>('.time-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        root.querySelectorAll('.time-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.callbacks.onTimeOfDayChange((btn.dataset.time as TimeOfDay) ?? 'day');
      });
    });

    root.querySelectorAll<HTMLButtonElement>('.quality-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        root.querySelectorAll('.quality-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.callbacks.onQualityChange((btn.dataset.quality as QualityLevel) ?? 'mid');
      });
    });

    root.querySelectorAll<HTMLButtonElement>('.zone-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        root.querySelectorAll('.zone-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeZone = (btn.dataset.zone as ZoneId | 'all') ?? 'all';
        this.renderList();
        this.searchInput.focus();
      });
    });

    root.querySelectorAll<HTMLButtonElement>('.cat-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        root.querySelectorAll('.cat-chip').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeCategory = (btn.dataset.cat as CategoryId | 'all') ?? 'all';
        this.renderList();
        this.searchInput.focus();
      });
    });

    this.modeOrbitBtn.addEventListener('click', () => this.callbacks.onModeChange('orbit'));
    this.modeRoamBtn.addEventListener('click', () => this.callbacks.onModeChange('roam'));
    root
      .querySelector('#btn-exit-roam')!
      .addEventListener('click', () => this.callbacks.onModeChange('orbit'));

    this.perspectiveBtn.addEventListener('click', () => this.callbacks.onTogglePerspective());

    this.toggleLabelsBtn.addEventListener('click', () => {
      this.showLabels = !this.showLabels;
      this.toggleLabelsBtn.classList.toggle('active', this.showLabels);
      this.pinLayer.style.display = this.showLabels ? 'block' : 'none';
    });

    const search = (open: boolean) => {
      this.sidebarCollapsed = !open;
      this.sidebar.classList.toggle('collapsed', !open);
      root.classList.toggle('searching', open);
      if (open) {
        this.callbacks.onSearchOpen();
        this.searchInput.focus();
        this.searchInput.select();
      } else this.searchInput.blur();
    };
    for (const btn of [this.toggleSidebarBtn, this.menuLaunchBtn, root.querySelector('#search-close')!, root.querySelector('.search-mask')!]) {
      btn.addEventListener('click', () => search(this.sidebarCollapsed));
    }
    root.querySelector('#btn-reset')!.addEventListener('click', () => {
      this.callbacks.onSelectPreset(VIEW_PRESETS[0]);
    });

    root.querySelector('#detail-close')!.addEventListener('click', () => {
      this.callbacks.onSelectBuilding(null);
    });

    root.querySelector('#btn-roam-here')!.addEventListener('click', () => {
      const b = CAMPUS_BUILDINGS.find((item) => item.id === this.selectedId);
      if (b) this.callbacks.onStartRoamFromBuilding(b);
    });

    root.querySelector('#btn-focus-here')!.addEventListener('click', () => {
      const b = CAMPUS_BUILDINGS.find((item) => item.id === this.selectedId);
      if (b) this.callbacks.onFocusBuilding(b);
    });

    root.querySelector('#btn-nav-here')!.addEventListener('click', () => {
      const b = CAMPUS_BUILDINGS.find((item) => item.id === this.selectedId);
      if (b) this.callbacks.onNavigateToBuilding(b);
    });

    root.querySelectorAll<HTMLButtonElement>('.travel-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        root.querySelectorAll('.travel-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.callbacks.onTravelModeChange((btn.dataset.travel as TravelMode) ?? 'walk');
      });
    });
    this.cruiseBtn.addEventListener('click', () => this.callbacks.onToggleAutoCruise());
    root.querySelector('#btn-clear-route')!.addEventListener('click', () => this.callbacks.onClearRoute());
    root.querySelector('#btn-share')!.addEventListener('click', () => this.callbacks.onShareView());

    const joystick = root.querySelector<HTMLElement>('#virtual-joystick')!;
    const knob = joystick.querySelector<HTMLElement>('.joystick-knob')!;
    let joystickPointer: number | null = null;
    const updateJoystick = (clientX: number, clientY: number) => {
      const rect = joystick.getBoundingClientRect();
      const dx = clientX - (rect.left + rect.width * 0.5);
      const dy = clientY - (rect.top + rect.height * 0.5);
      const radius = rect.width * 0.35;
      const len = Math.hypot(dx, dy) || 1;
      const scale = Math.min(1, radius / len);
      const x = dx * scale;
      const y = dy * scale;
      knob.style.transform = `translate(${x}px, ${y}px)`;
      this.callbacks.onVirtualInput(-y / radius, x / radius);
    };
    joystick.addEventListener('pointerdown', (e) => {
      joystickPointer = e.pointerId;
      joystick.setPointerCapture(e.pointerId);
      updateJoystick(e.clientX, e.clientY);
    });
    joystick.addEventListener('pointermove', (e) => {
      if (e.pointerId === joystickPointer) updateJoystick(e.clientX, e.clientY);
    });
    const releaseJoystick = (e: PointerEvent) => {
      if (e.pointerId !== joystickPointer) return;
      joystickPointer = null;
      knob.style.transform = 'translate(0, 0)';
      this.callbacks.onVirtualInput(0, 0);
    };
    joystick.addEventListener('pointerup', releaseJoystick);
    joystick.addEventListener('pointercancel', releaseJoystick);
    joystick.addEventListener('lostpointercapture', releaseJoystick);
    root.querySelectorAll<HTMLButtonElement>('.touch-action').forEach((btn) => {
      const code = btn.dataset.touch === 'up' ? 'KeyE' : btn.dataset.touch === 'down' ? 'KeyQ' : 'Space';
      if (btn.dataset.touch === 'view') {
        btn.onclick = () => this.callbacks.onTogglePerspective();
        return;
      }
      btn.onpointerdown = (e) => {
        btn.setPointerCapture(e.pointerId);
        window.dispatchEvent(new KeyboardEvent('keydown', { code }));
      };
      btn.onlostpointercapture = () => window.dispatchEvent(new KeyboardEvent('keyup', { code }));
    });

    this.searchInput.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode===229 || !this.results.length) return;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        this.listContainer.children[this.cursor].classList.remove('current');
        this.cursor = (this.cursor + (e.key === 'ArrowUp' ? -1 : 1) + this.results.length) % this.results.length;
        const el = this.listContainer.children[this.cursor];
        el.classList.add('current');
        el.scrollIntoView({block:'nearest'});
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.choose(this.results[this.cursor], e.shiftKey);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.code === 'Escape') {
        if (!this.sidebarCollapsed) search(false);
        else this.callbacks.onSelectBuilding(null);
        return;
      }
      if (e.target instanceof HTMLInputElement || !this.sidebarCollapsed) return;
      if (e.code==='Slash') {e.preventDefault();search(true);return;}
      const modes: Record<string, TravelMode> = { Digit1:'walk', Digit2:'bike', Digit3:'fly', Digit4:'car' };
      if (modes[e.code]) this.callbacks.onTravelModeChange(modes[e.code]);
      if (e.code === 'KeyP' && this.currentMode === 'roam') this.callbacks.onToggleAutoCruise();
      if (e.code === 'KeyG') {
        e.preventDefault();
        if (this.container.classList.contains('ui-hidden')) return;
        search(true);
      } else if (e.code === 'KeyH') {
        e.preventDefault();
        document.querySelectorAll('.hud-toast').forEach(el => el.remove());
        const hidden = this.hudRoot.classList.toggle('hud-hidden');
        // 小地图挂在容器上而不是 HUD 根节点内，需要一起隐藏
        this.container.classList.toggle('ui-hidden', hidden);
        this.pinLayer.style.display = hidden ? 'none' : this.showLabels ? 'block' : 'none';
        if (hidden) {
          window.setTimeout(() => {
            const toast = document.createElement('div');
            toast.className = 'hud-toast';
            toast.textContent = '按 H 恢复界面';
            document.body.appendChild(toast);
            window.setTimeout(() => toast.remove(), 2000);
          }, 0);
        }
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => this.showToast('浏览器未允许全屏'));
        else document.exitFullscreen?.();
      }
    });
  }

  private choose(b: BuildingData, navigate: boolean): void {
    this.sidebarCollapsed = true;
    this.sidebar.classList.add('collapsed');
    this.hudRoot.classList.remove('searching');
    this.searchInput.blur();
    if (navigate) this.callbacks.onNavigateToBuilding(b);
    else if (this.currentMode==='roam') this.callbacks.onStartRoamFromBuilding(b);
    else this.callbacks.onSelectBuilding(b);
  }

  private renderList(): void {
    const filtered = findPlaces(CAMPUS_BUILDINGS.filter(b=>
      (this.activeZone==='all' || b.zone===this.activeZone) &&
      (this.activeCategory==='all' || b.category===this.activeCategory)), this.searchText);
    this.results = filtered.map(r=>r.place);
    this.sidebar.classList.toggle('short-results', filtered.length < 5);
    this.hudRoot.querySelector('#result-count')!.textContent=filtered.length+' 处';
    this.cursor = 0;
    this.listContainer.scrollTop = 0;
    this.listContainer.innerHTML = '';
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.style.padding = '16px';
      empty.style.textAlign = 'center';
      empty.style.fontSize = '12px';
      empty.style.opacity = '0.65';
      empty.textContent = '未找到匹配的校园地标';
      this.listContainer.appendChild(empty);
      return;
    }

    for (const {place:b,service} of filtered) {
      const item = document.createElement('div');
      item.className = 'building-item' + (b === this.results[0] ? ' current' : '');
      item.innerHTML = `
        <button class="go"><i style="background:${CATEGORY_COLORS[b.category]}"></i><span>
          <b class="b-name">${b.name}</b><small class="b-sub">${b.zone === 'west' ? '西部' : '东部'} · ${CATEGORY_LABELS[b.category]}</small>
        </span><em>直达</em></button>
        <button class="navigate">路网导航</button>`;
      if(service){
        const sub=item.querySelector<HTMLElement>('.b-sub')!;
        sub.classList.add('service-result');
        sub.textContent=[b.zone==='west'?'西部':'东部',service.name,service.detail].filter(Boolean).join(' · ');
      }
      item.querySelector('.go')!.addEventListener('click', () => this.choose(b,false));
      item.querySelector('.navigate')!.addEventListener('click', () => this.choose(b,true));
      this.listContainer.appendChild(item);
    }
  }

  public selectBuilding(building: BuildingData | null): void {
    this.selectedId = building?.id ?? null;
    for (const [id, el] of this.pinElements) {
      el.classList.toggle('selected', id === this.selectedId);
    }
    if (!building) {
      this.detailCard.classList.remove('visible');
      return;
    }

    this.detailCard.querySelector('#detail-title')!.textContent = building.name;
    this.detailCard.querySelector('#detail-en')!.textContent = building.englishName;
    this.detailCard.querySelector('#detail-desc')!.textContent = building.description;

    const badges = this.detailCard.querySelector('#detail-badges')!;
    badges.innerHTML = `
      <span class="badge">${ZONE_LABELS[building.zone]}</span>
      <span class="badge">${CATEGORY_LABELS[building.category]}</span>
    `;

    const hl = this.detailCard.querySelector('#detail-highlights')!;
    hl.innerHTML = building.highlights.map((tag) => `<span class="hl-tag"># ${tag}</span>`).join('');
    const services=servicesAt(building.id);
    const panel=this.detailCard.querySelector<HTMLElement>('.place-services')!;
    panel.replaceChildren();
    panel.hidden=!services.length;
    if(services.length) {
      const title=document.createElement('strong');
      title.textContent='校方设施目录';
      const hint=document.createElement('small');
      hint.textContent='导航至入口或附近通道，位置以现场为准';
      panel.append(title,hint);
      const entries=document.createElement('div');
      entries.className='service-list';
      const match=findPlaces([building],this.searchText)[0]?.service;
      const ordered=services.slice().sort((a,b)=>Number(b===match)-Number(a===match));
      for(const entry of ordered){
        const row=document.createElement('div');
        row.classList.toggle('matched',entry===match && !!this.searchText);
        const name=document.createElement('b');
        name.textContent=entry.name;
        row.append(name);
        if(entry.detail)row.append(' · '+entry.detail);
        entries.append(row);
      }
      panel.append(entries);
    }
    this.detailCard.scrollTop=0;
    this.detailCard.classList.add('visible');
  }

  public setMode(mode: AppMode): void {
    this.currentMode = mode;
    this.hudRoot.classList.toggle('roam-active', mode === 'roam');
    this.modeOrbitBtn.classList.toggle('active', mode === 'orbit');
    this.modeRoamBtn.classList.toggle('active', mode === 'roam');
    this.presetBar.style.display = mode === 'orbit' ? 'flex' : 'none';
    this.roamBar.classList.toggle('visible', mode === 'roam');

    if (mode === 'roam') {
      this.sidebar.classList.add('collapsed');
      this.detailCard.classList.remove('visible');
    } else {
      this.sidebar.classList.toggle('collapsed', this.sidebarCollapsed);
    }
  }

  public setPerspective(p: RoamPerspective): void {
    this.perspectiveBtn.textContent = p === 'third' ? 'V 第三人称' : 'V 第一人称';
  }

  public setRoamLocation(text: string): void {
    this.roamLocationEl.textContent = text;
  }

  public updateRoamTelemetry(telemetry: RoamTelemetry): void {
    const modeLabel: Record<TravelMode, string> = { walk: '步行', bike: '骑行', fly: '飞行', car: '驾车' };
    const speed = telemetry.speedKmh;
    const limit = telemetry.mode === 'car' ? ' · 校内限速 30 km/h' : '';
    const defaultSpeed: Record<TravelMode, number> = { walk: 5.5, bike: 21.6, fly: 86.4, car: 29 };
    const etaKmh = speed > 0 ? speed : defaultSpeed[telemetry.mode];
    this.roamTelemetryEl.textContent = `${modeLabel[telemetry.mode]} · ${speed} km/h${limit}`;
    const meters = this.onward.reduce((sum,leg)=>sum+leg.totalMeters,telemetry.remainingMeters);
    const seconds = this.onward.reduce((sum,leg)=>sum+leg.totalMeters*3.6/defaultSpeed[leg.mode],telemetry.remainingMeters*3.6/etaKmh);
    this.routeStatusEl.textContent = meters > 0
      ? `剩余 ${meters} m · 约 ${Math.max(1, Math.ceil(seconds/60))} 分钟`
      : '未设置路线';
    this.routePill.hidden = meters <= 0;
    const pillMeta = this.routePill.querySelector('#route-pill-meta')!;
    pillMeta.textContent = meters > 0 ? (this.onward.length ? `距换乘 ${telemetry.remainingMeters} m` : `剩余 ${meters} m`) : '';
    this.cruiseBtn.classList.toggle('active', telemetry.autoCruise);
    this.cruiseBtn.textContent = telemetry.autoCruise ? 'P 暂停巡航' : 'P 自动巡航';
    if (this.hudRoot.dataset.travel!==telemetry.mode) this.setTravelMode(telemetry.mode);
  }

  public setTravelMode(mode: TravelMode): void {
    this.hudRoot.dataset.travel = mode;
    this.hudRoot.querySelectorAll<HTMLButtonElement>('.travel-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.travel === mode);
    });
  }

  public setQuality(level: QualityLevel): void {
    this.hudRoot.querySelectorAll<HTMLButtonElement>('.quality-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.quality === level);
    });
  }

  public setTimeOfDay(mode: TimeOfDay): void {
    this.hudRoot.querySelectorAll<HTMLButtonElement>('.time-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.time === mode);
    });
  }

  public showToast(message: string): void {
    if (this.container.classList.contains('ui-hidden')) return;
    document.querySelectorAll('.hud-toast').forEach(el => el.remove());
    const toast = document.createElement('div');
    toast.className = 'hud-toast';
    toast.textContent = message;
    document.body.appendChild(toast);
    window.setTimeout(() => toast.remove(), 2200);
  }

  public setRouteStatus(route: NavRoute | null): void {
    this.onward = route?.onward ?? [];
    const mode = this.onward[0]?.mode;
    const next = mode ? ' · 转' + (mode === 'car' ? '驾车' : mode === 'bike' ? '骑行' : '步行') : '';
    this.routeStatusEl.textContent = route ? `前往 ${route.targetName} · ${route.totalMeters} m` : '未设置路线';
    this.routePill.hidden = !route;
    this.cruiseBtn.disabled = !route;
    (this.hudRoot.querySelector('#btn-clear-route') as HTMLButtonElement).disabled = !route;
    this.routePill.querySelector('#route-pill-title')!.textContent = route ? `前往 ${route.targetName}${next}` : '';
    this.routePill.querySelector('#route-pill-meta')!.textContent = route ? `${route.totalMeters} m` : '';
  }

  public updatePins(
    landmarks: BuiltLandmark[],
    camera: THREE.Camera,
    width: number,
    height: number
  ): void {
    if (!this.showLabels || this.hudRoot.classList.contains('hud-hidden')) return;

    const proj = new THREE.Vector3();
    const boxes: [number, number, number][] = [];
    const priority = (lm: BuiltLandmark) => lm.id === this.selectedId ? 3 :
      ['yijiao','gate-west','xuesi-lake','wenyuan','west-lib-main','concert-hall','east-stadium','west-stadium'].includes(lm.id) ? 2 : +!!lm.data.isPrimaryLabel;
    for (const lm of [...landmarks].sort((a,b) => priority(b)-priority(a))) {
      const el = this.pinElements.get(lm.id);
      if (!el) continue;

      proj.copy(lm.labelAnchor).project(camera);
      if (proj.z > 1 || proj.z < -1) {
        el.style.display = 'none';
        continue;
      }

      const dist = camera.position.distanceTo(lm.labelAnchor);
      const isSelected = lm.id === this.selectedId;
      const primaryLimit = this.currentMode === 'orbit' ? 1800 : 260;
      const secondaryLimit = this.currentMode === 'orbit' ? 230 : 180;
      if (!isSelected && ((!lm.data.isPrimaryLabel && dist > secondaryLimit) || (lm.data.isPrimaryLabel && dist > primaryLimit))) {
        el.style.display = 'none';
        continue;
      }
      const range = camera.position.y < 8 ? (lm.data.isPrimaryLabel ? 95 : 60) : 220;
      if (this.currentMode === 'roam' && !isSelected && dist > range) {
        el.style.display = 'none';
        continue;
      }

      const sx = (proj.x * 0.5 + 0.5) * width;
      const sy = (-proj.y * 0.5 + 0.5) * height;
      const half = 13 + lm.data.shortName.length * 6;
      if (!isSelected && this.detailCard.classList.contains('visible') && sx < 352+half && sy < 475) {
        el.style.display = 'none';
        continue;
      }
      if (sx < half || sx > width-half || sy < 124 || (sx > width-220-half && sy < 204) || sy > height-(this.currentMode === 'roam'?150:72) ||
          (sx > width-246 && sy > height-210) ||
          boxes.length >= (this.currentMode === 'roam' ? (width < 600 ? 2 : 4) : (width < 600 ? 6 : 13)) ||
          boxes.some(([x,y,w]) => Math.abs(y-sy)<38 && Math.abs(x-sx)<w+half+6) ||
          (this.currentMode === 'roam' && !isSelected && this.callbacks.pinOccluded(lm.labelAnchor))) {
        el.style.display = 'none';
        continue;
      }

      boxes.push([sx,sy,half]);
      el.style.display = 'block';
      el.style.left = `${sx.toFixed(1)}px`;
      el.style.top = `${sy.toFixed(1)}px`;
    }
  }
}
