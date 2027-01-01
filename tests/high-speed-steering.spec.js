// Jo Yee, 2 Jan 2027, on a computer with driving assist off: the faster the car, the less holding left or right did, STEERING
// HIGH or not. At 300 km/h a held key moved the car 12 cm to the side in half a second (30 cm at 100 km/h), and all of the
// wheel was a circle of 418 m.
const { test, expect } = require("./support/game");

// Holds (or taps) a steering key at a steady speed on a straight road and says what the car does.
// The car is put back on its spot after each step, so it never runs out of road.
const HELPERS = () => {
  const T = __T,
    P = T.P;
  for (const t of T.TRAFFIC) {
    t.e = null;
    t.c.G.visible = false;
    t.wx = t.wz = 1e6;
  }
  T.save.auto = false;
  const e = T.EDGES.filter((x) => x.type === "highway").sort((a, b) => b.len - a.len)[0],
    q = T.edgePos(e, e.len / 2),
    h0 = Math.atan2(q.dx, q.dz);
  window.hold = (kph, { press = 1.5, time = 1.5, steer = 1, key = "d", dt = 1 / 120 } = {}) => {
    const v = kph / 3.6,
      side = key === "d" ? 1 : -1,
      out = { move: {}, nose: {}, yaw: 0 };
    T.save.steer = steer;
    Object.assign(P, { x: q.x, z: q.z, h: h0, vx: q.dx * v, vz: q.dz * v, vy: 0, r: 0, steer: 0, steerS: 0, steerBy: "key", slide: 0, brkT: 0, holdT: 0, holdDir: 0, damage: 0, thr: 1 });
    let x = 0;
    for (let i = 1; i <= Math.round(time / dt); i++) {
      for (const k in T.keys) T.keys[k] = false;
      T.keys.w = true;
      if (i * dt <= press) T.keys[key] = true;
      const x0 = P.x,
        z0 = P.z;
      T.stepPlayer(dt);
      x += ((P.x - x0) * -q.dz + (P.z - z0) * q.dx) * side;
      P.x = q.x;
      P.z = q.z;
      const sp = Math.hypot(P.vx, P.vz);
      P.vx *= v / sp;
      P.vz *= v / sp;
      out.yaw = Math.max(out.yaw, P.r * side);
      const t = Math.round(i * dt * 1000) / 1000;
      if (t === 0.5 || t === 1 || t === time) {
        out.move[t] = x;
        out.nose[t] = ((h0 - P.h) * side * 180) / Math.PI;
      }
    }
    for (const k in T.keys) T.keys[k] = false;
    out.radius = v / out.yaw;
    return out;
  };
};

test.beforeEach(async ({ game }) => {
  await game.open({ save: { assist: false } });
  await game.driveOut();
  await game.park();
  await game.eval(HELPERS);
});

test("a held key moves the car at least as far to the side at 200 to 340 km/h as at 100", async ({ game }) => {
  const r = await game.eval(() => {
    const T = __T,
      out = {};
    T.attachCar("sf90");
    for (const key of ["a", "d"]) for (const kph of [100, 200, 250, 300, 340]) out[`${key} ${kph}`] = hold(kph, { key }).move;
    return out;
  });
  test.info().annotations.push({ type: "metres to the side after 0.5 and 1 s", description: JSON.stringify(r) });
  for (const key of ["a", "d"])
    for (const kph of [200, 250, 300, 340]) {
      expect.soft(r[`${key} ${kph}`]["0.5"], `${key} at ${kph} km/h after half a second`).toBeGreaterThan(0.97 * r[`${key} 100`]["0.5"]);
      expect.soft(r[`${key} ${kph}`]["1"], `${key} at ${kph} km/h after a second`).toBeGreaterThan(0.97 * r[`${key} 100`]["1"]);
    }
});

test("all of the wheel turns a tighter circle at top speed, still a wider one than at any lower speed", async ({ game }) => {
  const r = await game.eval(() => {
    __T.attachCar("gtr");
    return [60, 100, 140, 200, 250, 300].map((kph) => Math.round(hold(kph, { time: 2.5, press: 2.5 }).radius));
  });
  test.info().annotations.push({ type: "radius in m at 60, 100, 140, 200, 250 and 300 km/h", description: JSON.stringify(r) });
  expect(r[5], "at 300 km/h (it was 418 m)").toBeLessThan(310);
  for (let i = 1; i < r.length; i++) expect(r[i], "faster is never tighter").toBeGreaterThan(r[i - 1]);
});

test("a tap at 300 km/h is a small correction, and STEERING still sets how quickly a key turns in", async ({ game }) => {
  const r = await game.eval(() => {
    __T.attachCar("gtr");
    return { tap: hold(300, { press: 0.1, time: 1 }).nose["1"], low: hold(300, { steer: 0 }).move["0.5"], normal: hold(300, { steer: 1 }).move["0.5"], high: hold(300, { steer: 2 }).move["0.5"] };
  });
  test.info().annotations.push({ type: "300 km/h", description: JSON.stringify(r) });
  expect(r.tap, "degrees, 0.1 s").toBeGreaterThan(0.1);
  expect(r.tap, "degrees, 0.1 s").toBeLessThan(1.5);
  expect(r.normal).toBeGreaterThan(1.15 * r.low);
  expect(r.high).toBeGreaterThan(1.15 * r.normal);
});

test("up to 140 km/h nothing has changed, and neither has a slide", async ({ game }) => {
  const r = await game.eval(() => {
    const T = __T,
      HD = T.HD,
      was = { aero: HD.aero, rUpTop: HD.rUpTop },
      all = () => [40, 60, 100, 139].map((kph) => hold(kph));
    const slide = () => {
      const P = T.P;
      hold(220, { time: 0.01 });
      Object.assign(P, { slide: 1, vx: P.vx + 6, r: 0, steer: 0, steerS: 0 });
      T.keys[" "] = T.keys.d = true;
      const o = [];
      for (let i = 0; i < 60; i++) {
        T.stepPlayer(1 / 120);
        o.push(P.vx, P.vz);
      }
      T.keys[" "] = T.keys.d = false;
      return o;
    };
    T.attachCar("gtr");
    const a = all(),
      s1 = slide();
    Object.assign(HD, { aero: 0, rUpTop: HD.rUpHi });
    const b = all(),
      s2 = slide();
    Object.assign(HD, was);
    return { same: JSON.stringify(a) === JSON.stringify(b), slide: Math.max(...s1.map((v, i) => Math.abs(v - s2[i]))) };
  });
  expect(r.same).toBe(true);
  expect(r.slide, "m/s between a handbrake slide at 220 km/h with and without it").toBeLessThan(0.01);
});

test("the BRAKE warning counts with the same grip as the steering", async ({ game }) => {
  const r = await game.eval(() => {
    const T = __T,
      cd = (T.attachCar("gtr"), T.curCar()),
      out = [];
    for (const R of [80, 150, 250, 300, 350]) {
      const grip = 9.81 * (T.HD.latBase + cd.grip * T.HD.latGrip),
        v = T.vCornerDown(1 / R, grip),
        plain = T.vCorner(1 / R, grip);
      out.push({ R, v: v * 3.6, plain: plain * 3.6, need: (v * v) / R / (grip * T.downforce(v)) });
    }
    return out;
  });
  for (const o of r) {
    if (o.plain <= 140.5) expect(o.v, `${o.R} m`).toBeCloseTo(o.plain, 6);
    else {
      expect(o.need, `${o.R} m: the grip it needs is the grip there is`).toBeCloseTo(1, 6);
      expect(o.v, `${o.R} m`).toBeGreaterThan(o.plain);
    }
  }
});
