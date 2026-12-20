import * as THREE from 'three';
import { PALETTE, TRACK_CONFIG } from './config';
import type { PhysicsWorld } from './PhysicsWorld';

export interface TrackFrame {
  index: number;
  t: number; // 0..1 normalized
  distance: number; // meters along track
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  up: THREE.Vector3;
  right: THREE.Vector3;
  bankAngle: number;
  curvature: number; // + right turn, - left turn
}

export interface BuiltTrack {
  group: THREE.Group;
  frames: TrackFrame[];
  totalLength: number;
  spawnPosition: THREE.Vector3;
  spawnQuaternion: THREE.Quaternion;
  findNearestFrame(point: THREE.Vector3, hintIndex?: number): TrackFrame;
  getFrameAtT(t: number): TrackFrame;
}

class MeshAccumulator {
  public readonly positions: number[] = [];
  public readonly normals: number[] = [];
  public readonly uvs: number[] = [];
  public readonly indices: number[] = [];

  public addVertex(x: number, y: number, z: number, nx = 0, ny = 1, nz = 0, u = 0, v = 0): number {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    return idx;
  }

  public addQuad(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
  ): void {
    const ab = new THREE.Vector3().subVectors(b, a);
    const ac = new THREE.Vector3().subVectors(c, a);
    const normal = new THREE.Vector3().crossVectors(ab, ac).normalize();

    const ia = this.addVertex(a.x, a.y, a.z, normal.x, normal.y, normal.z, u0, v0);
    const ib = this.addVertex(b.x, b.y, b.z, normal.x, normal.y, normal.z, u1, v0);
    const ic = this.addVertex(c.x, c.y, c.z, normal.x, normal.y, normal.z, u0, v1);
    const id = this.addVertex(d.x, d.y, d.z, normal.x, normal.y, normal.z, u1, v1);

    this.indices.push(ia, ib, ic, ib, id, ic);
  }

  public toBufferGeometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setIndex(this.indices);
    return geo;
  }

  public toPhysicsBuffers(): { vertices: Float32Array; indices: Uint32Array } {
    return {
      vertices: new Float32Array(this.positions),
      indices: new Uint32Array(this.indices),
    };
  }
}

function createRoadTexture(): THREE.CanvasTexture {
  const width = 512;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Base slate asphalt
  ctx.fillStyle = PALETTE.roadBase;
  ctx.fillRect(0, 0, width, height);

  // Subtle geometric surface grain for speed perception
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * width;
    const y = Math.random() * height;
    const shade = 36 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgba(${shade + 12}, ${shade + 18}, ${shade + 28}, 0.28)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle lateral expansion seams (gives great sensation of velocity)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, height * 0.5);
  ctx.lineTo(width, height * 0.5);
  ctx.stroke();

  // Subtle outer shoulder tint
  ctx.fillStyle = 'rgba(18, 24, 34, 0.35)';
  ctx.fillRect(0, 0, 38, height);
  ctx.fillRect(width - 38, 0, 38, height);

  // Crisp alabaster edge stripes
  ctx.fillStyle = PALETTE.roadEdge;
  ctx.fillRect(34, 0, 10, height);
  ctx.fillRect(width - 44, 0, 10, height);

  // Subtle teal micro-guide stripes inside edges
  ctx.fillStyle = 'rgba(22, 210, 199, 0.32)';
  ctx.fillRect(52, 0, 4, height);
  ctx.fillRect(width - 56, 0, 4, height);

  // Clean dashed center line
  ctx.fillStyle = PALETTE.roadCenter;
  const dashCount = 2;
  const step = height / dashCount;
  for (let i = 0; i < dashCount; i++) {
    ctx.fillRect(width * 0.5 - 5, i * step + step * 0.14, 10, step * 0.44);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createStartStripTexture(): THREE.CanvasTexture {
  const width = 512;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const cols = 16;
  const rows = 4;
  const cw = width / cols;
  const ch = height / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f4f1ea' : '#1b222e';
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }

  // Vermilion leading bar
  ctx.fillStyle = '#ff5530';
  ctx.fillRect(0, 0, width, 12);
  ctx.fillRect(0, height - 12, width, 12);

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createGantryBannerTexture(label: string, accentHex: string): THREE.CanvasTexture {
  const width = 1024;
  const height = 192;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#18202c';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, width, 16);
  ctx.fillRect(0, height - 16, width, 16);

  // Diagonal geometric side slashes
  ctx.fillStyle = accentHex;
  for (let i = 0; i < 3; i++) {
    const x = 32 + i * 34;
    ctx.beginPath();
    ctx.moveTo(x, height - 32);
    ctx.lineTo(x + 18, height - 32);
    ctx.lineTo(x + 42, 32);
    ctx.lineTo(x + 24, 32);
    ctx.closePath();
    ctx.fill();

    const rx = width - 32 - i * 34;
    ctx.beginPath();
    ctx.moveTo(rx, 32);
    ctx.lineTo(rx - 18, 32);
    ctx.lineTo(rx - 42, height - 32);
    ctx.lineTo(rx - 24, height - 32);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#f6f3ed';
  ctx.font = '800 84px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, width * 0.5, height * 0.53);

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createChevronTexture(): THREE.CanvasTexture {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1b222e';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#ff5a36';
  ctx.beginPath();
  ctx.moveTo(42, 16);
  ctx.lineTo(118, 16);
  ctx.lineTo(186, 64);
  ctx.lineTo(118, 112);
  ctx.lineTo(42, 112);
  ctx.lineTo(110, 64);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#f6f3ed';
  ctx.beginPath();
  ctx.moveTo(150, 16);
  ctx.lineTo(192, 16);
  ctx.lineTo(240, 64);
  ctx.lineTo(192, 112);
  ctx.lineTo(150, 112);
  ctx.lineTo(198, 64);
  ctx.closePath();
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildSplineFrames(): { frames: TrackFrame[]; totalLength: number } {
  // Original flowing suspended circuit ("Helix Ridge") — wide sweepers, elevation crests,
  // dipping S-bends, and a flat launch straight heading -Z through (0, 0, 0).
  const controlPoints = [
    new THREE.Vector3(0, 0, 34),
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -56),
    new THREE.Vector3(24, 3.2, -110),
    new THREE.Vector3(74, 7.8, -138),
    new THREE.Vector3(128, 9.2, -116),
    new THREE.Vector3(154, 4.6, -64),
    new THREE.Vector3(128, -1.8, -12),
    new THREE.Vector3(148, -3.2, 46),
    new THREE.Vector3(114, 0.8, 98),
    new THREE.Vector3(56, 3.4, 120),
    new THREE.Vector3(6, 1.2, 96),
    new THREE.Vector3(-4, 0.2, 62),
  ];

  const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'centripetal', 0.5);
  const count = TRACK_CONFIG.segments;
  const worldUp = new THREE.Vector3(0, 1, 0);

  const positions: THREE.Vector3[] = [];
  const tangents: THREE.Vector3[] = [];
  const distances: number[] = [];

  let accumDist = 0;
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const p = curve.getPointAt(t);
    positions.push(p);
    if (i > 0) {
      accumDist += p.distanceTo(positions[i - 1]);
    }
    distances.push(accumDist);
  }
  const totalLength = accumDist + positions[0].distanceTo(positions[count - 1]);

  for (let i = 0; i < count; i++) {
    const prev = positions[(i - 1 + count) % count];
    const next = positions[(i + 1) % count];
    tangents.push(new THREE.Vector3().subVectors(next, prev).normalize());
  }

  // Raw signed horizontal curvature (+ = curving right, - = curving left)
  const rawCurvature = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const tPrev = tangents[(i - 2 + count) % count];
    const tCurr = tangents[i];
    const tNext = tangents[(i + 2) % count];
    const ds = totalLength * (4 / count);
    const rightFlat = new THREE.Vector3().crossVectors(tCurr, worldUp).normalize();
    const dt = new THREE.Vector3().subVectors(tNext, tPrev);
    rawCurvature[i] = dt.dot(rightFlat) / Math.max(ds, 0.001);
  }

  // Smooth curvature so banking transitions feel silky
  const smoothCurvature = new Float32Array(count);
  const windowRadius = 7;
  for (let i = 0; i < count; i++) {
    let sum = 0;
    let weightSum = 0;
    for (let k = -windowRadius; k <= windowRadius; k++) {
      const w = windowRadius + 1 - Math.abs(k);
      sum += rawCurvature[(i + k + count) % count] * w;
      weightSum += w;
    }
    smoothCurvature[i] = sum / weightSum;
  }

  const frames: TrackFrame[] = [];
  for (let i = 0; i < count; i++) {
    const tangent = tangents[i];
    const right0 = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
    const baseUp = new THREE.Vector3().crossVectors(right0, tangent).normalize();

    const curvature = smoothCurvature[i];
    // Gently damp banking near the straight start/finish region
    const t = i / count;
    const bankAngle = THREE.MathUtils.clamp(
      curvature * TRACK_CONFIG.bankFactor,
      -TRACK_CONFIG.maxBankAngle,
      TRACK_CONFIG.maxBankAngle,
    );

    const up = baseUp
      .clone()
      .multiplyScalar(Math.cos(bankAngle))
      .addScaledVector(right0, Math.sin(bankAngle))
      .normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();

    frames.push({
      index: i,
      t,
      distance: distances[i],
      position: positions[i],
      tangent,
      up,
      right,
      bankAngle,
      curvature,
    });
  }

  return { frames, totalLength };
}

function pointAtOffset(frame: TrackFrame, rightOffset: number, upOffset: number): THREE.Vector3 {
  return frame.position
    .clone()
    .addScaledVector(frame.right, rightOffset)
    .addScaledVector(frame.up, upOffset);
}

function buildArchGantry(
  frame: TrackFrame,
  halfSpan: number,
  height: number,
  bannerText: string,
  accentColor: number,
  accentHex: string,
  isStart: boolean,
): THREE.Group {
  const group = new THREE.Group();
  const basis = new THREE.Matrix4().makeBasis(frame.right, frame.up, frame.tangent.clone().negate());
  group.position.copy(frame.position);
  group.quaternion.setFromRotationMatrix(basis);

  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0xece8df,
    roughness: 0.45,
    metalness: 0.15,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1c2432,
    roughness: 0.5,
    metalness: 0.35,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.55,
    roughness: 0.3,
  });

  const legWidth = 1.05;
  const legDepth = isStart ? 1.55 : 0.9;

  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(legWidth, height, legDepth), pillarMat);
    leg.position.set(side * (halfSpan + legWidth * 0.45), height * 0.5 - 0.5, 0);
    leg.castShadow = true;
    leg.receiveShadow = true;
    group.add(leg);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(legWidth + 0.12, 0.7, legDepth + 0.12), accentMat);
    stripe.position.set(side * (halfSpan + legWidth * 0.45), 2.4, 0);
    group.add(stripe);

    const topCap = new THREE.Mesh(new THREE.BoxGeometry(legWidth + 0.45, 0.55, legDepth + 0.45), darkMat);
    topCap.position.set(side * (halfSpan + legWidth * 0.45), height - 0.25, 0);
    group.add(topCap);
  }

  const beamWidth = halfSpan * 2 + legWidth * 2 + 0.6;
  const beamHeight = isStart ? 2.15 : 1.15;
  const beamDepth = isStart ? 1.6 : 0.95;

  const beam = new THREE.Mesh(new THREE.BoxGeometry(beamWidth, beamHeight, beamDepth), darkMat);
  beam.position.set(0, height - 0.2, 0);
  beam.castShadow = true;
  group.add(beam);

  const bannerTex = createGantryBannerTexture(bannerText, accentHex);
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.35,
    metalness: 0.1,
  });
  const bannerGeo = new THREE.PlaneGeometry(halfSpan * 1.9, beamHeight * 0.9);

  // Face approaching cars (local +Z points backward along tangent negated -> wait:
  // basis z-axis is -tangent, so cars travel in -Z and see +Z face).
  const frontBanner = new THREE.Mesh(bannerGeo, bannerMat);
  frontBanner.position.set(0, height - 0.2, beamDepth * 0.5 + 0.03);
  group.add(frontBanner);

  const backBanner = new THREE.Mesh(bannerGeo, bannerMat);
  backBanner.position.set(0, height - 0.2, -beamDepth * 0.5 - 0.03);
  backBanner.rotation.y = Math.PI;
  group.add(backBanner);

  // Overhead accent light bar under beam
  const underBar = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 1.85, 0.16, 0.35), accentMat);
  underBar.position.set(0, height - beamHeight * 0.5 - 0.25, 0);
  group.add(underBar);

  return group;
}

export function buildTrack(physics: PhysicsWorld): BuiltTrack {
  const { frames, totalLength } = buildSplineFrames();
  const count = frames.length;
  const group = new THREE.Group();

  const halfRoad = TRACK_CONFIG.roadWidth * 0.5;
  const curbW = TRACK_CONFIG.curbWidth;
  const curbH = TRACK_CONFIG.curbHeight;
  const barrierW = TRACK_CONFIG.barrierWidth;
  const barrierH = TRACK_CONFIG.barrierHeight;
  const barrierFlare = TRACK_CONFIG.barrierOuterFlare;
  const deckThick = TRACK_CONFIG.deckThickness;

  const roadMesh = new MeshAccumulator();
  const curbAMesh = new MeshAccumulator();
  const curbBMesh = new MeshAccumulator();
  const barrierMesh = new MeshAccumulator();
  const accentStripMesh = new MeshAccumulator();
  const undersideMesh = new MeshAccumulator();
  const ribMesh = new MeshAccumulator();

  // Separate collision mesh so road deck + inner curb slope + barrier walls form one seamless surface
  const physicsMesh = new MeshAccumulator();

  const totalHalfDrive = halfRoad + curbW;

  for (let i = 0; i < count; i++) {
    const f0 = frames[i];
    const f1 = frames[(i + 1) % count];
    const d0 = f0.distance;
    const d1 = i === count - 1 ? totalLength : f1.distance;
    const v0 = d0 / 12.0;
    const v1 = d1 / 12.0;

    // 1. Main road deck (visual + physics)
    const rL0 = pointAtOffset(f0, -halfRoad, 0);
    const rR0 = pointAtOffset(f0, halfRoad, 0);
    const rL1 = pointAtOffset(f1, -halfRoad, 0);
    const rR1 = pointAtOffset(f1, halfRoad, 0);
    roadMesh.addQuad(rL0, rR0, rL1, rR1, 0, v0, 1, v1);
    physicsMesh.addQuad(rL0, rR0, rL1, rR1, 0, v0, 1, v1);

    // 2. Beveled side curbs (alternating vermilion & alabaster)
    const isAltA = Math.floor(i / 2) % 2 === 0;
    const targetCurb = isAltA ? curbAMesh : curbBMesh;

    // Left curb
    const lcIn0 = pointAtOffset(f0, -halfRoad, 0);
    const lcOut0 = pointAtOffset(f0, -totalHalfDrive, curbH);
    const lcIn1 = pointAtOffset(f1, -halfRoad, 0);
    const lcOut1 = pointAtOffset(f1, -totalHalfDrive, curbH);
    targetCurb.addQuad(lcOut0, lcIn0, lcOut1, lcIn1, 0, v0, 1, v1);
    physicsMesh.addQuad(lcOut0, lcIn0, lcOut1, lcIn1, 0, v0, 1, v1);

    // Right curb
    const rcIn0 = pointAtOffset(f0, halfRoad, 0);
    const rcOut0 = pointAtOffset(f0, totalHalfDrive, curbH);
    const rcIn1 = pointAtOffset(f1, halfRoad, 0);
    const rcOut1 = pointAtOffset(f1, totalHalfDrive, curbH);
    targetCurb.addQuad(rcIn0, rcOut0, rcIn1, rcOut1, 0, v0, 1, v1);
    physicsMesh.addQuad(rcIn0, rcOut0, rcIn1, rcOut1, 0, v0, 1, v1);

    // 3. Angled low safety barriers (visual + physics inner walls)
    const lbInB0 = lcOut0;
    const lbInT0 = pointAtOffset(f0, -totalHalfDrive - barrierFlare, barrierH);
    const lbOutT0 = pointAtOffset(f0, -totalHalfDrive - barrierFlare - barrierW, barrierH);
    const lbOutB0 = pointAtOffset(f0, -totalHalfDrive - barrierW, -0.2);

    const lbInB1 = lcOut1;
    const lbInT1 = pointAtOffset(f1, -totalHalfDrive - barrierFlare, barrierH);
    const lbOutT1 = pointAtOffset(f1, -totalHalfDrive - barrierFlare - barrierW, barrierH);
    const lbOutB1 = pointAtOffset(f1, -totalHalfDrive - barrierW, -0.2);

    // Left barrier inner face (normal points right/+inward) + thick invisible containment wall
    barrierMesh.addQuad(lbInB0, lbInB1, lbInT0, lbInT1, 0, 0, 1, 1);
    const lbWallT0 = pointAtOffset(f0, -totalHalfDrive - barrierFlare, barrierH + 3.0);
    const lbWallT1 = pointAtOffset(f1, -totalHalfDrive - barrierFlare, barrierH + 3.0);
    const lbWallOutT0 = pointAtOffset(f0, -totalHalfDrive - barrierFlare - 1.0, barrierH + 3.0);
    const lbWallOutT1 = pointAtOffset(f1, -totalHalfDrive - barrierFlare - 1.0, barrierH + 3.0);
    const lbWallOutB0 = pointAtOffset(f0, -totalHalfDrive - barrierFlare - 1.0, -0.5);
    const lbWallOutB1 = pointAtOffset(f1, -totalHalfDrive - barrierFlare - 1.0, -0.5);
    physicsMesh.addQuad(lbInB0, lbInB1, lbWallT0, lbWallT1, 0, 0, 1, 1);
    // Top cap & outward face give Rapier solid thickness against high-speed oblique impacts
    physicsMesh.addQuad(lbWallOutT0, lbWallT0, lbWallOutT1, lbWallT1, 0, 0, 1, 1);
    physicsMesh.addQuad(lbWallOutB1, lbWallOutB0, lbWallOutT1, lbWallOutT0, 0, 0, 1, 1);
    // Left barrier top & outer
    barrierMesh.addQuad(lbOutT0, lbInT0, lbOutT1, lbInT1, 0, 0, 1, 1);
    barrierMesh.addQuad(lbOutB1, lbOutB0, lbOutT1, lbOutT0, 0, 0, 1, 1);

    const rbInB0 = rcOut0;
    const rbInT0 = pointAtOffset(f0, totalHalfDrive + barrierFlare, barrierH);
    const rbOutT0 = pointAtOffset(f0, totalHalfDrive + barrierFlare + barrierW, barrierH);
    const rbOutB0 = pointAtOffset(f0, totalHalfDrive + barrierW, -0.2);

    const rbInB1 = rcOut1;
    const rbInT1 = pointAtOffset(f1, totalHalfDrive + barrierFlare, barrierH);
    const rbOutT1 = pointAtOffset(f1, totalHalfDrive + barrierFlare + barrierW, barrierH);
    const rbOutB1 = pointAtOffset(f1, totalHalfDrive + barrierW, -0.2);

    // Right barrier inner face (normal points left/+inward) + thick invisible containment wall
    barrierMesh.addQuad(rbInB0, rbInT0, rbInB1, rbInT1, 0, 0, 1, 1);
    const rbWallT0 = pointAtOffset(f0, totalHalfDrive + barrierFlare, barrierH + 3.0);
    const rbWallT1 = pointAtOffset(f1, totalHalfDrive + barrierFlare, barrierH + 3.0);
    const rbWallOutT0 = pointAtOffset(f0, totalHalfDrive + barrierFlare + 1.0, barrierH + 3.0);
    const rbWallOutT1 = pointAtOffset(f1, totalHalfDrive + barrierFlare + 1.0, barrierH + 3.0);
    const rbWallOutB0 = pointAtOffset(f0, totalHalfDrive + barrierFlare + 1.0, -0.5);
    const rbWallOutB1 = pointAtOffset(f1, totalHalfDrive + barrierFlare + 1.0, -0.5);
    physicsMesh.addQuad(rbInB0, rbWallT0, rbInB1, rbWallT1, 0, 0, 1, 1);
    physicsMesh.addQuad(rbWallT0, rbWallOutT0, rbWallT1, rbWallOutT1, 0, 0, 1, 1);
    physicsMesh.addQuad(rbWallOutB0, rbWallOutB1, rbWallOutT0, rbWallOutT1, 0, 0, 1, 1);
    // Right barrier top & outer
    barrierMesh.addQuad(rbInT0, rbOutT0, rbInT1, rbOutT1, 0, 0, 1, 1);
    barrierMesh.addQuad(rbOutB0, rbOutB1, rbOutT0, rbOutT1, 0, 0, 1, 1);

    // Crisp luminous rail accent strip on top edge of barriers
    if (i % 3 !== 0) {
      const stripH = 0.12;
      const lS0 = pointAtOffset(f0, -totalHalfDrive - barrierFlare + 0.02, barrierH - 0.12);
      const lS1 = pointAtOffset(f1, -totalHalfDrive - barrierFlare + 0.02, barrierH - 0.12);
      const lST0 = pointAtOffset(f0, -totalHalfDrive - barrierFlare + 0.02, barrierH - 0.12 + stripH);
      const lST1 = pointAtOffset(f1, -totalHalfDrive - barrierFlare + 0.02, barrierH - 0.12 + stripH);
      accentStripMesh.addQuad(lS0, lS1, lST0, lST1, 0, 0, 1, 1);

      const rS0 = pointAtOffset(f0, totalHalfDrive + barrierFlare - 0.02, barrierH - 0.12);
      const rS1 = pointAtOffset(f1, totalHalfDrive + barrierFlare - 0.02, barrierH - 0.12);
      const rST0 = pointAtOffset(f0, totalHalfDrive + barrierFlare - 0.02, barrierH - 0.12 + stripH);
      const rST1 = pointAtOffset(f1, totalHalfDrive + barrierFlare - 0.02, barrierH - 0.12 + stripH);
      accentStripMesh.addQuad(rS0, rST0, rS1, rST1, 0, 0, 1, 1);
    }

    // 4. Chamfered architectural underside ribbon hull
    const hullTopW = totalHalfDrive + barrierW;
    const hullBotW = halfRoad * 0.68;

    const uLT0 = pointAtOffset(f0, -hullTopW, -0.2);
    const uLB0 = pointAtOffset(f0, -hullBotW, -deckThick);
    const uRB0 = pointAtOffset(f0, hullBotW, -deckThick);
    const uRT0 = pointAtOffset(f0, hullTopW, -0.2);

    const uLT1 = pointAtOffset(f1, -hullTopW, -0.2);
    const uLB1 = pointAtOffset(f1, -hullBotW, -deckThick);
    const uRB1 = pointAtOffset(f1, hullBotW, -deckThick);
    const uRT1 = pointAtOffset(f1, hullTopW, -0.2);

    // Left bevel underside
    undersideMesh.addQuad(uLT1, uLT0, uLB1, uLB0, 0, 0, 1, 1);
    // Right bevel underside
    undersideMesh.addQuad(uRT0, uRT1, uRB0, uRB1, 0, 0, 1, 1);
    // Bottom flat belly
    undersideMesh.addQuad(uLB1, uLB0, uRB1, uRB0, 0, 0, 1, 1);

    // Periodic underside structural ribs
    if (i % 6 === 0) {
      const ribIn = 0.25;
      const rrLT0 = pointAtOffset(f0, -hullTopW + 0.05, -0.28);
      const rrLB0 = pointAtOffset(f0, -hullBotW, -deckThick - ribIn);
      const rrRB0 = pointAtOffset(f0, hullBotW, -deckThick - ribIn);
      const rrRT0 = pointAtOffset(f0, hullTopW - 0.05, -0.28);
      const rrLT1 = pointAtOffset(f1, -hullTopW + 0.05, -0.28);
      const rrLB1 = pointAtOffset(f1, -hullBotW, -deckThick - ribIn);
      const rrRB1 = pointAtOffset(f1, hullBotW, -deckThick - ribIn);
      const rrRT1 = pointAtOffset(f1, hullTopW - 0.05, -0.28);
      ribMesh.addQuad(rrLT1, rrLT0, rrLB1, rrLB0, 0, 0, 1, 1);
      ribMesh.addQuad(rrRT0, rrRT1, rrRB0, rrRB1, 0, 0, 1, 1);
      ribMesh.addQuad(rrLB1, rrLB0, rrRB1, rrRB0, 0, 0, 1, 1);
    }
  }

  // Register unified Rapier trimesh collider (zero friction so arcade tire forces govern grip)
  const { vertices, indices } = physicsMesh.toPhysicsBuffers();
  physics.createFixedTrimesh(vertices, indices, 0.0, 0.12);

  // Build Three.js meshes
  const roadTex = createRoadTexture();
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughness: 0.86,
    metalness: 0.06,
  });
  const roadMesh3D = new THREE.Mesh(roadMesh.toBufferGeometry(), roadMat);
  roadMesh3D.receiveShadow = true;
  group.add(roadMesh3D);

  const curbAMat = new THREE.MeshStandardMaterial({
    color: PALETTE.curbA,
    roughness: 0.65,
    metalness: 0.05,
  });
  const curbBMat = new THREE.MeshStandardMaterial({
    color: PALETTE.curbB,
    roughness: 0.6,
    metalness: 0.05,
  });
  const curbA3D = new THREE.Mesh(curbAMesh.toBufferGeometry(), curbAMat);
  curbA3D.receiveShadow = true;
  curbA3D.castShadow = true;
  const curbB3D = new THREE.Mesh(curbBMesh.toBufferGeometry(), curbBMat);
  curbB3D.receiveShadow = true;
  curbB3D.castShadow = true;
  group.add(curbA3D, curbB3D);

  const barrierMat = new THREE.MeshStandardMaterial({
    color: PALETTE.barrier,
    roughness: 0.55,
    metalness: 0.08,
  });
  const barrier3D = new THREE.Mesh(barrierMesh.toBufferGeometry(), barrierMat);
  barrier3D.castShadow = true;
  barrier3D.receiveShadow = true;
  group.add(barrier3D);

  const accentMat = new THREE.MeshStandardMaterial({
    color: PALETTE.barrierAccent,
    emissive: PALETTE.barrierAccent,
    emissiveIntensity: 0.5,
    roughness: 0.3,
  });
  const accent3D = new THREE.Mesh(accentStripMesh.toBufferGeometry(), accentMat);
  group.add(accent3D);

  const undersideMat = new THREE.MeshStandardMaterial({
    color: PALETTE.underside,
    roughness: 0.72,
    metalness: 0.25,
  });
  const underside3D = new THREE.Mesh(undersideMesh.toBufferGeometry(), undersideMat);
  underside3D.receiveShadow = true;
  group.add(underside3D);

  const ribMat = new THREE.MeshStandardMaterial({
    color: PALETTE.undersideRib,
    roughness: 0.6,
    metalness: 0.3,
  });
  const rib3D = new THREE.Mesh(ribMesh.toBufferGeometry(), ribMat);
  group.add(rib3D);

  // Locate start/finish line closest to world origin (0, 0, 0) on the launch straight
  let bestStartIdx = 0;
  let bestStartDist = Infinity;
  for (let i = 0; i < count; i++) {
    const d = frames[i].position.lengthSq();
    if (d < bestStartDist) {
      bestStartDist = d;
      bestStartIdx = i;
    }
  }
  const actualStartFrame = frames[bestStartIdx];
  const startBasis = new THREE.Matrix4().makeBasis(
    actualStartFrame.right,
    actualStartFrame.up,
    actualStartFrame.tangent.clone().negate(),
  );

  // Re-index frames so index 0 is the start/finish line!
  const reorderedFrames: TrackFrame[] = [];
  for (let i = 0; i < count; i++) {
    const src = frames[(bestStartIdx + i) % count];
    const dist =
      src.distance >= actualStartFrame.distance
        ? src.distance - actualStartFrame.distance
        : totalLength - (actualStartFrame.distance - src.distance);
    reorderedFrames.push({
      ...src,
      index: i,
      distance: dist,
      t: dist / totalLength,
    });
  }

  const startStripGeo = new THREE.PlaneGeometry(TRACK_CONFIG.roadWidth - 0.1, 3.6);
  const startStripMat = new THREE.MeshStandardMaterial({
    map: createStartStripTexture(),
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const startStrip = new THREE.Mesh(startStripGeo, startStripMat);
  startStrip.position.copy(actualStartFrame.position).addScaledVector(actualStartFrame.up, 0.025);
  startStrip.quaternion.setFromRotationMatrix(startBasis);
  startStrip.rotateX(-Math.PI * 0.5);
  startStrip.receiveShadow = true;
  group.add(startStrip);

  // Start gantry & 3 sector arches for vivid forward sightlines
  const gantrySpecs = [
    { t: 0.0, label: 'OVERDRIVE', color: PALETTE.barrierApex, hex: '#ff5a36', height: 8.6, isStart: true },
    { t: 0.25, label: 'SECTOR 01', color: PALETTE.barrierAccent, hex: '#16d2c7', height: 7.4, isStart: false },
    { t: 0.5, label: 'SECTOR 02', color: PALETTE.monoGold, hex: '#ffc65c', height: 7.4, isStart: false },
    { t: 0.75, label: 'SECTOR 03', color: PALETTE.barrierAccent, hex: '#16d2c7', height: 7.4, isStart: false },
  ];

  for (const spec of gantrySpecs) {
    const idx = Math.floor(spec.t * count) % count;
    const f = reorderedFrames[idx];
    const gantry = buildArchGantry(
      f,
      totalHalfDrive + barrierW * 0.5,
      spec.height,
      spec.label,
      spec.color,
      spec.hex,
      spec.isStart,
    );
    group.add(gantry);
  }

  // Tapered floating support pylons underneath the track
  const pylonMat = new THREE.MeshStandardMaterial({
    color: PALETTE.pylon,
    roughness: 0.58,
    metalness: 0.12,
  });
  const pylonBandMat = new THREE.MeshStandardMaterial({
    color: PALETTE.pylonBand,
    emissive: PALETTE.pylonBand,
    emissiveIntensity: 0.22,
    roughness: 0.4,
  });

  const pylonSpacing = 16;
  for (let i = 0; i < count; i += pylonSpacing) {
    const f = reorderedFrames[i];
    const pylonHeight = 46;
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 0.55, pylonHeight, 6), pylonMat);
    pylon.position.set(f.position.x, f.position.y - deckThick - pylonHeight * 0.5 + 0.2, f.position.z);
    group.add(pylon);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.45, 0.9, 6), pylonBandMat);
    band.position.set(f.position.x, f.position.y - deckThick - 2.6, f.position.z);
    group.add(band);
  }

  // Outside corner chevron boards to clearly telegraph upcoming bends
  const chevronTex = createChevronTexture();
  const chevronMat = new THREE.MeshStandardMaterial({
    map: chevronTex,
    roughness: 0.45,
    metalness: 0.1,
  });
  const chevronGeo = new THREE.BoxGeometry(2.2, 1.1, 0.16);

  for (let i = 0; i < count; i += 6) {
    const f = reorderedFrames[i];
    if (Math.abs(f.curvature) < 0.011) continue;

    // Place chevron on the OUTSIDE of the bend
    const outsideSign = f.curvature > 0 ? -1 : 1;
    const pos = pointAtOffset(f, outsideSign * (totalHalfDrive + barrierW + 0.85), barrierH + 0.95);
    const board = new THREE.Mesh(chevronGeo, chevronMat);
    board.position.copy(pos);
    // Orient board perpendicular to tangent facing approaching traffic
    const lookTarget = pos.clone().addScaledVector(f.tangent, -5).addScaledVector(f.right, -outsideSign * 2.0);
    board.lookAt(lookTarget);
    if (f.curvature < 0) {
      // Flip arrow direction horizontally for left turns
      board.scale.x = -1;
    }
    group.add(board);
  }

  // Compute spawn ~15m behind the start/finish gantry so the full arch frames cleanly under the HUD
  const spawnIdx = (count - 8) % count;
  const spawnFrame = reorderedFrames[spawnIdx];
  const spawnPosition = spawnFrame.position.clone().addScaledVector(spawnFrame.up, 0.56);
  const spawnBasis = new THREE.Matrix4().makeBasis(
    spawnFrame.right,
    spawnFrame.up,
    spawnFrame.tangent.clone().negate(),
  );
  const spawnQuaternion = new THREE.Quaternion().setFromRotationMatrix(spawnBasis);

  const findNearestFrame = (point: THREE.Vector3, hintIndex?: number): TrackFrame => {
    if (hintIndex !== undefined) {
      const searchWindow = 24;
      let bestIdx = hintIndex;
      let bestDistSq = Infinity;
      for (let k = -searchWindow; k <= searchWindow; k++) {
        const idx = (hintIndex + k + count) % count;
        const dSq = reorderedFrames[idx].position.distanceToSquared(point);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
      if (bestDistSq < 22 * 22) {
        return reorderedFrames[bestIdx];
      }
    }

    let bestIdx = 0;
    let bestDistSq = Infinity;
    for (let i = 0; i < count; i++) {
      const dSq = reorderedFrames[i].position.distanceToSquared(point);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    return reorderedFrames[bestIdx];
  };

  const getFrameAtT = (t: number): TrackFrame => {
    const wrapped = ((t % 1) + 1) % 1;
    const idx = Math.floor(wrapped * count) % count;
    return reorderedFrames[idx];
  };

  return {
    group,
    frames: reorderedFrames,
    totalLength,
    spawnPosition,
    spawnQuaternion,
    findNearestFrame,
    getFrameAtT,
  };
}
