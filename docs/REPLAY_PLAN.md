# Milestone D: Instant Replay — Implementation Plan

> **Status:** Approved design decisions recorded (2026-12-09) — ready for review. Implementation (Replay PR 1) starts only after PR #72 is merged. No replay code has been written.
> **Baseline:** `origin/main` at `27b6dc3` (`index.html`, `vendor/three.min.js` r128, `docs/NEXT_FEATURE_PROPOSALS.md` §3.3, `docs/WEATHER_PLAN.md`, and Weather PR 1 `#69`).
> **Scope:** Zero-allocation 45-second typed ring-buffer recorder (player, traffic, race rivals, weather & time of day), Instant Replay playback director with scrubbing and speed controls, Automatic TV Trackside camera, Replay-to-Photo-Mode handoff, and exact world-state restoration on exit.

---

## 1. Verification Against White Isle Drive & three.js r128

Before committing to implementation choices, each proposal point was verified directly against `index.html` (`27b6dc3`), `vendor/three.min.js` (`THREE.REVISION === "128"`), and `docs/WEATHER_PLAN.md` (PR 1 `#69`):

| Topic | Proposal / Research | Verified Against WID Code & r128 | Plan for WID |
| --- | --- | --- | --- |
| **Recorder storage** | Fixed `Float32Array` ring buffer, `45 s` at `20 Hz` (`900` samples), storing `vx`/`vz` for Hermite interpolation. | `P` (`index.html:3840`) tracks `x, y, z, h, vx, vz, steer, pitch, roll, damage` plus brake/gear/slip computed in `updateHUD()` (`index.html:6710–6724`). `GH` (`index.html:4323–4353`) already demonstrates ring-like sample playback and shortest-angle heading (`wrapA()`). | **Adopt.** Allocate all `Float32Array` / `Uint8Array` buffers once; zero per-frame allocations during driving or playback. |
| **Traffic playback** | Record traffic instead of re-simulating; mark despawned/respawned cars as "not present". | `initTraffic()` (`index.html:4135`) creates **`22` traffic cars on touch devices and `34` on desktop**. `spawnTraffic()` (`index.html:4151`) and `updateTraffic()` (`index.html:4202`) use unseeded `Math.random()`, `bubbleT`, and camera-view culling (`avoidView`), and teleport despawned cars (`t.e = null; t.wx = t.wz = 1e6; t.c.G.visible = false`). | **Adopt recording with per-sample presence + spawn-generation byte.** Re-simulating drifts with `dt` and cannot scrub backwards; recording `22 / 34` slots with a `Uint8Array` presence/generation tag prevents cross-map sliding on despawn or respawn. |
| **Race rivals** | Not separated from traffic in initial summary. | `startEvent()` (`index.html:4463`) spawns up to **`3` AI rival cars** (`ev.ai`), and `showResult()` (`index.html:4618`) calls `endEvent()` (disposing/hiding `ev.ai`) before showing `#result`. | **Account for `ev.ai` explicitly.** Record up to `3` rival slots (`54 KB`) alongside traffic, and defer rival mesh teardown (or keep a lightweight replay-only rival pool) until leaving `#result` so `WATCH REPLAY` from the finish card shows the rivals too. |
| **TV camera LOS check** | Score spline cameras by ahead-distance + raycast line of sight, consistent road side, `>= 3 s` hold. | `THREE.Raycaster` exists in r128 (`index.html:3534, 5925, 6410`), **but** WID merges scenery/buildings into large static meshes—full-scene `Raycaster.intersectObjects()` on mobile would test tens of thousands of triangles. Meanwhile, WID already maintains a spatial obstacle hash `obstaclesNear()` (`index.html:5778`) with building OBBs & tree cylinders, plus analytical terrain/road height queries `meshH()` / `surfH()` used by `boomClear()` and `camFloor()` (`index.html:5776–5795`). | **Use WID's O(1) spatial ray-march (`obstaclesNear()` + `meshH/surfH`) as the primary LOS check.** Matches `boomClear`/`camFloor` accuracy at `< 0.05 ms` on mobile with zero allocations; optionally keep targeted `THREE.Raycaster` only if future non-grid occluders are added. |
| **Photo Mode bridge** | Open Photo Mode from any frozen replay frame. | `photoEnter()` (`index.html:5241`) currently allows only `state === "DRIVE" || state === "PAUSE"` and saves `PH.prev`, `camera`, `pc`, and `TRAFFIC` visibility. `photoExit()` (`index.html:5258`) restores `PH.prev` (`DRIVE` or `PAUSE`). | **Extend `photoEnter()` / `photoExit()` to accept `state === "REPLAY"`.** Freeze replay at the current scrub timestamp while `PH.on`, and return cleanly to paused `REPLAY` (keeping the pre-replay world snapshot untouched). |

---

## 2. Zero-Allocation Ring Buffer Recorder (`RPL`)

### 2.1 Sample Rate, Horizon & Memory Budget

- **Rate & duration:** `20 Hz` (`RPL_DT = 0.05 s`) over a rolling `45 s` window = **`RPL_CAP = 900` samples**.
- **Accumulation:** During `state === "DRIVE"` (free ride, races, time trials, contracts, test drives), `replayRecord(dt)` accumulates `dt` and writes one sample whenever `acc >= 0.05` (clamping `acc` after stalls so tab-throttle spikes never burst multiple identical samples).
- **Automatic pause & clean reset:** Recording pauses automatically (preserving existing samples) in `PAUSE`, `MAP`, `PHOTO`, `INTRO`, `RESULT`, `FADE`, and `REPLAY`. Leaving the road to `GARAGE` or `DEALER`, switching cars (`attachCar()`), teleporting (`fastTravel()` / `resetToRoad()`), or starting an event (`startEvent()`) **resets the ring buffer** (`head = 0, len = 0`) so replay never interpolates across a teleport or car swap.

### 2.2 Buffer Layout (Pre-Allocated Once, Zero Per-Frame GC)

All buffers are allocated once during boot (or lazily on the first `DRIVE` entry) and reused for the lifetime of the session:

| Buffer | Type | Stride / Shape | Mobile (`22` traffic) | Desktop (`34` traffic) | Contents |
| --- | --- | --- | --- | --- | --- |
| `RPL.t` | `Float64Array` | `900` | `7.2 KB` | `7.2 KB` | Monotonic replay clock timestamp (seconds) |
| `RPL.p` | `Float32Array` | `900 × 14` | `50.4 KB` | `50.4 KB` | Player: `[x, y, z, vx, vz, h, pitch, roll, steer, vF, brake, gear, slip, damage]` |
| `RPL.env` | `Float32Array` | `900 × 6` | `21.6 KB` | `21.6 KB` | World: `[tod, w0, w1, w2, w3, wet]` (Weather PR 1 + Time of Day) |
| `RPL.tr` | `Float32Array` | `900 × N × 5` | `396.0 KB` (`N=22`) | `612.0 KB` (`N=34`) | Traffic per slot (`20 B`): `[x, y, z, yaw, v]` |
| `RPL.trGen` | `Uint8Array` | `900 × N` | `19.8 KB` (`N=22`) | `30.6 KB` (`N=34`) | `0` = not present/hidden; `1..255` = spawn generation counter |
| `RPL.ai` | `Float32Array` | `900 × 3 × 5` | `54.0 KB` | `54.0 KB` | Race rivals (`ev.ai`, up to 3 cars): `[x, y, z, yaw, v]` |
| `RPL.aiGen` | `Uint8Array` | `900 × 3` | `2.7 KB` | `2.7 KB` | `0` = not present/not in race; `1..255` = rival presence tag |
| **Total** | | | **~552 KB** | **~779 KB** | Fixed upfront allocation; **0 B/frame** during drive & replay |

*(Note: `22 × 20 B × 900 = 396 KB` on phones and `34 × 20 B × 900 = 612 KB` on computers, matching `initTraffic()` at `index.html:4135`.)*

### 2.3 Interpolation Rules (20 Hz → Smooth 60+ FPS Playback)

Given playback timestamp `T` bracketing adjacent ring-buffer samples `i0` (at `t0`) and `i1` (at `t1`), with `dtSeg = t1 - t0` and normalized fraction `u = clamp((T - t0) / dtSeg, 0, 1)`:

1. **Player position (`x, z`) — Cubic Hermite interpolation:**
   Using stored velocities `(vx0, vz0)` and `(vx1, vz1)` scaled by `dtSeg`:
   $$h_{00}(u) = 2u^3 - 3u^2 + 1, \quad h_{10}(u) = u^3 - 2u^2 + u, \quad h_{01}(u) = -2u^3 + 3u^2, \quad h_{11}(u) = u^3 - u^2$$
   $$x(u) = h_{00}x_0 + h_{10}(v_{x0}\Delta t) + h_{01}x_1 + h_{11}(v_{x1}\Delta t)$$
   (and symmetrically for `z(u)`). Vertical height `y` and body `pitch` / `roll` use linear interpolation (`lerp`) with ground-clearance clamping via `surfH(x, z)` so tyres stay planted over road crests and junctions.
2. **Heading (`h`, traffic `yaw`) — Shortest-angle interpolation:**
   `h = h0 + wrapA(h1 - h0) * u` (reusing WID's existing `wrapA()` so crossing `±π` never spins the car 360°).
3. **Wheel spin — Integrated from speed during playback:**
   Wheel rotation angles are **not** stored in the ring buffer. During playback, each frame integrates:
   - Player wheels: `w.rotation.x = (w.rotation.x + vF * playDt / pc.wr) % TAU` (using the same `om = Math.abs(vF) / pc.wr` threshold `21 / 15` as `placeCarMesh()` for blurred-disc spoke switching).
   - Traffic wheels: `w.rotation.x = (w.rotation.x + v * playDt / 0.36) % TAU` (matching `updateTraffic()` at `index.html:4273`).
   - When paused (`playDt = 0`), wheels hold still; on slow-mo (`0.25×` / `0.5×`) they spin proportionally slower; on scrubbing (`seek`), wheels advance cleanly by `(newT - prevT) * vF / r`.
4. **Gear — Snapped to sample (never blended):**
   Read `gear = RPL.p[i0 * 14 + 11]` directly from the leading sample `i0` (discrete integer `0..6`, or `-1` for `R`) so HUD/cockpit gear readouts and audio RPM never display fractional gears.
5. **Steering, brake, slip, damage — Linear interpolation:**
   `steer`, `brake`, `slip`, and `damage` use `lerp(a, b, u)`. Front-wheel turn angle (`pc.front[i].rotation.y`) and interior steering wheel (`pc.steerWheel.rotation.z`) derive from interpolated `steer` and `vF` identically to `placeCarMesh()` (`index.html:5727–5728`), and `pc.tailM` brake glow illuminates whenever `brake > 0.3` (or `lampFactor > 0.3` running glow).

### 2.4 Traffic Discontinuity & "Not Present" Handling

Traffic cars routinely despawn and respawn elsewhere on the island (`spawnTraffic()` at `index.html:4151`, `clearOncoming()` at `index.html:4172`, `townN >= TOWN_CAP` culling at `index.html:4209`). To guarantee cars **never slide across the map** during forward or reverse playback:

- Each `TRAFFIC[k]` object maintains a wrapping byte counter `t.rplGen` (`1..255`, incremented every time `spawnTraffic()` places `t` on a road).
- At each `20 Hz` sample:
  - If `!t.e || !t.c.G.visible` (despawned or outside the `560 m` draw bubble), write `RPL.trGen[sample * N + k] = 0` (**not present**).
  - Otherwise write `RPL.trGen[sample * N + k] = t.rplGen` and store `[t.wx, y, t.wz, t.yaw, t.v]`.
- During replay playback between `i0` and `i1`:
  - Let `g0 = RPL.trGen[i0 * N + k]` and `g1 = RPL.trGen[i1 * N + k]`.
  - If `g0 === 0 && g1 === 0`: hide `t.c.G.visible = false`.
  - If `g0 !== g1` (the car spawned, despawned, or respawned between `i0` and `i1`): **do not interpolate positions** — snap to the active sample if `u < 0.5 ? g0 > 0 : g1 > 0`, otherwise hide `t.c.G.visible = false`.
  - Only when `g0 > 0 && g0 === g1`: interpolate `(x, y, z)` linearly (with `yaw` via `wrapA`) and compute road pitch from `surfH(x + sin(yaw)*1.3, z + cos(yaw)*1.3)` vs rear so hills stay grounded.

---

## 3. Replay Director & Automatic TV Camera

### 3.1 Entry Points & Controls

- **Entry points:**
  - `#pause`: **`INSTANT REPLAY`** button (disabled with muted hint only if `< 1.0 s` of driving has been recorded yet).
  - `#result`: **`WATCH REPLAY`** button on the post-race / post-time-trial finish card.
- **Playback controls:**
  - **Play / Pause** (`Space` or button)
  - **Timeline scrubber** (`<input type="range">`, dragging pauses or scrubs live with `MM:SS.t` readout)
  - **Speed selector** (`0.25×`, `0.5×`, `1×`, `2×`)
  - **Camera switcher** (`TV TRACKSIDE`, `HELICOPTER`, `LOW WHEEL`, `HOOD`, `FREE ORBIT`)
  - **`PHOTO MODE`** button (`V`) — jumps directly into Photo Mode on the frozen replay frame
  - **`EXIT`** (`Escape`) — restores exact live state

### 3.2 Automatic TV Trackside Camera (`TV TRACKSIDE`)

Designed to feel like motorsport broadcast coverage along Ibiza's coastal and hill roads without clipping into buildings, trees, or hill crests:

1. **Candidate generation along the road spline:**
   - Locate the car's current road edge (`nr = nearestRoad(x, z, 24)`) and direction of travel (`rdir = (vx * nr.dx + vz * nr.dz) >= 0 ? 1 : -1`).
   - Sample candidate camera anchor points ahead along the road spline (`s + rdir * d` for `d ∈ [24, 42, 62, 82] m`, continuing across connected road edges at junctions via best-aligned exit edge) on both the **left** and **right** verges at lateral offset `e.half + 3.0 m` (and `e.half + 5.0 m` fallback) and elevation `Math.max(meshH(cx, cz), surfH(cx, cz)) + 2.6 m` (clamped by `camFloor()` so terrain crests stay clear).
2. **Candidate scoring:**
   - **Ahead-distance score:** Bell curve peaking around `45–60 m` ahead of the car (weighted by current car speed `v` so faster highway runs pick slightly longer lenses/lead distances, `~65–85 m`, while tight town corners pick `~22–35 m`).
   - **Line-of-sight (LOS) score:** Ray-march in `2.0 m` steps from candidate `(cx, cy, cz)` to car `(px, py + 1.1, pz)`:
     - Check WID's spatial obstacle grid via `obstaclesNear(qx, qz, 2.5, ...)` against building OBBs (`hx, hz, cs, sn`) and dense tree trunks/crowns (`o.c, o.r >= 0.36`).
     - Check terrain/road crest clearance (`Math.max(meshH(qx, qz), surfH(qx, qz)) + 0.5 < qy`).
     - Any blocked candidate is rejected (score `-Infinity`); candidates with wide lateral clearance earn a bonus.
   - **Road-side consistency (180° rule):** Remember `RPL.tvSide ∈ {-1, +1}` from the active shot. Candidates on the **same side** of the road receive a strong preference bonus (`+0.35`) so consecutive cuts do not jarring-flip the car's screen-left/screen-right direction; the director only flips sides when the current side has no clear LOS candidate.
3. **Minimum shot hold (`>= 3.0 s`) & zoom tracking:**
   - Once a trackside shot is active, hold it for **at least `3.0 s`** (`RPL.tvHold >= 3.0`) unless:
     - the car passes far behind the camera (`dist > 95 m` receding),
     - LOS becomes occluded for `> 0.35 s`, or
     - the player manually scrubs the timeline (`|seekDelta| > 1.5 s`).
   - While holding a shot, smoothly aim at the car's predicted lead point and gently narrow telephoto `camera.fov` (`52°` as the car passes near, tightening toward `28–36°` when `> 45 m` away) so the car stays well-framed throughout the pass.
   - **Fallback:** If no road-verge candidate has clear LOS (e.g., off-road beach or dense forest), gracefully fall back to the `HELICOPTER` elevated tracking angle until a clear roadside shot opens up.

### 3.3 Additional Replay Camera Modes

- **`HELICOPTER`:** High orbiting/leading chase (`16–22 m` up, `18–26 m` offset) with smooth damped pan, great for scenic coastal sweeps.
- **`LOW WHEEL`:** Bumper/front-arch tracking mount showcasing suspension, wheel spin, and wet-road reflections (`camFloor` protected).
- **`HOOD`:** Bonnet-level forward camera with exterior shell visible.
- **`FREE ORBIT`:** Pointer/touch drag orbit & pinch/wheel distance control around the moving or paused car (reusing the same pointer-ID tracking discipline as Photo Mode).

---

## 4. Mobile & Phone Design Constraints

- **One-time allocation:** All ring buffers (`~552 KB` on mobile) allocate once; zero allocations per frame during driving or playback.
- **Paused simulation during `REPLAY`:** When `state === "REPLAY"`, `frame()` skips `driveUpdate()`, `stepPlayer()`, `collidePlayer()`, `updateTraffic()`, `updateEvent()`, `updateRadars()`, `updatePassport()`, `jobTick()`, and `updateWeather()`. Only `replayFrame(dt)`, `applyWeather()`, `applyDayNight()`, `updateLampLights()`, `syncRenderView()`, and `renderer.render()` run.
- **Touch targets & safe areas:**
  - Every replay control button (Play/Pause, Speed, Camera, Photo Mode, Exit) enforces `min-width: 44px; min-height: 44px` (`@media (pointer: coarse)` and mobile).
  - Outer container respects `var(--st)`, `var(--sr)`, `var(--sb)`, `var(--sl)` (`env(safe-area-inset-*)`).
- **Single compact bottom bar in landscape (`844×390`, `@media (max-height: 520px)`):**
  - Top edge: minimal exit chip + timecode/camera badge only (`pointer-events: auto` on buttons, `none` on empty space).
  - Bottom edge: **one** compact control bar combining Play/Pause, timeline scrubber, speed pill, camera pill, and Photo Mode button (`<= 56 px` tall + `--sb`), preserving `> 75%` clear viewport height and zero horizontal overflow on `390×844` portrait, `844×390` landscape, and `1280×720` desktop.

---

## 5. Exact World-State Restoration on Exit

Entering Instant Replay (`replayEnter(fromState)`) captures a complete, isolated `RPL.saved` snapshot before touching any scene object:

1. **Player (`P` & `pc`):**
   - Shallow-copy all numeric/boolean fields of `P` (`x, y, z, h, vx, vz, vy, r, ty, air, airT, steer, steerS, pitch, roll, thr, brkT, brkHold, holdT, holdDir, asSat, laneT, laneLock, laneWait, damage, damageT, water, flashT, scrape, onRoad`).
   - Save `pc.inside.visible`, `pc.glass.visible`, `pc.shell.visible`, `pc.front` wheel Y rotations, `pc.steerWheel.rotation.z`, `pc.wheels` X rotations, `pc.blurOn`, `pc.tailM.color.clone()`, `headLight.intensity`, `fillLight.intensity`.
   - Save `camMode`, `camP`, `camL`, `camYaw`, `camera.position`, `camera.quaternion`, `camera.up`, `camera.fov`, `lookingBehind`, and `COCKPIT_CAM`.
2. **Traffic (`TRAFFIC`):**
   - Logical simulation fields (`t.e, t.s, t.dir, t.lane, t.off, t.offCur, t.v, t.wx, t.wz, t.yaw, t.stopT, t.hitT, t.waitT, t.passT, t.damage`) are **never mutated** during replay.
   - Save each `TRAFFIC[i]`'s visual state (`visible`, `G.position`, `G.rotation`, wheel `rotation.x`) and restore it verbatim on `replayExit()`.
3. **Weather & Time of Day (`WTH`, `save.tod`, `skyClock`):**
   - Save `save.tod`, `skyClock`, `fishT`, and a deep copy of `WTH` (`cur, next, t, dur, hold, w: WTH.w.slice(), wet, rainT`).
   - **Saves held during replay:** `persist()` is held (no-op / returns early) while `state === "REPLAY"`, so neither `replayFrame()` nor any timer-driven callback can write transient replay state (`save.tod` or otherwise) to `localStorage` or trigger a cloud sync while a replay is open. `save.weatherMode`, `save.wetGrip`, and `save.todMode` are never mutated.
4. **Restoration on `replayExit()`:**
   - Restore `P`, `pc`, `TRAFFIC` visual states, `WTH`, `save.tod`, `skyClock`, `fishT`, and camera transform/FOV from `RPL.saved`.
   - Set `CAR_ENV.dirty = true`, call `applyWeather()`, `applyDayNight()`, `updateLampLights()`, `placeCarMesh(0)`, and `fitZoom(); camera.updateProjectionMatrix()`.
   - Return cleanly to `RPL.prev` (`"PAUSE"` showing `#pause`, `"RESULT"` showing `#result`, or `"DRIVE"` with `hudOn(true); audioOn(true)`).
   - **Zero drift guarantee:** `[P.x, P.z, P.h, P.vx, P.vz]`, every `TRAFFIC[i]` position/visibility, `WTH`, `save.tod`, and the entire serialized `save` object are bit-for-bit identical before `replayEnter()` and after `replayExit()`.

---

## 6. Interaction With Dynamic Weather (PR 1 Landed + PR 2)

Because Milestone C Weather PR 1 (`#69`) lands before Milestone D:

- **Sampled weather playback:** Every `20 Hz` sample stores `[tod, w0, w1, w2, w3, wet]` in `RPL.env`. During replay, `replayFrame()` linearly interpolates `tod`, `WTH.w[0..3]`, and `WTH.wet` between `i0` and `i1` (re-normalizing `WTH.w` to sum to `1.0`) and runs `applyWeather()` + `applyDayNight()`.
  - Scrubbing back into an earlier rain squall immediately brings back the storm clouds, `110–780 m` fog, glossy wet puddles (`ROAD_MATS`, `ROAD_WET_U`), daytime headlights (`lampFactor`), and rain audio bed.
  - Scrubbing forward to dry sunshine restores bright skies and matte roads—without touching the live `WTH` or `save.tod` saved in `RPL.saved`.
- **Throttled sky reflections (`CAR_ENV`):** `updateCarEnv(false)` keeps its existing `4 s` throttle during continuous replay scrubbing so dragging the timeline on a phone never triggers per-frame PMREM rebuild stalls; entering/exiting replay sets `CAR_ENV.dirty = true` once.
- **Audio & music during replay:**
  - **Audio & music during replay (Decision #2):** Music only during replays in PR 1 (gently ducked at `0.6×`). Engine, tyre, and rain SFX stay silent (`audioOn(false)`) to avoid pitch artefacts at `0.25×` slow-mo and while scrubbing; optional `1×` SFX can come later.
  - `worldNight` stays on the pre-replay astronomical value (same rule as `photoLook` at `index.html:1038`) so scrubbing across dusk never abruptly restarts or swaps the driving soundtrack.
- **Compatibility with Weather PR 2:** When PR 2 adds GPU rain particles (`rainMesh`), `WTH.rainT` advances by `playDt` during replay playback (frozen when paused) and hides cleanly indoors (`!STUDIO_ENV.on`).

---

## 7. Opening Photo Mode From Replay (`REPLAY ↔ PHOTO`)

1. **Handoff (`REPLAY → PHOTO`):**
   - Pressing `V` or tapping **`PHOTO MODE`** in `#replay` pauses replay playback, hides `#replay`, and invokes `photoEnter()`.
   - Extend `photoEnter()` (`index.html:5241`) to allow `state === "REPLAY"` in addition to `"DRIVE"` and `"PAUSE"`.
   - `PH.prev` stores `"REPLAY"`. `photoEnter()` captures the current replay camera position/FOV, player car pose/steering, and traffic visibility (so nothing jumps on entry!).
   - All Milestone B Enhanced Photo Mode controls (orbit, roll, `16–85 mm` focal length, front-wheel pose, rule-of-thirds grid, traffic toggle, looks, and future PR 2 weather/TOD scrubbers) work identically on the frozen replay moment.
2. **Return (`PHOTO → REPLAY`):**
   - `photoExit()` restores the frozen replay frame's camera, car pose, traffic visibility, and replay lighting/weather, shows `#replay`, and sets `state = "REPLAY"` (still paused at the exact same scrub timestamp `RPL.playT`).
   - `RPL.saved` (the live pre-replay world snapshot) remains untouched throughout the nested Photo Mode visit, so subsequently exiting Replay still restores the exact live world!
3. **Capture cleanliness:** `photoCapture()` renders at `PR_MAX` with both `#replay` and `#photo` UI hidden during capture, producing clean full-resolution PNGs from any replay angle.

---

## 8. Delivery Sequence (2 PRs, After Plan Approval)

1. **PR 1 — Ring-Buffer Recorder, Replay Engine, UI & State Restoration:**
   - Pre-allocated `RPL` typed buffers (`45 s @ 20 Hz`, player + traffic with presence/gen byte + weather/TOD + rivals).
   - Replay director UI (`#replay`, `#pause` `INSTANT REPLAY`, `#result` `WATCH REPLAY`), Play/Pause, scrubber, `0.25×–2×` speed, `HELICOPTER` / `LOW WHEEL` / `HOOD` / `FREE ORBIT` cameras, exact `replayExit()` restoration, `REPLAY ↔ PHOTO` bridge, and `tests/replay.spec.js`.
2. **PR 2 — Automatic TV Trackside Camera & Mobile Polish:**
   - Spline-based `TV TRACKSIDE` camera director (`obstaclesNear()` + `camFloor()` LOS scoring, road-side consistency, `>= 3 s` hold, dynamic telephoto zoom), controller bindings, `@webgl` leak/recompile tests, and doc updates (`ARCHITECTURE.md`, `README.md`, `CHANGELOG.md`).

---

## 9. Verification & Testing Plan

### 9.1 Static Checks
- `npm run lint` (ESLint + TypeScript check against `three@0.128.0`).
- `tests/line-endings.spec.js`.

### 9.2 Automated Logic Tests (`--project=chromium`, `tests/replay.spec.js`)
- **Ring buffer & wrap-around:** Driving for `> 50 s` (stepped deterministically) wraps cleanly at `900` samples with fixed `byteLength` and zero reallocations; car switch / fast travel / garage entry resets cleanly without cross-map interpolation.
- **Interpolation math:**
  - Hermite position matches analytic quadratic/curved motion more accurately than linear midpoint.
  - Heading wraps smoothly across `+π / -π` via shortest angle (`wrapA`).
  - Gear snaps discretely (never fractional).
  - Wheel spin integrates smoothly with speed and pauses cleanly when `playDt === 0`.
- **Traffic "not present" & respawn discontinuity:** Despawning a traffic car (`trGen = 0`) hides its mesh during replay; respawning a car across the map (incrementing `trGen`) never interpolates it across the island.
- **TV Trackside camera:** Candidate selection prefers road-ahead points with clear LOS, maintains road-side consistency across cuts when unblocked, and holds each shot `>= 3.0 s` under normal driving.
- **Weather & TOD playback:** Driving across a weather transition and time-of-day shift then scrubbing backwards restores the earlier `WTH.w`, `WTH.wet`, `ROAD_MATS` roughness/color, `scene.fog`, and `lampFactor` without changing `worldNight` music or mutating `save`.
- **Exact restoration & Photo Mode round-trip:**
  - `DRIVE → PAUSE → REPLAY (scrub + switch cameras) → PHOTO (orbit + look + capture) → REPLAY → PAUSE → DRIVE` restores `[P.x, P.z, P.h, P.vx, P.vz]`, all `TRAFFIC` poses/visibility, live `WTH`, live `save.tod`, and serialized `save` bit-for-bit.
  - 15 open/close replay cycles leak zero event listeners, DOM nodes, or timers.
- **Desktop & mobile layouts:** Verify `#replay` at `1280×720`, `390×844` (portrait), and `844×390` (landscape): single bottom bar in landscape, zero horizontal overflow, zero overlapping controls, and all buttons `>= 44 px` on touch viewports.

### 9.3 Automated Real WebGL Tests (`--project=webgl`, `@webgl`)
- Entering Replay, scrubbing across weather states, opening Photo Mode, capturing a PNG, and exiting Replay adds `0` shader programs, `0` lights, and keeps `renderer.info.memory` (geometries & textures) flat across repeated cycles.

### 9.4 Physical-Phone Verification (Outside Automated CI)
- Measure driving with the 20 Hz recorder active vs baseline using `?perf` (`docs/PERFORMANCE.md`) on a real mid-range phone (`AUTO` and `SMOOTH`) to confirm zero measurable frame-time regression, and verify landscape touch scrubbing and TV camera cuts by hand.

---

## 10. Owner Decisions (Approved 2026-12-09)

1. **Post-race `WATCH REPLAY` rival retention — keep `ev.ai`:** Keep the race rivals (`ev.ai`, hidden) alive while `#result` is open and dispose them when the results card closes, so `WATCH REPLAY` shows the race rivals cleanly.
2. **Replay audio — music only in PR 1:** Play ducked background music only during replays in PR 1. Engine, tyre, and rain SFX stay silent; optional `1×` SFX can be added later.
3. **Save data — session-only:** Replays remain strictly in-session with zero new save fields, zero `localStorage` writes (`persist()` held while `state === "REPLAY"`), and zero cloud-save footprint.
