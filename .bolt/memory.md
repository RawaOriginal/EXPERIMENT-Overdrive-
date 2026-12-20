# Project memory

## Product intent & audience

- OVERDRIVE: original 3D browser-based arcade driving obstacle-course game; drift-focused driving on a procedural track for casual web players.
- Pre-release; user works approval-gated, incremental changes preferred over rewrites.
- Phase 1 (vehicle handling/physics tuning) implemented and verified — typecheck and production build pass; awaiting user in-game feedback.

## Brand personality & voice

- "OVERDRIVE" — high-energy arcade racing tone; track named "Helix Ridge" (stylized ridge/mountain course identity).

## Visual design & UX direction

- Low-poly 3D aesthetic: extruded low-poly car, procedural canvas textures (road, start strip, gantry banners, chevrons), shader sky dome, fog, floating architecture.
- Track: closed Catmull-Rom spline with banked corners, curbs, barriers, sector gantries, chevron boards, pylons.
- Camera: third-person chase cam with velocity-blended follow, speed-based FOV, drift swing, spring-damper landing dip. HUD: SVG arc speed gauge, gear badge, RPM bar, lap/timer/best, status pills, keyboard cluster.
- No start menu, pause, or results screens yet; UI boots directly into driving. Tire smoke drift effects present.
- Camera, HUD, and track geometry are out of scope during physics-tuning phases.

## Decisions, constraints & rationale

- Stack: Vite + TypeScript + Three.js + Rapier physics (WASM). `main.ts` → `Game.create` → fixed-timestep 60 Hz accumulator loop; nine modules under `src/game/`.
- Rapier used only for collision/gravity; all driving forces (suspension, tires, steering, aero) are custom impulses on a zero-friction chassis with CCD.
- Vehicle model: 4-wheel raycast suspension, 6-speed auto gearbox, speed-sensitive steering + counter-steer detection, per-axle grip, handbrake rear-grip release, drag/downforce, delayed reverse.
- Drift design: handbrake-based with yaw assist, slide soft-cap, hysteresis; drift must remain controllable while normal driving stays stable.
- Key tuning architecture insight: lateral force clamp (`axleForceCap` in `VehicleController.ts`) must be raised in tandem with grip values in `src/game/config.ts` or grip increases won't land.
- Current tuning state (post phase 1, reported to user): frontGrip 17.2, rearGrip 16.8, handbrakeFrontGrip 12.6, handbrakeRearGrip 2.9, engineAccel 29, handbrakeThrottleRetain 0.62, steerTurnInRate 10.2, yawTorqueGain 12.8, yawDamping 6.4, driftYawAssist 1.45, axleForceCap mass × 14.0. Changes were made only in `config.ts` and `VehicleController.ts`.
- Main tuning dials for feel adjustments: `handbrakeRearGrip` and `driftYawAssist` (drift looseness), `yawDamping`/`yawTorqueGain` (fishtail).
- Barrier handling: "glancing barrier" reposition/redirect safety net; fall-reset below track; reset (R) ray-probes road.
- Lap logic: timer starts on first movement; sectors validated in order; start-line crossing via progress wrap check.
- Builds and typechecks cleanly; dispose/cleanup handled. Bundle 2.6 MB (912 KB gz) — code-splitting deferred.
- Supabase backend provisioned (candidate for best-lap persistence); no auth wired — keep credentials in secure storage only.
- Debug handle `window.__OVERDRIVE__` ships in production (to remove).

## Open questions & assumptions

- Pending in-game testing of phase 1 tuning: corner hold at 150+ km/h, drift quality at 80–100 km/h (Space + steer), fishtail recovery, launch traction. User feedback needed to refine values.
- Remaining candidate improvements (not yet approved): Supabase best-lap persistence, standing-start lap timer fix, start/pause overlay, WebAudio engine/drift/landing audio, gamepad support, bundle code-splitting, robustness pass (wrap-tolerant checkpoints, undefined frame guard, remove debug handle).
- Known minor issues unconfirmed: handbrake/reverse jitter at low speed; curb-strike suspension jitter; frame-dt vs fixed-step inconsistency in glancing-barrier angvel blend.
- Assumed priorities: replay value (persistence, lap fairness) and game feel (audio, menus) matter most; mobile/touch controls not requested.
- Best-lap currently in-memory only; lost on reload.