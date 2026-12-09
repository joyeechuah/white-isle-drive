# On-Screen Performance Panel (`?perf`)

Append `?perf` to the game URL (for example, `index.html?perf`) to display a compact performance readout updated once per second. Without `?perf`, no panel is added to the page and no per-frame measurement allocations occur.

## Readings

| Line | Meaning |
| --- | --- |
| `fps  p50 p95 p99 ms (10s)` | Measured frames per second and 50th / 95th / 99th percentile frame times over the last 10 seconds. |
| `draws  tris  dpr  tier` | `renderer.info.render.calls`, triangle count (in thousands), active pixel ratio vs device pixel ratio (`prNow / PR_DEV`), and the active `GRAPHICS` tier (`AUTO`, `SHARP`, or `SMOOTH`). |
| `cpu sim  ren ms  WxH  Xm` | Average per-frame JavaScript simulation time and `renderer.render()` call time (CPU hand-off only, not GPU execution time), backing canvas dimensions, and elapsed minutes since boot. |

## How to measure on a phone

1. Open the baseline build (without the change) with `?perf` in the address bar on the target phone.
2. Pick a fixed **road** (e.g., drive straight out of the house onto the main coastal highway), a fixed **camera** (e.g., Chase), a fixed **time of day** (e.g., `NOON`), and a fixed **graphics tier** (`AUTO` or `SMOOTH`).
3. Do not record the phone's screen while measuring (screen recording adds GPU and encoder load). Keep charging state, brightness, and battery-saver mode identical between runs, and let the phone cool for a couple of minutes between runs.
4. Drive the same stretch for **1 minute**, then note or photograph the panel's `fps`, `p50 / p95 / p99`, `draws`, `tris`, and `dpr`.
5. Repeat the **exact same 1-minute route, camera, time of day, and graphics tier** on the build with the change, and compare the numbers side by side.
