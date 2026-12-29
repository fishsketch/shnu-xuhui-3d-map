import * as THREE from 'three';
import type { TravelMode } from '../types/campus';

export class StudentAvatar {
  public readonly group = new THREE.Group();
  public readonly nightEmissiveMaterials: Array<{ mat: THREE.MeshStandardMaterial; nightIntensity: number }> = [];

  private readonly walkGroup = new THREE.Group();
  private readonly bikeGroup = new THREE.Group();
  private readonly carGroup = new THREE.Group();

  private readonly leftArm: THREE.Mesh;
  private readonly rightArm: THREE.Mesh;
  private readonly leftLeg: THREE.Mesh;
  private readonly rightLeg: THREE.Mesh;

  private readonly bikeWheels: THREE.Mesh[] = [];
  private readonly carWheels: THREE.Mesh[] = [];
  private readonly carFrontSteerPivots: THREE.Group[] = [];
  private readonly brakeLightMat: THREE.MeshStandardMaterial;

  private walkPhase = 0;

  constructor() {
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf4cfb4, roughness: 0.72 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x26201e, roughness: 0.85 });
    const hoodieMat = new THREE.MeshStandardMaterial({ color: 0x2f5f94, roughness: 0.75 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x2e3744, roughness: 0.85 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.6 });
    const bagMat = new THREE.MeshStandardMaterial({ color: 0xc9643b, roughness: 0.72 });

    // 1. 步行学生角色
    const legGeo = new THREE.BoxGeometry(0.24, 0.72, 0.24);
    legGeo.translate(0, -0.36, 0);
    this.leftLeg = new THREE.Mesh(legGeo, pantsMat);
    this.leftLeg.position.set(-0.16, 0.78, 0);
    this.leftLeg.castShadow = true;

    this.rightLeg = new THREE.Mesh(legGeo, pantsMat);
    this.rightLeg.position.set(0.16, 0.78, 0);
    this.rightLeg.castShadow = true;

    const shoeGeo = new THREE.BoxGeometry(0.26, 0.16, 0.36);
    const lShoe = new THREE.Mesh(shoeGeo, shoeMat);
    lShoe.position.set(0, -0.68, 0.05);
    this.leftLeg.add(lShoe);
    const rShoe = new THREE.Mesh(shoeGeo, shoeMat);
    rShoe.position.set(0, -0.68, 0.05);
    this.rightLeg.add(rShoe);
    this.walkGroup.add(this.leftLeg, this.rightLeg);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.78, 0.42), hoodieMat);
    torso.position.y = 1.16;
    torso.castShadow = true;
    this.walkGroup.add(torso);

    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.62, 0.28), bagMat);
    backpack.position.set(0, 1.18, -0.32);
    backpack.castShadow = true;
    this.walkGroup.add(backpack);

    const armGeo = new THREE.BoxGeometry(0.2, 0.64, 0.2);
    armGeo.translate(0, -0.28, 0);
    this.leftArm = new THREE.Mesh(armGeo, hoodieMat);
    this.leftArm.position.set(-0.44, 1.48, 0);
    this.leftArm.castShadow = true;

    this.rightArm = new THREE.Mesh(armGeo, hoodieMat);
    this.rightArm.position.set(0.44, 1.48, 0);
    this.rightArm.castShadow = true;
    this.walkGroup.add(this.leftArm, this.rightArm);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), skinMat);
    head.position.y = 1.84;
    head.castShadow = true;
    this.walkGroup.add(head);

    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.34, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
      hairMat
    );
    hair.position.set(0, 1.88, -0.02);
    this.walkGroup.add(hair);

    // 2. 原创校园共享单车 + 骑行姿态
    const bikeFrameMat = new THREE.MeshStandardMaterial({ color: 0x2d82b7, roughness: 0.4, metalness: 0.45 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.85 });
    const wheelGeo = new THREE.TorusGeometry(0.35, 0.06, 8, 18);
    wheelGeo.rotateY(Math.PI / 2);

    for (const wz of [-0.62, 0.62]) {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(0, 0.4, wz);
      w.castShadow = true;
      this.bikeGroup.add(w);
      this.bikeWheels.push(w);
    }

    const barMain = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.15), bikeFrameMat);
    barMain.position.set(0, 0.78, 0);
    this.bikeGroup.add(barMain);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.75, 6), bikeFrameMat);
    stem.position.set(0, 0.78, 0.5);
    stem.rotation.x = -0.25;
    this.bikeGroup.add(stem);

    const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.68, 6), tireMat);
    handlebar.rotation.z = Math.PI / 2;
    handlebar.position.set(0, 1.12, 0.45);
    this.bikeGroup.add(handlebar);

    const basket = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.24, 0.28),
      new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.6 })
    );
    basket.position.set(0, 0.95, 0.66);
    this.bikeGroup.add(basket);

    // 骑行中的学生上身
    const rTorso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.68, 0.36), hoodieMat);
    rTorso.position.set(0, 1.28, -0.15);
    rTorso.rotation.x = 0.28;
    rTorso.castShadow = true;
    this.bikeGroup.add(rTorso);

    const rHead = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), skinMat);
    rHead.position.set(0, 1.82, -0.02);
    rHead.castShadow = true;
    this.bikeGroup.add(rHead);

    const rHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
      hairMat
    );
    rHair.position.set(0, 1.86, -0.04);
    this.bikeGroup.add(rHair);

    // 3. 原创师大校园轿车（约 4.3m × 1.9m 真实比例，独立车轮 + 刹车尾灯 + 夜间前大灯）
    const carBodyMat = new THREE.MeshStandardMaterial({ color: 0xd9e0e8, roughness: 0.28, metalness: 0.38 });
    const carGlassMat = new THREE.MeshStandardMaterial({ color: 0x263a4d, roughness: 0.12, metalness: 0.72 });
    const carChassis = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.72, 4.3), carBodyMat);
    carChassis.position.y = 0.68;
    carChassis.castShadow = true;
    this.carGroup.add(carChassis);

    const carCabin = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.64, 2.15), carGlassMat);
    carCabin.position.set(0, 1.32, -0.18);
    carCabin.castShadow = true;
    this.carGroup.add(carCabin);

    const cWheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14);
    cWheelGeo.rotateZ(Math.PI / 2);
    for (const wz of [1.32, -1.32]) {
      for (const wx of [-0.94, 0.94]) {
        const pivot = new THREE.Group();
        pivot.position.set(wx, 0.36, wz);
        const w = new THREE.Mesh(cWheelGeo, tireMat);
        w.castShadow = true;
        pivot.add(w);
        this.carGroup.add(pivot);
        this.carWheels.push(w);
        if (wz > 0) this.carFrontSteerPivots.push(pivot);
      }
    }

    // 前大灯（夜景自动点亮）
    const headLightMat = new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: new THREE.Color(0xffe699),
      emissiveIntensity: 0.25,
    });
    this.nightEmissiveMaterials.push({ mat: headLightMat, nightIntensity: 2.8 });
    for (const lx of [-0.66, 0.66]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.1), headLightMat);
      hl.position.set(lx, 0.72, 2.16);
      this.carGroup.add(hl);
    }

    // 尾部刹车灯
    this.brakeLightMat = new THREE.MeshStandardMaterial({
      color: 0x8f1d1d,
      emissive: new THREE.Color(0xff2a1f),
      emissiveIntensity: 0.2,
    });
    for (const lx of [-0.66, 0.66]) {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.1), this.brakeLightMat);
      bl.position.set(lx, 0.76, -2.16);
      this.carGroup.add(bl);
    }

    // 软边接触阴影，在关闭实时阴影时仍能判断车轮与地面的距离。
    const mask=document.createElement('canvas');
    mask.width=mask.height=96;
    const ink=mask.getContext('2d')!;
    const g=ink.createRadialGradient(48,48,9,48,48,48);
    g.addColorStop(0,'#000c');
    g.addColorStop(.62,'#0008');
    g.addColorStop(1,'#0000');
    ink.fillStyle=g;
    ink.fillRect(0,0,96,96);
    const contact = new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(mask),transparent:true,
      opacity:.65,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-36});
    for(const [body,w,d] of [[this.carGroup,3.6,6.2],[this.bikeGroup,1.15,2.5]] as const){
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(w,d).rotateX(-Math.PI/2),contact);
      shadow.position.y=.042;
      body.add(shadow);
    }

    this.bikeGroup.visible = false;
    this.carGroup.visible = false;
    this.group.add(this.walkGroup, this.bikeGroup, this.carGroup);
  }

  public setTravelMode(mode: TravelMode): void {
    this.walkGroup.visible = mode === 'walk' || mode === 'fly';
    this.bikeGroup.visible = mode === 'bike';
    this.carGroup.visible = mode === 'car';
  }

  public updateMotion(
    dt: number,
    mode: TravelMode,
    speedMs: number,
    steerAngle: number,
    isBraking: boolean,
    isGrounded: boolean
  ): void {
    if (mode === 'bike') {
      const spin = (speedMs * dt) / 0.35;
      for (const w of this.bikeWheels) w.rotation.x += spin;
      this.bikeGroup.rotation.z = THREE.MathUtils.lerp(
        this.bikeGroup.rotation.z,
        -steerAngle * 0.28,
        Math.min(1, dt * 8)
      );
      return;
    }

    if (mode === 'car') {
      const spin = (speedMs * dt) / 0.36;
      for (const w of this.carWheels) w.rotation.x += spin;
      for (const piv of this.carFrontSteerPivots) {
        piv.rotation.y = THREE.MathUtils.lerp(piv.rotation.y, steerAngle * 0.45, Math.min(1, dt * 10));
      }
      this.brakeLightMat.emissiveIntensity = isBraking ? 2.4 : 0.25;
      return;
    }

    if (!isGrounded || mode === 'fly') {
      this.leftLeg.rotation.x = 0.42;
      this.rightLeg.rotation.x = -0.32;
      this.leftArm.rotation.x = -0.55;
      this.rightArm.rotation.x = -0.55;
      this.walkGroup.position.y = 0;
      return;
    }

    const absSpeed = Math.abs(speedMs);
    if (absSpeed > 0.3) {
      this.walkPhase += dt * (4.5 + absSpeed * 0.45);
      const swing = Math.sin(this.walkPhase) * 0.7;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.8;
      this.rightArm.rotation.x = swing * 0.8;
      this.walkGroup.position.y = Math.abs(Math.cos(this.walkPhase)) * 0.08;
    } else {
      this.walkPhase += dt * 2.0;
      this.leftLeg.rotation.x *= 0.8;
      this.rightLeg.rotation.x *= 0.8;
      this.leftArm.rotation.x *= 0.8;
      this.rightArm.rotation.x *= 0.8;
      this.walkGroup.position.y = Math.sin(this.walkPhase) * 0.02;
    }
  }
}
