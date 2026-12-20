export const PALETTE = {
  // Sky & atmosphere — vibrant sunlit electric horizon
  skyZenith: 0x163d8a,
  skyMid: 0x2f88c9,
  skyHorizon: 0xffa66b,
  skyBottom: 0xffd2a1,
  fogColor: 0xe3b99f,
  sunColor: 0xfff3d6,

  // Track — crisp architectural racing ribbon
  roadBase: '#2c3442',
  roadEdge: '#ece8df',
  roadCenter: '#f4f0e6',
  curbA: 0xff5a36, // vermilion orange
  curbB: 0xf4f1ea, // warm alabaster
  barrier: 0xeae6dd,
  barrierAccent: 0x16d2c7, // bright teal
  barrierApex: 0xff5a36,
  underside: 0x1f2837,
  undersideRib: 0x35445b,
  pylon: 0xd9d4c9,
  pylonBand: 0xff5a36,

  // Car — original rally-inspired twin-tone livery
  carPrimary: 0xf4f2ec, // matte chalk white
  carSecondary: 0xff5530, // vermilion racing stripe
  carTrim: 0x1c222d, // dark graphite aero/chassis
  carGlass: 0x162436,
  carRim: 0xe6e4de,
  carCaliper: 0xff5530,
  carHeadlight: 0xfff6dd,
  carTaillight: 0xff2b38,
  carAccent: 0x18d9cb,

  // Environment abstract monoliths
  monoLight: 0xf7efe4,
  monoCoral: 0xff7657,
  monoTeal: 0x22b8b8,
  monoCobalt: 0x2a5cb8,
  monoGold: 0xffc65c,
  monoSlate: 0x2c4a75,
} as const;

export const PHYSICS_CONFIG = {
  fixedDt: 1 / 60,
  maxFrameDt: 0.05,
  gravity: -24.5, // Responsive arcade gravity with satisfying jump hangtime
  solverIterations: 8,
} as const;

export const TRACK_CONFIG = {
  segments: 320,
  roadWidth: 16.4,
  curbWidth: 1.05,
  curbHeight: 0.14,
  barrierWidth: 0.55,
  barrierHeight: 0.92,
  barrierOuterFlare: 0.18,
  deckThickness: 1.45,
  maxBankAngle: 0.18, // ~10.3 deg max banking on fast sweepers
  bankFactor: 13.5,
  checkpointCount: 4,
} as const;

export const VEHICLE_CONFIG = {
  mass: 1180,
  // Chassis collision box (raised so bottom stays clear during full suspension compression)
  chassisHalfWidth: 0.90,
  chassisHalfHeight: 0.39,
  chassisHalfLength: 1.98,
  chassisColliderOffsetY: 0.31,

  // 4-corner raycast suspension offsets relative to rigid body center
  wheelPositions: [
    { name: 'fl', x: -0.94, y: 0.06, z: -1.36, isFront: true },
    { name: 'fr', x: 0.94, y: 0.06, z: -1.36, isFront: true },
    { name: 'rl', x: -0.98, y: 0.06, z: 1.32, isFront: false },
    { name: 'rr', x: 0.98, y: 0.06, z: 1.32, isFront: false },
  ] as const,

  // Raise ray origin inside chassis so rays never start below trimesh on steep landings
  rayOriginLift: 0.28,
  wheelRadius: 0.37,
  suspensionRestLength: 0.34,
  suspensionMaxTravel: 0.22,
  springStiffness: 56.0, // normalized by mass (acceleration per m compression)
  springDamping: 8.6, // normalized by mass (slightly taut sports damping)
  bumpStopStart: 0.72, // fraction of max suspension travel where progressive bump-stop engages
  bumpStopStiffness: 115.0,
  antiRollStiffness: 16.0, // normalized by mass — keeps corners crisp and planted
  groundAdhesion: 4.5, // gentle crest-hugging suction when wheels are near surface

  // Hybrid arcade driving curve (6-speed rally gearing)
  maxForwardSpeed: 56.0, // ~201 km/h
  maxReverseSpeed: 16.0, // ~58 km/h
  engineAccel: 29.0, // strong launch pull scaled by gear torque curve (kept below lateral grip ceiling so hard launches don't break traction)
  brakeDecel: 27.5, // believable progressive braking without instant freeze
  reverseAccel: 17.0,
  reverseEngageDelay: 0.14, // brief stop pause before shifting from brake to reverse
  engineBrake: 1.9, // natural lift-off deceleration
  coastDrag: 0.24,
  aeroDrag: 0.0028,
  downforceCoeff: 0.015,
  shiftDuration: 0.085, // tactile brief upshift torque dip

  // Steering & speed-dependent sensitivity
  maxSteerLowSpeed: 0.64, // rad (~36.5 deg) nimble in tight turns
  maxSteerHighSpeed: 0.21, // rad (~12 deg) keeps highway sweepers controllable
  steerTurnInRate: 10.2, // quicker, more decisive turn-in for predictable corner entry
  steerCounterRate: 14.5, // snappy counter-steering to catch drifts naturally
  steerReturnRate: 12.2,

  // Per-axle lateral grip (acceleration multiplier) — coefficients sit BELOW the
  // axle force cap so cornering force builds progressively with slip instead of
  // slamming into the clamp; rear biased over front to resist fishtailing
  frontGrip: 9.8,
  rearGrip: 10.6,
  // Handbrake (Space) genuinely frees the rear axle (1.7 vs 10.6) so slides rotate
  handbrakeFrontGrip: 8.6,
  handbrakeRearGrip: 1.7,
  // Aero-load grip bonus scaling with speed so fast sweepers hold without
  // affecting low-speed nimbleness
  highSpeedGripBoost: 0.32,
  handbrakeDecel: 6.2,
  handbrakeThrottleRetain: 0.62, // keeps drift momentum alive when holding W + Space

  // Smooth torque-driven arcade yaw authority (no robotic velocity snapping)
  turnYawRateLow: 2.25,
  turnYawRateHigh: 0.98, // enough authority to hold long sweepers without full lock
  yawTorqueGain: 12.8, // softer yaw punch so steering tracks the target rate instead of overshooting
  yawDamping: 7.4, // higher settle damping kills fishtail oscillation
  driftYawAssist: 1.45, // slightly trimmed so handbrake slides rotate without over-rotating
  driftCounterAssist: 1.9,
  driftStabilizeSlip: 0.82, // max slip angle (rad) soft-cap so slides feel heroic, not spinouts

  // Airborne pitch/roll leveling & mid-air trim
  airStabilizeStrength: 4.8,
  airAngularDamping: 2.4,
  airPitchTrim: 1.8,
  airYawTrim: 1.15,
  uprightTorqueStrength: 13.0,
  uprightAngularDamp: 4.2,

  // Dynamic visual body weight transfer (adds tactile feel on top of physics suspension)
  bodyPitchScale: 0.0022, // rad per m/s^2 accel/brake
  bodyRollScale: 0.0034, // rad per m/s^2 lateral G
  bodyMaxPitch: 0.068,
  bodyMaxRoll: 0.092,
  bodyTransferSmooth: 10.5,

  // Side-barrier glancing containment
  barrierBounce: 0.18,
  barrierSpeedRetain: 0.90,

  // Reset fallback height if car somehow leaves track
  fallResetY: -45,
} as const;

export const CAMERA_CONFIG = {
  baseFov: 60,
  maxFov: 80,
  followDistance: 7.4,
  followHeight: 2.95,
  lookAheadDistance: 5.8,
  lookAtHeight: 1.05,
  positionLerp: 8.5,
  verticalGroundLerp: 7.2,
  verticalAirLerp: 4.2, // looser follow during jumps so airtime reads dramatically
  targetLerp: 11.5,
  velocityAlignRate: 5.8,
  speedFovLerp: 5.0,
  accelOffsetScale: 0.032, // subtle surge pullback on accel / tuck-in on braking
  steerOffsetScale: 1.25, // gently swings camera outside turn/drift to frame the apex
  landingDipScale: 0.045,
  minClearanceAboveCar: 0.65,
  minClearanceAboveTrack: 1.55,
} as const;
