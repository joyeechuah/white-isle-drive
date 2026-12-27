# White Isle Drive — Next Feature Technical Proposals

> **Status:** Kept for reference. The cockpit camera (#63, #64), photo mode (#67), weather (#69) and instant replay (#74) have since been merged.
>
> **Scope:** Grounded in the current `white-isle-drive` single-file architecture (`index.html`, `buildHeroCar()`, `drawGauges()`, `applyDayNight()`, `PH` Photo Mode, `GH` Ghost Replay).

---

## 1. First-Person Cockpit Camera (Modernization)

### 1.1 Current Baseline in Codebase
White Isle Drive already contains a foundational cockpit mode (`camMode === 3`, `inside` group built in `buildHeroCar()`, `steerWheel`, `gaugeM`, `drawGauges()`, and per-shape `eye` coordinates). However, it currently uses a uniform dark box dash across all 24 vehicles, static camera framing, a low-resolution instrument texture, and no FOV configuration.

### 1.2 Proposed Upgrades
1. **Class-Tailored Dashboards & Interior Trim**
   - Differentiate `inside` geometry and trim palettes by the 6 existing vehicle classes (`gt`, `super`, `roadster`, `muscle`, `hatch`, `suv`) using shared cached geometries (`carShared()`):
     - **GT & Supercar:** Sculpted twin-cowl binnacle, carbon-fiber center bridge, flat-bottom sport steering wheel with top-center 12-o'clock motorsport marker, brushed aluminum shift paddles.
     - **Roadster:** Classic open-air sculpted dash cowling, low framed windscreen header, chromed circular gauge bezels, visible painted bonnet curvature ahead.
     - **Muscle & Hatch/SUV:** Squared retro or upright touring dash geometry with taller glasshouse sightlines.
   - Keep procedural interior geometry lightweight (`<= 350` triangles per car, zero extra draw calls via merged static interior sub-mesh + separate animated `steerWheel` group).

2. **High-DPI Functional Instrument Cluster (`drawGauges()`)**
   - Upgrade `gaugeTex` from a basic canvas to a crisp `512 × 192` motorsport digital/analog cluster updated only when `camMode === 3` (zero CPU overhead in chase cameras):
     - Sweeping RPM arc with redline shift-LED bar across the top (`>= 85%` RPM pulses amber/red).
     - Crisp numeric `KM/H` readout + large highlighted gear indicator (`R / N / 1–6`).
     - Live steering/traction assist indicator and trip/race sector split when an event (`ev`) is active.

3. **Synchronized Steering & Dynamic Head Motion**
   - Smoothly map `steerWheel.rotation.z` to `P.steer` (`±1.65 rad` lock-to-lock) with spring-damped return and subtle paddle-shift kick animation on gear changes.
   - Add **subtle physical camera dynamics** (automatically disabled under `prefers-reduced-motion` and toggleable in Pause Settings):
     - Lateral G-force head sway & subtle apex look-into-turn yaw (`±4°` max, smoothly damped so steering never feels disorienting).
     - Longitudinal acceleration squat & heavy-braking pitch dip (`±1.5°`).
     - High-speed road-surface micro-vibration scaled by speed & off-road surface (`surf`).

4. **Configurable Cockpit FOV**
   - Add `COCKPIT FOV` setting in `#pause` (`52°` Narrow / `62°` Default / `72°` Wide / `80°` Ultra-Wide), persisted in `save.cockpitFov` (backwards-compatible default `62°`), applied only when `camMode === 3`.

### 1.3 Performance & Verification Plan
- **Performance:** `drawGauges()` runs at 30 Hz (throttled `dt` accumulator) only while `camMode === 3`; zero additional WebGL lights or render passes.
- **Tests:** Verify `camMode === 3` hides outer shell/glass cleanly, shows interior gauges, respects `save.cockpitFov`, disables head-bob under `prefers-reduced-motion`, and leaks zero GPU buffers on car switches (`rebuildCar()`).

---

## 2. Dynamic Weather System

### 2.1 Vision & Architecture
Introduce coastal Mediterranean weather states (**Clear**, **Overcast**, **Rain**, **Coastal Fog**) that transform driving atmosphere and scenery while respecting browser GPU limits and `SMOOTH` / `AUTO` / `SHARP` graphics tiers.

### 2.2 Weather States & Visual Pipeline
| State | Sky & Clouds (`skyU` / `SKYK`) | Fog (`scene.fog`) | Road Appearance | Particles |
| --- | --- | --- | --- | --- |
| **Clear** | Current vibrant coastal sky & golden hour keyframes | Crisp distant horizon (`260–1700 m`) | Sun-baked matte Mediterranean asphalt | None |
| **Overcast** | Cloud cover uniform boosted (`+0.35`), cooler desaturated zenith, softened sun disc & directional intensity (`0.55×`) | Closer misty horizon (`180–1150 m`) | Slightly darkened low-contrast tarmac | None |
| **Rain** | Deep coastal storm-slate sky, suppressed direct sun, cooler ambient hemisphere | Dense coastal squall haze (`110–780 m`) | **Wet-road sheen:** darkened road albedo + specular gloss reflection modulated in shader/material (zero extra road meshes!) | Single-draw-call camera-local instanced rain streaks |
| **Fog** | Soft silver-blue marine layer lifting off the sea | Thick coastal fog (`55–420 m`) blended smoothly into horizon | Damp coastal mist tint | Subtle drifting coastal mist sprites near sea level |

### 2.3 Performance-Friendly Implementation Details
- **Smooth Transitions:** Maintain a 4-weight weather blend state (`WTH = { cur, next, t, auto }`) interpolated over 45–90 s in Auto mode, or selectable directly in `#pause` (`WEATHER: AUTO / CLEAR / OVERCAST / RAIN / FOG`) and in Photo Mode (`PH`)!
- **Single-Draw-Call Rain:** One `THREE.LineSegments` or instanced quad buffer (`450` drops on `SHARP`, `240` on `AUTO`, `120` on `SMOOTH`) wrapped in a camera-centered `24 × 14 × 24 m` toroidal box in the vertex shader (`mod(pos - camPos + halfBox, box) - halfBox`). **Zero per-frame JS vertex loops, zero GC allocation, 1 draw call.**
- **Wet Road & Car Reflections:** Modulate existing road material roughness/specular tint cleanly and trigger throttled `CAR_ENV.dirty = true` during weather shifts so cars immediately reflect overcast/stormy skies (preserving `cars.spec.js` sky-reflection contract).
- **Audio Integration:** Layer a gentle filtered pink-noise rain bed into the existing Web Audio graph (`audioUpd()`), attenuated automatically indoors (Garage / Dealership) and muted when Sound FX is off.

### 2.4 Optional Gameplay Physics Effects
- Add a Pause toggle: `WET GRIP: COSMETIC` (default) vs `REALISTIC`.
- **Cosmetic (default):** Visuals & audio only — keeps all existing time-trial leaderboards, ghost replays (`GH`), and physics regression tests 100% deterministic and fair.
- **Realistic (opt-in):** Rain reduces peak lateral tyre grip by `12–16%` and extends braking distance slightly; Fog leaves grip unchanged while challenging braking points with reduced sight distance.

---

## 3. Enhanced Photo Mode & Cinematic Replay

### 3.1 Existing Baseline in Codebase
White Isle Drive already ships Photo Mode (`PH`, `PHOTO_LOOKS`, `photoFrame()`, `photoSnap()`) and a Ghost Replay recorder (`GH`) for race/time-trial ghosts.

### 3.2 Enhanced Photo Mode Upgrades
1. **Camera Modes & Tracking:**
   - Add `FREE ORBIT` (current), `LOW TRACKING` (locked at wheel/bumper height with subtle motion-blur backdrop option), and `DRONE` (extended vertical elevation up to `45 m` for coastal highway panoramas).
2. **Pro Composition & Optical Controls:**
   - **Camera Roll / Dutch Angle** slider (`-25°` to `+25°`).
   - **Focal Length / FOV** (`24 mm` wide to `85 mm` telephoto compression).
   - **Rule-of-Thirds Grid** overlay toggle (hidden automatically from saved PNG output!).
   - **Exposure & Contrast** fine-tuning + **Weather & Time-of-Day** live scrubbers (preview sunset rain or golden-hour clear skies instantly, restoring live world state on exit just like `photoLook` does today!).
   - **Scene Toggles:** `Traffic: On/Off`, `Headlights: Auto/On/Off`, `Steering Angle: Straight/Left/Right` (lets players pose parked cars with turned front wheels like Forza Horizon!).
   - **Watermarked/Clean High-Res Export:** Optional subtle `"WHITE ISLE DRIVE"` corner badge toggle on the captured PNG.

### 3.3 Cinematic Replay System
1. **Zero-Churn Ring Buffer Recorder:**
   - Continuously record a fixed-size typed ring buffer (`Float32Array`) covering the last **45 seconds** at `20 Hz` (`900` samples × `10` floats = **`36 KB` total RAM**, zero heap allocations during driving!):
     `[t, x, y, z, h, steer, vF, brake, gear, slip]`.
   - Automatically pauses recording during `GARAGE`, `DEALER`, `PAUSE`, `MAP`, and `PHOTO`.
2. **Replay Director UI & Cameras:**
   - Accessible from `#pause` (`INSTANT REPLAY`) or post-race finish card (`WATCH REPLAY`).
   - Controls: **Play / Pause**, **Scrubber timeline**, **Speed** (`0.25×` Slow-Mo, `0.5×`, `1×`, `2×`), **Camera switcher** (`TV Trackside`, `Helicopter Chase`, `Low Wheel`, `Hood`, `Free Orbit`), and **`OPEN PHOTO MODE`** button to freeze any replay frame for high-res photography!
   - Smooth cubic Hermite / linear interpolation between 20 Hz keyframes produces silky 60+ FPS wheel spin, steering lock, brake-light glow, and exhaust smoke playback.
   - Exiting Replay cleanly restores exact pre-replay player physics state (`P`) and traffic state with zero position drift.

---

## 4. Recommended Delivery Sequence
1. **Milestone A (Cockpit Camera Modernization):** Class-tailored dashboards, `512×192` `drawGauges()`, configurable `save.cockpitFov`, subtle G-force camera motion (~1–2 PRs).
2. **Milestone B (Enhanced Photo Mode):** Wheel-pose steering angle, camera roll, rule-of-thirds grid, focal length, traffic toggle (~1 PR).
3. **Milestone C (Dynamic Weather):** `WTH` state machine, single-draw-call GPU rain, wet-road sheen, overcast/fog lighting, opt-in `WET GRIP` (~2 PRs).
4. **Milestone D (Cinematic Replay):** 36 KB typed ring buffer + playback director + Replay-to-Photo-Mode bridge (~2 PRs).
