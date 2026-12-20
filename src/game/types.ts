export interface InputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
  resetPressed: boolean;
  pausePressed: boolean;
  activeKeys: {
    up: boolean;
    down: boolean;
    left: boolean;
    right: boolean;
    handbrake: boolean;
    reset: boolean;
  };
}

export interface VehicleTelemetry {
  speedKmh: number;
  speedMs: number;
  forwardSpeedMs: number;
  lateralSpeedMs: number;
  longAccel: number; // m/s^2 smoothed
  latAccel: number; // m/s^2 smoothed
  slipAngle: number; // rad signed
  landingImpulse: number; // 0..1+ one-shot peak on touchdown
  gear: string; // 'R' | 'N' | '1'..'6'
  rpmRatio: number; // 0..1
  steerAngle: number; // rad
  steerNormalized: number; // -1..1 smoothed
  groundedWheels: number;
  isDrifting: boolean;
  isBraking: boolean;
  isReversing: boolean;
  isAirborne: boolean;
}

export interface LapState {
  lap: number;
  elapsedSec: number;
  bestLapSec: number | null;
  lastLapSec: number | null;
  progress: number; // 0..1 along loop
  checkpointIndex: number;
  totalCheckpoints: number;
}

export interface HudSnapshot {
  telemetry: VehicleTelemetry;
  lap: LapState;
  input: InputState;
}
