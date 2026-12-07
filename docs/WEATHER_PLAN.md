# Milestone C: Dynamic Weather — Implementation Plan

> **Status:** Approved design decisions recorded (2026-12-08) — ready for review. Implementation (PR 1) starts only after PR #68 is merged. No weather code has been written.
> **Baseline:** `origin/main` at `c3bbfac` (`index.html`, `vendor/three.min.js` r128, `firestore.rules`, `docs/NEXT_FEATURE_PROPOSALS.md` §2).
> **Scope:** Coastal Mediterranean weather (**Clear**, **Overcast**, **Rain**, **Coastal Fog**), wet-road sheen, overcast/fog lighting, single-draw-call GPU rain, Web Audio rain bed, opt-in `WET GRIP`, and Photo Mode Time-of-Day & Weather scrubbers.

---

## 1. Verification of External Research Against WID & three.js r128

Before adopting recommendations from outside research, each API and assumption was checked directly against `vendor/three.min.js` (`THREE.REVISION === "128"`) and `index.html` (`c3bbfac`):

| Topic | External Recommendation | Verified Against r128 & WID Code | Decision for WID |
| --- | --- | --- | --- |
| **Rain geometry** | Single `InstancedMesh` of thin Y-billboarded quads, `mod()` wrap in custom `ShaderMaterial`, `depthWrite: false`, `frustumCulled: false`. Avoid `Points` (`ALIASED_POINT_SIZE_RANGE` cap), full-screen shader, and camera cylinders. | `THREE.InstancedMesh` (with `.count`), `InstancedBufferAttribute`, and `ShaderMaterial` exist in `vendor/three.min.js` and are already used in `buildVegetation()` (`index.html:2319`). | **Adopt.** Allocate one `InstancedMesh` at boot (450 max) and scale `.count` by graphics tier (`450 / 240 / 120`). |
| **Fog type & zero-recompile rule** | Mount `THREE.FogExp2(skyColor, 0)` at start and animate `density`, `fog.color`, `scene.background`. Never toggle `scene.fog` to/from `null` or switch fog classes. | Confirmed in `vendor/three.min.js` that `USE_FOG` and `FOG_EXP2` are shader defines (switching fog class recompiles every fogged shader). **However, WID already mounts linear `THREE.Fog(0xcfe0ea, 260, 1700)` at `index.html:895`**, animates `scene.fog.near`/`far` in `applyDayNight()` (`index.html:1039`), and uses a custom `sky` dome (`scene.background` is `null`). | **Adapt: keep linear `THREE.Fog` permanently mounted.** Animate only `near`, `far`, and `color` (plus `skyU.hor` horizon blend). Avoids shader recompiles, matches §2.2 distance ranges, and keeps `0–55 m` crisp near the car. |
| **Wet-road material** | Ramp `MeshStandardMaterial` `roughness` down, darken colour, optional tileable puddle `roughnessMap`, bind PMREM `envMap` at start, animate `envMapIntensity`. Avoid `Reflector` / `SSRPass`. | **WID reality check:** All 6 road materials (`asph[t]` + `padM`, `index.html:1595–1596`) are currently local `MeshLambertMaterial` instances (which lack PBR roughness/roughnessMap). `CAR_ENV.pm` already builds a PMREM sky map (`index.html:3005`), and `scene.environmentIntensity` does **not** exist in r128 (`hasSceneEnvIntensity === false`). Neither `Reflector` nor `SSRPass` is bundled. | **Adapt:** Upgrade the 6 road asphalt materials to `MeshStandardMaterial` stored in module-level `ROAD_MATS` (kept **separate** from `CAR_ENV.mats` so `carIndoors()` never puts the garage studio map on roads). Bind `envMap` + `LinearEncoding` puddle `roughnessMap` at boot before `warmUp()`. |
| **Colour & texture encoding** | Use `renderer.outputEncoding = THREE.sRGBEncoding` and `texture.encoding` (not `outputColorSpace`/`colorSpace`). | Already configured at `index.html:890–893`. **Gotcha:** `index.html:893` monkey-patches `THREE.CanvasTexture` to default to `THREE.sRGBEncoding`, and `index.html:892` monkey-patches `Color.prototype.setHex` to call `convertSRGBToLinear()`. | **Follow strictly:** Any procedural `CanvasTexture` storing linear data (puddle roughness map, noise) **must** explicitly set `t.encoding = THREE.LinearEncoding` (as `cloudTex()` and `groundDetailTex()` do). |
| **Lights** | Keep all lights mounted from start; fade intensity/colour only. Use `renderer.physicallyCorrectLights` (not `useLegacyLights`). | Confirmed `physicallyCorrectLights` exists in r128 and WID leaves it `false` (legacy intensity scale: `sun.intensity` `0.8–3.4`, `hemi.intensity` `0.45–1.05`). WID already mounts all lights at boot (`tests/performance.spec.js:143` asserts `pressing DRIVE adds no lights`). | **Mount zero new lights.** Keep `physicallyCorrectLights` untouched (`false`) and modulate existing `sun`, `hemi`, `headLight`, `fillLight`, and `LAMP_LIGHTS` intensities/colours only. |

---

## 2. The `WTH` State Machine & Save Integration

### 2.1 Weather Presets & Pause Setting

Mirror the existing `TODS` / `save.todMode` pattern (`index.html:6255`):

```js
const WEATHERS = ["AUTO", "CLEAR", "OVERCAST", "RAIN", "FOG"];
```

| `save.weatherMode` | Label | Behaviour |
| --- | --- | --- |
| `0` (default) | `AUTO` | Starts session in `CLEAR`, holds for `90–150 s`, then transitions smoothly over `45–90 s` across Mediterranean-weighted probabilities (`CLEAR 45%`, `OVERCAST 25%`, `RAIN 15%`, `FOG 15%`). |
| `1` | `CLEAR` | Locked to Clear (`w = [1, 0, 0, 0]`). |
| `2` | `OVERCAST` | Locked to Overcast (`w = [0, 1, 0, 0]`). |
| `3` | `RAIN` | Locked to Rain (`w = [0, 0, 1, 0]`). |
| `4` | `FOG` | Locked to Coastal Fog (`w = [0, 0, 0, 1]`). |

### 2.2 Runtime `WTH` Object

```js
const WTH = {
  cur: 0,           // settled or source state index: 0 Clear, 1 Overcast, 2 Rain, 3 Fog
  next: 0,          // target state index (0..3)
  t: 1,             // transition progress 0..1 (1 = settled at `next`)
  dur: 60,          // transition duration in seconds (45..90 in AUTO; 0 on instant lock/photo)
  hold: 120,        // seconds remaining before AUTO selects a new `next`
  w: [1, 0, 0, 0],  // normalized 4-weight blend [clear, overcast, rain, fog], sum === 1
  wet: 0,           // road wetness 0..1 (builds during rain, dries slowly afterwards)
  rainT: 0,         // monotonic shader clock for falling drops (frozen in PHOTO)
};
```

Key invariants:
- **Deterministic Clear start in `AUTO`:** When `save.weatherMode === 0`, boot initializes `WTH` settled in `CLEAR` (`cur = 0, next = 0, t = 1, w = [1, 0, 0, 0], wet = 0`) with an initial `hold` of `120 s`. This guarantees bright Ibiza sunshine on first load and keeps every existing automated test (driving, racing, camera, photo mode, cars, performance) 100% deterministic in Clear weather.
- **Locked mode at boot:** When `save.weatherMode` is `1..4`, boot snaps `WTH` directly to state `save.weatherMode - 1` (`t = 1`, `wet = mode === 3 ? 1 : 0`) before `applyDayNight()` and `warmUp()`.
- **Smoothstep blending & staged rain:** Compute `s = smooth(0, 1, WTH.t)`, set `WTH.w` by interpolating `cur -> next` (always summing to `1.0`). To avoid jarring rain starting under blue sky when transitioning `CLEAR -> RAIN`, rain particle opacity follows `smooth(0.35, 0.85, WTH.w[2])` while cloud cover ramps across the full `0..1` transition—clouds build first, then rain falls.
- **Asymmetric road wetness (`WTH.wet`):** When `WTH.w[2] > 0.2`, `WTH.wet` rises toward `1` over `~20 s`. When rain stops, `WTH.wet` dries more slowly (`~45 s` in Clear, `~75 s` in Overcast/Fog), leaving realistic damp tarmac after a squall.
- **Clock gating:** `updateWeather(dt)` advances `hold`, `t`, `wet`, and `rainT` **only** while `state === "DRIVE"`. In `PHOTO`, `PAUSE`, `MAP`, `INTRO`, `RESULT`, `FADE`, `GARAGE`, and `DEALER`, weather clocks freeze cleanly (with `rainT` frozen in `PHOTO` so raindrops suspend mid-air without jumping on exit).
- **Manual Pause switch:** Cycling `#pWeather` updates `save.weatherMode`, snaps `WTH` to the chosen preset (or resumes `AUTO` from current state), sets `CAR_ENV.dirty = true`, calls `applyWeather()`, `applyDayNight()`, `syncPause()`, and `persist()`.

### 2.3 How `WTH` Reaches the Save (`localStorage` & Cloud Save)

- **Proposed additive save fields** (keeping `save.v = 3`, following the same backwards-compatible pattern as `save.cockpitFov` in PR #64):
  - `save.weatherMode`: integer `0..4`, default `0` (`AUTO`). Sanitized at load (`index.html:809`) via:
    ```js
    save.weatherMode = Math.round(num(save.weatherMode, 0, 0, 4));
    ```
  - `save.wetGrip`: boolean, default `false` (`COSMETIC`). Sanitized at load via:
    ```js
    if (typeof save.wetGrip !== "boolean") save.wetGrip = false;
    ```
- **What is NOT saved:** Transient `WTH` simulation fields (`cur`, `next`, `t`, `hold`, `w`, `wet`, `rainT`) are session-only and never persisted, avoiding frequent `localStorage` writes and cloud-sync churn.
- **Cloud save (`CL_PREFS`) & `firestore.rules`:**
  - Add `"weatherMode"` and `"wetGrip"` to `CL_PREFS` (`index.html:6476`) so changing weather settings backs up cleanly without triggering false progress-conflict dialogs in `clProg()`.
  - **No changes to `firestore.rules`.** Verified in `firestore.rules:10–15`: `saves/{uid}` stores `save` as a JSON string (`< 900 KB`), `v` (`1..100`), and `summary` (`cr`, `cars`, `lvl`, `found`, `cups`, `mods`). Two small preference keys inside the JSON payload stay well within the existing schema and size limit.
  - **Shared-origin storage hygiene (`QuotaExceededError`):** Both games hosted under `https://joyeechuah.github.io` share one browser `localStorage` quota. Although `weatherMode` and `wetGrip` add only ~35 bytes, every save write must continue to go through `saveWrite()` / `persist()` with `QuotaExceededError` handled safely (never throwing or blocking gameplay).
  - **Legacy saves:** Older saves (including `tests/fixtures/save-2026-10-27.json`) lack both keys and sanitize cleanly to `weatherMode: 0, wetGrip: false`.

---

## 3. Single-Draw-Call GPU Rain & Mobile Cost Budget

### 3.1 Architecture

- **Primitive:** One `THREE.InstancedMesh` using a 2-triangle unit quad (`PlaneGeometry(1, 1)`) and a custom `THREE.ShaderMaterial`, allocated once in `STEPS` before `warmUp()`.
- **Per-instance data:** A static `InstancedBufferAttribute` (`aSeed`, `vec4`, allocated once for `MAX_DROPS = 450`):
  - `x, y, z` ∈ `[0, 1)`: initial normalized coordinates inside the camera-centered toroidal volume (`24 m × 14 m × 24 m`);
  - `w` ∈ `[0.8, 1.25]`: per-drop speed & streak-length variation.
  - Identity `instanceMatrix` (never touched after boot—zero per-frame JS matrix uploads).
- **Vertex shader (zero JS loops, zero GC):**
  - Uniforms: `uCamPos` (`vec3`), `uCamRight` (`vec3`), `uTime` (`float`, from `WTH.rainT`), `uWind` (`vec2`, subtle horizontal slant + gentle forward streak tilt from player speed capped to avoid extreme stretching), `uAlpha` (`float`), `uColor` (`vec3`, tinted by `hemi.color` + `sun.color` so night rain stays moody rather than neon white).
  - Toroidal wrap around the camera:
    ```glsl
    vec3 box = vec3(24.0, 14.0, 24.0);
    vec3 pos = aSeed.xyz * box;
    pos.y -= uTime * (17.0 * aSeed.w);
    pos.xz += uWind * (uTime * aSeed.w);
    vec3 rel = mod(pos - uCamPos + box * 0.5, box) - box * 0.5;
    vec3 worldCenter = uCamPos + rel;
    ```
  - Cylindrical Y-axis billboarding: expand quad along `uCamRight * (position.x * 0.014)` and streak axis `normalize(vec3(uWind.x, -17.0, uWind.y)) * (position.y * (0.65 * aSeed.w))`.
  - **Cockpit / near-camera exclusion:** When `length(rel.xz) < 1.8` (or `1.2` in chase cam), collapse or fade `vAlpha` to `0` so drops never clip inside the cockpit dashboard or camera near plane (`0.25 m`).
- **Material flags:**
  - `transparent: true`, `depthWrite: false`, `depthTest: true` (buildings, cars, and cockpit pillars occlude rain behind them), `frustumCulled: false`, `side: THREE.DoubleSide`, `blending: THREE.NormalBlending` (soft tapered vertical alpha gradient in fragment shader—reads cleanly against both bright overcast skies and dark night roads without additive blowout).
  - `rainMesh.renderOrder = 5` (after opaque world & water, before HUD).
- **Indoors culling (zero depth pass needed):**
  - WID has no tunnels—only the Garage (`GARAGE`, `LOAD`, `EXIT` before `exitDoorU`) and Showroom (`DEALER` at `y = -300`).
  - Set `rainMesh.visible = rainAlpha > 0.01 && !STUDIO_ENV.on && state !== "MAP"`. During `EXIT`, gate alpha by `smooth(exitDoorU, Math.min(1, exitDoorU + 0.08), e)` so rain appears cleanly as the car drives out through the garage door.
- **Graphics-tier scaling (`save.gfx`):**
  - Adjust `rainMesh.count` whenever `applyGfx()` runs—zero reallocation, zero shader recompile:
    - `SHARP` (`save.gfx === 1`): `450` drops (`900` triangles)
    - `AUTO` (`save.gfx === 0`): `240` drops (`480` triangles)
    - `SMOOTH` (`save.gfx === 2`): `120` drops (`240` triangles)

### 3.2 Analytical Draw-Call & Mobile GPU Budget (To Be Measured on Device)

*(These are analytical upper bounds, not device measurements; actual frame times will be measured during implementation on WebGL CI and a physical mid-range phone.)*

| Metric | Clear / Overcast / Fog | Rain (`SMOOTH`) | Rain (`AUTO`) | Rain (`SHARP`) |
| --- | --- | --- | --- | --- |
| Extra draw calls | `0` (`visible = false`) | `+1` | `+1` | `+1` |
| Extra triangles | `0` | `240` | `480` | `900` |
| Est. screen pixel coverage | `0%` | `< 0.6%` | `< 1.2%` | `< 2.2%` |
| Per-frame JS vertex work | `0` | `0` (uniforms only) | `0` (uniforms only) | `0` (uniforms only) |
| Per-frame GC allocations | `0 B` | `0 B` | `0 B` | `0 B` |
| Runtime shader recompiles | `0` | `0` (warmed in `warmUp()`) | `0` | `0` |

Why this is safe on mid-range phones:
- Existing scene draw-call budget is `< 600` (`tests/performance.spec.js:101`); rain adds at most `1` draw call.
- Thin quads avoid the high overdraw of camera cylinders and avoid full-screen fragment cost (`100%` of pixels at up to `2×` DPR) that stalls tile-based mobile GPUs.
- `adaptRes()` (`index.html:6756`) continues to manage dynamic render scale in `AUTO` mode if a phone hits GPU limits.

---

## 4. Wet-Road Sheen

### 4.1 Codebase Findings & Material Architecture

In `index.html:1593–1600`, `buildRoadMeshes()` currently creates 6 local `MeshLambertMaterial` instances (`asph.coast`, `asph.highway`, `asph.country`, `asph.town`, `asph.drive`, and `padM` for junctions), sharing one `asphaltTex()` (`256×256` sRGB `CanvasTexture`).

To achieve realistic wet-road reflections with **zero extra road meshes**, **zero extra draw calls**, and **zero runtime shader recompiles**:

1. **Module-level `ROAD_MATS` registry:** Promote the 6 asphalt materials (`asph[t]` + `padM`) to a module-level `ROAD_MATS` array (keeping each material's existing `polygonOffsetFactor` / `polygonOffsetUnits` intact so road layering and junction pads never Z-fight).
2. **Upgrade `ROAD_MATS` to `THREE.MeshStandardMaterial` at boot:**
   - Initialize `CAR_ENV.tex` before `warmUp()` (e.g., call `updateCarEnv(true)` after `applyDayNight()` or during boot before `buildRoadMeshes()` / `warmUp()`) and bind `envMap: CAR_ENV.tex` on all 6 `ROAD_MATS` from creation.
   - **Keep `ROAD_MATS` separate from `CAR_ENV.mats`:** `carIndoors()` (`index.html:3038`) swaps every material in `CAR_ENV.mats` to `STUDIO_ENV.tex` while in the Garage/Dealership, and `tests/cars.spec.js:44,201` asserts `CAR_ENV.mats.size` stays bounded for car/ghost lifecycle checks. Updating `ROAD_MATS` in `updateCarEnv()` directly (`for (const m of ROAD_MATS) m.envMap = rt.texture`) keeps roads reflecting the live outdoor sky without ever receiving the indoor studio reflection or affecting `CAR_ENV.mats.size`.
3. **Procedural tileable puddle `roughnessMap` (`256×256`, `LinearEncoding`):**
   - Generated once from periodic fbm noise (like `cloudTex()`), explicitly setting `t.encoding = THREE.LinearEncoding` (overriding `index.html:893`'s `sRGBEncoding` monkey-patch), `wrapS = wrapT = THREE.RepeatWrapping`, and anisotropy matching `asphaltTex()`.
   - Stores smooth puddle variation (`~0.35` in low puddle patches, `1.0` on coarse aggregate/crown).
4. **Zero-artefact Dry → Wet blend (no dry puddle blotches, no shader recompile):**
   - Inject a single shared uniform `uWet` (`{ value: 0 }`) into `ROAD_MATS` via `onBeforeCompile` (same pattern as `buildTerrain()` at `index.html:1142` and `buildSea()` at `index.html:2374`), replacing `#include <roughnessmap_fragment>` so:
     ```glsl
     float puddle = mix(1.0, texture2D(roughnessMap, vUv * 0.22).g, uWet);
     roughnessFactor *= puddle;
     ```
   - At `uWet = 0` (**Clear**): `roughness = 0.94`, `metalness = 0.0`, `envMapIntensity = 0.06`, `color = 0xc4c2be`. Puddle variation is completely suppressed (`puddle = 1.0`), preserving the exact sun-baked matte Mediterranean asphalt look.
   - As `uWet` ramps `0 -> 1` (**Rain / damp post-rain**):
     - `roughness`: `0.94 -> 0.28` (yielding `~0.10–0.14` glassy specular inside puddle patches and `~0.28` satin damp tarmac outside puddles);
     - `envMapIntensity`: `0.06 -> 0.95` (per-material, since r128 lacks `scene.environmentIntensity`);
     - `color`: `lerp` from `0xc4c2be` to `0x6c7076` (wet asphalt absorbs diffuse light and deepens in tone, boosting specular sky/lamp contrast).
   - **Night rain lamp-pool boost:** Scale `poolMat.opacity` (`index.html:1043`) by `1 + 0.35 * WTH.wet` so street-lamp light pools gleam warmly on wet roads at night at zero extra draw calls.
5. **All-tier rollout & mobile GPU profiling (Decision #2):**
   - Roads occupy ~25–45% of screen pixels, so moving `ROAD_MATS` from vertex-lit `MeshLambertMaterial` to per-fragment PBR `MeshStandardMaterial` with PMREM cubeUV sampling increases road fragment cost.
   - **Ship `MeshStandardMaterial` + puddle `roughnessMap` across every graphics tier (`SHARP`, `AUTO`, and `SMOOTH`)** in PR 1. Add a lighter `SMOOTH` fallback only if profiling on a real mid-range phone shows the road costs too much, and record that real-device measurement in PR 1.

---

## 5. Overcast & Fog Lighting (Zero Shader Recompiles)

### 5.1 Sky Dome Shader (`skyU` / `sky`)

Add two uniforms to `skyU` (`index.html:976`) at boot—no runtime shader recompiles:
- `cloudCov: { value: 0 }` — shifts the existing cloud coverage `smoothstep` (`index.html:989`) from `smoothstep(0.50, 0.78, n)` downward by `cloudCov * 0.42`, smoothly thickening scattered fair-weather clouds into full overcast stratus (`+0.35` Overcast, `+0.55` Rain, `+0.25` Fog).
- `haze: { value: 0 }` — blends the lower sky horizon band (`smoothstep(0.0, 0.35, y)`) toward a `fogCol` uniform (`scene.fog.color`) so distant island hills and the sea dissolve smoothly into Coastal Fog (`420 m`) and Rain (`780 m`) with no harsh horizon line.

Because `carEnvScene()` (`index.html:2993`) renders the exact same `sky.material`, **car paint and wet-road reflections automatically pick up overcast skies, storm clouds, and silver-blue fog** whenever `updateCarEnv()` refreshes!

### 5.2 Per-State Target Parameters (Blended by `WTH.w`)

All parameters blend linearly using the 4 weights `WTH.w = [clear, overcast, rain, fog]` inside `applyDayNight()`, layered cleanly on top of the existing `SKYK` sun-elevation interpolation:

| Parameter | Clear (`w[0]`) | Overcast (`w[1]`) | Rain (`w[2]`) | Coastal Fog (`w[3]`) |
| --- | --- | --- | --- | --- |
| `skyU.cloudCov` | `0.00` | `0.38` | `0.62` | `0.28` |
| `skyU.haze` | `0.00` | `0.25` | `0.55` | `0.90` |
| `sun.intensity` multiplier | `1.00×` | `0.55×` | `0.28×` | `0.60×` |
| `skyU.sunVis` multiplier | `1.00×` | `0.25×` | `0.08×` | `0.30×` |
| `hemi.intensity` multiplier | `1.00×` | `1.12×` | `0.95×` | `1.08×` |
| `scene.fog.near` (day / night) | `260 / 140 m` | `180 / 115 m` | `110 / 80 m` | `55 / 45 m` |
| `scene.fog.far` (day / night) | `1700 / 900 m` | `1150 / 700 m` | `780 / 500 m` | `420 / 320 m` |
| Sky & fog tint shift | Unchanged `SKYK` | Desaturated cool coastal grey (`35%` pull) | Storm slate-blue (`55%` pull, darker zenith) | Silver-blue marine layer (`65%` pull, brighter horizon) |
| `stars.material.opacity` | `night * 0.9` | `× 0.20` | `× 0.05` | `× 0.25` |
| `water.material.color` | Unchanged `SKYK.sea` | Slightly desaturated (`25%`) | Deep slate (`45%` toward storm) | Misty pale teal (`40%` toward fog) |

### 5.3 Headlights, Lamps, Soundtrack & `CAR_ENV` Interactions

- **Keep `night` and `worldNight` strictly astronomical:** `worldNight` drives `cruiseSong()` (`index.html:5147` switches to `island-night-drive.mp3` when `worldNight >= 0.5`), and `stars`/`townMat` track true time of day.
- **Separate `lampFactor` for bad-weather visibility:** Compute `lampFactor = Math.max(night, WTH.w[2] * 0.50 + WTH.w[3] * 0.40)` for `headLight.intensity`, `fillLight.intensity`, `TRAFFIC_MATS` emissive intensity, and `pc.tailM` daytime running glow so cars and oncoming traffic stay legible in daytime squalls and thick fog without switching daytime music to the night track.
- **`CAR_ENV` invalidation (`index.html:2998`):** Extend `CAR_ENV.key` to include `skyU.cloudCov.value` and `scene.fog.color` sum (still throttled to at most once every `4 s` during slow `AUTO` transitions, and immediate when `CAR_ENV.dirty = true` on Pause or Photo Mode weather changes). This preserves `tests/cars.spec.js:124` and `:210`.
- **Drifting coastal mist sprites deferred unless needed (Decision #4):** PR 1 ships linear `55–420 m` fog + sky horizon haze (`haze = 0.90`) at **zero extra draw calls and zero alpha overdraw**. Add low-altitude drifting mist sprites in PR 2 **only** if visual review of PR 1 shows they are needed.

---

## 6. Web Audio Rain Bed

Verified against `audioInit()` / `audioUpd()` (`index.html:4917–4953`):
- WID already loops a single 1-second white-noise `BufferSource` (`ns`) connected to four filtered gain channels (`sg`, `rg`, `cg`, `scg`) routed into `AU.master`.
- Add a fifth channel off the **existing `ns` source**—zero extra buffers, zero extra `AudioContext`s:
  - Pink-tilted rain bed: `lowpass` filter (`1400 Hz`, `Q = 0.5`) → gain `rainG` → `AU.master`.
  - In `audioUpd()`, smoothly set `AU.rainG.gain.setTargetAtTime(rainIntensity * 0.065, t, 0.25)` and soften the cutoff to `750 Hz` when `camMode === 3` (Cockpit) for a subtle cabin-roof attenuation effect.
- **Automatic mute/indoor hygiene:** Because `rainG` feeds `AU.master`, existing `audioOn(false)` calls automatically silence rain in `GARAGE`, `DEALER`, `PAUSE`, `MAP`, `PHOTO`, `INTRO`, `RESULT`, `tabStop()`, and whenever `save.sound === false`—preventing mute/pause desync.

---

## 7. `WET GRIP` Physics: Opt-In & Off by Default

**Decision: Strictly opt-in and OFF (`false`) by default.**

- Pause menu toggle `#pWetGrip`: `WET GRIP: COSMETIC` (default, `save.wetGrip = false`) vs `WET GRIP: REALISTIC` (`save.wetGrip = true`).
- **When `save.wetGrip === false` (default):**
  - Weather is visual and audio only. No physics constants are altered—`stepPlayer()` (`index.html:3917–4036`) produces **bit-for-bit identical** trajectories in Clear and Rain.
  - All existing time-trial medal times (`E.gold` / `silver` / `bronze`), ghost replays (`GH`), AI rival pacing, and physics regression tests (`tests/driving.spec.js`, `tests/racing.spec.js`, `tests/ghost.spec.js`) remain 100% deterministic and unchanged.
- **When `save.wetGrip === true` (`REALISTIC`), free ride only (`!ev`), and `onRoad && WTH.wet > 0` (Decision #3):**
  - **Races and time trials always use dry grip (`ev` active forces `wetLat = 1`, `wetBrk = 1`)**, so event times, medals, ghost laps (`GH`), and personal records stay 100% comparable regardless of weather or `save.wetGrip`.
  - In free ride on wet asphalt:
    - Peak asphalt lateral grip (`aLatRoad`, `index.html:3929`): multiplied by `1 - 0.14 * WTH.wet` (`-14%` at full soak, within §2.4's `12–16%` band). Because `aC = aLatRoad * HD.csGrip` (`index.html:3939`) derives directly from `aLatRoad`, Driving Assist automatically brakes slightly earlier for wet corners rather than understeering wide.
    - Lateral tyre damping (`index.html:3975`): multiplied by `1 - 0.14 * WTH.wet` on asphalt for progressive wet tail-out feel.
    - Service braking (`bF`, `index.html:3964`): multiplied by `1 - 0.12 * WTH.wet` for realistically longer wet stopping distances.
  - **Fog leaves grip unchanged:** Because `WTH.wet` only rises during Rain, Coastal Fog keeps dry grip (`1.0×`) and challenges braking points purely through `55–420 m` visibility.
  - **Off-road (`!onRoad`) unchanged:** Sand (`0.55`) and grass (`0.72`) already have low traction; keeping wet scaling on asphalt avoids making off-road recovery unplayable.

---

## 8. Photo Mode Interaction (Time-of-Day & Weather Scrubbers)

Milestone B (`feat/photo-mode-2`) deliberately left Time-of-Day and Weather scrubbers out of scope. Milestone C (PR 2, rebased onto merged Milestone B) adds them to `#photo`:

### 8.1 State & Precedence (`PH`)

- Add session-only preview fields to `PH` (never persisted to `save`):
  - `PH.tod`: `null` (use live `save.tod` or active `photoLook.tod`) or float `0.00..23.95` (hours).
  - `PH.weather`: `null` (`AS IS`, use live `WTH`) or `0..3` (`CLEAR`, `OVERCAST`, `RAIN`, `FOG`).
- **Interaction with `PHOTO_LOOKS`:**
  - Picking a Look (`AS IS`, `GOLDEN HOUR`, `NIGHT DRIVE`, `COASTAL SUNSET`) sets `PH.tod` to `L.tod ?? null` and syncs the Time slider readout (`HH:MM`).
  - Scrubbing the Time slider overrides `PH.tod` directly (preserving any active Look's colour tint/exposure, or reverting to neutral `AS IS` if the player chose `AS IS`) without ever mutating `save.tod`.
  - Selecting a Photo Mode Weather chip (`AS IS / CLEAR / OVERCAST / RAIN / FOG`) sets `PH.weather`, immediately snapping the previewed `w` weights and `wet` (`1` for Rain, `0` for Clear/Overcast/Fog), setting `CAR_ENV.dirty = true`, and calling `applyWeather()`, `applyDayNight()`, `updateLampLights()`, and `photoFrame(0)` so a picture snapped immediately reflects the chosen weather and sky reflections.
- **Exact restoration on `photoExit()`:**
  - Clear `PH.tod = null` and `PH.weather = null`, restore live `WTH` visual state (`applyWeather()`), set `CAR_ENV.dirty = true`, call `applyDayNight()` and `updateLampLights()`.
  - Live `save.tod`, `save.weatherMode`, `WTH.cur`, `WTH.next`, `WTH.t`, `WTH.hold`, `WTH.wet`, `WTH.rainT`, fog distances, and `ROAD_MATS` return to their exact pre-Photo-Mode values.
- **World-freeze invariant:**
  - `WTH` transitions and `WTH.rainT` do **not** advance while `state === "PHOTO"`. Captured PNGs freeze raindrops crisply in place, and the 60-frame stillness test in `tests/photo-mode.spec.js:159` continues to pass (extended to assert `WTH` fields stay constant too).
- **Capture cleanliness:**
  - `photoCapture()` renders the 3D canvas directly with `#photo.shot` hiding all UI, so the Time and Weather controls never appear in exported PNGs.

### 8.2 Desktop & Mobile (`390×844`, `844×390`) Layout Strategy

Milestone B already adds wheel pose, roll, focal length (`24–85 mm`), grid toggle, and traffic toggle to `#phLow`. Adding a Time slider (`00:00–23:55`) and 5 Weather chips directly onto `#phLow` would crowd short landscape phones (`844×390`).

Plan to keep `#phLow` uncluttered and overflow-free across desktop, `390×844` portrait, and `844×390` landscape:
- Organize `#phLow` into two compact mode tabs (e.g. `CAMERA` | `SCENE & LIGHT`, keeping `RESET` and `CAPTURE` always visible) **or** a collapsible drawer on short viewports (`max-height: 520px`, `max-width: 560px`), so every button/slider remains `>= 40–44 px` touch-reachable with zero horizontal/vertical overflow and generous unobstructed 3D viewport visibility.
- Verify keyboard shortcuts (`Escape`, `V`, `R`, `Enter`, `1–4`) still work while the Time slider has focus (`index.html:6358–6360` range-input rule).

---

## 9. Delivery Sequence (2 PRs, After Plan Approval)

1. **PR 1 — Weather Engine, Lighting, Fog, Wet Roads, Audio & Opt-In Wet Grip:**
   - `WTH` state machine, `save.weatherMode` / `save.wetGrip`, `CL_PREFS` update.
   - `skyU` (`cloudCov`, `haze`, `fogCol`) + `applyDayNight()` weather modulation + `lampFactor` + `CAR_ENV.key` update.
   - `ROAD_MATS` (`MeshStandardMaterial`, boot-bound `CAR_ENV.tex` + `LinearEncoding` puddle `roughnessMap` + `uWet` uniform).
   - `#pWeather` & `#pWetGrip` in `#pause`, opt-in `stepPlayer()` wet grip scaling, Web Audio rain channel.
   - `tests/support/instrument.js` hooks (`WTH`, `WEATHERS`, `ROAD_MATS`, `rainMesh`) + `tests/weather.spec.js` + save/cloud regression updates.
2. **PR 2 — Single-Draw-Call GPU Rain, Coastal Mist Polish & Photo Mode Scrubbers:**
   - Rebased onto merged Milestone B (`feat/photo-mode-2`).
   - `InstancedMesh` toroidal vertex-shader rain (`450 / 240 / 120` by `save.gfx`), indoor/garage-exit/cockpit culling, `warmUp()` pre-compilation.
   - Optional coastal mist sprites (if approved).
   - Photo Mode Time-of-Day & Weather scrubbers with tabbed/compact mobile layout, `photoExit()` restoration, and `@webgl` capture & performance tests.
   - Update `docs/ARCHITECTURE.md`, `README.md`, and `CHANGELOG.md`.

---

## 10. Verification & Testing Plan

### 10.1 Static Checks
- `npm run lint` (ESLint + TypeScript check in `tests/support/typecheck.js` against `three@0.128.0`).
- `tests/line-endings.spec.js` (CRLF/LF parity for `instrument.js` and `.gitattributes`).

### 10.2 Automated Logic Tests (`--project=chromium`, `--NORENDER`)
Add `tests/weather.spec.js` and extend `tests/save-system.spec.js`, `tests/cloud.spec.js`, and `tests/photo-mode.spec.js`:
- **State machine:** Boot starts settled in `CLEAR` (`weatherMode === 0`); locked modes `1..4` initialize immediately; `WTH.w` always sums to `1.0` across transitions; `WTH.wet` rises during Rain and decays slowly afterwards; clocks freeze in `PAUSE`, `MAP`, `GARAGE`, `DEALER`, and `PHOTO`.
- **Save & cloud:** Round-trip persistence of `save.weatherMode` and `save.wetGrip`; `save-2026-10-27.json` migration yields `weatherMode: 0, wetGrip: false`; malformed storage values clamp cleanly (`weatherMode: 99 -> 4`, `wetGrip: "yes" -> false`); changing weather settings does not change `clProg(save)`.
- **Physics & `WET GRIP`:**
  - With `save.wetGrip === false`, identical steering/throttle/brake sequence in Rain vs Clear produces bit-for-bit identical final `[P.x, P.z, P.h, P.vx, P.vz]`.
  - With `save.wetGrip === true` and `WTH.wet === 1` in free ride (`!ev`), peak lateral cornering rate drops by `~14%` and stopping distance from `120 km/h` increases measurably; during a race or time trial (`ev` active), dry grip is enforced identically to Clear; in Fog (`wet === 0`), physics remain identical to Clear.
- **Audio:** `AU.rainG.gain` rises when raining in `DRIVE`, drops to `0` when `save.sound === false` or in `GARAGE`/`DEALER`/`PAUSE`/`PHOTO`, and shifts filter cutoff in Cockpit (`camMode === 3`).
- **Photo Mode:** `WORLD` 60-frame stillness check includes `WTH` and `rainT`; Time and Weather scrubbers update lighting/fog/roads immediately without mutating `save.tod` or live `WTH`; `photoExit()` restores live `WTH`, `CAR_ENV`, fog, and road materials; 25 open/close cycles leak zero listeners, DOM nodes, or timers.
- **Mobile & desktop layout:** Verify Pause menu (`#pause`) and Photo Mode (`#photo`) at `1280×720`, `390×844` (portrait), and `844×390` (landscape) have zero horizontal overflow, zero clipped controls, and all controls within the viewport.

### 10.3 Automated Real WebGL Tests (`--project=webgl`, `@webgl`)
- **Zero shader recompiles & zero added lights:** Cycling `CLEAR -> OVERCAST -> RAIN -> FOG -> CLEAR` after `warmUp()` leaves `renderer.info.programs.length` unchanged, adds `0` lights, and keeps `renderer.info.memory` (geometries & textures) flat across 20 cycles.
- **Draw-call & tier counts:** `rainMesh.visible === false` in Clear/Overcast/Fog and indoors (`GARAGE`/`DEALER`); in Rain, `renderer.info.render.calls` increases by at most `+1` (staying well under `600`); `rainMesh.count` equals `450` (`SHARP`), `240` (`AUTO`), and `120` (`SMOOTH`).
- **Visual & reflection checks:** Non-blank rendered frames across all 4 states show distinct sky/fog luminance and road specular shift in Rain; `CAR_ENV.t` updates on manual/Photo Mode weather switches (`tests/cars.spec.js` contract); Photo Mode PNG capture in Rain produces a full-resolution (`PR_MAX`) PNG with zero UI overlay leakage.

### 10.4 Physical-Device Verification (Outside Automated CI)
Headless Playwright `@webgl` runs on SwiftShader (software CPU rendering), so frame timings in CI are not representative of mobile GPUs. Before shipping PR 1 & PR 2, manually verify on a mid-range physical phone (Android Chrome and iOS Safari, portrait and landscape):
- Frame pacing during Rain on `AUTO` and `SMOOTH` (specifically checking `MeshStandardMaterial` road fill-rate impact and `adaptRes()` stability).
- Visual quality of wet-road puddles at day, sunset, and night under street lamps and headlights.
- Web Audio rain bed balance alongside engine SFX and music tracks.

---

## 11. Owner Decisions (Approved 2026-12-08)

1. **Save fields — approved:** Add `save.weatherMode` (`0–4`, default `0`) and `save.wetGrip` (`boolean`, default `false`). `save.v` stays `3`. Add both to `CL_PREFS`. No `firestore.rules` change. Both games on `https://joyeechuah.github.io` share one `localStorage` quota, so keep `QuotaExceededError` handled on every save write.
2. **Road material — all tiers:** Use `MeshStandardMaterial` with the puddle `roughnessMap` on **every graphics tier** (`SHARP`, `AUTO`, `SMOOTH`). Add a lighter `SMOOTH` fallback only if profiling on a real mid-range phone shows the road costs too much, and record that measurement in PR 1.
3. **`WET GRIP: REALISTIC` — free ride only:** Applies in free ride (`!ev`) only. Races and time trials always use dry grip so times, ghost laps, and records stay comparable.
4. **Fog first:** PR 1 ships linear `55–420 m` fog plus horizon haze. Add drifting coastal mist sprites in PR 2 only if visual review shows they are needed.
5. **Daytime headlights — approved:** Use `lampFactor = Math.max(night, rain * 0.50 + fog * 0.40)` for car and traffic headlights and lamp glow. Keep `worldNight` strictly astronomical so daytime rain keeps daytime music.
