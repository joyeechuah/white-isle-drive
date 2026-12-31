// What goes by the car's speed while it slides, and by exact distances and times: the dials, speed radars, a contract's stops
// and clock, the prompts, and the GPS. The speed was the part along the car's nose, so a car sliding sideways at 72 km/h
// counted as standing. Found by a source audit on 31 Dec 2026 and reproduced here.
const { test, expect } = require("./support/game");

// the car at x, z heading h, moving at kph with its nose turned deg away from the way it goes
const SLIDE = ([x, z, h, kph, deg]) => {
  const P = __T.P;
  P.x = x;
  P.z = z;
  P.h = h + (deg * Math.PI) / 180;
  P.vx = (Math.sin(h) * kph) / 3.6;
  P.vz = (Math.cos(h) * kph) / 3.6;
  P.r = P.steer = P.steerS = 0;
};

test.describe("speed over the ground", () => {
  test.beforeEach(async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    await game.eval((src) => {
      window.slide = (...a) => new Function("return " + src)()(a);
      for (const t of __T.TRAFFIC) {
        t.e = null;
        t.c.G.visible = false;
        t.wx = t.wz = 1e6;
      }
      for (const L of __T.LANDMARKS) __T.save.found[L.id] = 1;
    }, SLIDE.toString());
  });

  test("the speedometer shows how fast the car is going, sideways included", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        c = /** @type {HTMLCanvasElement} */ (document.getElementById("speedo")).getContext("2d"),
        draw = c.fillText,
        read = (deg) => {
          let last = "",
            kph = "";
          c.fillText = (t) => {
            if (t === "KM/H") kph = last;
            last = t;
          };
          slide(P.x, P.z, 1, 100, deg);
          T.updateHUD(1 / 60);
          c.fillText = draw;
          return Number(kph);
        };
      return { straight: read(0), sliding: read(60), sideways: read(90) };
    });
    expect(r).toEqual({ straight: 100, sliding: 100, sideways: 100 });
  });

  test("a speed radar takes the speed over the ground, and counts a car once as it goes over the line", async ({ game }) => {
    await game.watchToasts();
    const best = await game.eval(() => {
      const T = __T,
        R = T.RADARS[0],
        h = Math.atan2(R.dx, R.dz);
      T.save.radar = {};
      // 2 m before the line, exactly on it, and 2 m past it, sliding at 100 km/h
      for (const al of [-2, 0, 2]) {
        slide(R.x + R.dx * al, R.z + R.dz * al, h, 100, 60);
        if (al === 0) {
          T.P.x = R.x;
          T.P.z = R.z;
        }
        T.updateRadars(0.1);
      }
      return T.save.radar[R.id];
    });
    expect(best).toBe(100);
    expect((await game.toastLog()).filter((t) => t.startsWith("SPEED RADAR"))).toHaveLength(1);
  });

  test("a contract's stop and the prompts wait until the car has slowed, sideways included", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        home = T.gW(0, -8),
        ask = (kph) => {
          slide(home.x, home.z, 1, kph, 90);
          T.updatePrompt();
          return !!T.promptAct;
        };
      const prompt = { sliding: ask(72), slow: ask(20) };
      T.jobStart(T.JOBS.find((j) => j.type === "parcel"));
      const at = T.jobTarget(),
        arrive = (kph) => {
          slide(at.x, at.z, 1, kph, 90);
          T.driveUpdate(1 / 120);
          return T.job.stop;
        };
      return { prompt, sliding: arrive(72), slow: arrive(15) };
    });
    expect(r.prompt).toEqual({ sliding: false, slow: true });
    expect(r.sliding, "stops made, sliding through at 72 km/h").toBe(0);
    expect(r.slow, "stops made at 15 km/h").toBe(1);
  });

  test("a courier's time runs out on the same second at 30, 60 and 120 frames a second", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        out = [];
      for (const secs of [1, 2, 3])
        for (const fps of [30, 60, 120]) {
          T.jobStart(T.JOBS.find((j) => j.type === "courier"));
          T.job.timing = true;
          T.job.left = secs;
          let n = 0;
          while (T.job && n < fps * 5) {
            T.P.vx = T.P.vz = 0;
            T.driveUpdate(1 / fps);
            n++;
          }
          out.push({ secs, fps, late: n - secs * fps });
        }
      return out;
    });
    for (const x of r) expect(x.late, `${x.secs} s at ${x.fps} frames a second: frames late`).toBe(0);
  });

  test("the GPS never says less than the distance still to go: it said 0 m where the road ends short of the place", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        out = [];
      // places 80 m off the road (the game's own are all closer, up to about 30 m)
      for (const e of T.EDGES.filter((e) => e.type === "country" || e.type === "highway").slice(0, 12)) {
        T.clearGPS();
        const q = T.edgePos(e, e.len / 2),
          x = q.x - q.dz * 80,
          z = q.z + q.dx * 80,
          nr = T.nearestRoadGlobal(x, z, true);
        if (Math.hypot(nr.x - x, nr.z - z) < 40) continue;
        slide(nr.x, nr.z, 1, 0, 0);
        T.setGPS(x, z, "Waypoint");
        T.driveUpdate(1 / 60);
        out.push({ away: Math.hypot(T.P.x - x, T.P.z - z), says: T.gps.remain, text: document.getElementById("gpsTxt").textContent });
      }
      return out;
    });
    expect(r.length, "places more than 40 m from a road").toBeGreaterThan(3);
    for (const x of r) expect(x.says, `${x.text}, ${x.away.toFixed(0)} m away`).toBeGreaterThan(x.away - 1);
  });
});
