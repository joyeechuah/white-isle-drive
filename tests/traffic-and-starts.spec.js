// Traffic and the car being put down: a car standing on the highway with traffic coming up behind, traffic driving round it,
// DRIVE ON changed with cars about, a reset or a race start where another car is, and the countdown. Found by source audits on
// 31 Dec 2026 and reproduced here.
const { test, expect } = require("./support/game");

// helpers in the page: an empty island, one traffic car put on a road, and the player's car put across a road
const HELPERS = () => {
  const T = __T,
    P = T.P;
  window.highway = T.EDGES.filter((e) => e.type === "highway").sort((a, b) => b.len - a.len)[0];
  window.clearRoads = () => {
    for (const n of T.NODES) n.res = null;
    for (const t of T.TRAFFIC) {
      Object.assign(t, { e: null, lost: false, damage: 0, damageT: 0, hitT: 0 });
      t.c.G.visible = false;
      t.wx = t.wz = 1e6;
    }
  };
  // traffic car i on road e, s metres along it, driving dir (1 or -1) in its lane at v m/s
  window.npc = (i, e, s, dir, lane, v) => {
    const t = T.TRAFFIC[i],
      q = T.edgePos(e, s),
      ux = q.dx * dir,
      uz = q.dz * dir,
      off = T.RT[e.type].lanes[lane] * T.SIDE();
    Object.assign(t, { e, s, dir, lane, off, offCur: off, v, base: v, passT: 0, waitT: 0, stopT: 0, hitT: 0, damage: 0, lost: false, pa: null });
    t.wx = q.x - uz * off;
    t.wz = q.z + ux * off;
    t.yaw = Math.atan2(ux, uz);
    return t;
  };
  // your car standing on road e, s metres along it, facing dir, off metres to the right of the centre line
  window.stand = (e, s, dir, off) => {
    const q = T.edgePos(e, s),
      ux = q.dx * dir,
      uz = q.dz * dir;
    P.x = q.x - uz * off;
    P.z = q.z + ux * off;
    P.h = Math.atan2(ux, uz);
    P.vx = P.vz = P.r = P.slide = P.steer = P.steerS = 0;
    P.damage = P.damageT = 0;
    P.ty = P.y = T.surfH(P.x, P.z);
  };
  window.nearest = () => Math.min(...T.TRAFFIC.filter((t) => t.e).map((t) => Math.hypot(t.wx - P.x, t.wz - P.z)), 1e6);
};

test.describe("traffic and starts", () => {
  test.beforeEach(async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    await game.eval(HELPERS);
  });

  for (const fps of [30, 60, 120])
    test(`a car standing on the highway isn't hit from behind by traffic coming at 90 km/h (${fps} frames a second)`, async ({ game }) => {
      const r = await game.eval((fps) => {
        const T = __T,
          P = T.P,
          out = [];
        for (const lane of [0, 1]) {
          clearRoads();
          const s = highway.len / 2,
            off = T.RT.highway.lanes[lane] * T.SIDE();
          stand(highway, s, 1, off);
          const t = npc(0, highway, s - 80, 1, lane, 25);
          let push = 0;
          for (let i = 0; i < fps * 8; i++) {
            T.driveUpdate(1 / fps);
            push = Math.max(push, Math.hypot(P.vx, P.vz) * 3.6);
          }
          out.push({ lane, damage: P.damage, npcDamage: t.damage, push });
        }
        return out;
      }, fps);
      for (const x of r) expect(x, `lane ${x.lane}`).toEqual({ lane: x.lane, damage: 0, npcDamage: 0, push: expect.closeTo(0, 0) });
    });

  test("traffic drives round a standing car by the other lane going its way, and waits while that lane is taken", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        out = {};
      for (const beside of [false, true]) {
        clearRoads();
        const s = highway.len / 2,
          side = T.SIDE();
        stand(highway, s, 1, 6.3 * side);
        const t = npc(0, highway, s - 12, 1, 1, 0);
        t.base = 20;
        let least = 9,
          past = 0;
        for (let i = 0; i < 60 * 8; i++) {
          // another car standing beside it, in the lane it would use
          if (beside) npc(1, highway, s - 10, 1, 0, 0);
          T.driveUpdate(1 / 60);
          least = Math.min(least, t.offCur * side);
          past = Math.max(past, t.s - s);
        }
        out[beside ? "taken" : "free"] = { least, past };
      }
      return out;
    });
    // metres from the centre line, on its own side: it went over to -2, the lane of the cars coming the other way
    expect(r.free.least, "nearest to the centre line").toBeGreaterThan(1.5);
    expect(r.free.least, "nearest to the centre line").toBeLessThan(2.5);
    expect(r.free.past, "metres past the car").toBeGreaterThan(5);
    expect(r.taken.least, "beside another car").toBeGreaterThan(6);
    expect(r.taken.past, "beside another car").toBe(0);
  });

  test("DRIVE ON changed with traffic about: nobody lands on you, on a rival or on another car", async ({ game, page }) => {
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        s = highway.len / 2,
        out = [];
      // a car coming the other way, just about to pass
      for (const ahead of [4, 12, 40]) {
        clearRoads();
        stand(highway, s, 1, 6.3 * T.SIDE());
        npc(0, highway, s + ahead, -1, 1, 25);
        document.getElementById("pSide").click();
        const near = nearest();
        for (let i = 0; i < 60 * 3; i++) T.driveUpdate(1 / 60);
        out.push({ ahead, near, damage: P.damage, moved: Math.hypot(P.vx, P.vz) * 3.6 });
      }
      return out;
    });
    for (const x of r) {
      expect(x.near, `from ${x.ahead} m: nearest car after the change, metres`).toBeGreaterThan(100);
      expect(x.damage, `from ${x.ahead} m: damage`).toBe(0);
      expect(x.moved, `from ${x.ahead} m: km/h`).toBeLessThan(1);
    }
    // the whole island's traffic, twenty times over: on the new side, and never on top of each other
    const all = await game.eval(() => {
      const T = __T;
      let close = 1e9,
        wrong = 0;
      for (const t of T.TRAFFIC) t.lost = true;
      for (let k = 0; k < 20; k++) {
        for (let i = 0; i < 60; i++) T.updateTraffic(1 / 30);
        document.getElementById("pSide").click();
        const on = T.TRAFFIC.filter((t) => t.e);
        for (const t of on) {
          if (Math.sign(t.offCur) !== T.SIDE()) wrong++;
          for (const o of on) if (o !== t) close = Math.min(close, Math.hypot(o.wx - t.wx, o.wz - t.wz));
        }
      }
      return { close, wrong, cars: T.TRAFFIC.filter((t) => t.e).length };
    });
    expect(all.cars).toBeGreaterThan(5);
    expect(all.wrong).toBe(0);
    expect(all.close, "nearest two cars, metres").toBeGreaterThan(5);
    expect(await page.locator("#pSide").textContent()).toContain("DRIVE ON");
  });

  test("a reset, the dealership and a race start never put your car inside another", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        out = {},
        // where the car ends up; then the same again with a traffic car standing just there
        twice = (name, go) => {
          clearRoads();
          go();
          const at = T.nearestRoadGlobal(P.x, P.z, true),
            x = P.x,
            z = P.z;
          clearRoads();
          const t = npc(0, at.e, at.s, 1, 0, 0);
          t.wx = x;
          t.wz = z;
          go();
          out[name] = nearest();
        };
      twice("reset", () => {
        stand(highway, highway.len / 2, 1, 12);
        T.resetToRoad(false);
      });
      twice("dealership", () => {
        T.openDealer();
        T.closeDealer();
      });
      const E = T.EVENTS.find((e) => e.type === "race");
      twice("race", () => {
        T.startEvent(E, null);
      });
      T.endEvent();
      return out;
    });
    expect(r.reset, "metres to the nearest car").toBeGreaterThan(14);
    expect(r.dealership, "metres to the nearest car").toBeGreaterThan(14);
    expect(r.race, "metres to the nearest car").toBeGreaterThan(50);
  });

  test("with AUTO GAS on, the car sets off at GO after a reset too: it stood on the grid", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        P = T.P;
      T.save.auto = true;
      T.resetToRoad(false);
      T.startEvent(T.EVENTS.find((e) => e.type === "race"), null);
      let before = 0;
      for (let i = 0; i < 60 * 8 && T.ev.phase === "count"; i++) {
        T.driveUpdate(1 / 60);
        before = Math.max(before, Math.hypot(P.vx, P.vz) * 3.6);
      }
      for (let i = 0; i < 90; i++) T.driveUpdate(1 / 60);
      const after = Math.hypot(P.vx, P.vz) * 3.6;
      T.save.auto = false;
      T.endEvent();
      return { before, after };
    });
    expect(r.before, "km/h in the countdown").toBeLessThan(0.5);
    expect(r.after, "km/h, 1.5 s after GO").toBeGreaterThan(20);
  });

  for (const fps of [30, 60, 120])
    test(`the car stands still until GO at every event, on a slope too (${fps} frames a second)`, async ({ game }) => {
      const r = await game.eval((fps) => {
        const T = __T,
          P = T.P,
          out = [];
        for (const E of T.EVENTS) {
          T.startEvent(E, null);
          const x = P.x,
            z = P.z,
            fx = Math.sin(P.h),
            fz = Math.cos(P.h),
            slope = (T.surfH(x + fx * 2, z + fz * 2) - T.surfH(x - fx * 2, z - fz * 2)) / 4;
          let n = 0;
          while (T.ev.phase === "count" && n++ < fps * 5) T.driveUpdate(1 / fps);
          // the last step is GO itself
          out.push({ name: E.name, slope: +(slope * 100).toFixed(1), moved: Math.hypot(P.x - x, P.z - z) * 100 });
          T.endEvent();
        }
        return out;
      }, fps);
      test.info().annotations.push({ type: "slope at the start (%) and cm moved before GO", description: JSON.stringify(r) });
      for (const x of r) expect(x.moved, `${x.name}, ${x.slope}% slope: cm moved before GO`).toBeLessThan(1);
    });
});
