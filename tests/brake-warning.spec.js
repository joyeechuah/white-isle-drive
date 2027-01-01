// With driving assist off nothing slows the car for a bend, and nothing said so: Jo Yee's three big crashes in her video of
// 1 Jan 2027 began at 271, 225 and 235 km/h with GAS held. The game says BRAKE when it is time to, and only says so.
const { test, expect } = require("./support/game");

test.use({ viewport: { width: 912, height: 412 }, isMobile: true, hasTouch: true });

const HELPERS = () => {
  const T = __T,
    P = T.P;
  for (const t of T.TRAFFIC) {
    t.e = null;
    t.c.G.visible = false;
    t.wx = t.wz = 1e6;
  }
  T.save.auto = false;
  // the car on rails along road i at a steady speed; f sees each step
  window.rails = (i, dir, kph, f) => {
    const e = T.EDGES[i],
      v = kph / 3.6;
    T.WARN.on = T.WARN.at = 0;
    for (let s = 10; s < e.len - 10; s += v / 30) {
      const at = dir > 0 ? s : e.len - s,
        q = T.edgePos(e, at);
      Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dx * dir, q.dz * dir), vx: q.dx * dir * v, vz: q.dz * dir * v, onRoad: true, air: false });
      P.nr = { e, s: at, d: 0, dx: q.dx, dz: q.dz, side: 0 };
      f(T.brakeSoon(1 / 30), s);
    }
  };
  window.long = T.EDGES.map((e, i) => i).filter((i) => T.EDGES[i].len > 500 && !["town", "drive"].includes(T.EDGES[i].type));
};

test.beforeEach(async ({ game }) => {
  await game.open({ save: { assist: false } });
  await game.driveOut();
  await game.park();
  await game.eval(HELPERS);
});

test("it comes at speeds that need the brake, hardly ever at ordinary ones, and never with driving assist on", async ({ game }) => {
  const r = await game.eval(() => {
    const T = __T,
      share = (kph) => {
        let on = 0,
          n = 0;
        for (const i of long)
          for (const dir of [1, -1])
            rails(i, dir, kph, (w) => {
              n++;
              if (w) on++;
            });
        return (100 * on) / n;
      },
      out = { off: [60, 90, 200].map(share) };
    T.save.assist = true;
    out.on = share(200);
    T.save.assist = false;
    return out;
  });
  test.info().annotations.push({ type: "% of the way warned at 60, 90 and 200 km/h; with assist", description: JSON.stringify(r) });
  expect(r.off[0], "% of the island's roads at 60 km/h").toBeLessThan(1);
  expect(r.off[1], "at 90 km/h").toBeLessThan(8);
  expect(r.off[2], "at 200 km/h").toBeGreaterThan(35);
  expect(r.on, "with driving assist on").toBe(0);
});

test("a driver who brakes when it comes and lets go when it goes stays on the road; one who holds GAS doesn't", async ({ game }) => {
  test.setTimeout(90000);
  const r = await game.eval(() => {
    const T = __T,
      P = T.P,
      wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)),
      // steers for a point ahead with the keys, seeing everything .25 s late
      drive = (i, dir, obey) => {
        const e = T.EDGES[i],
          side = e.half * 0.45,
          at = (s) => {
            const q = T.edgePos(e, dir > 0 ? s : e.len - s),
              dx = q.dx * dir,
              dz = q.dz * dir;
            return { x: q.x - dz * side, z: q.z + dx * side, dx, dz, cx: q.x, cz: q.z };
          },
          angles = [],
          warned = [];
        let s = 25,
          steer = 0,
          lost = 0;
        const put = (s, v) => {
          const a = at(s);
          Object.assign(P, { x: a.x, z: a.z, h: Math.atan2(a.dx, a.dz), vx: a.dx * v, vz: a.dz * v, r: 0, steer: 0, steerS: 0, slide: 0, hitT: 0 });
        };
        put(s, 20);
        T.resetToRoad(false);
        put(s, 20);
        for (let k = 0; k < 60 * 120 && s < e.len - 30; k++) {
          let d = 1e9,
            near = s;
          for (let j = -2; j <= 8; j++) {
            const c = at(s + j / 2),
              m = Math.hypot(P.x - c.cx, P.z - c.cz);
            if (m < d) {
              d = m;
              near = s + j / 2;
            }
          }
          s = near;
          const v = Math.hypot(P.vx, P.vz),
            p = at(Math.min(e.len - 5, s + 6 + v * 0.8));
          angles.push(wrap(Math.atan2(p.x - P.x, p.z - P.z) - P.h) + P.r * 0.25);
          const a = angles.length > 15 ? angles.shift() : angles[0];
          steer = steer ? (steer * a < 0.026 ? 0 : steer) : a > 0.07 ? 1 : a < -0.07 ? -1 : 0;
          warned.push(T.brakeSoon(1 / 60));
          const brake = (warned.length > 30 ? warned.shift() : false) && obey;
          Object.assign(T.keys, { a: steer > 0, d: steer < 0, w: !brake, s: brake });
          T.stepPlayer(1 / 60);
          if (d > 16) {
            lost++;
            put(Math.min(e.len - 40, s + 10), 15);
          }
        }
        Object.assign(T.keys, { a: false, d: false, w: false, s: false });
        return lost;
      },
      out = {};
    T.attachCar("gtr");
    for (const obey of [true, false]) out[obey ? "brakes" : "gas"] = long.reduce((n, i) => n + drive(i, 1, obey) + drive(i, -1, obey), 0);
    return out;
  });
  test.info().annotations.push({ type: "times off the road for good", description: JSON.stringify(r) });
  expect(r.gas, "times off the road, GAS held").toBeGreaterThan(10);
  expect(r.brakes, "times off the road, braking for the warning").toBeLessThanOrEqual(Math.floor(r.gas / 8));
});

test("the BRAKE button lights up and the sign says BRAKE, also while braking, until the car is slow enough", async ({ game, page }) => {
  const at = await game.eval(() => {
    // the first place on the longest winding road where it comes at 150 km/h
    let best = null;
    const i = long.filter((i) => __T.EDGES[i].type === "country").sort((a, b) => __T.EDGES[b].len - __T.EDGES[a].len)[0];
    rails(i, 1, 150, (w, s) => {
      if (w && !best) best = { i, s };
    });
    return best;
  });
  const look = (kph, keys = {}) =>
    game.eval(
      ({ at, kph, keys }) => {
        const T = __T,
          P = T.P,
          e = T.EDGES[at.i],
          q = T.edgePos(e, at.s + 5),
          v = kph / 3.6;
        Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dx, q.dz), vx: q.dx * v, vz: q.dz * v, onRoad: true, air: false });
        P.nr = { e, s: at.s + 5, d: 0, dx: q.dx, dz: q.dz, side: 0 };
        const before = JSON.stringify([P.x, P.z, P.h, P.vx, P.vz, P.r, P.steer, P.thr]);
        Object.assign(T.keys, { s: false }, keys);
        for (let k = 0; k < 40; k++) T.updateHUD(1 / 60);
        T.keys.s = false;
        return {
          same: before === JSON.stringify([P.x, P.z, P.h, P.vx, P.vz, P.r, P.steer, P.thr]),
          lit: document.getElementById("bB").classList.contains("warn"),
          sign: document.getElementById("assistCue").classList.contains("hide") ? "" : document.getElementById("assistCue").textContent,
        };
      },
      { at, kph, keys }
    );
  expect(await look(150)).toEqual({ same: true, lit: true, sign: "BRAKE" });
  expect((await look(150, { s: true })).lit, "while braking").toBe(true);
  expect(await look(40)).toEqual({ same: true, lit: false, sign: "" });
});

// WET GRIP: REALISTIC takes 14% off the tyres' hold and 12% off the brakes. The sign counted with a dry road.
test("on a wet road with realistic grip it comes sooner, by as much as the road holds less", async ({ game }) => {
  const r = await game.eval(() => {
    const T = __T,
      P = T.P;
    // for each bend: the fastest speed 60 m before it that gives no sign
    const quiet = (wet) => {
      T.save.wetGrip = wet > 0;
      T.WTH.wet = wet;
      const out = [];
      for (const i of long) {
        const e = T.EDGES[i];
        for (let s = 40; s < e.len - 120; s += 40) {
          const q = T.edgePos(e, s),
            h = Math.atan2(q.dx, q.dz);
          let lo = 14,
            hi = 95;
          for (let k = 0; k < 14; k++) {
            const v = (lo + hi) / 2;
            T.WARN.on = T.WARN.at = 0;
            Object.assign(P, { x: q.x, z: q.z, h, vx: q.dx * v, vz: q.dz * v, onRoad: true, air: false });
            P.nr = { e, s, d: 0, dx: q.dx, dz: q.dz, side: 0 };
            if (T.brakeSoon(1 / 30)) hi = v;
            else lo = v;
          }
          out.push(lo);
        }
      }
      return out;
    };
    const dry = quiet(0),
      wet = quiet(1),
      cosmetic = (() => {
        const w = quiet(0);
        T.save.wetGrip = false;
        T.WTH.wet = 1;
        return w;
      })();
    const both = dry.map((d, i) => [d, wet[i]]).filter(([d]) => d > 20 && d < 90);
    return { places: both.length, ratio: both.reduce((a, [d, w]) => a + w / d, 0) / both.length, later: both.filter(([d, w]) => w > d + 0.05).length, same: cosmetic.every((v, i) => v === dry[i]) };
  });
  test.info().annotations.push({ type: "wet against dry", description: JSON.stringify(r) });
  expect(r.places).toBeGreaterThan(50);
  expect(r.ratio, "speed without a sign, wet against dry").toBeLessThan(0.95);
  expect(r.ratio, "speed without a sign, wet against dry").toBeGreaterThan(0.85);
  expect(r.later, "places where the sign comes later on a wet road").toBe(0);
  expect(r.same, "with WET GRIP: COSMETIC nothing changes").toBe(true);
});
