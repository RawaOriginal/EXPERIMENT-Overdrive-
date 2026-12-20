# Project memory

## Product intent & audience

- OVERDRIVE: original 3D browser-based driving obstacle-course game (arcade racer).
- Target experience: playable in-browser, drift-focused driving on a procedural track; audience implied to be casual web players.
- Project is pre-release; current focus is inspection/audit before changes; user wants approval-gated edits (read-only until explicitly approved).

## Brand personality & voice

- "OVERDRIVE" — high-energy arcade racing tone; track named "Helix Ridge", implying stylized ridge/mountain course identity.

## Visual design & UX direction

- Low-poly 3D aesthetic: extruded low-poly car (chassis, fenders, wing, 5-spoke wheels), procedural canvas textures (road, start strip, gantry banners, chevrons), shader sky dome, fog, floating architecture.
- Track: closed Catmull-Rom spline with banked corners, curbs, barriers, sector gantries, chevron boards, pylons.
- Camera: third-person chase cam with velocity-blended follow, speed-based FOV, drift swing, spring-damper landing dip, ground clamp.
- HUD: SVG arc speed gauge, gear badge, RPM bar, lap/timer/best, status pills (drift/brake/air), keyboard indicator cluster. Always-on controls card (candidate for contextual reveal).
- No start menu, pause, or results screens yet; UI boots directly into driving.
- Tire smoke drift effects; car-following shadow-casting sun.

## Decisions, constraints & rationale

- Stack: Vite + TypeScript + Three.js + Rapier physics (WASM). Structure: `main.ts` → `Game.create` → fixed-timestep 60 Hz accumulator loop with interpolation; nine modules under `src/game/`.
- Rapier used only for collision/gravity; all driving forces (suspension, tires, steering, aero) are custom impulses on a zero-friction chassis with CCD.
- Vehicle model: 4-wheel raycast suspension (spring/damper/bump-stops/anti-roll), 6-speed auto gearbox with torque curves, speed-sensitive steering + counter-steer detection, per-axle grip, handbrake rear-grip release, drag/downforce/engine braking, delayed reverse.
- Drift: handbrake-based with yaw assist, slide soft-cap for self-stabilization, hysteresis on drift detection.
- Barrier handling: "glancing barrier" reposition/redirect safety net instead of pure trimesh collision; fall-reset below track; reset (R) ray-probes road for exact placement.
- Lap logic: timer starts on first movement; sectors validated in order; start-line crossing via progress wrap check.
- Builds and typechecks cleanly; dispose/cleanup handled. Bundle is 2.6 MB (912 KB gz) — Three.js + Rapier in one chunk; code-splitting deferred.
- A Supabase backend is provisioned and available (candidate for best-lap persistence); no auth wired yet — if used, keep any credentials in secure storage only.
- Debug handle `window.__OVERDRIVE__` ships in production (to remove).

## Open questions & assumptions

- Which prioritized improvements the user will approve: (1) Supabase best-lap persistence, (2) fix standing-start lap inflation (reset timer on first line crossing), (3) start/pause overlay, (4) engine/drift/landing audio (WebAudio synth), (5) gamepad support, (6) bundle code-splitting, (7) robustness pass (wrap-tolerant checkpoints, undefined frame guard, remove debug handle).
- Known minor issues unconfirmed as bugs: handbrake/reverse jitter at low speed; curb-strike suspension jitter; frame-dt vs fixed-step inconsistency in glancing-barrier angvel blend.
- Assumed priorities: replay value (persistence, lap fairness) and game feel (audio, menus) matter most; mobile/touch controls not yet requested.
- Best-lap currently in-memory only; lost on reload.