import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CarModel } from './CarModel';
import { PHYSICS_CONFIG, VEHICLE_CONFIG } from './config';
import type { PhysicsWorld } from './PhysicsWorld';
import type { InputState, VehicleTelemetry } from './types';

export class VehicleController {
  public readonly body: RAPIER.RigidBody;
  public readonly collider: RAPIER.Collider;
  public readonly model: CarModel;

  private readonly physics: PhysicsWorld;

  // Steering & drivetrain state
  private steerInput = 0; // smoothed -1..1
  private steerAngle = 0; // actual front wheel angle (rad)
  private currentGear = 0; // 0 = N, -1 = R, 1..6 = forward
  private shiftTimer = 0;
  private reverseHoldTimer = 0;

  // Suspension state
  private wheelCompressions = [0, 0, 0, 0];
  private prevCompressions = [0, 0, 0, 0];
  private wheelContactHeights = [0, 0, 0, 0];
  private wheelGrounded = [false, false, false, false];
  private wasAirborne = false;
  private driftHoldTimer = 0;

  // Weight transfer & telemetry smoothing state
  private prevForwardSpeed = 0;
  private prevLateralSpeed = 0;
  private prevVertSpeed = 0;
  private pendingLandingImpulse = 0;
  private smoothLongAccel = 0;
  private smoothLatAccel = 0;
  private bodyPitch = 0;
  private bodyRoll = 0;
  private bodyHeave = 0;
  private bodyHeaveVel = 0;

  // Reusable scratch vectors (zero per-frame GC churn)
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpLinVel = new THREE.Vector3();
  private readonly tmpAngVel = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpWorldOrigin = new THREE.Vector3();
  private readonly tmpRayDir = new THREE.Vector3();
  private readonly tmpAxlePoint = new THREE.Vector3();
  private readonly tmpNormalSum = new THREE.Vector3();
  private readonly tmpTrackForward = new THREE.Vector3();
  private readonly tmpTrackRight = new THREE.Vector3();
  private readonly tmpCross = new THREE.Vector3();
  private readonly worldUp = new THREE.Vector3(0, 1, 0);

  // Speed thresholds (m/s) for 6-speed automatic rally gearbox
  private readonly gearSpeedThresholds = [0, 11.5, 20.5, 29.5, 38.0, 46.5, 58.0];
  // Peak torque multiplier per gear (1st punches hard, taller gears pull smoothly to ~195 km/h)
  private readonly gearTorqueMultipliers = [0, 1.20, 1.06, 0.96, 0.88, 0.80, 0.72];

  public telemetry: VehicleTelemetry = {
    speedKmh: 0,
    speedMs: 0,
    forwardSpeedMs: 0,
    lateralSpeedMs: 0,
    longAccel: 0,
    latAccel: 0,
    slipAngle: 0,
    landingImpulse: 0,
    gear: 'N',
    rpmRatio: 0,
    steerAngle: 0,
    steerNormalized: 0,
    groundedWheels: 4,
    isDrifting: false,
    isBraking: false,
    isReversing: false,
    isAirborne: false,
  };

  constructor(physics: PhysicsWorld, spawnPos: THREE.Vector3, spawnQuat: THREE.Quaternion) {
    this.physics = physics;
    this.model = new CarModel();

    const bodyDesc = physics.rapier.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y, spawnPos.z)
      .setRotation({ x: spawnQuat.x, y: spawnQuat.y, z: spawnQuat.z, w: spawnQuat.w })
      .setLinearDamping(0.06)
      .setAngularDamping(0.35)
      .setCcdEnabled(true) // Prevent tunneling into track/barrier trimeshes at high speed
      .setCanSleep(false);

    this.body = physics.world.createRigidBody(bodyDesc);

    const colliderDesc = physics.rapier.ColliderDesc.cuboid(
      VEHICLE_CONFIG.chassisHalfWidth,
      VEHICLE_CONFIG.chassisHalfHeight,
      VEHICLE_CONFIG.chassisHalfLength,
    )
      .setTranslation(0, VEHICLE_CONFIG.chassisColliderOffsetY, 0)
      .setMass(VEHICLE_CONFIG.mass)
      .setFriction(0.0)
      .setFrictionCombineRule(physics.rapier.CoefficientCombineRule.Min)
      .setRestitution(VEHICLE_CONFIG.barrierBounce);

    this.collider = physics.world.createCollider(colliderDesc, this.body);
    this.syncModelTransform();
  }

  public get position(): THREE.Vector3 {
    const t = this.body.translation();
    return this.tmpPos.set(t.x, t.y, t.z);
  }

  public get quaternion(): THREE.Quaternion {
    const r = this.body.rotation();
    return this.tmpQuat.set(r.x, r.y, r.z, r.w);
  }

  public get linearVelocity(): THREE.Vector3 {
    const v = this.body.linvel();
    return this.tmpLinVel.set(v.x, v.y, v.z);
  }

  public reset(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.body.setTranslation({ x: position.x, y: position.y, z: position.z }, true);
    this.body.setRotation(
      { x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w },
      true,
    );
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.resetForces(true);
    this.body.resetTorques(true);

    this.steerInput = 0;
    this.steerAngle = 0;
    this.currentGear = 0;
    this.shiftTimer = 0;
    this.reverseHoldTimer = 0;
    this.wheelCompressions = [0, 0, 0, 0];
    this.prevCompressions = [0, 0, 0, 0];
    this.wheelContactHeights = [0, 0, 0, 0];
    this.wheelGrounded = [true, true, true, true];
    this.wasAirborne = false;
    this.driftHoldTimer = 0;

    this.prevForwardSpeed = 0;
    this.prevLateralSpeed = 0;
    this.prevVertSpeed = 0;
    this.pendingLandingImpulse = 0;
    this.smoothLongAccel = 0;
    this.smoothLatAccel = 0;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.bodyHeave = 0;
    this.bodyHeaveVel = 0;

    this.telemetry = {
      ...this.telemetry,
      speedKmh: 0,
      speedMs: 0,
      forwardSpeedMs: 0,
      lateralSpeedMs: 0,
      longAccel: 0,
      latAccel: 0,
      slipAngle: 0,
      landingImpulse: 0,
      gear: 'N',
      rpmRatio: 0.08,
      steerAngle: 0,
      steerNormalized: 0,
      groundedWheels: 4,
      isDrifting: false,
      isBraking: false,
      isReversing: false,
      isAirborne: false,
    };

    this.syncModelTransform();
    this.model.updateVisuals(0, 0, 0, this.wheelCompressions, false, false, 0, 0, 0);
  }

  public fixedUpdate(dt: number, input: InputState): void {
    const pos = this.position;
    const quat = this.quaternion;
    const linVel = this.linearVelocity;
    const av = this.body.angvel();
    this.tmpAngVel.set(av.x, av.y, av.z);

    // Local basis vectors (car faces -Z!)
    this.tmpForward.set(0, 0, -1).applyQuaternion(quat).normalize();
    this.tmpRight.set(1, 0, 0).applyQuaternion(quat).normalize();
    this.tmpUp.set(0, 1, 0).applyQuaternion(quat).normalize();

    const forwardSpeed = linVel.dot(this.tmpForward);
    const lateralSpeed = linVel.dot(this.tmpRight);
    const vertSpeed = linVel.y;
    const absForwardSpeed = Math.abs(forwardSpeed);
    const speedRatio = THREE.MathUtils.clamp(absForwardSpeed / VEHICLE_CONFIG.maxForwardSpeed, 0, 1);

    // Compute slip angle relative to forward velocity (+ = sliding right, - = sliding left)
    const slipAngle =
      absForwardSpeed > 2.5
        ? Math.atan2(lateralSpeed, Math.max(2.0, absForwardSpeed))
        : 0;

    // 1. Speed-dependent steering smoothing with extra-snappy counter-steer response
    const isCounterSteering =
      input.steer !== 0 &&
      ((lateralSpeed > 1.8 && input.steer > 0) || (lateralSpeed < -1.8 && input.steer < 0));
    const steerRate =
      input.steer === 0
        ? VEHICLE_CONFIG.steerReturnRate
        : isCounterSteering || Math.sign(input.steer) !== Math.sign(this.steerInput)
          ? VEHICLE_CONFIG.steerCounterRate
          : VEHICLE_CONFIG.steerTurnInRate;

    this.steerInput = THREE.MathUtils.lerp(
      this.steerInput,
      input.steer,
      1 - Math.exp(-steerRate * dt),
    );
    if (input.steer === 0 && Math.abs(this.steerInput) < 0.005) {
      this.steerInput = 0;
    }

    // Gentle non-linear shaping gives finer straight-line precision + crisp corner turn-in
    const shapedSteer = Math.sign(this.steerInput) * Math.pow(Math.abs(this.steerInput), 1.12);
    const maxSteer = THREE.MathUtils.lerp(
      VEHICLE_CONFIG.maxSteerLowSpeed,
      VEHICLE_CONFIG.maxSteerHighSpeed,
      Math.pow(speedRatio, 0.65),
    );
    this.steerAngle = shapedSteer * maxSteer;

    // 2. 4-corner lifted raycast spring-damper suspension with progressive bump-stop
    const mass = VEHICLE_CONFIG.mass;
    const rayLift = VEHICLE_CONFIG.rayOriginLift;
    const rayDir = this.tmpRayDir.copy(this.tmpUp).negate();
    const maxRayLen = rayLift + VEHICLE_CONFIG.suspensionRestLength + VEHICLE_CONFIG.wheelRadius;
    const fullCompressionCap = VEHICLE_CONFIG.suspensionRestLength + VEHICLE_CONFIG.suspensionMaxTravel;
    const bumpStartComp = VEHICLE_CONFIG.suspensionRestLength + VEHICLE_CONFIG.suspensionMaxTravel * VEHICLE_CONFIG.bumpStopStart;

    let groundedWheels = 0;
    this.tmpNormalSum.set(0, 0, 0);

    for (let i = 0; i < VEHICLE_CONFIG.wheelPositions.length; i++) {
      const wp = VEHICLE_CONFIG.wheelPositions[i];
      // Origin lifted inside chassis so steep landings never start below trimesh
      this.tmpWorldOrigin.set(wp.x, wp.y + rayLift, wp.z).applyQuaternion(quat).add(pos);

      const ray = new this.physics.rapier.Ray(
        { x: this.tmpWorldOrigin.x, y: this.tmpWorldOrigin.y, z: this.tmpWorldOrigin.z },
        { x: rayDir.x, y: rayDir.y, z: rayDir.z },
      );

      const hit = this.physics.world.castRayAndGetNormal(
        ray,
        maxRayLen,
        true,
        undefined,
        undefined,
        undefined,
        this.body,
      );

      if (hit) {
        const hitDist = hit.timeOfImpact;
        // Only treat as grounded when the ray hit is facing generally upward (ignore vertical walls!)
        const hitUpDot =
          hit.normal.x * this.tmpUp.x +
          hit.normal.y * this.tmpUp.y +
          hit.normal.z * this.tmpUp.z;

        if (hitUpDot > 0.35) {
          groundedWheels++;
          this.wheelGrounded[i] = true;
          const rawCompression = maxRayLen - hitDist;
          const compression = THREE.MathUtils.clamp(rawCompression, 0, fullCompressionCap);
          const compVel = (compression - this.prevCompressions[i]) / dt;
          this.prevCompressions[i] = compression;
          this.wheelCompressions[i] = compression;
          this.wheelContactHeights[i] = compression;

          // Linear spring + sports damping + progressive bump-stop on hard landings
          let springAccel =
            compression * VEHICLE_CONFIG.springStiffness + compVel * VEHICLE_CONFIG.springDamping;
          if (compression > bumpStartComp) {
            const bumpPen = compression - bumpStartComp;
            springAccel += bumpPen * VEHICLE_CONFIG.bumpStopStiffness;
          }

          const springForce = THREE.MathUtils.clamp(springAccel * mass, 0, mass * 36);
          const ix = hit.normal.x * springForce * dt;
          const iy = hit.normal.y * springForce * dt;
          const iz = hit.normal.z * springForce * dt;

          // Apply at the unlifted wheel mount plane for accurate pitch/roll moment arms
          const mountX = this.tmpWorldOrigin.x - this.tmpUp.x * rayLift;
          const mountY = this.tmpWorldOrigin.y - this.tmpUp.y * rayLift;
          const mountZ = this.tmpWorldOrigin.z - this.tmpUp.z * rayLift;
          this.body.applyImpulseAtPoint(
            { x: ix, y: iy, z: iz },
            { x: mountX, y: mountY, z: mountZ },
            true,
          );

          this.tmpNormalSum.x += hit.normal.x;
          this.tmpNormalSum.y += hit.normal.y;
          this.tmpNormalSum.z += hit.normal.z;
          continue;
        }
      }

      // Wheel is airborne — extend smoothly toward droop
      this.wheelGrounded[i] = false;
      this.wheelContactHeights[i] = 0;
      this.prevCompressions[i] = THREE.MathUtils.lerp(this.prevCompressions[i], 0, 1 - Math.exp(-10 * dt));
      this.wheelCompressions[i] = THREE.MathUtils.lerp(
        this.wheelCompressions[i],
        0,
        1 - Math.exp(-9 * dt),
      );
    }

    // 3. Anti-roll bars couple left/right wheel compression for planted, crisp cornering
    if (this.wheelGrounded[0] || this.wheelGrounded[1]) {
      this.applyAntiRollBar(0, 1, mass, dt);
    }
    if (this.wheelGrounded[2] || this.wheelGrounded[3]) {
      this.applyAntiRollBar(2, 3, mass, dt);
    }

    // 4. Touchdown impact detection (feeds body heave & camera landing dip)
    let landingImpulse = 0;
    const isAirborne = groundedWheels === 0;
    if (this.wasAirborne && !isAirborne) {
      const impactSpeed = Math.max(0, -this.prevVertSpeed);
      if (impactSpeed > 2.2) {
        landingImpulse = THREE.MathUtils.clamp((impactSpeed - 2.2) / 14.0, 0.15, 1.35);
        this.pendingLandingImpulse = Math.max(this.pendingLandingImpulse, landingImpulse);
        this.bodyHeaveVel -= landingImpulse * 1.45;
      }
    }
    this.wasAirborne = isAirborne;

    let isBraking = false;
    let isReversing = false;
    let rawDrifting = false;

    if (this.shiftTimer > 0) {
      this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    }

    if (!isAirborne) {
      const avgNormal = this.tmpNormalSum.normalize();
      const gripFactor = Math.min(1, groundedWheels / 2.0);

      this.tmpTrackForward
        .copy(this.tmpForward)
        .addScaledVector(avgNormal, -this.tmpForward.dot(avgNormal))
        .normalize();
      this.tmpTrackRight.crossVectors(this.tmpTrackForward, avgNormal).normalize();

      // Update automatic 6-speed gearbox with subtle upshift torque dip
      let targetGear = this.currentGear;
      if (forwardSpeed < -0.5) {
        targetGear = -1;
      } else if (absForwardSpeed < 0.35 && input.throttle === 0 && input.brake === 0) {
        targetGear = 0;
      } else if (forwardSpeed >= -0.3) {
        let g = 1;
        for (let i = 1; i < this.gearSpeedThresholds.length - 1; i++) {
          if (absForwardSpeed > this.gearSpeedThresholds[i]) g = i + 1;
        }
        targetGear = g;
      }
      if (targetGear > this.currentGear && this.currentGear >= 1 && input.throttle > 0) {
        this.shiftTimer = VEHICLE_CONFIG.shiftDuration;
      }
      this.currentGear = targetGear;

      // 5. Longitudinal acceleration, engine braking, braking & reverse pause
      let accel = 0;

      if (input.throttle > 0) {
        this.reverseHoldTimer = 0;
        if (forwardSpeed < -1.0) {
          accel += VEHICLE_CONFIG.brakeDecel * input.throttle;
          isBraking = true;
        } else {
          const gIdx = Math.max(1, this.currentGear);
          const gearMult = this.gearTorqueMultipliers[gIdx] ?? 0.7;
          const speedFrac = Math.max(0, forwardSpeed) / VEHICLE_CONFIG.maxForwardSpeed;
          const topTaper = Math.max(0.05, 1 - Math.pow(speedFrac, 2.2));
          const shiftDip = this.shiftTimer > 0 ? 0.55 : 1.0;
          const driftRetain = input.handbrake ? VEHICLE_CONFIG.handbrakeThrottleRetain : 1.0;
          accel += VEHICLE_CONFIG.engineAccel * gearMult * topTaper * shiftDip * driftRetain * input.throttle;
        }
      }

      if (input.brake > 0) {
        if (forwardSpeed > 1.0) {
          accel -= VEHICLE_CONFIG.brakeDecel * input.brake;
          this.reverseHoldTimer = 0;
          isBraking = true;
        } else {
          this.reverseHoldTimer += dt;
          if (this.reverseHoldTimer >= VEHICLE_CONFIG.reverseEngageDelay || forwardSpeed < -0.3) {
            const revTaper = Math.max(
              0,
              1 - Math.max(0, -forwardSpeed) / VEHICLE_CONFIG.maxReverseSpeed,
            );
            accel -= VEHICLE_CONFIG.reverseAccel * input.brake * revTaper;
            isReversing = true;
          } else {
            // Brief crisp hold at standstill before shifting into reverse
            accel -= forwardSpeed * 12.0;
            isBraking = true;
          }
        }
      } else {
        this.reverseHoldTimer = 0;
      }

      if (input.handbrake) {
        if (Math.abs(forwardSpeed) > 0.5) {
          accel -= Math.sign(forwardSpeed) * VEHICLE_CONFIG.handbrakeDecel;
        }
        isBraking = true;
      }

      // Natural lift-off engine braking + slope hill-hold when parked
      if (input.throttle === 0 && input.brake === 0 && !input.handbrake) {
        if (Math.abs(forwardSpeed) > 1.6) {
          accel -= Math.sign(forwardSpeed) * VEHICLE_CONFIG.engineBrake;
        }
        accel -= forwardSpeed * VEHICLE_CONFIG.coastDrag;
        if (Math.abs(forwardSpeed) < 1.6) {
          const slopeGravity = this.tmpTrackForward.y * -PHYSICS_CONFIG.gravity;
          accel += slopeGravity - forwardSpeed * 9.0;
          if (Math.abs(forwardSpeed) < 0.25) {
            this.body.setLinvel(
              {
                x: linVel.x - this.tmpTrackForward.x * forwardSpeed,
                y: linVel.y - this.tmpTrackForward.y * forwardSpeed,
                z: linVel.z - this.tmpTrackForward.z * forwardSpeed,
              },
              true,
            );
          }
        }
      }

      // Quadratic aerodynamic drag
      accel -= Math.sign(forwardSpeed) * forwardSpeed * forwardSpeed * VEHICLE_CONFIG.aeroDrag;

      const longImpulse = accel * mass * gripFactor * dt;
      this.body.applyImpulse(
        {
          x: this.tmpTrackForward.x * longImpulse,
          y: this.tmpTrackForward.y * longImpulse,
          z: this.tmpTrackForward.z * longImpulse,
        },
        true,
      );

      // 6. Per-axle lateral grip (Space handbrake frees rear axle while front bites!)
      const speedGrip = 1 + speedRatio * VEHICLE_CONFIG.highSpeedGripBoost;
      const frontGrip =
        (input.handbrake ? VEHICLE_CONFIG.handbrakeFrontGrip : VEHICLE_CONFIG.frontGrip) * speedGrip;
      const rearGrip =
        (input.handbrake ? VEHICLE_CONFIG.handbrakeRearGrip : VEHICLE_CONFIG.rearGrip) * speedGrip;

      // Soft-cap extreme rear slip so drifting feels heroic and controllable instead of spinning out
      const absSlip = Math.abs(slipAngle);
      const effectiveRearGrip =
        input.handbrake && absSlip > VEHICLE_CONFIG.driftStabilizeSlip
          ? THREE.MathUtils.lerp(rearGrip, rearGrip * 0.72, (absSlip - VEHICLE_CONFIG.driftStabilizeSlip) * 1.8)
          : rearGrip;

      // Stability guard only — must sit above the grip coefficients' output so
      // cornering force is governed by slip-proportional grip, not this clamp
      const axleForceCap = mass * 16.5 * dt;

      // Front axle world point
      this.tmpAxlePoint.set(0, -0.05, -1.36).applyQuaternion(quat).add(pos);
      const frontLatVel = this.pointLateralVelocity(this.tmpAxlePoint, linVel, this.tmpAngVel, this.tmpTrackRight);
      const frontLatImp = THREE.MathUtils.clamp(
        -frontLatVel * frontGrip * gripFactor * 0.52 * mass * dt,
        -axleForceCap,
        axleForceCap,
      );
      this.body.applyImpulseAtPoint(
        {
          x: this.tmpTrackRight.x * frontLatImp,
          y: this.tmpTrackRight.y * frontLatImp,
          z: this.tmpTrackRight.z * frontLatImp,
        },
        { x: this.tmpAxlePoint.x, y: this.tmpAxlePoint.y, z: this.tmpAxlePoint.z },
        true,
      );

      // Rear axle world point
      this.tmpAxlePoint.set(0, -0.05, 1.32).applyQuaternion(quat).add(pos);
      const rearLatVel = this.pointLateralVelocity(this.tmpAxlePoint, linVel, this.tmpAngVel, this.tmpTrackRight);
      const rearLatImp = THREE.MathUtils.clamp(
        -rearLatVel * effectiveRearGrip * gripFactor * 0.52 * mass * dt,
        -axleForceCap,
        axleForceCap,
      );
      this.body.applyImpulseAtPoint(
        {
          x: this.tmpTrackRight.x * rearLatImp,
          y: this.tmpTrackRight.y * rearLatImp,
          z: this.tmpTrackRight.z * rearLatImp,
        },
        { x: this.tmpAxlePoint.x, y: this.tmpAxlePoint.y, z: this.tmpAxlePoint.z },
        true,
      );

      // 7. Gentle speed-scaled downforce + crest ground adhesion
      const downforce =
        (VEHICLE_CONFIG.downforceCoeff * forwardSpeed * forwardSpeed +
          (groundedWheels >= 2 ? VEHICLE_CONFIG.groundAdhesion : 0)) *
        mass *
        dt;
      this.body.applyImpulse(
        {
          x: -avgNormal.x * downforce,
          y: -avgNormal.y * downforce,
          z: -avgNormal.z * downforce,
        },
        true,
      );

      // 8. Smooth torque-driven arcade yaw steering (speed-sensitive + drift-assisted)
      const dirSign = forwardSpeed >= -0.4 ? 1 : -1;
      const steerAuth = THREE.MathUtils.clamp(absForwardSpeed / 5.5, 0, 1);
      const yawRateScale = THREE.MathUtils.lerp(
        VEHICLE_CONFIG.turnYawRateLow,
        VEHICLE_CONFIG.turnYawRateHigh,
        Math.pow(speedRatio, 0.72),
      );

      let targetYawRate = -shapedSteer * dirSign * yawRateScale * steerAuth;

      if (input.handbrake && absForwardSpeed > 5.0) {
        if (isCounterSteering) {
          targetYawRate += -shapedSteer * dirSign * VEHICLE_CONFIG.driftCounterAssist * steerAuth;
        } else if (input.steer !== 0) {
          targetYawRate += -shapedSteer * dirSign * VEHICLE_CONFIG.driftYawAssist * steerAuth;
        }
      }

      const currentYawRate = this.tmpAngVel.dot(this.tmpUp);
      const yawErr = targetYawRate - currentYawRate;
      const yawDamp = input.handbrake ? VEHICLE_CONFIG.yawDamping * 0.65 : VEHICLE_CONFIG.yawDamping;
      const yawImpulseMag = (yawErr * VEHICLE_CONFIG.yawTorqueGain - currentYawRate * yawDamp * 0.28) * mass * dt;
      const clampedYawImp = THREE.MathUtils.clamp(yawImpulseMag, -mass * 14 * dt, mass * 14 * dt);

      this.body.applyTorqueImpulse(
        {
          x: this.tmpUp.x * clampedYawImp,
          y: this.tmpUp.y * clampedYawImp,
          z: this.tmpUp.z * clampedYawImp,
        },
        true,
      );

      // 9. Track-normal pitch/roll alignment & angular damping (taut suspension poise)
      this.tmpCross.crossVectors(this.tmpUp, avgNormal);
      const localPitchRate = this.tmpAngVel.dot(this.tmpRight);
      const localRollRate = this.tmpAngVel.dot(this.tmpForward);

      const alignX =
        this.tmpCross.x * VEHICLE_CONFIG.uprightTorqueStrength -
        (this.tmpRight.x * localPitchRate + this.tmpForward.x * localRollRate) * VEHICLE_CONFIG.uprightAngularDamp;
      const alignY =
        this.tmpCross.y * VEHICLE_CONFIG.uprightTorqueStrength -
        (this.tmpRight.y * localPitchRate + this.tmpForward.y * localRollRate) * VEHICLE_CONFIG.uprightAngularDamp;
      const alignZ =
        this.tmpCross.z * VEHICLE_CONFIG.uprightTorqueStrength -
        (this.tmpRight.z * localPitchRate + this.tmpForward.z * localRollRate) * VEHICLE_CONFIG.uprightAngularDamp;

      this.body.applyTorqueImpulse(
        { x: alignX * mass * dt, y: alignY * mass * dt, z: alignZ * mass * dt },
        true,
      );

      rawDrifting =
        absForwardSpeed > 6.5 && (Math.abs(lateralSpeed) > 3.2 || (input.handbrake && Math.abs(slipAngle) > 0.14));
    } else {
      // Airborne behavior: smooth leveling toward horizon + light mid-air pitch/yaw trim
      const dragAccel = -speedRatio * 0.22;
      if (absForwardSpeed > 0.5) {
        this.body.applyImpulse(
          {
            x: linVel.x * dragAccel * mass * dt,
            y: 0,
            z: linVel.z * dragAccel * mass * dt,
          },
          true,
        );
      }

      // Level pitch & roll gracefully so jumps land cleanly on all 4 wheels
      this.tmpCross.crossVectors(this.tmpUp, this.worldUp);
      const localPitchRate = this.tmpAngVel.dot(this.tmpRight);
      const localRollRate = this.tmpAngVel.dot(this.tmpForward);
      const localYawRate = this.tmpAngVel.dot(this.tmpUp);

      const pitchTrim = (input.brake - input.throttle) * VEHICLE_CONFIG.airPitchTrim * 0.35;
      const yawTrim = -input.steer * VEHICLE_CONFIG.airYawTrim;

      const tx =
        this.tmpCross.x * VEHICLE_CONFIG.airStabilizeStrength +
        this.tmpRight.x * (pitchTrim - localPitchRate * VEHICLE_CONFIG.airAngularDamping) -
        this.tmpForward.x * localRollRate * VEHICLE_CONFIG.airAngularDamping +
        this.tmpUp.x * (yawTrim - localYawRate * 1.4);
      const ty =
        this.tmpCross.y * VEHICLE_CONFIG.airStabilizeStrength +
        this.tmpRight.y * (pitchTrim - localPitchRate * VEHICLE_CONFIG.airAngularDamping) -
        this.tmpForward.y * localRollRate * VEHICLE_CONFIG.airAngularDamping +
        this.tmpUp.y * (yawTrim - localYawRate * 1.4);
      const tz =
        this.tmpCross.z * VEHICLE_CONFIG.airStabilizeStrength +
        this.tmpRight.z * (pitchTrim - localPitchRate * VEHICLE_CONFIG.airAngularDamping) -
        this.tmpForward.z * localRollRate * VEHICLE_CONFIG.airAngularDamping +
        this.tmpUp.z * (yawTrim - localYawRate * 1.4);

      this.body.applyTorqueImpulse(
        { x: tx * mass * dt, y: ty * mass * dt, z: tz * mass * dt },
        true,
      );
    }

    // Drift badge hysteresis so it stays crisp and flicker-free
    if (rawDrifting) {
      this.driftHoldTimer = 0.16;
    } else {
      this.driftHoldTimer = Math.max(0, this.driftHoldTimer - dt);
    }
    const isDrifting = this.driftHoldTimer > 0 && !isAirborne;

    // 10. Expressive visual body weight transfer (squat/dive/roll/heave)
    const rawLongAccel = THREE.MathUtils.clamp((forwardSpeed - this.prevForwardSpeed) / dt, -35, 35);
    const rawLatAccel = THREE.MathUtils.clamp((lateralSpeed - this.prevLateralSpeed) / dt, -35, 35);
    this.prevForwardSpeed = forwardSpeed;
    this.prevLateralSpeed = lateralSpeed;
    this.prevVertSpeed = vertSpeed;

    const gSmooth = 1 - Math.exp(-VEHICLE_CONFIG.bodyTransferSmooth * dt);
    this.smoothLongAccel = THREE.MathUtils.lerp(this.smoothLongAccel, rawLongAccel, gSmooth);
    this.smoothLatAccel = THREE.MathUtils.lerp(this.smoothLatAccel, rawLatAccel, gSmooth);

    // Accelerating (+longAccel) squats the rear -> nose UP (-Z moves +Y) -> positive rotation.x?
    // Right-hand rule around +X: thumb right, fingers curl +Y -> +Z -> -Y -> -Z.
    // So NEGATIVE rotation.x raises -Z (nose up squat), POSITIVE rotation.x drops -Z (brake dive)!
    const targetPitch = !isAirborne
      ? THREE.MathUtils.clamp(
          -this.smoothLongAccel * VEHICLE_CONFIG.bodyPitchScale,
          -VEHICLE_CONFIG.bodyMaxPitch,
          VEHICLE_CONFIG.bodyMaxPitch,
        )
      : 0;
    // Turning RIGHT (steer > 0): body rolls LEFT (-X dips DOWN, +X lifts UP) = POSITIVE rotation.z
    const targetRoll = !isAirborne
      ? THREE.MathUtils.clamp(
          (this.steerInput * absForwardSpeed * 0.42 - this.smoothLatAccel) * VEHICLE_CONFIG.bodyRollScale,
          -VEHICLE_CONFIG.bodyMaxRoll,
          VEHICLE_CONFIG.bodyMaxRoll,
        )
      : 0;

    this.bodyPitch = THREE.MathUtils.lerp(this.bodyPitch, targetPitch, gSmooth);
    this.bodyRoll = THREE.MathUtils.lerp(this.bodyRoll, targetRoll, gSmooth);

    // Spring-damper heave bounce on touchdown
    const heaveForce = -this.bodyHeave * 75.0 - this.bodyHeaveVel * 11.5;
    this.bodyHeaveVel += heaveForce * dt;
    this.bodyHeave = THREE.MathUtils.clamp(this.bodyHeave + this.bodyHeaveVel * dt, -0.14, 0.08);

    // Sync transform & visuals
    this.syncModelTransform();
    this.model.updateVisuals(
      dt,
      this.steerAngle,
      forwardSpeed,
      this.wheelCompressions,
      isBraking,
      isReversing,
      this.bodyPitch,
      this.bodyRoll,
      this.bodyHeave,
    );

    // Compute clean HUD telemetry
    const speedMs = Math.hypot(linVel.x, linVel.y, linVel.z);
    const isParkedIdle =
      input.throttle === 0 &&
      input.brake === 0 &&
      !isAirborne &&
      absForwardSpeed < 0.35;
    const speedKmh = isParkedIdle ? 0 : absForwardSpeed > 0.2 ? speedMs * 3.6 : 0;

    let gear = 'N';
    let rpmRatio = 0.08;
    if (!isParkedIdle && this.currentGear === -1) {
      gear = 'R';
      rpmRatio = THREE.MathUtils.clamp(absForwardSpeed / VEHICLE_CONFIG.maxReverseSpeed, 0.16, 0.95);
    } else if (!isParkedIdle && this.currentGear >= 1) {
      gear = String(this.currentGear);
      const lo = this.gearSpeedThresholds[this.currentGear - 1] * 0.68;
      const hi = this.gearSpeedThresholds[this.currentGear];
      rpmRatio = THREE.MathUtils.clamp((absForwardSpeed - lo) / Math.max(1, hi - lo), 0.22, 1.0);
    }

    this.telemetry = {
      speedKmh,
      speedMs,
      forwardSpeedMs: forwardSpeed,
      lateralSpeedMs: lateralSpeed,
      longAccel: this.smoothLongAccel,
      latAccel: this.smoothLatAccel,
      slipAngle,
      landingImpulse,
      gear,
      rpmRatio,
      steerAngle: this.steerAngle,
      steerNormalized: this.steerInput,
      groundedWheels,
      isDrifting,
      isBraking,
      isReversing,
      isAirborne,
    };
  }

  private applyAntiRollBar(leftIdx: number, rightIdx: number, mass: number, dt: number): void {
    const travelLeft = this.wheelGrounded[leftIdx] ? this.wheelContactHeights[leftIdx] : 0;
    const travelRight = this.wheelGrounded[rightIdx] ? this.wheelContactHeights[rightIdx] : 0;
    const diff = travelLeft - travelRight;
    if (Math.abs(diff) < 0.002) return;

    const arbImp = diff * VEHICLE_CONFIG.antiRollStiffness * mass * dt;
    const pos = this.position;
    const quat = this.quaternion;

    if (this.wheelGrounded[leftIdx]) {
      const wp = VEHICLE_CONFIG.wheelPositions[leftIdx];
      this.tmpAxlePoint.set(wp.x, wp.y, wp.z).applyQuaternion(quat).add(pos);
      this.body.applyImpulseAtPoint(
        { x: this.tmpUp.x * arbImp, y: this.tmpUp.y * arbImp, z: this.tmpUp.z * arbImp },
        { x: this.tmpAxlePoint.x, y: this.tmpAxlePoint.y, z: this.tmpAxlePoint.z },
        true,
      );
    }
    if (this.wheelGrounded[rightIdx]) {
      const wp = VEHICLE_CONFIG.wheelPositions[rightIdx];
      this.tmpAxlePoint.set(wp.x, wp.y, wp.z).applyQuaternion(quat).add(pos);
      this.body.applyImpulseAtPoint(
        { x: -this.tmpUp.x * arbImp, y: -this.tmpUp.y * arbImp, z: -this.tmpUp.z * arbImp },
        { x: this.tmpAxlePoint.x, y: this.tmpAxlePoint.y, z: this.tmpAxlePoint.z },
        true,
      );
    }
  }

  private pointLateralVelocity(
    worldPoint: THREE.Vector3,
    linVel: THREE.Vector3,
    angVel: THREE.Vector3,
    rightDir: THREE.Vector3,
  ): number {
    const pos = this.position;
    const rx = worldPoint.x - pos.x;
    const ry = worldPoint.y - pos.y;
    const rz = worldPoint.z - pos.z;
    // v_point = v_lin + omega x r
    const vx = linVel.x + (angVel.y * rz - angVel.z * ry);
    const vy = linVel.y + (angVel.z * rx - angVel.x * rz);
    const vz = linVel.z + (angVel.x * ry - angVel.y * rx);
    return vx * rightDir.x + vy * rightDir.y + vz * rightDir.z;
  }

  /**
   * Soft-glancing track-edge containment prevents cuboid corners from snagging
   * nose-first into side barriers while retaining satisfying arcade wall-ride flow.
   */
  public enforceGlancingBarrier(
    framePos: THREE.Vector3,
    frameRight: THREE.Vector3,
    frameTangent: THREE.Vector3,
    frameUp: THREE.Vector3,
    maxDriveHalfWidth: number,
    dt: number,
  ): void {
    const pos = this.position;
    const dx = pos.x - framePos.x;
    const dy = pos.y - framePos.y;
    const dz = pos.z - framePos.z;

    const latOffset = dx * frameRight.x + dy * frameRight.y + dz * frameRight.z;
    const safeHalf = maxDriveHalfWidth - 1.02;
    const absLat = Math.abs(latOffset);
    if (absLat <= safeHalf) return;

    const sideSign = latOffset >= 0 ? 1 : -1;
    const penetration = absLat - safeHalf;

    // Only intervene near road deck height (never snag if somehow far above/below)
    const vertOffset = dx * frameUp.x + dy * frameUp.y + dz * frameUp.z;
    if (vertOffset < -1.5 || vertOffset > 5.0) return;

    // 1. Gently pull position back inside the smooth rail plane
    this.body.setTranslation(
      {
        x: pos.x - frameRight.x * sideSign * penetration,
        y: pos.y - frameRight.y * sideSign * penetration,
        z: pos.z - frameRight.z * sideSign * penetration,
      },
      true,
    );

    // 2. Deflect outward velocity inward & preserve tangential forward momentum
    const linVel = this.linearVelocity;
    const outVel = (linVel.x * frameRight.x + linVel.y * frameRight.y + linVel.z * frameRight.z) * sideSign;
    if (outVel > 0) {
      const tangentSpeed =
        linVel.x * frameTangent.x + linVel.y * frameTangent.y + linVel.z * frameTangent.z;
      const bounceBack = -Math.max(0.8, outVel * VEHICLE_CONFIG.barrierBounce);
      const dvOut = (bounceBack - outVel) * sideSign;
      const dragTangent = tangentSpeed * (VEHICLE_CONFIG.barrierSpeedRetain - 1.0) * 0.35;

      this.body.setLinvel(
        {
          x: linVel.x + frameRight.x * dvOut + frameTangent.x * dragTangent,
          y: linVel.y + frameRight.y * dvOut + frameTangent.y * dragTangent,
          z: linVel.z + frameRight.z * dvOut + frameTangent.z * dragTangent,
        },
        true,
      );
    }

    // 3. Gently rotate nose back along the track tangent so angled hits glide instead of pinning
    const quat = this.quaternion;
    this.tmpForward.set(0, 0, -1).applyQuaternion(quat).normalize();
    const noseIntoWall =
      (this.tmpForward.x * frameRight.x +
        this.tmpForward.y * frameRight.y +
        this.tmpForward.z * frameRight.z) *
      sideSign;

    if (noseIntoWall > 0.04) {
      const alignDir = sideSign > 0 ? 1 : -1; // right wall pushes yaw left (+Y), left wall pushes yaw right (-Y)
      const av = this.body.angvel();
      const speedMag = Math.hypot(linVel.x, linVel.z);
      const yawCorrection = alignDir * noseIntoWall * (3.2 + Math.min(4.5, speedMag * 0.14));
      const blend = 1 - Math.exp(-10.5 * dt);
      const targetYaw = av.y * (1 - blend) + yawCorrection * blend;

      this.body.setAngvel(
        {
          x: av.x * 0.85,
          y: targetYaw,
          z: av.z * 0.85,
        },
        true,
      );
    }
  }

  public consumeLandingImpulse(): number {
    const val = this.pendingLandingImpulse;
    this.pendingLandingImpulse = 0;
    return val;
  }

  public syncModelTransform(): void {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.model.root.position.set(t.x, t.y, t.z);
    this.model.root.quaternion.set(r.x, r.y, r.z, r.w);
  }
}
