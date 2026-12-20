import RAPIER from '@dimforge/rapier3d-compat';
import { PHYSICS_CONFIG } from './config';

export class PhysicsWorld {
  public readonly world: RAPIER.World;
  public readonly rapier: typeof RAPIER;

  private constructor(rapier: typeof RAPIER, world: RAPIER.World) {
    this.rapier = rapier;
    this.world = world;
  }

  public static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    const gravity = { x: 0, y: PHYSICS_CONFIG.gravity, z: 0 };
    const world = new RAPIER.World(gravity);
    world.timestep = PHYSICS_CONFIG.fixedDt;
    world.numSolverIterations = PHYSICS_CONFIG.solverIterations;
    return new PhysicsWorld(RAPIER, world);
  }

  public createFixedTrimesh(vertices: Float32Array, indices: Uint32Array, friction = 0.0, restitution = 0.15): RAPIER.Collider {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed();
    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = this.rapier.ColliderDesc.trimesh(vertices, indices)
      .setFriction(friction)
      .setRestitution(restitution);
    return this.world.createCollider(colliderDesc, body);
  }

  public step(): void {
    this.world.step();
  }

  public dispose(): void {
    this.world.free();
  }
}
