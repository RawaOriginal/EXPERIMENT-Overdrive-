import * as THREE from 'three';
import { ChaseCamera } from './ChaseCamera';
import { PHYSICS_CONFIG, TRACK_CONFIG, VEHICLE_CONFIG } from './config';
import { DriftEffects } from './DriftEffects';
import { Environment } from './Environment';
import { Hud } from './Hud';
import { InputManager } from './InputManager';
import { PhysicsWorld } from './PhysicsWorld';
import { Screens, type ScreenPhase } from './Screens';
import { type BuiltTrack, buildTrack } from './TrackBuilder';
import type { InputState, LapState } from './types';
import { VehicleController } from './VehicleController';

export class Game {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly input: InputManager;
  private readonly hud: Hud;
  private readonly screens: Screens;
  private readonly chaseCamera: ChaseCamera;
  private readonly environment: Environment;
  private readonly driftEffects: DriftEffects;

  private readonly physics: PhysicsWorld;
  private readonly track: BuiltTrack;
  private readonly vehicle: VehicleController;

  private rafId: number | null = null;
  private lastTimeMs = 0;
  private accumulator = 0;
  private resetCooldown = 0;
  private lastInput: InputState;
  private phase: ScreenPhase = 'menu';
  private awaitingFirstCrossing = true;

  private nearestFrameIdx = 0;
  private lapState: LapState = {
    lap: 1,
    elapsedSec: 0,
    bestLapSec: null,
    lastLapSec: null,
    progress: 0,
    checkpointIndex: 0,
    totalCheckpoints: TRACK_CONFIG.checkpointCount,
  };
  private highestCheckpoint = 0;
  private prevProgress = 0.99;

  private constructor(
    container: HTMLElement,
    physics: PhysicsWorld,
  ) {
    this.container = container;
    this.physics = physics;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.input = new InputManager();
    this.lastInput = this.input.sample();
    this.hud = new Hud(container);
    this.screens = new Screens(container, {
      onPlay: () => this.startDriving(),
      onResume: () => this.setPhase('driving'),
      onRestart: () => this.restartRace(),
      onQuitToMenu: () => this.quitToMenu(),
    });
    this.hud.setVisible(false);
    this.chaseCamera = new ChaseCamera(window.innerWidth / window.innerHeight);
    this.environment = new Environment(this.scene);
    this.driftEffects = new DriftEffects(this.scene);

    // Build track & vehicle
    this.track = buildTrack(this.physics);
    this.scene.add(this.track.group);

    this.vehicle = new VehicleController(
      this.physics,
      this.track.spawnPosition,
      this.track.spawnQuaternion,
    );
    this.scene.add(this.vehicle.model.root);

    this.nearestFrameIdx = this.track.frames.length - 8;
    this.chaseCamera.snapTo(this.track.spawnPosition, this.track.spawnQuaternion);

    window.addEventListener('resize', this.handleResize);
  }

  public static async create(container: HTMLElement): Promise<Game> {
    const physics = await PhysicsWorld.create();
    return new Game(container, physics);
  }

  public start(): void {
    this.lastTimeMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
    this.screens.show('menu');
  }

  private startDriving(): void {
    this.restartRace();
    this.setPhase('driving');
  }

  private restartRace(): void {
    this.resetToStartOrNearest(true);
    this.lapState.lap = 1;
    this.lapState.lastLapSec = null;
    this.awaitingFirstCrossing = true;
    this.setPhase('driving');
  }

  private quitToMenu(): void {
    this.resetToStartOrNearest(true);
    this.lapState.lap = 1;
    this.lapState.lastLapSec = null;
    this.awaitingFirstCrossing = true;
    this.setPhase('menu');
  }

  private setPhase(phase: ScreenPhase): void {
    this.phase = phase;
    this.screens.show(phase);
    this.hud.setVisible(phase !== 'menu');
  }

  private readonly handleResize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height);
    this.chaseCamera.setAspect(width / Math.max(1, height));
  };

  private resetToStartOrNearest(fullRestart = false): void {
    const restingOffset = 0.545;

    if (fullRestart) {
      this.vehicle.reset(this.track.spawnPosition, this.track.spawnQuaternion);
      this.nearestFrameIdx = this.track.frames.length - 8;
      this.lapState.elapsedSec = 0;
      this.highestCheckpoint = 0;
      this.prevProgress = 0.99;
      this.chaseCamera.snapTo(this.track.spawnPosition, this.track.spawnQuaternion);
      return;
    }

    const nearest = this.track.findNearestFrame(this.vehicle.position, this.nearestFrameIdx);
    // Probe actual road surface right at the frame centerline for zero-drop, zero-clip placement
    const probeOrigin = nearest.position.clone().addScaledVector(nearest.up, 3.0);
    const probeDir = nearest.up.clone().negate();
    const ray = new this.physics.rapier.Ray(
      { x: probeOrigin.x, y: probeOrigin.y, z: probeOrigin.z },
      { x: probeDir.x, y: probeDir.y, z: probeDir.z },
    );
    const hit = this.physics.world.castRayAndGetNormal(
      ray,
      6.0,
      true,
      undefined,
      undefined,
      undefined,
      this.vehicle.body,
    );

    const surfacePos = hit
      ? probeOrigin.clone().addScaledVector(probeDir, hit.timeOfImpact)
      : nearest.position.clone();
    const up = hit
      ? new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z).normalize()
      : nearest.up.clone();
    const right = new THREE.Vector3().crossVectors(nearest.tangent, up).normalize();
    const forward = new THREE.Vector3().crossVectors(up, right).normalize();

    const resetPos = surfacePos.addScaledVector(up, restingOffset);
    const basis = new THREE.Matrix4().makeBasis(right, up, forward.negate());
    const resetQuat = new THREE.Quaternion().setFromRotationMatrix(basis);

    this.vehicle.reset(resetPos, resetQuat);
    this.nearestFrameIdx = nearest.index;
    this.prevProgress = nearest.t;
    this.chaseCamera.snapTo(resetPos, resetQuat);
  }

  private updateLapTracking(dt: number): void {
    // Timer counts only after the car first crosses the start line, so standing-start
    // grid time never inflates lap 1
    if (this.awaitingFirstCrossing) {
      // Spawn sits just before the line (~progress 0.97); once moving, progress wraps
      // below 0.15 the instant the car crosses start/finish — start the clock there
      if (this.vehicle.telemetry.speedMs > 1.2 && this.lapState.progress < 0.15) {
        this.awaitingFirstCrossing = false;
        this.lapState.elapsedSec = 0;
      } else {
        return;
      }
    }
    this.lapState.elapsedSec += dt;

    const nearest = this.track.findNearestFrame(this.vehicle.position, this.nearestFrameIdx);
    this.nearestFrameIdx = nearest.index;
    const progress = nearest.t;

    const cp = Math.floor(progress * this.lapState.totalCheckpoints);
    if (cp === this.highestCheckpoint + 1) {
      this.highestCheckpoint = cp;
    }

    // Crossing start/finish line forward after hitting all sector checkpoints
    if (
      this.prevProgress > 0.85 &&
      progress < 0.15 &&
      this.highestCheckpoint >= this.lapState.totalCheckpoints - 1
    ) {
      this.lapState.lastLapSec = this.lapState.elapsedSec;
      if (this.lapState.bestLapSec === null || this.lapState.elapsedSec < this.lapState.bestLapSec) {
        this.lapState.bestLapSec = this.lapState.elapsedSec;
      }
      this.lapState.lap += 1;
      this.lapState.elapsedSec = 0;
      this.highestCheckpoint = 0;
      this.screens.showResults(this.lapState);
      this.setPhase('results');
    }

    this.lapState.progress = progress;
    this.lapState.checkpointIndex = this.highestCheckpoint;
    this.prevProgress = progress;
  }

  private readonly loop = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = (nowMs - this.lastTimeMs) / 1000;
    this.lastTimeMs = nowMs;
    const frameDt = Math.min(rawDt, PHYSICS_CONFIG.maxFrameDt);

    const input = this.input.sample();
    this.lastInput = input;

    if (input.pausePressed) {
      if (this.phase === 'driving') {
        this.setPhase('paused');
      } else if (this.phase === 'paused') {
        this.setPhase('driving');
      }
    }

    if (this.phase !== 'driving') {
      this.hud.update({ telemetry: this.vehicle.telemetry, lap: this.lapState, input });
      this.chaseCamera.update(0, this.vehicle.position, this.vehicle.quaternion, this.vehicle.linearVelocity, this.vehicle.telemetry, this.track.frames[this.nearestFrameIdx]?.position.y ?? this.vehicle.position.y);
      this.renderer.render(this.scene, this.chaseCamera.camera);
      return;
    }

    if (this.resetCooldown > 0) {
      this.resetCooldown = Math.max(0, this.resetCooldown - frameDt);
    }

    if (input.resetPressed && this.resetCooldown <= 0) {
      this.resetToStartOrNearest(false);
      this.resetCooldown = 0.16;
    }

    // Fixed-timestep physics accumulator
    this.accumulator += frameDt;
    const maxDriveHalf = TRACK_CONFIG.roadWidth * 0.5 + TRACK_CONFIG.curbWidth;
    while (this.accumulator >= PHYSICS_CONFIG.fixedDt) {
      this.vehicle.fixedUpdate(PHYSICS_CONFIG.fixedDt, input);
      this.physics.step();
      const frame = this.track.findNearestFrame(this.vehicle.position, this.nearestFrameIdx);
      this.nearestFrameIdx = frame.index;
      this.vehicle.enforceGlancingBarrier(
        frame.position,
        frame.right,
        frame.tangent,
        frame.up,
        maxDriveHalf,
        PHYSICS_CONFIG.fixedDt,
      );
      this.accumulator -= PHYSICS_CONFIG.fixedDt;
    }

    // Auto-reset safeguard if vehicle somehow falls off the circuit
    if (this.vehicle.position.y < VEHICLE_CONFIG.fallResetY) {
      this.resetToStartOrNearest(false);
    }

    this.vehicle.syncModelTransform();
    this.updateLapTracking(frameDt);

    const carPos = this.vehicle.position;
    const carQuat = this.vehicle.quaternion;
    const carVel = this.vehicle.linearVelocity;
    const nearestFloorY = this.track.frames[this.nearestFrameIdx]?.position.y ?? carPos.y;

    const landingImpulse = this.vehicle.consumeLandingImpulse();
    if (landingImpulse > 0) {
      this.chaseCamera.addLandingImpulse(landingImpulse);
    }

    this.chaseCamera.update(
      frameDt,
      carPos,
      carQuat,
      carVel,
      this.vehicle.telemetry,
      nearestFloorY,
    );
    this.environment.update(frameDt, carPos);
    this.driftEffects.update(
      frameDt,
      carPos,
      carQuat,
      carVel,
      this.vehicle.telemetry.isDrifting && this.vehicle.telemetry.groundedWheels > 0,
    );

    this.hud.update({
      telemetry: this.vehicle.telemetry,
      lap: this.lapState,
      input: this.lastInput,
    });

    this.renderer.render(this.scene, this.chaseCamera.camera);
  };

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResize);
    this.input.dispose();
    this.screens.dispose();
    this.hud.dispose();
    this.physics.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
