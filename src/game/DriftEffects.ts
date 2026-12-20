import * as THREE from 'three';

interface SmokeParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  life: number;
  startScale: number;
}

export class DriftEffects {
  public readonly group = new THREE.Group();
  private readonly particles: SmokeParticle[] = [];
  private spawnTimer = 0;

  private readonly geo = new THREE.DodecahedronGeometry(0.28, 0);
  private readonly mat = new THREE.MeshStandardMaterial({
    color: 0xf6f0e8,
    roughness: 0.95,
    transparent: true,
    opacity: 0.65,
    flatShading: true,
  });

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
  }

  public update(
    dt: number,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion,
    carVel: THREE.Vector3,
    shouldEmit: boolean,
  ): void {
    if (shouldEmit) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = 0.032;
        this.emitRearTirePuffs(carPos, carQuat, carVel);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }

      const ratio = p.age / p.life;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(0.92);
      p.vel.y += 1.4 * dt;

      const s = p.startScale * (1 + ratio * 2.2);
      p.mesh.scale.setScalar(s);
      p.mesh.rotation.x += dt * 1.4;
      p.mesh.rotation.y += dt * 1.1;
      (p.mesh.material as THREE.MeshStandardMaterial).opacity = (1 - ratio) * 0.58;
    }
  }

  private emitRearTirePuffs(carPos: THREE.Vector3, carQuat: THREE.Quaternion, carVel: THREE.Vector3): void {
    if (this.particles.length > 64) return;

    for (const side of [-0.94, 0.94]) {
      const localOffset = new THREE.Vector3(side, -0.45, 1.38);
      localOffset.applyQuaternion(carQuat).add(carPos);

      const mat = this.mat.clone();
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.position.copy(localOffset);
      this.group.add(mesh);

      const vel = carVel.clone().multiplyScalar(0.18);
      vel.x += (Math.random() - 0.5) * 2.2;
      vel.y += 0.6 + Math.random() * 0.9;
      vel.z += (Math.random() - 0.5) * 2.2;

      this.particles.push({
        mesh,
        vel,
        age: 0,
        life: 0.45 + Math.random() * 0.25,
        startScale: 0.65 + Math.random() * 0.35,
      });
    }
  }
}
