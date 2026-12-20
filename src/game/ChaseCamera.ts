import * as THREE from 'three';
import { CAMERA_CONFIG, VEHICLE_CONFIG } from './config';
import type { VehicleTelemetry } from './types';

export class ChaseCamera {
  public readonly camera: THREE.PerspectiveCamera;
  private readonly smoothPos = new THREE.Vector3();
  private readonly smoothLookAt = new THREE.Vector3();
  private readonly followDir = new THREE.Vector3(0, 0, -1);
  private smoothAccelOffset = 0;
  private smoothSteerOffset = 0;
  private landingDip = 0;
  private landingDipVel = 0;
  private initialized = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(CAMERA_CONFIG.baseFov, aspect, 0.2, 1200);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public snapTo(carPos: THREE.Vector3, carQuat: THREE.Quaternion): void {
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(carQuat);
    forward.y = 0;
    if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
    forward.normalize();

    this.followDir.copy(forward);
    this.smoothAccelOffset = 0;
    this.smoothSteerOffset = 0;
    this.landingDip = 0;
    this.landingDipVel = 0;

    this.smoothPos
      .copy(carPos)
      .addScaledVector(this.followDir, -CAMERA_CONFIG.followDistance)
      .add(new THREE.Vector3(0, CAMERA_CONFIG.followHeight, 0));

    this.smoothLookAt
      .copy(carPos)
      .addScaledVector(this.followDir, CAMERA_CONFIG.lookAheadDistance)
      .add(new THREE.Vector3(0, CAMERA_CONFIG.lookAtHeight, 0));

    this.camera.position.copy(this.smoothPos);
    this.camera.lookAt(this.smoothLookAt);
    this.camera.fov = CAMERA_CONFIG.baseFov;
    this.camera.updateProjectionMatrix();
    this.initialized = true;
  }

  public addLandingImpulse(impulse: number): void {
    if (impulse <= 0) return;
    this.landingDipVel -= impulse * CAMERA_CONFIG.landingDipScale * 48.0;
  }

  public update(
    dt: number,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion,
    carVel: THREE.Vector3,
    telemetry: VehicleTelemetry,
    trackFloorY: number,
  ): void {
    if (!this.initialized) {
      this.snapTo(carPos, carQuat);
      return;
    }

    const carForward = new THREE.Vector3(0, 0, -1).applyQuaternion(carQuat);
    carForward.y = 0;
    if (carForward.lengthSq() > 0.0001) {
      carForward.normalize();
    } else {
      carForward.copy(this.followDir);
    }

    // Blend smoothly toward velocity vector while moving forward so drifts feel sweeping & readable
    const flatVel = new THREE.Vector3(carVel.x, 0, carVel.z);
    const flatSpeed = flatVel.length();
    const desiredDir = carForward.clone();

    if (flatSpeed > 3.0) {
      const velDir = flatVel.divideScalar(flatSpeed);
      if (velDir.dot(carForward) > 0.12) {
        const driftBoost = telemetry.isDrifting ? 0.12 : 0;
        const velWeight = THREE.MathUtils.clamp((flatSpeed - 3.0) / 25, 0, 0.36) + driftBoost;
        desiredDir.lerp(velDir, Math.min(0.48, velWeight)).normalize();
      }
    }

    const alignRate = telemetry.isAirborne
      ? CAMERA_CONFIG.velocityAlignRate * 0.65
      : CAMERA_CONFIG.velocityAlignRate;
    this.followDir.lerp(desiredDir, 1 - Math.exp(-alignRate * dt)).normalize();
    const followRight = new THREE.Vector3(-this.followDir.z, 0, this.followDir.x).normalize();

    const speedRatio = THREE.MathUtils.clamp(telemetry.speedMs / VEHICLE_CONFIG.maxForwardSpeed, 0, 1);

    // Dynamic acceleration surge / braking tuck-in offset
    const targetAccelOffset = !telemetry.isAirborne
      ? THREE.MathUtils.clamp(telemetry.longAccel * CAMERA_CONFIG.accelOffsetScale, -0.55, 0.72)
      : 0.25;
    this.smoothAccelOffset = THREE.MathUtils.lerp(
      this.smoothAccelOffset,
      targetAccelOffset,
      1 - Math.exp(-5.5 * dt),
    );

    // Dynamic lateral swing on steering/drifting so player sees deep into the apex ahead
    const targetSteerOffset =
      (telemetry.steerNormalized * 0.7 + THREE.MathUtils.clamp(telemetry.slipAngle, -0.6, 0.6) * 0.55) *
      CAMERA_CONFIG.steerOffsetScale *
      THREE.MathUtils.clamp(flatSpeed / 12, 0.15, 1.0);
    this.smoothSteerOffset = THREE.MathUtils.lerp(
      this.smoothSteerOffset,
      targetSteerOffset,
      1 - Math.exp(-4.8 * dt),
    );

    // Spring-damper landing impact dip
    const dipAccel = -this.landingDip * 58.0 - this.landingDipVel * 11.0;
    this.landingDipVel += dipAccel * dt;
    this.landingDip = THREE.MathUtils.clamp(this.landingDip + this.landingDipVel * dt, -0.42, 0.16);

    const dist = CAMERA_CONFIG.followDistance + speedRatio * 1.1 + this.smoothAccelOffset;
    const height = CAMERA_CONFIG.followHeight + speedRatio * 0.22 + (telemetry.isAirborne ? 0.35 : 0) + this.landingDip;

    const targetPos = carPos
      .clone()
      .addScaledVector(this.followDir, -dist)
      .addScaledVector(followRight, -this.smoothSteerOffset * 0.55);
    targetPos.y = carPos.y + height;

    // Never dip below car clearance or nearby track deck surface
    const minY = Math.max(
      carPos.y + CAMERA_CONFIG.minClearanceAboveCar,
      trackFloorY + CAMERA_CONFIG.minClearanceAboveTrack,
    );
    if (targetPos.y < minY) {
      targetPos.y = minY;
    }

    // Separate horizontal vs vertical smoothing for natural airborne arc readability
    const hAlpha = 1 - Math.exp(-CAMERA_CONFIG.positionLerp * dt);
    const vRate = telemetry.isAirborne ? CAMERA_CONFIG.verticalAirLerp : CAMERA_CONFIG.verticalGroundLerp;
    const vAlpha = 1 - Math.exp(-vRate * dt);

    this.smoothPos.x = THREE.MathUtils.lerp(this.smoothPos.x, targetPos.x, hAlpha);
    this.smoothPos.z = THREE.MathUtils.lerp(this.smoothPos.z, targetPos.z, hAlpha);
    this.smoothPos.y = THREE.MathUtils.lerp(this.smoothPos.y, targetPos.y, vAlpha);
    if (this.smoothPos.y < minY) {
      this.smoothPos.y = minY;
    }

    const lookAhead = CAMERA_CONFIG.lookAheadDistance + speedRatio * 2.4 + (telemetry.isAirborne ? 1.2 : 0);
    const targetLook = carPos
      .clone()
      .addScaledVector(this.followDir, lookAhead)
      .addScaledVector(followRight, this.smoothSteerOffset * 0.65);
    targetLook.y = carPos.y + CAMERA_CONFIG.lookAtHeight + this.landingDip * 0.35;

    this.smoothLookAt.lerp(targetLook, 1 - Math.exp(-CAMERA_CONFIG.targetLerp * dt));

    this.camera.position.copy(this.smoothPos);
    this.camera.lookAt(this.smoothLookAt);

    // Dynamic FOV punch combining speed + subtle acceleration surge
    const accelFovBonus = Math.max(-1.8, Math.min(3.2, this.smoothAccelOffset * 4.0));
    const targetFov = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(CAMERA_CONFIG.baseFov, CAMERA_CONFIG.maxFov, Math.pow(speedRatio, 1.12)) +
        accelFovBonus,
      CAMERA_CONFIG.baseFov - 1.5,
      CAMERA_CONFIG.maxFov + 3.0,
    );
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov = THREE.MathUtils.lerp(
        this.camera.fov,
        targetFov,
        1 - Math.exp(-CAMERA_CONFIG.speedFovLerp * dt),
      );
      this.camera.updateProjectionMatrix();
    }
  }
}
