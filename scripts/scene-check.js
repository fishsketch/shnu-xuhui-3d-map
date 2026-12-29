// 在测试浏览器中执行。先检查最终合批几何，再用实际 HUD 回调、A*、碰撞与控制器跑完整行程。
() => {
  const {roamCtrl:c,net,terrain,built,pathfinder,osm,scene,renderer,environment,deck,hud,minimap} = window.testScene;
  const {THREE:T} = window.__campusDebug;
  const points = built.landmarks;
  const by = id => points.find(b=>b.id===id);
  const ui = hud.callbacks;
  const failures = [];
  const check = (ok,...details) => { if (!ok) failures.push(details); };
  const result = {destinations:points.length,buildings:osm.buildings.length,roads:net.roads.length,failures};
  for (const b of osm.buildings) {
    check(built.colliders.some(q=>q.poly===b.polygon),'缺少主体碰撞',b.id);
  }

  const surfaces = [];
  let samples = 0;
  terrain.group.updateMatrixWorld(true);
  terrain.group.traverseVisible(obj=>{
    if (obj.isMesh && obj.name.startsWith('路面/') && obj.material.visible) surfaces.push(obj);
  });
  const ray = new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0),0,3);
  for (const r of net.roads) {
    const targets = surfaces.filter(s => (r.def.kind==='walk') === (s.name==='路面/步行'));
    const p = r.center;
    let missed = 0;
    for (let i=1;i<p.length;i++) {
      const [x,z]=p[i-1], [u,v]=p[i];
      ray.ray.origin.set((x+u)/2,1.2,(z+v)/2);
      const hits = ray.intersectObjects(targets,false);
      samples++;
      if (!hits.some(h=>h.point.y>.05 && h.face.normal.y>.9)) missed++;
    }
    check(!missed,'射线未命中朝上路面',r.def.id,missed);
  }
  result.raySamples = samples;
  check(samples>0 && surfaces.length>0,'无路面网格');

  // 地面净距独立于路线，不能用规划绕行掩盖阻断的校道。
  function passable(id,pts,vehicle) {
    const radius = vehicle ? 1 : .4;
    for (let i=0;i<pts.length;i++) {
      const [x,z]=pts[i], [u,v]=pts[i+1]||pts[i];
      const n = Math.max(1,Math.ceil(Math.hypot(u-x,v-z)/.38));
      for (let j=0;j<n;j++) {
        const a = x+(u-x)*j/n, b = z+(v-z)*j/n;
        if (!c.canStandAt(a,b,radius)) {
          failures.push(['路线受阻',id,vehicle?'车行':'步行',a,b]);
          return;
        }
      }
    }
  }
  for (const r of net.roads) if(r.def.zone!=='city') {
    passable(r.def.id,r.center,false);
    if(r.def.kind!=='walk') passable(r.def.id,r.center,true);
  }
  passable('九曲桥',deck,false);
  for (const b of points) {
    check(c.canStandAt(...b.spawn,.4),'入口受阻',b.id);
    for (const profile of ['walk','vehicle']) {
      const gate = by('gate-west').spawn;
      const out = pathfinder.findRoute(...gate,...b.spawn,profile);
      const back = pathfinder.findRoute(...b.spawn,...gate,profile);
      check(out.points.length && back.points.length,'无往返路线',b.id,profile);
      for (const leg of out.legs) passable(b.id,leg.points,leg.profile==='vehicle');
    }
  }
  for (const start of ['gate-west','yijiao']) {
    const r = pathfinder.findRoute(...by(start).spawn,...by('wenyuan').spawn);
    check(r.points.some(([x,z])=>x>=72 && x<=95 && z< -46 && z> -60),'未走桂林路过街线',start);
    check(r.points.some(([x,z])=>x>=108 && x<=130 && z< -42 && z> -53),'未走跨河桥',start);
  }

  // 测试各画质实际用到的实例矩阵。低、中、高的球形团簇数量各不相同。
  result.crowns = {};
  for (const level of ['low','mid','high']) {
    environment.setQuality(level);
    const leaves=scene.getObjectByName('树冠'), matrix=new T.Matrix4();
    const p=new T.Vector3(), q=new T.Quaternion(), s=new T.Vector3();
    for (let i=0;i<leaves.count;i++) {
      leaves.getMatrixAt(i,matrix);
      matrix.decompose(p,q,s);
      for (const b of osm.buildings) {
        if (Math.hypot(b.center[0]-p.x,b.center[1]-p.z)>Math.hypot(...b.bbox)+9) continue;
        const poly=b.polygon;
        let inside=false, distance=Infinity;
        for (let j=0;j<poly.length;j++) {
          const [x,z]=poly[j],[a,bz]=poly[(j+1)%poly.length];
          const dx=a-x,dz=bz-z;
          if ((z>p.z)!==(bz>p.z) && p.x<(p.z-z)*dx/dz+x) inside=!inside;
          const k=Math.max(0,Math.min(1,((p.x-x)*dx+(p.z-z)*dz)/(dx*dx+dz*dz||1)));
          distance=Math.min(distance,Math.hypot(x+dx*k-p.x,z+dz*k-p.z));
        }
        check(!inside && distance>=Math.max(s.x,s.z)-.025,'树冠入墙',level,b.id,i);
      }
    }
    result.crowns[level]=leaves.count;
  }
  environment.setQuality('low');
  result.trees=scene.getObjectByName('树干').count;
  result.willows=scene.getObjectByName('垂柳').count;

  // 通过 UI 真实的切换、换乘和到达逻辑模拟，循环中只推进物理，不逐帧绘制。
  const stages = {}, examples = [];
  let count = 0, maxAutoSpeed = 0, worstDistance = 0;
  function run(start,target,mode) {
    const a=by(start), b=by(target);
    c.setTravelMode('walk');
    ui.onStartRoamFromBuilding(a.data);
    ui.onTravelModeChange(mode);
    ui.onNavigateToBuilding(b.data);
    const route=minimap.route, path=route?.points, modes=[];
    let k=0;
    check(path && Math.hypot(path.at(-1)[0]-b.spawn[0],path.at(-1)[1]-b.spawn[1])<.01,'地图终点',start,target,mode);
    check(path && pathfinder.navMesh?.geometry.attributes.position.count>=path.length*2,'3D 路线',start,target,mode);
    while (c.hasRoute() && modes.length<3) {
      const leg=c.activeRoute;
      modes.push(c.getTravelMode());
      ui.onToggleAutoCruise();
      while (c.autoCruise && k<18000) {
        c.update(k++*.05,.05);
        if (c.travelMode==='car') maxAutoSpeed=Math.max(maxAutoSpeed,Math.abs(c.forwardSpeed)*3.6);
      }
      if (leg===c.activeRoute) break;
    }
    const dist=Math.hypot(c.pos.x-b.spawn[0],c.pos.z-b.spawn[1]);
    check(dist<=1.5 && !c.hasRoute() && !minimap.route && !pathfinder.navMesh,'未到达或残留导航',start,target,mode,modes,k,dist);
    const key=modes.join('>');
    stages[key]=(stages[key]||0)+1;
    if (target==='wenyuan'||start==='lake-island'&&mode==='car') {
      examples.push([start,target,key,route?.totalMeters,+dist.toFixed(2)]);
    }
    worstDistance=Math.max(worstDistance,dist);
    count++;
  }
  for (const b of points) {
    if (b.id==='gate-west') continue;
    run('gate-west',b.id,'walk');
    run('gate-west',b.id,'car');
    run(b.id,'gate-west','car');
  }
  for (const start of ['gate-west','yijiao']) for (const mode of ['walk','car','bike','fly']) {
    if (start==='gate-west'&&['walk','car'].includes(mode)) continue;
    run(start,'wenyuan',mode);
  }
  check(maxAutoSpeed<=30,'巡航超速',maxAutoSpeed);
  result.navigation={count,stages,maxAutoSpeed,worstDistance:+worstDistance.toFixed(2),examples};

  // 文苑大道长直道上长按加速，再实际制动和升降。
  ui.onClearRoute();
  c.setTravelMode('car');
  c.start([165,0,-114.5],[340,-114.5]);
  const press=(code,down)=>window.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code}));
  press('ShiftLeft',true); press('KeyW',true);
  let peak=0;
  for (let i=0;i<200;i++) {
    c.update(i*.04,.04);
    peak=Math.max(peak,c.forwardSpeed*3.6);
  }
  press('KeyW',false); press('ShiftLeft',false);
  check(peak>29.9 && peak<=30 && c.pos.x>215,'手动行驶速度或距离',peak,c.pos.x);
  press('Space',true);
  for (let i=0;i<25;i++) c.update(i*.04,.04);
  press('Space',false);
  check(!c.forwardSpeed,'无法制动',c.forwardSpeed);
  c.setTravelMode('fly');
  const altitude=[c.pos.y];
  for(const key of ['KeyE','KeyQ']) {
    press(key,true);
    for (let i=0;i<20;i++) c.update(i*.04,.04);
    press(key,false);
    altitude.push(c.pos.y);
  }
  check(altitude[1]>altitude[0]+12 && altitude[2]<altitude[1]-12,'升降异常',altitude);
  result.manual={peak,altitude};
  const gl=renderer.getContext();
  check(!gl.isContextLost() && gl.getError()===gl.NO_ERROR,'WebGL 错误或上下文丢失');
  return result;
}
