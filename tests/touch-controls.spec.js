// The on-screen buttons on a phone: how a press steers the car, the right thumb's three buttons, and sliding between them.
// From Jo Yee's video of 31 Dec 2026: a tap did next to nothing while it was held and too much after it, at speed the wheel
// took a second to turn, HAND BRAKE was in the middle of the screen, and a crash scored as a drift.
const { test, expect } = require("./support/game");

test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

const HELPERS = () => {
  const T = __T,
    P = T.P,
    e = T.EDGES.filter((e) => e.type === "highway").sort((a, b) => b.len - a.len)[0],
    q = T.edgePos(e, e.len / 2);
  for (const t of T.TRAFFIC) {
    t.e = null;
    t.c.G.visible = false;
    t.wx = t.wz = 1e6;
  }
  T.save.auto = false;
  window.deg = () => (P.h * 180) / Math.PI;
  // the car on the island's longest highway, going north at kph with GAS held
  window.put = (kph) => {
    P.x = q.x;
    P.z = q.z;
    T.resetToRoad(false);
    P.x = q.x;
    P.z = q.z;
    P.h = P.vx = 0;
    P.vz = kph / 3.6;
    P.thr = 1;
    Object.assign(T.pad, { L: false, R: false, G: false, B: false, H: false });
  };
  // steer: "R", "L" or "" held for ms, by the on-screen buttons or the keys
  window.press = (by, steer, ms, fps = 60, hand = false) => {
    for (let i = 0; i < Math.round((ms / 1000) * fps); i++) {
      for (const [k, key] of [["R", "d"], ["L", "a"]]) {
        T.pad[k] = by === "touch" && steer === k;
        T.keys[key] = by === "key" && steer === k;
      }
      T.keys.w = !hand;
      T.pad.H = hand;
      T.stepPlayer(1 / fps);
    }
    T.pad.L = T.pad.R = T.pad.H = T.keys.d = T.keys.a = T.keys.w = false;
  };
};

test.describe("steering with the buttons", () => {
  test.beforeEach(async ({ game }) => {
    await game.open({ save: { assist: false } });
    await game.driveOut();
    await game.park();
    await game.eval(HELPERS);
    await game.eval(() => (__T.save.assist = false));
  });

  for (const fps of [30, 60, 120])
    test(`a short press turns the car a little, evenly and mostly while it is held; held on, it turns all the way (${fps} steps a second)`, async ({ game }) => {
      const r = await game.eval((fps) => {
        const T = __T,
          out = [];
        for (const car of ["gtr", "golf"]) {
          T.attachCar(car);
          for (const kph of [50, 80, 120, 160]) {
            const x = { car, kph };
            for (const by of ["touch", "key"]) {
              x[by] = [100, 200, 300].map((ms) => {
                put(kph);
                press(by, "R", ms, fps);
                const at = -deg();
                press(by, "", 500, fps);
                return [at, -deg()].map((d) => +d.toFixed(2));
              });
              put(kph);
              press(by, "R", 1500, fps);
              x[by + "Full"] = +((-T.P.r * 180) / Math.PI).toFixed(2);
            }
            out.push(x);
          }
        }
        return out;
      }, fps);
      test.info().annotations.push({ type: "degrees turned [at release, 0.5 s later] for 100, 200 and 300 ms", description: JSON.stringify(r) });
      for (const x of r) {
        const name = `${x.car}, ${x.kph} km/h`,
          [a, b, c] = x.touch;
        // a tap does something, and three times as long does about four times as much (it was 10 to 13 times)
        expect(a[1], `${name}: degrees for a 0.1 s tap`).toBeGreaterThan(x.kph > 150 ? 0.7 : 1);
        expect(a[1], `${name}: degrees for a 0.1 s tap`).toBeLessThan(3);
        expect(c[1] / a[1], `${name}: 0.3 s against 0.1 s`).toBeLessThan(5);
        // most of it while the button is down
        expect((b[1] - b[0]) / b[1], `${name}: share of a 0.2 s press that comes after it`).toBeLessThan(0.56);
        expect((c[1] - c[0]) / c[1], `${name}: share of a 0.3 s press that comes after it`).toBeLessThan(0.45);
        // held, the car turns as fast as it does with a key: the tyres' limit is the same
        expect(x.touchFull / x.keyFull, `${name}: turning with the button held against a key held`).toBeCloseTo(1, 1);
      }
    });

  test("the keys steer exactly as before", async ({ game }) => {
    const r = await game.eval(() => {
      __T.attachCar("gtr");
      return [50, 80, 120, 160].map((kph) =>
        [100, 200, 300, 600].map((ms) => {
          put(kph);
          press("key", "R", ms);
          press("key", "", 500);
          return +(-deg()).toFixed(1);
        })
      );
    });
    // measured on the version before the buttons had their own steering; at 160 km/h on 2 Jan 2027, when a key began to turn
    // the wheel in faster above 140 (high-speed-steering.spec.js). It was 0.1, 0.4, 1.1 and 5.8 there
    expect(r).toEqual([
      [1.3, 6.2, 12.5, 29.4],
      [0.6, 3.3, 8.0, 18.0],
      [0.2, 1.0, 2.5, 9.3],
      [0.1, 0.7, 1.9, 7.2],
    ]);
  });

  test("at speed, holding a button moves the car over sooner; quick left and right taps leave it straight", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        out = [];
      T.attachCar("gtr");
      for (const kph of [80, 120, 160, 200]) {
        const x = { kph };
        for (const by of ["touch", "key"]) {
          put(kph);
          const x0 = P.x;
          press(by, "R", 700);
          x[by] = +Math.abs(P.x - x0).toFixed(2);
        }
        put(kph);
        let most = 0;
        for (let i = 0; i < 6; i++) {
          press("touch", i % 2 ? "L" : "R", i ? 200 : 100);
          most = Math.max(most, Math.abs(deg()));
        }
        press("touch", "R", 100);
        press("touch", "", 500);
        x.weave = +most.toFixed(2);
        x.after = +deg().toFixed(2);
        x.turning = +((P.r * 180) / Math.PI).toFixed(2);
        out.push(x);
      }
      return out;
    });
    test.info().annotations.push({ type: "metres to the side in 0.7 s; degrees while and after tapping left and right", description: JSON.stringify(r) });
    for (const x of r) {
      if (x.kph >= 120) expect(x.touch, `${x.kph} km/h: metres to the side in 0.7 s, against ${x.key} with a key`).toBeGreaterThan(x.key * 1.3);
      expect(x.weave, `${x.kph} km/h: most degrees while tapping left and right`).toBeLessThan(5);
      expect(Math.abs(x.after), `${x.kph} km/h: degrees off afterwards`).toBeLessThan(1);
      expect(Math.abs(x.turning), `${x.kph} km/h: still turning, degrees a second`).toBeLessThan(0.2);
    }
  });

  // STEERING said SLOW, NORMAL or FAST, and with the handbrake on a button was all of the steering at once whatever it said:
  // 18.6 degrees for the same 0.2 s in all three (audit of Jo Yee's videos, 1 Jan 2027)
  test("STEERING changes how far a press turns the car, also with the handbrake on; the same press does the same at any speed", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        out = [];
      T.attachCar("gtr");
      for (const kph of [60, 80, 120, 140, 165])
        for (const hand of [false, true]) {
          const x = { kph, hand };
          for (const ms of [200, 300, 500])
            x[ms] = [0, 1, 2].map((k) => {
              T.save.steer = k;
              put(kph);
              press("touch", "R", ms, 60, hand);
              press("touch", "", 500);
              return +(-deg()).toFixed(1);
            });
          out.push(x);
        }
      T.save.steer = 1;
      return out;
    });
    test.info().annotations.push({ type: "degrees turned 0.5 s after letting go, SLOW, NORMAL, FAST", description: JSON.stringify(r) });
    for (const x of r) {
      const name = `${x.kph} km/h${x.hand ? ", handbrake" : ""}, 0.2 s`;
      expect(x[200][1], `${name}: NORMAL against SLOW`).toBeGreaterThan(x[200][0] * 1.15);
      expect(x[200][2], `${name}: FAST against NORMAL`).toBeGreaterThan(x[200][1] * 1.12);
      if (!x.hand) expect(x[500][1], `${x.kph} km/h, 0.5 s: degrees`).toBeLessThan(x.kph < 70 ? 16 : 13);
    }
    for (const hand of [false, true]) {
      const all = r.filter((x) => x.hand === hand && x.kph >= 80).map((x) => x[200][1]);
      expect(Math.max(...all) / Math.min(...all), `0.2 s from 80 to 165 km/h${hand ? ", handbrake" : ""}: most against least, ${all.join(", ")} degrees`).toBeLessThan(hand ? 1.5 : 1.25);
    }
  });

  // held through the end of a slide the steering went 90%, 70%, 100% with the button down all along (audit, 1 Jan 2027)
  for (const fps of [30, 60, 120])
    test(`a button held through a handbrake slide and out of it never gives steering back (${fps} steps a second)`, async ({ game }) => {
      const r = await game.eval((fps) => {
        const T = __T,
          out = [];
        T.attachCar("gtr");
        for (const steer of [0, 1, 2])
          for (const kph of [60, 80, 130]) {
            T.save.steer = steer;
            put(kph);
            const s = [];
            for (let i = 0; i < 1.5 * fps; i++) {
              T.pad.R = true;
              T.pad.H = i < 0.3 * fps;
              T.stepPlayer(1 / fps);
              s.push(T.P.steer);
            }
            T.pad.R = T.pad.H = false;
            out.push({ steer, kph, drop: Math.max(...s.slice(1).map((x, i) => s[i] - x)), end: s.at(-1) });
          }
        T.save.steer = 1;
        return out;
      }, fps);
      for (const x of r) {
        expect(x.drop, `STEERING ${x.steer}, ${x.kph} km/h: largest step back`).toBeLessThan(0.001);
        expect(x.end, `STEERING ${x.steer}, ${x.kph} km/h: at the end`).toBeCloseTo(1, 2);
      }
    });

  test("a button has all of the steering in a slide within 0.4 s, to hold it or to catch it", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        out = {},
        slip = () => (Math.atan2(-(P.vz * Math.sin(P.h) - P.vx * Math.cos(P.h)), P.vx * Math.sin(P.h) + P.vz * Math.cos(P.h)) * 180) / Math.PI;
      T.attachCar("gtr");
      for (const by of ["touch", "key"]) {
        put(80);
        press(by, "R", 600, 60, true);
        const held = Math.abs(slip());
        press(by, "L", 600);
        out[by] = { held, caught: Math.abs(slip()) };
      }
      return out;
    });
    expect(r.touch.held, "degrees of slide after 0.6 s of handbrake").toBeGreaterThan(20);
    expect(r.touch.held).toBeGreaterThan(r.key.held - 2);
    expect(r.touch.caught, "degrees of slide 0.6 s after steering back").toBeLessThan(9);
  });
});

test.describe("driving assist with the buttons", () => {
  test("a press changes lanes and the car settles there, at 80 and 140 km/h", async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    await game.eval(HELPERS);
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        e = T.EDGES.filter((e) => e.type === "highway").sort((a, b) => b.len - a.len)[0],
        side = () => {
          let best = null;
          for (let s = 0; s < e.len; s += 2) {
            const q = T.edgePos(e, s),
              d = Math.hypot(P.x - q.x, P.z - q.z);
            if (!best || d < best.d) best = { d, q };
          }
          return -(P.x - best.q.x) * best.q.dz + (P.z - best.q.z) * best.q.dx;
        },
        out = [];
      T.save.assist = true;
      T.attachCar("gtr");
      for (const kph of [80, 140]) {
        const q = T.edgePos(e, e.len * 0.3);
        put(kph);
        P.x = q.x - q.dz * 2;
        P.z = q.z + q.dx * 2;
        P.h = Math.atan2(q.dx, q.dz);
        P.vx = (q.dx * kph) / 3.6;
        P.vz = (q.dz * kph) / 3.6;
        P.laneT = null;
        press("touch", "", 500);
        const from = side();
        press("touch", "R", kph > 100 ? 800 : 450);
        press("touch", "", 2500);
        out.push({ kph, from, to: side(), half: e.half });
      }
      return out;
    });
    for (const x of r) {
      expect(x.from, `${x.kph} km/h: metres from the centre line`).toBeCloseTo(2, 0);
      expect(x.to, `${x.kph} km/h: metres from the centre line after the press`).toBeGreaterThan(5);
      expect(x.to, `${x.kph} km/h: still on the road`).toBeLessThan(x.half);
    }
  });
});

test.describe("the buttons under two thumbs", () => {
  test.beforeEach(async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    // finger n goes down on, moves to, or leaves a point; events go to the button it went down on, as pointer capture does.
    // Says what is pressed
    await game.eval(() => {
      const on = {};
      window.mid = (id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      };
      window.finger = (n, type, to) => {
        const p = typeof to === "string" ? mid(to) : to;
        if (type === "pointerdown") on[n] = document.elementFromPoint(p.x, p.y);
        on[n].dispatchEvent(new PointerEvent(type, { pointerId: n, pointerType: "touch", button: type === "pointermove" ? -1 : 0, bubbles: true, cancelable: true, clientX: p?.x, clientY: p?.y }));
        return ["L", "R", "G", "B", "H"].filter((k) => __T.pad[k]).join("");
      };
      // slides finger n from one point to another in steps of a pixel; every change of what is pressed
      window.slideTo = (n, from, to) => {
        const a = typeof from === "string" ? mid(from) : from,
          b = typeof to === "string" ? mid(to) : to,
          len = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)),
          seen = [];
        for (let i = 1; i <= len; i++) {
          const now = finger(n, "pointermove", { x: a.x + ((b.x - a.x) * i) / len, y: a.y + ((b.y - a.y) * i) / len });
          if (now !== seen.at(-1)) seen.push(now);
        }
        return seen;
      };
    });
  });

  test("a thumb slides GAS, HAND BRAKE, GAS without lifting, and to BRAKE and back, one button at a time", async ({ game }) => {
    const r = await game.eval(() => {
      const out = { down: finger(1, "pointerdown", "bG") };
      out.hand = slideTo(1, "bG", "bH");
      out.back = slideTo(1, "bH", "bG");
      out.brake = slideTo(1, "bG", "bB");
      out.gas = slideTo(1, "bB", "bG");
      out.up = finger(1, "pointerup", "bG");
      return out;
    });
    expect(r).toEqual({ down: "G", hand: ["G", "H"], back: ["H", "G"], brake: ["G", "B"], gas: ["B", "G"], up: "" });
  });

  // the neutral space reached 3 px into both buttons: a thumb on the inner edge of LEFT that moved a pixel stopped steering
  // (audit, 1 Jan 2027)
  test("a thumb anywhere on LEFT or RIGHT steers, however it got there and however little it moves", async ({ game, page }) => {
    for (const [w, h] of [[844, 390], [360, 640], [320, 568], [667, 331]]) {
      await page.setViewportSize({ width: w, height: h });
      const r = await game.eval(async () => {
        await new Promise((f) => setTimeout(f, 200));
        const out = [];
        for (const [id, k, s] of [["bL", "L", 1], ["bR", "R", -1]]) {
          const b = document.getElementById(id),
            c = mid(id),
            other = mid(id === "bL" ? "bR" : "bL"),
            gap = { x: (c.x + other.x) / 2, y: c.y };
          for (const inset of [1, 3, 6]) {
            const p = { x: c.x + s * (b.offsetWidth / 2 - inset), y: c.y },
              seen = [finger(1, "pointerdown", p), finger(1, "pointermove", { x: p.x, y: p.y + 1 }), finger(1, "pointermove", gap), finger(1, "pointermove", p), finger(1, "pointerup", p)];
            out.push([id, inset, k, seen]);
          }
        }
        return out;
      });
      for (const [id, inset, k, seen] of r) expect(seen, `${w} x ${h}, ${id}, ${inset} px from its inner edge: down, moved 1 px, to the middle, back, up`).toEqual([k, k, "", k, ""]);
    }
  });

  test("only a button the thumb is on is pressed: beside HAND BRAKE, or off all three, GAS goes on", async ({ game }) => {
    const r = await game.eval(() => {
      const h = mid("bH"),
        g = mid("bG"),
        b = mid("bB"),
        rad = document.getElementById("bH").offsetWidth / 2,
        out = [];
      finger(1, "pointerdown", "bG");
      // past HAND BRAKE underneath and to its left, between the three, and far out over the road
      for (const p of [{ x: h.x, y: h.y + rad + 12 }, { x: h.x - rad - 12, y: h.y }, { x: (h.x + g.x + b.x) / 3, y: (h.y + g.y + b.y) / 3 }, { x: h.x - 250, y: h.y - 150 }]) out.push(finger(1, "pointermove", p));
      out.push(finger(1, "pointerup", "bG"));
      return out;
    });
    expect(r).toEqual(["G", "G", "G", "G", ""]);
  });

  test("a thumb back in the middle between the steering buttons lets go of the wheel, and one that lands there can slide onto either", async ({ game }) => {
    const r = await game.eval(() => {
      const a = mid("bL"),
        b = mid("bR"),
        c = { x: (a.x + b.x) / 2, y: a.y },
        out = { left: finger(1, "pointerdown", "bL") };
      out.middle = finger(1, "pointermove", c);
      // a thumb that trembles there stays there
      out.tremble = [-9, 9, -6, 8, -9].map((d) => finger(1, "pointermove", { x: c.x + d, y: c.y })).join("");
      out.right = finger(1, "pointermove", b);
      // straying up, down or outwards it goes on steering
      out.stray = [{ x: b.x + 90, y: b.y }, { x: b.x, y: b.y - 120 }, { x: b.x, y: b.y + 60 }].map((p) => finger(1, "pointermove", p));
      out.up = finger(1, "pointerup", b);
      out.land = finger(2, "pointerdown", c);
      out.then = finger(2, "pointermove", a);
      out.end = finger(2, "pointerup", a);
      return out;
    });
    expect(r).toEqual({ left: "L", middle: "", tremble: "", right: "R", stray: ["R", "R", "R"], up: "", land: "", then: "L", end: "" });
  });

  test("steering, GAS and HAND BRAKE are independent fingers; a cancelled touch or lost capture lets go of just that one", async ({ game }) => {
    const r = await game.eval(() => {
      const out = [];
      for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) {
        const seen = [finger(1, "pointerdown", "bR"), finger(2, "pointerdown", "bG"), finger(3, "pointerdown", "bH")];
        seen.push(finger(3, end, "bH"), finger(1, end, "bR"), finger(2, end, "bG"));
        // nothing is left behind by a finger that has gone
        seen.push(finger(3, "pointermove", "bB"));
        out.push(seen);
      }
      return out;
    });
    for (const x of r) expect(x).toEqual(["R", "RG", "RGH", "RG", "G", "", ""]);
  });

  for (const [w, h] of [[360, 640], [412, 780], [480, 320], [568, 320], [667, 375], [844, 390], [915, 412]])
    test(`HAND BRAKE is beside GAS and a little higher, within the right thumb's reach, on ${w} x ${h}`, async ({ game, page }) => {
      await page.setViewportSize({ width: w, height: h });
      const r = await game.eval(async () => {
        await new Promise((f) => setTimeout(f, 300));
        const at = (id) => ({ ...mid(id), d: document.getElementById(id).offsetWidth });
        return { G: at("bG"), B: at("bB"), H: at("bH"), L: at("bL"), R: at("bR"), w: innerWidth, h: innerHeight };
      });
      const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) - (a.d + b.d) / 2;
      expect(r.H.d, "HAND BRAKE, px across").toBeGreaterThanOrEqual(64);
      expect(r.H.d, "HAND BRAKE, px across").toBeLessThanOrEqual(72);
      expect(r.H.x, "left of GAS").toBeLessThan(r.G.x - 40);
      expect(r.H.y, "higher than GAS").toBeLessThan(r.G.y - 5);
      for (const [name, a, b] of [["GAS and HAND BRAKE", r.G, r.H], ["GAS and BRAKE", r.G, r.B], ["BRAKE and HAND BRAKE", r.B, r.H], ["the steering buttons", r.L, r.R]]) {
        expect(gap(a, b), `${name}: px between them`).toBeGreaterThan(3);
        expect(gap(a, b), `${name}: px between them`).toBeLessThan(55);
      }
      expect(gap(r.R, r.H), "steering and HAND BRAKE: px between them").toBeGreaterThan(8);
      if (h >= 360) expect(r.B.y, "BRAKE over GAS").toBeLessThan(r.G.y - 70);
      if (w > h) expect(r.H.x - r.H.d / 2, "clear of the car in the middle").toBeGreaterThan(w * 0.6);
    });
});

test.describe("points for a drift", () => {
  test("a car knocked sideways by a wall scores no drift; one slid with the handbrake does, also after a crash", async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    await game.eval(HELPERS);
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        out = {},
        // free riding for s seconds with the car thrown sideways at 70 km/h; a knock first, or not
        ride = (knock) => {
          T.streakReset();
          put(70);
          P.hitT = 0;
          if (knock) {
            const t = T.TRAFFIC[0];
            Object.assign(t, { e: T.EDGES[0], wx: P.x + 0.6, wz: P.z + 3.2, yaw: 1.2, v: 0, hitT: 0 });
            T.collidePlayer();
            t.e = null;
            t.wx = t.wz = 1e6;
          }
          P.h = 0.7;
          P.vx = 0;
          P.vz = 19;
          let most = 0,
            label = "";
          for (let i = 0; i < 20; i++) {
            T.updateStreak(1 / 60);
            if (T.FR.pts > most) {
              most = T.FR.pts;
              label = T.FR.label;
            }
          }
          return { most: Math.round(most), label };
        };
      out.drift = ride(false);
      out.knocked = ride(true);
      // straight again, then a real one
      put(70);
      P.hitT = 0;
      T.updateStreak(1 / 60);
      out.after = ride(false);
      return out;
    });
    expect(r.drift.label).toBe("DRIFT");
    expect(r.drift.most).toBeGreaterThan(20);
    expect(r.knocked.most, "points while knocked sideways").toBe(0);
    expect(r.after).toEqual(r.drift);
  });
});
