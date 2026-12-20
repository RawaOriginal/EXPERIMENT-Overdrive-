import * as THREE from 'three';
import { PALETTE, VEHICLE_CONFIG } from './config';

export interface WheelRig {
  mount: THREE.Group;
  steerPivot: THREE.Group;
  spinMesh: THREE.Group;
  isFront: boolean;
  restLocalPos: THREE.Vector3;
}

export class CarModel {
  public readonly root = new THREE.Group();
  public readonly bodyGroup = new THREE.Group();
  public readonly wheels: WheelRig[] = [];

  private readonly brakeLightMat: THREE.MeshStandardMaterial;
  private readonly reverseLightMat: THREE.MeshStandardMaterial;
  private readonly wheelSpinAngles = [0, 0, 0, 0];
  private readonly baseBodyY = -0.16;

  constructor() {
    this.bodyGroup.position.y = this.baseBodyY;
    this.root.add(this.bodyGroup);

    const primaryMat = new THREE.MeshStandardMaterial({
      color: PALETTE.carPrimary,
      roughness: 0.36,
      metalness: 0.14,
      flatShading: true,
    });
    const secondaryMat = new THREE.MeshStandardMaterial({
      color: PALETTE.carSecondary,
      roughness: 0.34,
      metalness: 0.12,
      flatShading: true,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: PALETTE.carTrim,
      roughness: 0.62,
      metalness: 0.28,
      flatShading: true,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: PALETTE.carGlass,
      roughness: 0.14,
      metalness: 0.72,
      flatShading: true,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: PALETTE.carAccent,
      emissive: PALETTE.carAccent,
      emissiveIntensity: 0.65,
      roughness: 0.25,
    });
    const headlightMat = new THREE.MeshStandardMaterial({
      color: PALETTE.carHeadlight,
      emissive: PALETTE.carHeadlight,
      emissiveIntensity: 1.25,
      roughness: 0.2,
    });
    this.brakeLightMat = new THREE.MeshStandardMaterial({
      color: PALETTE.carTaillight,
      emissive: PALETTE.carTaillight,
      emissiveIntensity: 0.55,
      roughness: 0.25,
    });
    this.reverseLightMat = new THREE.MeshStandardMaterial({
      color: 0xeef6ff,
      emissive: 0xffffff,
      emissiveIntensity: 0.0,
      roughness: 0.2,
    });

    this.buildChassis(primaryMat, secondaryMat, trimMat, glassMat, accentMat, headlightMat);
    this.buildWheels();
  }

  private buildChassis(
    primaryMat: THREE.MeshStandardMaterial,
    secondaryMat: THREE.MeshStandardMaterial,
    trimMat: THREE.MeshStandardMaterial,
    glassMat: THREE.MeshStandardMaterial,
    accentMat: THREE.MeshStandardMaterial,
    headlightMat: THREE.MeshStandardMaterial,
  ): void {
    // 1. Sculpted wedge lower body profile extruded along X
    // Profile coordinates: x = forward/back (-2.05 = rear? We'll rotate so front points -Z)
    // Using shape (x = -z so after rotateY(PI/2): shape x -> -z, shape y -> +y).
    const bodyShape = new THREE.Shape();
    bodyShape.moveTo(-2.02, 0.08); // rear lower diffuser edge
    bodyShape.lineTo(1.96, 0.06); // front lower chin
    bodyShape.lineTo(2.08, 0.24); // front nose point
    bodyShape.lineTo(1.94, 0.54); // front hood lip
    bodyShape.lineTo(0.92, 0.68); // hood base
    bodyShape.lineTo(0.28, 1.12); // windshield top
    bodyShape.lineTo(-0.78, 1.12); // roof rear
    bodyShape.lineTo(-1.58, 0.78); // fastback slope
    bodyShape.lineTo(-2.05, 0.70); // rear ducktail lip
    bodyShape.lineTo(-2.08, 0.34); // rear fascia
    bodyShape.closePath();

    const bodyWidth = 1.66;
    const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
      depth: bodyWidth,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    // Center extrusion along Z, then rotate +90deg around Y so shape +X -> world -Z (front!)
    bodyGeo.translate(0, 0, -bodyWidth * 0.5);
    bodyGeo.rotateY(Math.PI * 0.5);
    bodyGeo.computeVertexNormals();

    const bodyMesh = new THREE.Mesh(bodyGeo, primaryMat);
    bodyMesh.position.y = -0.18;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    this.bodyGroup.add(bodyMesh);

    // 2. Dark graphite lower underbody, front splitter & rear diffuser
    const underTray = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.16, 4.1), trimMat);
    underTray.position.set(0, -0.09, 0.02);
    underTray.castShadow = true;
    underTray.receiveShadow = true;
    this.bodyGroup.add(underTray);

    const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.06, 0.44), trimMat);
    splitter.position.set(0, -0.12, -2.04);
    this.bodyGroup.add(splitter);

    const splitterLip = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.03, 0.08), accentMat);
    splitterLip.position.set(0, -0.09, -2.23);
    this.bodyGroup.add(splitterLip);

    // Side skirts
    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 2.02), trimMat);
      skirt.position.set(side * 0.92, -0.06, 0.02);
      this.bodyGroup.add(skirt);

      const mudflap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.05), secondaryMat);
      mudflap.position.set(side * 0.96, -0.08, 1.66);
      this.bodyGroup.add(mudflap);
    }

    // Rear diffuser with vertical fins
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.18, 0.26), trimMat);
    diffuser.position.set(0, -0.06, 2.02);
    this.bodyGroup.add(diffuser);
    for (const fx of [-0.52, -0.26, 0, 0.26, 0.52]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.28), trimMat);
      fin.position.set(fx, -0.06, 2.08);
      this.bodyGroup.add(fin);
    }

    // Twin exhaust tips
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0xc2cbd4,
      roughness: 0.28,
      metalness: 0.85,
    });
    for (const ex of [-0.42, 0.42]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.24, 8), metalMat);
      pipe.rotation.x = Math.PI * 0.5;
      pipe.position.set(ex, -0.02, 2.13);
      this.bodyGroup.add(pipe);
    }

    // 3. Flared rally wheel arches (gives unmistakable wide-body rally stance!)
    const archConfigs = [
      { x: -0.9, z: -1.36, w: 0.28, l: 0.96 },
      { x: 0.9, z: -1.36, w: 0.28, l: 0.96 },
      { x: -0.94, z: 1.32, w: 0.32, l: 1.04 },
      { x: 0.94, z: 1.32, w: 0.32, l: 1.04 },
    ];
    for (const a of archConfigs) {
      const fender = new THREE.Mesh(new THREE.BoxGeometry(a.w, 0.28, a.l), primaryMat);
      fender.position.set(a.x, 0.25, a.z);
      fender.castShadow = true;
      fender.receiveShadow = true;
      this.bodyGroup.add(fender);

      const archTop = new THREE.Mesh(new THREE.BoxGeometry(a.w + 0.04, 0.06, a.l * 0.82), trimMat);
      archTop.position.set(a.x, 0.12, a.z);
      this.bodyGroup.add(archTop);
    }

    // 4. Bold vermilion racing stripes across hood, roof & rear deck
    const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.035, 1.0), secondaryMat);
    hoodStripe.position.set(0, 0.46, -1.42);
    hoodStripe.rotation.x = -0.14;
    this.bodyGroup.add(hoodStripe);

    const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 1.08), secondaryMat);
    roofStripe.position.set(0, 0.995, 0.25);
    this.bodyGroup.add(roofStripe);

    const rearStripe = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.78), secondaryMat);
    rearStripe.position.set(0, 0.72, 1.48);
    rearStripe.rotation.x = 0.34;
    this.bodyGroup.add(rearStripe);

    // Side accent slash stripes
    for (const side of [-1, 1]) {
      const sideSlash = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 1.7), secondaryMat);
      sideSlash.position.set(side * 0.915, 0.22, -0.02);
      sideSlash.rotation.x = 0.06;
      this.bodyGroup.add(sideSlash);

      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.11, 0.14), trimMat);
      mirror.position.set(side * 0.94, 0.62, -0.58);
      this.bodyGroup.add(mirror);
    }

    // 5. Recessed tinted glasshouse canopy (windshield, side windows, rear louvers)
    // Note: negative rotation.x pitches the rear (+Z) edge UP toward the roof
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.05, 0.8), glassMat);
    windshield.position.set(0, 0.78, -0.61);
    windshield.rotation.x = -0.62;
    this.bodyGroup.add(windshield);

    const sideWindowGeo = new THREE.BoxGeometry(1.78, 0.25, 0.88);
    const sideWindows = new THREE.Mesh(sideWindowGeo, glassMat);
    sideWindows.position.set(0, 0.77, 0.24);
    this.bodyGroup.add(sideWindows);

    // Rear louver slats (classic rally nod, positive rotation.x slopes down toward rear +Z)
    for (let i = 0; i < 4; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.035, 0.13), trimMat);
      slat.position.set(0, 0.88 - i * 0.072, 0.94 + i * 0.18);
      slat.rotation.x = 0.28;
      this.bodyGroup.add(slat);
    }

    // Roof air scoop
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.11, 0.42), trimMat);
    scoop.position.set(0, 1.03, 0.04);
    this.bodyGroup.add(scoop);

    // 6. Signature twin-pillar angular rally wing
    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.08, 0.42), secondaryMat);
    wingBlade.position.set(0, 1.08, 1.88);
    wingBlade.rotation.x = -0.10;
    wingBlade.castShadow = true;
    this.bodyGroup.add(wingBlade);

    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 0.26), trimMat);
      pillar.position.set(side * 0.62, 0.82, 1.86);
      pillar.rotation.x = 0.18;
      pillar.castShadow = true;
      this.bodyGroup.add(pillar);

      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.54), trimMat);
      endplate.position.set(side * 0.97, 1.05, 1.9);
      endplate.castShadow = true;
      this.bodyGroup.add(endplate);
    }

    // 7. Front LED headlight bar & rally quad light pod
    const frontBar = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.07, 0.06), headlightMat);
    frontBar.position.set(0, 0.3, -2.07);
    this.bodyGroup.add(frontBar);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.18, 0.08), trimMat);
    grille.position.set(0, 0.08, -2.05);
    this.bodyGroup.add(grille);

    // Rally hood light pod (4 round lamps in a sleek pod)
    const podBar = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.14, 0.18), trimMat);
    podBar.position.set(0, 0.42, -1.78);
    this.bodyGroup.add(podBar);
    for (const lx of [-0.32, -0.11, 0.11, 0.32]) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.05, 10), headlightMat);
      lamp.rotation.x = Math.PI * 0.5;
      lamp.position.set(lx, 0.42, -1.87);
      this.bodyGroup.add(lamp);
    }

    // 8. Rear brake light bar & reverse lamps
    const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.18, 0.08), trimMat);
    tailHousing.position.set(0, 0.42, 2.06);
    this.bodyGroup.add(tailHousing);

    const brakeBar = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.085, 0.05), this.brakeLightMat);
    brakeBar.position.set(0, 0.44, 2.1);
    this.bodyGroup.add(brakeBar);

    for (const rx of [-0.46, 0.46]) {
      const revLamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.045, 0.04), this.reverseLightMat);
      revLamp.position.set(rx, 0.36, 2.1);
      this.bodyGroup.add(revLamp);
    }
  }

  private buildWheels(): void {
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x1a1e26,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: PALETTE.carRim,
      roughness: 0.28,
      metalness: 0.65,
      flatShading: true,
    });
    const hubMat = new THREE.MeshStandardMaterial({
      color: PALETTE.carCaliper,
      roughness: 0.35,
      metalness: 0.4,
    });

    const r = VEHICLE_CONFIG.wheelRadius;
    const width = 0.33;

    for (const wp of VEHICLE_CONFIG.wheelPositions) {
      const mount = new THREE.Group();
      const restLocalPos = new THREE.Vector3(wp.x, wp.y - VEHICLE_CONFIG.suspensionRestLength, wp.z);
      mount.position.copy(restLocalPos);

      const steerPivot = new THREE.Group();
      const spinMesh = new THREE.Group();

      // Chunky low-poly rally tire (14 segments for crisp faceted character)
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, width, 14), tireMat);
      tire.rotation.z = Math.PI * 0.5;
      tire.castShadow = true;
      tire.receiveShadow = true;
      spinMesh.add(tire);

      // Alloy rim dish
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, width + 0.025, 10), rimMat);
      rim.rotation.z = Math.PI * 0.5;
      spinMesh.add(rim);

      // 5 geometric spokes so rotation is clearly visible!
      const sideSign = wp.x < 0 ? -1 : 1;
      for (let s = 0; s < 5; s++) {
        const angle = (s / 5) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, r * 0.58, 0.07), rimMat);
        spoke.position.set(
          sideSign * (width * 0.5 + 0.01),
          Math.cos(angle) * r * 0.27,
          Math.sin(angle) * r * 0.27,
        );
        spoke.rotation.x = angle;
        spinMesh.add(spoke);
      }

      // Vermilion center-lock hub nut
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.16, r * 0.16, width + 0.055, 6), hubMat);
      hub.rotation.z = Math.PI * 0.5;
      spinMesh.add(hub);

      steerPivot.add(spinMesh);
      mount.add(steerPivot);
      this.root.add(mount);

      this.wheels.push({
        mount,
        steerPivot,
        spinMesh,
        isFront: wp.isFront,
        restLocalPos,
      });
    }
  }

  public updateVisuals(
    dt: number,
    steerAngle: number,
    forwardSpeedMs: number,
    wheelCompressions: number[],
    isBraking: boolean,
    isReversing: boolean,
    bodyPitch = 0,
    bodyRoll = 0,
    bodyHeave = 0,
  ): void {
    const r = VEHICLE_CONFIG.wheelRadius;
    const angularDelta = (forwardSpeedMs / r) * dt;

    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      const wp = VEHICLE_CONFIG.wheelPositions[i];
      const compression = wheelCompressions[i] ?? 0;

      // Move wheel smoothly vertically so tire contact patch matches raycast hit exactly
      w.mount.position.y = wp.y - VEHICLE_CONFIG.suspensionRestLength + compression;

      if (w.isFront) {
        w.steerPivot.rotation.y = -steerAngle;
      }

      // Negative X rotation rolls forward along -Z
      this.wheelSpinAngles[i] -= angularDelta;
      w.spinMesh.rotation.x = this.wheelSpinAngles[i];
    }

    // Dynamic chassis weight transfer (squat/dive pitch, cornering roll, landing heave)
    this.bodyGroup.rotation.x = bodyPitch;
    this.bodyGroup.rotation.z = bodyRoll;
    this.bodyGroup.position.y = this.baseBodyY + bodyHeave;

    this.brakeLightMat.emissiveIntensity = isBraking ? 2.6 : 0.45;
    this.reverseLightMat.emissiveIntensity = isReversing ? 1.8 : 0.0;
  }
}
