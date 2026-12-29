// The gear and the needle on the dials (29 Dec 2026): the gear came from the speed alone, so a car slowing down, or held at a
// speed near the top of a gear by the driving assist, sat with its needle in the red. The gear only feeds the dials, the engine's
// sound and the cockpit: it never changes how the car drives.
const { test, expect } = require("./support/game");

// Reads the speedometer as it is drawn: the gear in its box, and how far round the needle is (red from .86). Runs a list of
// [km/h to reach, seconds to take] and returns what the dial showed after every step of 1/60 s.
const PROFILE = ([car, steps, replay]) => {
  const T = __T, P = T.P, c = document.getElementById("speedo").getContext("2d"), seen = {}, out = [];
  if (car) T.attachCar(car, true);
  c.arc = function (x, y, r, a0, a1) { if (a0 === Math.PI * 0.75) seen.needle = (a1 - a0) / (Math.PI * 1.5); return CanvasRenderingContext2D.prototype.arc.call(this, x, y, r, a0, a1); };
  c.fillText = function (t, ...at) { seen.gear = String(t); return CanvasRenderingContext2D.prototype.fillText.call(this, t, ...at); };
  let v = Math.hypot(P.vx, P.vz) * 3.6 * (P.vx * Math.sin(P.h) + P.vz * Math.cos(P.h) < 0 ? -1 : 1);
  for (const [to, secs] of steps) {
    const n = Math.max(1, Math.round(secs * 60)), from = v;
    for (let i = 1; i <= n; i++) {
      v = from + ((to - from) * i) / n;
      P.vx = (Math.sin(P.h) * v) / 3.6;
      P.vz = (Math.cos(P.h) * v) / 3.6;
      T.updateHUD(1 / 60);
      const o = { kph: +v.toFixed(2), gear: seen.gear, needle: +seen.needle.toFixed(3) };
      if (replay) { T.replayRecord(1 / 60); const R = T.RPL; o.replay = R.p[((R.head - 1 + R.cap) % R.cap) * (R.p.length / R.cap) + 11]; }
      out.push(o);
    }
  }
  delete c.arc;
  delete c.fillText;
  return out;
};
const RED = 0.86;
const changes = (a) => a.filter((o, i) => i && o.gear !== a[i - 1].gear).length;
const tail = (a, secs) => a.slice(-Math.round(secs * 60));

test.describe("gears on the dials", () => {
  test.beforeEach(async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();
  });
  const run = (game, car, steps, replay = false) => game.eval(PROFILE, [car, steps, replay]);

  // the speeds in the phone recording (Gumpert Apollo S), and the same place in a slower car's gears: [car, from, held, gear]
  const HELD = [["apollo", 150, 124, "3"], ["apollo", 210, 183, "4"], ["mx5", 90, 73, "3"]];

  test("slowing down to a speed near the top of the gear below never puts the needle in the red", async ({ game }) => {
    for (const [car, from, held, gear] of HELD) {
      const slow = tail(await run(game, car, [[from, 3], [from, 2], [held, 1.5], [held, 4]]), 5.5);
      expect(Math.max(...slow.map((o) => o.needle)), `${car} ${held} km/h: ${JSON.stringify(slow.find((o) => o.needle > RED))}`).toBeLessThan(RED);
      expect(slow.at(-1).gear, `${car} ${held} km/h`).toBe(gear);
    }
  });

  test("speeding up to one of those speeds and being held there changes up once instead of sitting at the redline", async ({ game }) => {
    for (const [car, , held, gear] of HELD) {
      const a = await run(game, car, [[held * 0.85, 2], [held, 1], [held, 6]]), hold = tail(a, 5);
      expect(Math.max(...hold.map((o) => o.needle)), `${car} ${held} km/h: ${JSON.stringify(hold[0])}`).toBeLessThan(RED);
      expect(hold.at(-1).gear, `${car} ${held} km/h`).toBe(gear);
      expect(changes(tail(a, 6)), `${car}: gear changes while held at ${held} km/h`).toBeLessThanOrEqual(1);
    }
  });

  test("accelerating hard still takes each gear to the redline before changing up", async ({ game }) => {
    const a = await run(game, "apollo", [[300, 15]]);
    for (const g of ["1", "2", "3", "4"]) expect(Math.max(...a.filter((o) => o.gear === g).map((o) => o.needle)), "gear " + g).toBeGreaterThan(0.95);
    expect(changes(a), "N, then 1 to 5").toBe(5);
  });

  for (const car of ["apollo", "mx5"])
    test(`${car}: at a steady speed the gear never flickers and the needle stays out of the red, whichever way the car got there`, async ({ game }) => {
      const bad = [];
      for (const up of [true, false]) {
        const top = car === "apollo" ? 290 : 170, list = [];
        for (let v = 20; v <= top; v += 5) list.push(v);
        if (!up) list.reverse();
        for (const v of list) {
          // held as the assist holds it, a little over and under
          const a = await run(game, v === list[0] ? car : null, [[v, 1], ...Array.from({ length: 12 }, (_, i) => [v + (i % 2 ? 1 : -1), 0.4])]);
          const hold = tail(a, 3.6);
          // it may settle into the next gear up, once; changing back would be hunting
          const back = hold.some((o, i) => i && +o.gear < +hold[i - 1].gear);
          if (back || changes(hold) > 1 || Math.max(...hold.map((o) => o.needle)) > RED) bad.push({ v, up, gears: [...new Set(hold.map((o) => o.gear))].join(), needle: Math.max(...hold.map((o) => o.needle)) });
        }
      }
      expect(bad).toEqual([]);
    });

  test("nothing is remembered through a stop, reverse, a change of car or being put back on the road", async ({ game }) => {
    const last = async (...a) => (await run(game, ...a)).at(-1).gear;
    // held at 124 in 3rd; from a fresh start the same speed is 2nd
    const held = [[150, 2], [124, 1]];
    expect(await last("apollo", held)).toBe("3");
    expect(await last(null, [[0, 1], [0, 0.2]])).toBe("N");
    expect(await last(null, [[124, 0]])).toBe("2");
    expect(await last(null, held)).toBe("3");
    expect(await last(null, [[-10, 0]])).toBe("R");
    expect(await last(null, [[124, 0]])).toBe("2");
    expect(await last(null, held)).toBe("3");
    expect(await last("ccx", [[124, 0]]), "another car, still moving").toBe("2");
    expect(await last("apollo", held)).toBe("3");
    await game.eval(() => __T.resetToRoad(false));
    expect(await last(null, [[124, 0]]), "put back on the road").toBe("2");
  });

  test("the replay records the gear the dial showed, and recording doesn't change it", async ({ game }) => {
    const steps = [[0, 1], [150, 3], [124, 1.5], [124, 2], [183, 2], [183, 3], [60, 3]];
    // the second run starts from the first one's last speed, so both are compared from the stop on
    const alone = (await run(game, "apollo", steps)).slice(60);
    const both = (await run(game, "apollo", steps, true)).slice(60);
    expect(both.map((o) => o.gear)).toEqual(alone.map((o) => o.gear));
    // it samples less often than the dial is drawn, so each recorded gear is one the dial showed in the last tenth of a second
    const n = (g) => (g === "N" ? 0 : g === "R" ? -1 : +g);
    expect(both.filter((o, i) => i > 6 && !both.slice(i - 6, i + 1).some((q) => n(q.gear) === o.replay))).toEqual([]);
  });
});
