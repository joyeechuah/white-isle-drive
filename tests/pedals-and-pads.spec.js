// What the pedals and the on-screen buttons tell the car: a finger between two buttons, gas and brake together, letting
// go of the gas, a reset, the handbrake with AUTO GAS, the brake in a slide, and the lane DRIVING ASSIST holds once it is
// switched back on, and a car standing on a slope. Found by source audits on 31 Dec 2026 and reproduced here.
// (Real touch input on the buttons is tested in tests/mobile.spec.js; these need exact positions and steps.)
const { test, expect } = require("./support/game");

// a car standing on the island's longest highway with nothing pressed; kph: already rolling
const PUT = (kph) => {
  const T = __T,
    P = T.P,
    e = T.EDGES.filter((e) => e.type === "highway").sort((a, b) => b.len - a.len)[0],
    q = T.edgePos(e, e.len / 2);
  for (const t of T.TRAFFIC) {
    t.e = null;
    t.c.G.visible = false;
    t.wx = t.wz = 1e6;
  }
  for (const k in T.keys) T.keys[k] = false;
  P.x = q.x;
  P.z = q.z;
  T.resetToRoad(false);
  P.h = Math.atan2(q.dx, q.dz);
  P.vx = (q.dx * kph) / 3.6;
  P.vz = (q.dz * kph) / 3.6;
};

test.describe("pedals", () => {
  test.beforeEach(async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.eval(PUT, 0);
    await game.eval(() => {
      const T = __T;
      T.save.auto = false;
      T.save.assist = false;
      window.fwd = () => (T.P.vx * Math.sin(T.P.h) + T.P.vz * Math.cos(T.P.h)) * 3.6;
      window.run = (n, keys) => {
        for (const k of ["w", "s", "d", "a", " "]) T.keys[k] = !!keys[k];
        for (let i = 0; i < n; i++) T.stepPlayer(1 / 60);
        for (const k in T.keys) T.keys[k] = false;
      };
    });
  });

  test("gas and brake held together keep a standing car where it is: it reversed at 18 km/h", async ({ game }) => {
    const both = await game.eval(() => (run(60, { w: 1, s: 1 }), fwd()));
    expect(Math.abs(both), "km/h after a second").toBeLessThan(0.5);
    // the brake alone still reverses
    await game.eval(PUT, 0);
    expect(await game.eval(() => (run(60, { s: 1 }), fwd())), "km/h, brake alone").toBeLessThan(-3);
  });

  test("letting go of the gas stops the engine's pull at once: the car went on gaining speed for 0.1 s", async ({ game }) => {
    const r = await game.eval(() => {
      run(180, { w: 1 });
      const at = fwd();
      run(6, {});
      return { at, after: fwd() };
    });
    expect(r.at).toBeGreaterThan(40);
    expect(r.after).toBeLessThan(r.at);
  });

  test("a car put back on the road stays there with nothing pressed, after full gas, brake or steering", async ({ game }) => {
    for (const keys of [{ w: 1 }, { w: 1, d: 1 }, { s: 1 }, { w: 1, d: 1, " ": 1 }]) {
      const r = await game.eval((keys) => {
        const T = __T,
          P = T.P;
        run(150, keys);
        T.resetToRoad(false);
        const x = P.x,
          z = P.z,
          left = { thr: P.thr, brkT: P.brkT, slide: P.slide, steer: P.steer };
        run(30, {});
        return { left, moved: Math.hypot(P.x - x, P.z - z) };
      }, keys);
      expect(r.left, JSON.stringify(keys)).toEqual({ thr: 0, brkT: 0, slide: 0, steer: 0 });
      expect(r.moved, `${JSON.stringify(keys)}: metres moved by itself`).toBeLessThan(0.02);
    }
  });

  // AUTO GAS drove off the moment the brake was let go, so the second press, which reverses, only stopped the car again
  // (audit, 1 Jan 2027)
  for (const fps of [30, 60, 120])
    test(`with AUTO GAS on, braked to a stop, a second press of the brake reverses; left alone the car sets off after a moment (${fps} steps a second)`, async ({ game }) => {
      const r = await game.eval((fps) => {
        const T = __T,
          P = T.P,
          v = () => (P.vx * Math.sin(P.h) + P.vz * Math.cos(P.h)) * 3.6,
          run = (s, keys = {}) => {
            for (const k of ["s", "w"]) T.keys[k] = !!keys[k];
            for (let i = 0; i < Math.round(s * fps); i++) T.stepPlayer(1 / fps);
            return v();
          },
          stop = () => {
            P.vx = (Math.sin(P.h) * 20) / 3.6;
            P.vz = (Math.cos(P.h) * 20) / 3.6;
            return run(3, { s: true });
          },
          out = {};
        T.save.assist = false;
        T.save.auto = true;
        out.stopped = stop();
        out.gap = run(0.3);
        out.back = run(1, { s: true });
        T.resetToRoad(false);
        stop();
        out.early = run(0.5);
        out.later = run(1);
        T.resetToRoad(false);
        stop();
        out.gas = run(0.3, { w: true });
        T.save.auto = false;
        T.keys.s = T.keys.w = false;
        return out;
      }, fps);
      expect(Math.abs(r.stopped), "km/h, braked to a stop").toBeLessThan(0.5);
      expect(Math.abs(r.gap), "km/h, 0.3 s after letting go").toBeLessThan(0.5);
      expect(r.back, "km/h, after a second press of 1 s").toBeLessThan(-10);
      expect(Math.abs(r.early), "km/h, 0.5 s after letting go").toBeLessThan(0.5);
      expect(r.later, "km/h, 1.5 s after letting go").toBeGreaterThan(10);
      expect(r.gas, "km/h, GAS pressed at once").toBeGreaterThan(3);
    });

  // the press before a pause counted on: in the same frame as RESUME a tap steered all the way, and the brake didn't reverse
  // (audit, 1 Jan 2027)
  test("after a pause a press starts afresh, also in the very frame the game goes on", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        out = {},
        run = (n) => {
          for (let i = 0; i < n; i++) T.stepPlayer(1 / 60);
        },
        go = (kph) => {
          P.h = 0;
          P.vx = 0;
          P.vz = kph / 3.6;
          P.steer = P.steerS = 0;
        };
      T.save.assist = T.save.auto = false;
      const tap = (wait) => {
        go(80);
        T.pad.R = true;
        run(42);
        T.pauseOn();
        T.pauseOff();
        go(80);
        run(wait);
        T.pad.R = true;
        run(6);
        T.pad.R = false;
        return P.steer;
      };
      out.fresh = tap(2);
      out.atOnce = tap(0);
      T.resetToRoad(false);
      T.keys.s = true;
      P.vx = Math.sin(P.h) * 3;
      P.vz = Math.cos(P.h) * 3;
      run(120);
      T.pauseOn();
      T.pauseOff();
      T.keys.s = true;
      run(60);
      out.back = (P.vx * Math.sin(P.h) + P.vz * Math.cos(P.h)) * 3.6;
      T.keys.s = false;
      return out;
    });
    expect(r.atOnce, "steering after a 0.1 s tap right after RESUME, against a frame or two later").toBeCloseTo(r.fresh, 2);
    expect(r.fresh).toBeLessThan(0.5);
    expect(r.back, "km/h, the brake pressed again right after RESUME").toBeLessThan(-10);
  });

  test("with AUTO GAS on, the handbrake holds a standing car: it pulled away to 33 km/h", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T;
      T.save.auto = true;
      const held = (run(120, { " ": 1 }), fwd());
      // still waiting for the driver, as after any reset
      const waiting = (run(60, {}), fwd());
      // gas starts it
      const going = (run(120, { w: 1 }), run(60, {}), fwd());
      T.save.auto = false;
      return { held, waiting, going };
    });
    expect(Math.abs(r.held), "km/h, handbrake held for 2 s after a reset").toBeLessThan(0.5);
    expect(Math.abs(r.waiting), "km/h, let go again").toBeLessThan(0.5);
    expect(r.going, "km/h once started").toBeGreaterThan(40);
  });

  for (const fps of [30, 60, 120])
    test(`the brake slows a car sliding sideways, and doesn't put it in reverse (${fps} steps a second)`, async ({ game }) => {
      const r = await game.eval((fps) => {
        const T = __T,
          P = T.P,
          step = (s) => {
            for (let i = 0; i < s * fps; i++) T.stepPlayer(1 / fps);
          },
          v = { x: Math.sin(P.h) * 20, z: Math.cos(P.h) * 20 };
        // across the road at 72 km/h, nothing along its nose
        P.h += Math.PI / 2;
        P.vx = v.x;
        P.vz = v.z;
        T.keys.s = true;
        let back = 0;
        for (let i = 0; i < fps * 2; i++) {
          T.stepPlayer(1 / fps);
          back = Math.min(back, fwd());
        }
        const kph = Math.hypot(P.vx, P.vz) * 3.6;
        T.keys.s = false;
        step(0.1);
        T.keys.s = true;
        step(1);
        T.keys.s = false;
        return { back, kph, again: fwd() };
      }, fps);
      expect(r.back, "km/h backwards while the brake was held").toBeGreaterThan(-1);
      expect(r.kph, "km/h after 2 s").toBeLessThan(1);
      expect(r.again, "km/h, let go and pressed again at a standstill").toBeLessThan(-3);
    });

  for (const fps of [30, 60, 120])
    test(`with AUTO GAS on, the handbrake slows a moving car: it sped up from 80 to 108 km/h (${fps} steps a second)`, async ({ game }) => {
      const r = await game.eval(
        ([put, fps]) => {
          const T = __T,
            P = T.P,
            step = (s) => {
              for (let i = 0; i < s * fps; i++) T.stepPlayer(1 / fps);
              return fwd();
            },
            out = {};
          for (const assist of [false, true])
            for (const kph of [10, 11, 40, 80]) {
              new Function("return " + put)()(kph);
              T.save.auto = true;
              T.save.assist = assist;
              // a press of the gas starts it after the reset, as in play
              T.keys.w = true;
              T.stepPlayer(1 / fps);
              T.keys.w = false;
              T.keys[" "] = true;
              const held = step(2);
              T.keys[" "] = false;
              out[`${kph} km/h, assist ${assist}`] = { kph, held, after: step(2) };
            }
          // gas you hold yourself still pulls against it, for a drift
          new Function("return " + put)()(60);
          T.save.assist = T.save.auto = false;
          T.keys.w = T.keys[" "] = true;
          step(0.5);
          out.own = P.thr;
          T.keys.w = T.keys[" "] = false;
          return out;
        },
        [PUT.toString(), fps]
      );
      const { own, ...rest } = r;
      for (const [name, x] of Object.entries(rest)) {
        expect(x.held, `${name}: km/h after 2 s of handbrake`).toBeLessThan(Math.max(1, x.kph - 10));
        expect(x.after, `${name}: km/h 2 s after letting go of it`).toBeGreaterThan(x.held + 15);
      }
      expect(own, "throttle with GAS and the handbrake held").toBeGreaterThan(0.9);
    });

  for (const fps of [30, 60, 120])
    test(`a car standing on a slope stays there until it is driven (${fps} steps a second): it rolled back 3 m in 5 s`, async ({ game }) => {
      const r = await game.eval((fps) => {
        const T = __T,
          P = T.P,
          step = (s) => {
            for (let i = 0; i < s * fps; i++) T.stepPlayer(1 / fps);
          };
        // the steepest straight piece of road
        let best = null;
        for (const e of T.EDGES)
          for (let s = 30; s < e.len - 30; s += 10) {
            const a = T.edgePos(e, s - 8),
              b = T.edgePos(e, s + 8),
              q = T.edgePos(e, s),
              slope = (T.surfH(b.x, b.z) - T.surfH(a.x, a.z)) / 16;
            if (e.type !== "drive" && a.dx * b.dx + a.dz * b.dz > 0.995 && (!best || Math.abs(slope) > Math.abs(best.slope))) best = { q, slope };
          }
        const out = { slope: Math.abs(best.slope) * 100 };
        T.save.auto = false;
        for (const way of ["up", "down"]) {
          const d = (best.slope > 0) === (way === "up") ? 1 : -1,
            put = (kph) => {
              P.x = best.q.x;
              P.z = best.q.z;
              T.resetToRoad(false);
              P.x = best.q.x;
              P.z = best.q.z;
              P.h = Math.atan2(best.q.dx * d, best.q.dz * d);
              P.ty = P.y = T.surfH(P.x, P.z);
              P.vx = (best.q.dx * d * kph) / 3.6;
              P.vz = (best.q.dz * d * kph) / 3.6;
            };
          put(0);
          step(5);
          out[way] = Math.hypot(P.x - best.q.x, P.z - best.q.z);
          T.keys.w = true;
          step(1.5);
          T.keys.w = false;
          out[way + " with gas"] = fwd();
          put(0);
          T.keys.s = true;
          step(1.5);
          T.keys.s = false;
          out[way + " in reverse"] = fwd();
        }
        return out;
      }, fps);
      expect(r.slope, "per cent").toBeGreaterThan(8);
      expect(r.up, "metres moved in 5 s, facing up").toBeLessThan(0.01);
      expect(r.down, "metres moved in 5 s, facing down").toBeLessThan(0.01);
      for (const way of ["up", "down"]) {
        expect(r[way + " with gas"], `km/h, ${way} with gas`).toBeGreaterThan(20);
        expect(r[way + " in reverse"], `km/h, ${way} in reverse`).toBeLessThan(-10);
      }
    });

  test("the brake let go and pressed again between two frames counts as a new press: the car stayed put", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        key = (type) => window.dispatchEvent(new KeyboardEvent(type, { key: "s", bubbles: true, cancelable: true })),
        step = (n) => {
          for (let i = 0; i < n; i++) T.stepPlayer(1 / 60);
          return fwd();
        };
      run(60, { w: 1 });
      key("keydown");
      const held = step(240);
      key("keyup");
      key("keydown");
      const again = step(60);
      key("keyup");
      return { held, again };
    });
    expect(Math.abs(r.held), "km/h, still held after stopping").toBeLessThan(0.5);
    expect(r.again, "km/h, pressed again").toBeLessThan(-3);
  });

  test("Space is the handbrake also with REAR focused; Enter looks behind", async ({ game, page }) => {
    const now = () => game.eval(() => ({ handbrake: !!__T.keys[" "], rear: !!__T.pad.rear }));
    await page.locator("#chRear").focus();
    await page.keyboard.down(" ");
    expect(await now()).toEqual({ handbrake: true, rear: false });
    await page.keyboard.up(" ");
    expect(await now()).toEqual({ handbrake: false, rear: false });
    await page.keyboard.down("Enter");
    expect(await now()).toEqual({ handbrake: false, rear: true });
    await page.keyboard.up("Enter");
    expect(await now()).toEqual({ handbrake: false, rear: false });
  });

  test("leaving the garage starts clean: a slide, or gas held on the way in, came back out with the car", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        P = T.P;
      Object.assign(P, { slide: 1, thr: 1, brkT: 0.8, aBk: 5, brkHold: true, aCut: true });
      T.goGarage(true);
      T.goDrive();
      for (let i = 0; i < 400 && T.state === "EXIT"; i++) T.exitSeq(0.05);
      return { state: T.state, slide: P.slide, thr: P.thr, brkT: P.brkT, aBk: P.aBk, brkHold: P.brkHold, aCut: P.aCut };
    });
    expect(r).toEqual({ state: "DRIVE", slide: 0, thr: 0, brkT: 0, aBk: 0, brkHold: false, aCut: false });
  });

  for (const how of ["the switch in the pause menu", "a handbrake"])
    test(`driving assist holds the lane the car is in after ${how}: it steered back to the lane it had left`, async ({ game }) => {
      const r = await game.eval((how) => {
        const T = __T,
          P = T.P,
          e = T.EDGES.filter((e) => e.type === "highway").sort((a, b) => b.len - a.len)[0],
          // metres right of the centre line, driving along the road
          across = () => {
            let best = null;
            for (let s = 0; s < e.len; s += 2) {
              const q = T.edgePos(e, s),
                d = Math.hypot(P.x - q.x, P.z - q.z);
              if (!best || d < best.d) best = { d, q };
            }
            return -(P.x - best.q.x) * best.q.dz + (P.z - best.q.z) * best.q.dx;
          },
          put = (off) => {
            const q = T.edgePos(e, e.len * 0.3);
            P.x = q.x - q.dz * off;
            P.z = q.z + q.dx * off;
            P.h = Math.atan2(q.dx, q.dz);
            P.vx = q.dx * 22.2;
            P.vz = q.dz * 22.2;
            P.r = P.steer = P.steerS = 0;
          };
        T.save.assist = true;
        put(2);
        run(60, {});
        const inner = across();
        if (how === "a handbrake") {
          put(5.9);
          run(3, { " ": 1 });
        } else {
          document.getElementById("pAssist").click();
          put(5.9);
          run(30, {});
          document.getElementById("pAssist").click();
        }
        const from = across();
        run(120, {});
        return { inner, from, to: across() };
      }, how);
      expect(r.inner, "metres from the centre line, inner lane").toBeCloseTo(2, 0);
      expect(r.from, "metres from the centre line, moved over").toBeGreaterThan(5);
      expect(r.to, "metres from the centre line, 2 s later").toBeGreaterThan(5.5);
      expect(r.to, "metres from the centre line, 2 s later").toBeLessThan(7);
    });
});

test.describe("on-screen buttons", () => {
  test.use({ viewport: { width: 412, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  test.beforeEach(async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    // finger: sends one finger's (or a mouse's) events to the button it went down on, as pointer capture does, and says what is pressed
    await game.eval(() => {
      window.finger = (id, type, x, y, o = {}) => {
        document.getElementById(id).dispatchEvent(new PointerEvent(type, { pointerId: 5, pointerType: "touch", button: type === "pointermove" ? -1 : 0, bubbles: true, cancelable: true, clientX: x, clientY: y, ...o }));
        return ["L", "R", "G", "B"].filter((k) => __T.pad[k]).join("");
      };
      window.mid = (id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      };
    });
  });

  test("a finger moving slowly from one button to the next changes over once: it flickered between the two", async ({ game }) => {
    const r = await game.eval(() => {
      const out = {};
      for (const [from, to] of [["bL", "bR"], ["bR", "bL"], ["bB", "bG"], ["bG", "bB"]]) {
        const a = mid(from),
          b = mid(to),
          seen = [finger(from, "pointerdown", a.x, a.y)];
        const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.25);
        for (let i = 1; i <= n; i++) {
          const now = finger(from, "pointermove", a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n);
          if (now !== seen.at(-1)) seen.push(now);
        }
        finger(from, "pointerup", b.x, b.y);
        out[from + " to " + to] = seen.join(" ");
      }
      return out;
    });
    // in the middle between the steering buttons nothing is pressed; between the pedals a thumb keeps the one it left
    expect(r).toEqual({ "bL to bR": "L  R", "bR to bL": "R  L", "bB to bG": "B G", "bG to bB": "G B" });
  });

  test("a finger trembling between two pedals stays with the one it was on", async ({ game }) => {
    const changes = await game.eval(() => {
      const a = mid("bG"),
        b = mid("bB");
      let last = finger("bG", "pointerdown", a.x, a.y),
        n = 0;
      for (let i = 0; i < 60; i++) {
        const now = finger("bG", "pointermove", (a.x + b.x) / 2, (a.y + b.y) / 2 + (i % 2 ? 2 : -2));
        if (now !== last) n++;
        last = now;
      }
      finger("bG", "pointerup", a.x, a.y);
      return n;
    });
    expect(changes).toBe(0);
  });

  test("only the main mouse button presses a pedal, and of two fingers down in the same instant the later one counts", async ({ game }) => {
    const r = await game.eval(() => {
      const g = mid("bG"),
        b = mid("bB");
      const right = finger("bG", "pointerdown", g.x, g.y, { pointerType: "mouse", button: 2, pointerId: 1 });
      finger("bG", "pointerup", g.x, g.y, { pointerType: "mouse", button: 2, pointerId: 1 });
      const left = finger("bG", "pointerdown", g.x, g.y, { pointerType: "mouse", button: 0, pointerId: 1 });
      finger("bG", "pointerup", g.x, g.y, { pointerType: "mouse", button: 0, pointerId: 1 });
      const now = performance.now;
      performance.now = () => 1234;
      finger("bG", "pointerdown", g.x, g.y, { pointerId: 7 });
      const second = finger("bB", "pointerdown", b.x, b.y, { pointerId: 8 });
      finger("bB", "pointerup", b.x, b.y, { pointerId: 8 });
      finger("bG", "pointerup", g.x, g.y, { pointerId: 7 });
      performance.now = now;
      return { right, left, second };
    });
    expect(r).toEqual({ right: "", left: "G", second: "B" });
  });

  for (const fps of [30, 60, 120])
    test(`BRAKE held to a stop doesn't reverse after a touch on GAS until it is let go (${fps} steps a second)`, async ({ game }) => {
      const r = await game.eval((fps) => {
        const T = __T,
          P = T.P,
          g = mid("bG"),
          b = mid("bB"),
          two = { pointerId: 6 },
          step = (n) => {
            for (let i = 0; i < n; i++) T.stepPlayer(1 / fps);
            return (P.vx * Math.sin(P.h) + P.vz * Math.cos(P.h)) * 3.6;
          },
          out = {};
        T.save.auto = false;
        P.vx = (Math.sin(P.h) * 20) / 3.6;
        P.vz = (Math.cos(P.h) * 20) / 3.6;
        finger("bB", "pointerdown", b.x, b.y);
        out.stopped = step(fps * 3);
        out.touch = finger("bG", "pointerdown", g.x, g.y, two);
        step(1);
        out.back = finger("bG", "pointerup", g.x, g.y, two);
        out.held = step(fps * 2);
        finger("bB", "pointerup", b.x, b.y);
        step(1);
        finger("bB", "pointerdown", b.x, b.y);
        out.again = step(fps);
        // going backwards, a touch on GAS doesn't take the reverse away either
        finger("bG", "pointerdown", g.x, g.y, two);
        step(1);
        finger("bG", "pointerup", g.x, g.y, two);
        out.still = step(fps);
        // the finger sliding from BRAKE to GAS and back has let go of it
        finger("bB", "pointerup", b.x, b.y);
        finger("bB", "pointerdown", b.x, b.y);
        finger("bB", "pointermove", g.x, g.y);
        step(fps);
        finger("bB", "pointermove", b.x, b.y);
        out.slid = step(fps * 3);
        finger("bB", "pointerup", b.x, b.y);
        return out;
      }, fps);
      expect(r.touch + r.back, "the last finger counts").toBe("GB");
      expect(Math.abs(r.stopped), "km/h, stopped").toBeLessThan(0.5);
      expect(Math.abs(r.held), "km/h, BRAKE still held after the touch on GAS").toBeLessThan(0.5);
      expect(r.again, "km/h, let go and pressed again").toBeLessThan(-10);
      expect(r.still, "km/h, in reverse after a touch on GAS").toBeLessThan(-10);
      expect(Math.abs(r.slid), "km/h, moving again and braked to a stop").toBeLessThan(0.5);
    });
});
