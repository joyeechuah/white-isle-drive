// What the pedals and the on-screen buttons tell the car: a finger between two buttons, gas and brake together, letting
// go of the gas, a reset, and the handbrake with AUTO GAS. Found by a source audit on 31 Dec 2026 and reproduced here.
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
    expect(r).toEqual({ "bL to bR": "L R", "bR to bL": "R L", "bB to bG": "B G", "bG to bB": "G B" });
  });

  test("a finger trembling between two buttons stays with the one it was on", async ({ game }) => {
    const changes = await game.eval(() => {
      const a = mid("bL"),
        b = mid("bR");
      let last = finger("bL", "pointerdown", a.x, a.y),
        n = 0;
      for (let i = 0; i < 60; i++) {
        const now = finger("bL", "pointermove", (a.x + b.x) / 2 + (i % 2 ? 2 : -2), a.y);
        if (now !== last) n++;
        last = now;
      }
      finger("bL", "pointerup", a.x, a.y);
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
});
