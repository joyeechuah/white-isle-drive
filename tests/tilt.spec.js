// Tilt steering: the same movement of the phone steers the same however it is held, level is straight ahead, and the wheel
// follows the hand. "Completely inaccurate" (Jo Yee, 31 Dec 2026, on her phone, mostly held upright).
const { test, expect } = require("./support/game");

// in the page: poses of a real phone, turned into the angles its sensor reports
const HELPERS = () => {
  const D = Math.PI / 180;
  // The screen leans back from standing by 90 - lean degrees and is moved by t degrees to the right:
  // turned like a wheel, or tipped over about its own long way up. Gravity's up, in the screen's axes
  const UP = {
    wheel: (e, t) => [-Math.sin(t) * Math.sin(e), Math.cos(t) * Math.sin(e), Math.cos(e)],
    tipped: (e, t) => [-Math.sin(t) * Math.cos(e), Math.sin(e), Math.cos(t) * Math.cos(e)],
  };
  window.turnScreen = (angle) => {
    Object.defineProperty(screen.orientation, "angle", { configurable: true, get: () => angle });
    screen.orientation.dispatchEvent(new Event("change"));
  };
  window.hold = (how, lean, deg) => {
    const [x, y, z] = UP[how](lean * D, deg * D),
      a = screen.orientation.angle,
      // to the phone's own axes
      [ux, uy] = a === 90 ? [y, -x] : a === 270 ? [-y, x] : [x, y];
    let beta = Math.asin(Math.max(-1, Math.min(1, uy))) / D,
      gamma = Math.atan2(-ux, z) / D;
    if (Math.abs(gamma) > 90) {
      beta = (beta >= 0 ? 180 : -180) - beta;
      gamma += gamma > 90 ? -180 : 180;
    }
    window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: 0, beta, gamma }));
    return __T.steerIn();
  };
};

test.describe("tilt steering", () => {
  test.use({ viewport: { width: 412, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  test.beforeEach(async ({ game }) => {
    await game.open({ save: { upright: true, tilt: true } });
    await game.driveOut();
    await game.park();
    await game.eval(HELPERS);
  });

  test("the same movement steers the same however the phone is held, upright or sideways, and nothing jumps", async ({ game }) => {
    const r = await game.eval(() => {
      const out = [];
      let jump = 0,
        uneven = 0;
      for (const angle of [0, 90, 270]) {
        turnScreen(angle);
        hold("wheel", 60, 0);
        // the ways people hold a phone: turned like a wheel with it standing up, tipped over with it lying back
        for (const [how, leans] of [["wheel", [45, 55, 65, 75, 85]], ["tipped", [10, 20, 30, 40, 45]]])
          for (const lean of leans) out.push({ angle, how, lean, at20: hold(how, lean, 20) });
        for (const how of ["wheel", "tipped"])
          for (let lean = 2; lean < 88; lean += 2)
            for (let t = -40; t < 40; t++) {
              const a = hold(how, lean, t);
              jump = Math.max(jump, Math.abs(hold(how, lean, t + 1) - a), Math.abs(hold(how, lean + 1, t) - a));
              uneven = Math.max(uneven, Math.abs(hold(how, lean, -t) + a));
            }
      }
      return { out, jump, uneven };
    });
    for (const x of r.out) expect(x.at20, `screen ${x.angle}, ${x.how}, ${x.lean} degrees up: steering at 20 degrees`).toBeCloseTo(0.455, 1);
    expect(r.jump, "largest change for one degree, in any pose").toBeLessThan(0.09);
    expect(r.uneven, "left against right").toBeLessThan(1e-6);
  });

  test("where the phone is at PAUSE and RESUME doesn't move straight ahead; RECENTRE does, for that way up of the screen", async ({ game, page }) => {
    // 8 degrees off at RESUME used to put a car at 80 km/h 5 m to the side in 2 s with the phone level
    expect(
      await game.eval(() => {
        hold("wheel", 60, 8);
        __T.pauseOn();
        hold("wheel", 60, 8);
        __T.pauseOff();
        return hold("wheel", 60, 0);
      })
    ).toBe(0);
    const bar = page.locator("#tiltBar");
    await expect(bar).toHaveText("TAP TO RECENTRE");
    // a hand that shakes: no centre is taken from it
    await game.eval(() => {
      let i = 0;
      window.__shake = setInterval(() => hold("wheel", 60, i++ % 2 ? 4 : 14), 20);
    });
    await bar.tap();
    await expect(bar).toHaveText("HOLD STILL");
    await page.waitForTimeout(700);
    // then held still, 9 degrees to the right
    await game.eval(() => {
      clearInterval(window.__shake);
      hold("wheel", 60, 9);
    });
    await expect(bar).toHaveText("TAP TO RECENTRE");
    const at = (d) => game.eval((d) => hold("wheel", 60, d), d);
    expect(await at(9), "held as at the tap").toBe(0);
    expect(await at(0), "level is now to the left").toBeLessThan(-0.05);
    await game.eval(() => {
      __T.pauseOn();
      __T.pauseOff();
    });
    expect(await at(9), "after a pause").toBe(0);
    // sideways has its own
    expect(
      await game.eval(() => {
        turnScreen(90);
        return [hold("wheel", 60, 0), hold("wheel", 60, 20) > 0.3];
      })
    ).toEqual([0, true]);
  });

  test("readings that stop, come without angles or come late never steer the car on their own", async ({ game }) => {
    const r = await game.eval(() => {
      const none = () => window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: null, beta: null, gamma: null })),
        T = __T,
        out = {};
      out.held = hold("wheel", 60, 20);
      none();
      out.one = T.steerIn();
      T.TILT.at -= 600;
      none();
      out.gone = T.steerIn();
      out.back = hold("wheel", 60, 20);
      // the screen turns and no reading comes
      turnScreen(90);
      out.turned = T.steerIn();
      return out;
    });
    expect(r.held).toBeGreaterThan(0.3);
    expect(r).toMatchObject({ one: r.held, gone: 0, back: r.held, turned: 0 });
  });

  test("TILT SENSITIVITY changes how far to tilt, and is saved", async ({ game, page }) => {
    const seen = {};
    await game.eval(() => __T.pauseOn());
    for (const name of ["NORMAL", "HIGH", "LOW"]) {
      await expect(page.locator("#pTiltSens")).toHaveText("TILT SENSITIVITY: " + name);
      seen[name] = await game.eval(() => [3, 10, 20, 35].map((d) => hold("wheel", 60, d)));
      await page.locator("#pTiltSens").tap();
    }
    for (let i = 1; i < 3; i++) {
      expect(seen.LOW[i]).toBeLessThan(seen.NORMAL[i] * 0.8);
      expect(seen.HIGH[i]).toBeGreaterThan(seen.NORMAL[i] * 1.3);
    }
    expect(seen.NORMAL[0], "3 degrees").toBeLessThan(0.001);
    expect(seen.NORMAL[3], "35 degrees").toBeCloseTo(1, 3);
    await game.eval(() => __T.pauseOff());
    expect((await game.readSave()).tiltSens).toBe(1);
  });

  for (const fps of [30, 60, 120])
    test(`the car follows the hand, into a turn and out of it, and drives straight with the phone level (${fps} steps a second)`, async ({ game }) => {
      const r = await game.eval((fps) => {
        const T = __T,
          P = T.P,
          e = T.EDGES.filter((e) => e.type === "highway").sort((a, b) => b.len - a.len)[0],
          q = T.edgePos(e, e.len / 2),
          out = [];
        for (const t of T.TRAFFIC) {
          t.e = null;
          t.c.G.visible = false;
          t.wx = t.wz = 1e6;
        }
        T.save.auto = false;
        T.save.assist = false;
        for (const kph of [60, 100, 140]) {
          P.x = q.x;
          P.z = q.z;
          T.resetToRoad(false);
          P.h = 0;
          const run = (s, deg) => {
              const yaw = [];
              hold("wheel", 60, deg);
              for (let i = 0; i < s * fps; i++) {
                // the speed kept, so that only the steering changes
                P.vx = (Math.sin(P.h) * kph) / 3.6;
                P.vz = (Math.cos(P.h) * kph) / 3.6;
                T.stepPlayer(1 / fps);
                yaw.push((P.r * 180) / Math.PI);
              }
              return yaw;
            },
            when = (yaw, f) => (yaw.findIndex(f) + 1) / fps,
            straight = run(1, 2.5).at(-1),
            turnIn = run(1.5, 25),
            top = turnIn.at(-1),
            ease = run(1.5, 12),
            low = ease.at(-1);
          out.push({ kph, straight, top, low, into: when(turnIn, (y) => y > top * 0.8), out: when(ease, (y) => y < low + (top - low) * 0.2) });
          run(0.5, 0);
        }
        return out;
      }, fps);
      test.info().annotations.push({ type: "yaw rate (deg/s) and seconds to follow", description: JSON.stringify(r) });
      for (const x of r) {
        expect(Math.abs(x.straight), `${x.kph} km/h, hand 2.5 degrees off level: degrees a second`).toBeLessThan(0.01);
        expect(x.top, `${x.kph} km/h, 25 degrees`).toBeGreaterThan(5);
        expect(x.low, `${x.kph} km/h, 12 degrees`).toBeLessThan(x.top * 0.5);
        expect(x.into, `${x.kph} km/h: seconds to turn in`).toBeLessThan(0.32);
        expect(x.out, `${x.kph} km/h: seconds to ease off`).toBeLessThan(0.32);
      }
    });

  for (const [w, h] of [[360, 640], [412, 780], [568, 320], [667, 375], [844, 390], [915, 412]])
    test(`the tilt bar covers nothing else on a ${w} x ${h} screen`, async ({ game, page }) => {
      await page.setViewportSize({ width: w, height: h });
      const r = await game.eval(async () => {
        await new Promise((f) => setTimeout(f, 300));
        const box = (e) => e.getBoundingClientRect(),
          bar = box(document.getElementById("tiltBar"));
        const over = ["bL", "bR", "bH", "bG", "bB", "turnChip", "mini", "speedo", "chRear"].filter((id) => {
          const b = box(document.getElementById(id));
          return b.width && b.left < bar.right && b.right > bar.left && b.top < bar.bottom && b.bottom > bar.top;
        });
        return { over, inside: bar.left >= 0 && bar.right <= innerWidth && bar.bottom <= innerHeight, size: [bar.width, bar.height] };
      });
      expect(r).toEqual({ over: [], inside: true, size: [148, 48] });
    });

  test("?tiltDebug=1 shows the numbers from the sensor to the car", async ({ game, page }) => {
    await expect(page.locator("#tiltLog")).toHaveCount(0);
    await game.open({ path: "/index.html?tiltDebug=1", save: { upright: true, tilt: true } });
    await game.driveOut();
    await game.eval(HELPERS);
    await game.eval(() => hold("wheel", 60, 20));
    await expect(page.locator("#tiltLog")).toContainText("from centre  20.0");
    await expect(page.locator("#tiltLog")).toContainText("screen 0");
  });
});
