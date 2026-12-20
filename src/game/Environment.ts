import * as THREE from 'three';
import { PALETTE } from './config';

interface FloatingProp {
  mesh: THREE.Object3D;
  baseY: number;
  bobAmp: number;
  bobSpeed: number;
  phase: number;
  rotSpeedX: number;
  rotSpeedY: number;
}

export class Environment {
  public readonly group = new THREE.Group();
  public readonly sunLight: THREE.DirectionalLight;
  private readonly floatingProps: FloatingProp[] = [];
  private time = 0;

  constructor(scene: THREE.Scene) {
    scene.fog = new THREE.FogExp2(PALETTE.fogColor, 0.00145);

    this.buildSkyDome();
    this.buildSun();

    // Rich three-point daylight lighting for crisp low-poly facet readability
    const hemiLight = new THREE.HemisphereLight(0xaedbff, 0xf2a878, 1.05);
    this.group.add(hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4df, 2.15);
    this.sunLight.position.set(110, 145, 75);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 360;
    const d = 110;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Subtle cool sky rim fill from opposite side for dramatic contrast
    const rimLight = new THREE.DirectionalLight(0x66bfff, 0.65);
    rimLight.position.set(-120, 60, -110);
    this.group.add(rimLight);

    this.buildLowerCloudSea();
    this.buildAbstractArchitecture();
    scene.add(this.group);
  }

  private buildSkyDome(): void {
    const skyGeo = new THREE.SphereGeometry(820, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color(PALETTE.skyZenith) },
        uMid: { value: new THREE.Color(PALETTE.skyMid) },
        uHorizon: { value: new THREE.Color(PALETTE.skyHorizon) },
        uBottom: { value: new THREE.Color(PALETTE.skyBottom) },
        uSunDir: { value: new THREE.Vector3(0.45, 0.24, -0.86).normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uBottom;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;

        void main() {
          float h = vWorldDir.y;
          vec3 col;
          if (h >= 0.0) {
            float t1 = smoothstep(0.0, 0.28, h);
            float t2 = smoothstep(0.22, 0.85, h);
            col = mix(uHorizon, uMid, t1);
            col = mix(col, uZenith, t2);
          } else {
            float tb = smoothstep(0.0, -0.45, h);
            col = mix(uHorizon, uBottom, tb);
          }

          // Warm atmospheric sun glow near horizon
          float sunAmt = max(dot(normalize(vWorldDir), uSunDir), 0.0);
          col += vec3(1.0, 0.78, 0.52) * pow(sunAmt, 14.0) * 0.48;
          col += vec3(1.0, 0.96, 0.84) * smoothstep(0.9965, 0.9992, sunAmt) * 0.95;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(skyGeo, skyMat);
    this.group.add(dome);
  }

  private buildSun(): void {
    // Bold stylized low-poly halo ring around the distant horizon sun direction
    const sunDir = new THREE.Vector3(0.45, 0.24, -0.86).normalize();
    const haloRing = new THREE.Mesh(
      new THREE.TorusGeometry(62, 1.6, 8, 48),
      new THREE.MeshBasicMaterial({
        color: 0xffebd1,
        transparent: true,
        opacity: 0.28,
      }),
    );
    haloRing.position.copy(sunDir.clone().multiplyScalar(540));
    haloRing.lookAt(0, 0, 0);
    this.group.add(haloRing);
  }

  private buildLowerCloudSea(): void {
    // Layered minimalist geometric cloud sea far below the suspended track
    const seaGeo = new THREE.PlaneGeometry(1600, 1600, 48, 48);
    const pos = seaGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const wave =
        Math.sin(x * 0.012) * Math.cos(y * 0.012) * 8.5 +
        Math.sin(x * 0.029 + y * 0.018) * 3.8;
      pos.setZ(i, wave);
    }
    seaGeo.computeVertexNormals();

    const seaMat = new THREE.MeshStandardMaterial({
      color: 0xf4cfb0,
      roughness: 0.92,
      metalness: 0.02,
      flatShading: true,
    });
    const sea = new THREE.Mesh(seaGeo, seaMat);
    sea.rotation.x = -Math.PI * 0.5;
    sea.position.y = -48;
    this.group.add(sea);

    // Subtle geometric grid overlay far below for crisp spatial depth & speed reference
    const grid = new THREE.GridHelper(900, 36, 0x3b6ba8, 0x5c8ab5);
    grid.position.y = -36;
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const m of gridMats) {
      m.transparent = true;
      m.opacity = 0.22;
    }
    this.group.add(grid);
  }

  private buildAbstractArchitecture(): void {
    const materials = [
      new THREE.MeshStandardMaterial({ color: PALETTE.monoLight, roughness: 0.55, metalness: 0.08, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: PALETTE.monoCoral, roughness: 0.48, metalness: 0.08, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: PALETTE.monoTeal, roughness: 0.46, metalness: 0.14, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: PALETTE.monoCobalt, roughness: 0.52, metalness: 0.16, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: PALETTE.monoGold, roughness: 0.42, metalness: 0.22, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: PALETTE.monoSlate, roughness: 0.58, metalness: 0.2, flatShading: true }),
    ];

    // 1. Monumental distant framing towers around the circuit perimeter
    const towerPlacements: Array<{ x: number; z: number; h: number; r: number; m: number; ry: number }> = [
      { x: -115, z: -135, h: 120, r: 16, m: 0, ry: 0.3 },
      { x: -140, z: -30, h: 86, r: 12, m: 3, ry: 0.8 },
      { x: -112, z: 128, h: 108, r: 14, m: 2, ry: 0.4 },
      { x: 25, z: 215, h: 135, r: 18, m: 0, ry: 0.1 },
      { x: 185, z: 180, h: 112, r: 15, m: 1, ry: 0.6 },
      { x: 255, z: 45, h: 145, r: 19, m: 5, ry: 0.2 },
      { x: 265, z: -98, h: 128, r: 16, m: 0, ry: 0.9 },
      { x: 185, z: -225, h: 152, r: 20, m: 3, ry: 0.5 },
      { x: 52, z: -245, h: 118, r: 15, m: 2, ry: 0.7 },
      { x: -72, z: -220, h: 96, r: 13, m: 4, ry: 0.2 },
    ];

    for (const t of towerPlacements) {
      const tower = new THREE.Group();
      const main = new THREE.Mesh(
        new THREE.BoxGeometry(t.r, t.h, t.r * 0.85),
        materials[t.m],
      );
      main.position.y = t.h * 0.5 - 52;
      tower.add(main);

      // Clean geometric crown slab on top
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(t.r * 1.18, 4.5, t.r * 1.02),
        materials[(t.m + 1) % materials.length],
      );
      cap.position.y = t.h - 52 + 2.5;
      tower.add(cap);

      tower.position.set(t.x, 0, t.z);
      tower.rotation.y = t.ry;
      this.group.add(tower);
    }

    // 2. Signature giant tilted geometric rings floating in the sky near the track
    const ringSpecs = [
      { x: 72, y: 24, z: -32, radius: 34, tube: 1.8, rx: 0.38, ry: 0.55, rz: 0.2, m: 1 },
      { x: -58, y: 28, z: -72, radius: 22, tube: 1.3, rx: -0.35, ry: 0.2, rz: 0.48, m: 2 },
      { x: 205, y: 32, z: -18, radius: 28, tube: 1.5, rx: 0.22, ry: -0.6, rz: -0.3, m: 4 },
      { x: 64, y: 38, z: 168, radius: 30, tube: 1.6, rx: -0.2, ry: 0.35, rz: 0.25, m: 0 },
    ];

    for (let i = 0; i < ringSpecs.length; i++) {
      const rs = ringSpecs[i];
      const mesh = new THREE.Mesh(
        new THREE.TorusGeometry(rs.radius, rs.tube, 6, 36),
        materials[rs.m],
      );
      mesh.position.set(rs.x, rs.y, rs.z);
      mesh.rotation.set(rs.rx, rs.ry, rs.rz);
      this.group.add(mesh);

      this.floatingProps.push({
        mesh,
        baseY: rs.y,
        bobAmp: 2.2,
        bobSpeed: 0.32 + i * 0.08,
        phase: i * 1.4,
        rotSpeedX: 0.04 * (i % 2 === 0 ? 1 : -1),
        rotSpeedY: 0.075 * (i % 2 === 0 ? 1 : -1),
      });
    }

    // 3. Playful center-courtyard sculptural centerpiece inside the track loop!
    const centerX = 72;
    const centerZ = -18;
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(11.5, 0), materials[4]);
    core.position.set(centerX, 20, centerZ);
    core.castShadow = true;
    this.group.add(core);
    this.floatingProps.push({
      mesh: core,
      baseY: 20,
      bobAmp: 3.0,
      bobSpeed: 0.55,
      phase: 0.5,
      rotSpeedX: 0.14,
      rotSpeedY: 0.22,
    });

    // Stepped courtyard floating island platform beneath centerpiece
    const islandTop = new THREE.Mesh(new THREE.CylinderGeometry(28, 22, 6, 6), materials[0]);
    islandTop.position.set(centerX, -18, centerZ);
    this.group.add(islandTop);
    const islandMid = new THREE.Mesh(new THREE.CylinderGeometry(20, 10, 18, 6), materials[3]);
    islandMid.position.set(centerX, -30, centerZ);
    this.group.add(islandMid);
    const islandTip = new THREE.Mesh(new THREE.ConeGeometry(10, 16, 6), materials[1]);
    islandTip.rotation.x = Math.PI;
    islandTip.position.set(centerX, -47, centerZ);
    this.group.add(islandTip);

    // 4. Scattered floating prisms around outer skyline for rich parallax while driving
    const prismSpecs: Array<{ x: number; y: number; z: number; s: number; m: number; shape: 'octa' | 'box' | 'tetra' }> = [
      { x: -46, y: 18, z: -18, s: 4.5, m: 1, shape: 'octa' },
      { x: -62, y: 4, z: 32, s: 5.5, m: 4, shape: 'box' },
      { x: 52, y: 14, z: -178, s: 6.2, m: 2, shape: 'tetra' },
      { x: 186, y: 22, z: -158, s: 5.8, m: 1, shape: 'octa' },
      { x: 208, y: 12, z: 96, s: 6.8, m: 0, shape: 'box' },
      { x: 122, y: 24, z: 148, s: 4.9, m: 2, shape: 'octa' },
      { x: -42, y: 20, z: 128, s: 5.6, m: 4, shape: 'tetra' },
      { x: 20, y: 34, z: -84, s: 4.2, m: 0, shape: 'octa' },
      { x: 108, y: 30, z: -64, s: 3.8, m: 1, shape: 'tetra' },
      { x: 102, y: 26, z: 42, s: 4.4, m: 2, shape: 'box' },
    ];

    for (let i = 0; i < prismSpecs.length; i++) {
      const p = prismSpecs[i];
      let geo: THREE.BufferGeometry;
      if (p.shape === 'octa') {
        geo = new THREE.OctahedronGeometry(p.s, 0);
      } else if (p.shape === 'tetra') {
        geo = new THREE.TetrahedronGeometry(p.s * 1.15, 0);
      } else {
        geo = new THREE.BoxGeometry(p.s, p.s * 1.5, p.s);
      }
      const mesh = new THREE.Mesh(geo, materials[p.m]);
      mesh.position.set(p.x, p.y, p.z);
      mesh.rotation.set(i * 0.5, i * 0.8, i * 0.3);
      this.group.add(mesh);

      this.floatingProps.push({
        mesh,
        baseY: p.y,
        bobAmp: 1.8 + (i % 3) * 0.9,
        bobSpeed: 0.45 + (i % 4) * 0.14,
        phase: i * 0.9,
        rotSpeedX: 0.12 * (i % 2 === 0 ? 1 : -1),
        rotSpeedY: 0.18 * (i % 3 === 0 ? -1 : 1),
      });
    }
  }

  public update(dt: number, focusTarget: THREE.Vector3): void {
    this.time += dt;

    // Keep shadow frustum centered around the car for crisp close-up car shadows everywhere!
    this.sunLight.position.set(focusTarget.x + 85, focusTarget.y + 120, focusTarget.z + 65);
    this.sunLight.target.position.copy(focusTarget);

    for (const p of this.floatingProps) {
      p.mesh.position.y = p.baseY + Math.sin(this.time * p.bobSpeed + p.phase) * p.bobAmp;
      p.mesh.rotation.x += p.rotSpeedX * dt;
      p.mesh.rotation.y += p.rotSpeedY * dt;
    }
  }
}
