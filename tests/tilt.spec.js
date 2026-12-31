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
    for (const x of r.out) expect(x.at20, `screen ${x.angle}, ${x.how}, ${x.lean} degrees up: steering at 20 degrees`).toBeCloseTo(0.268, 1);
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
        return [hold("wheel", 60, 0), hold("wheel", 60, 20) > 0.2];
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
    expect(r.held).toBeGreaterThan(0.2);
    expect(r).toMatchObject({ one: r.held, gone: 0, back: r.held, turned: 0 });
  });

  test("TILT SENSITIVITY changes how far to tilt, and is saved", async ({ game, page }) => {
    const seen = {};
    await game.eval(() => __T.pauseOn());
    for (const name of ["NORMAL", "HIGH", "LOW"]) {
      await expect(page.locator("#pTiltSens")).toHaveText("TILT SENSITIVITY: " + name);
      seen[name] = await game.eval(() => [4, 10, 20, 35, 45].map((d) => hold("wheel", 60, d)));
      await page.locator("#pTiltSens").tap();
    }
    for (let i = 1; i < 3; i++) {
      expect(seen.LOW[i]).toBeLessThan(seen.NORMAL[i] * 0.8);
      expect(seen.HIGH[i]).toBeGreaterThan(seen.NORMAL[i] * 1.3);
    }
    expect(seen.NORMAL[0], "4 degrees").toBeLessThan(0.001);
    // she tilted past 35 degrees, all of the steering then, nearly half the time (her video of 1 Jan 2027)
    expect(seen.NORMAL[1], "10 degrees").toBeLessThan(0.1);
    expect(seen.NORMAL[3], "35 degrees").toBeLessThan(0.75);
    expect(seen.NORMAL[4], "45 degrees").toBeCloseTo(1, 3);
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

  // a steering button won over the tilt, and the tilt took the wheel back in the step it was let go: a phone still leaning left
  // undid what the right button had just put right (audit of her videos, 1 Jan 2027)
  test("after a steering button the tilt waits for the phone to come level, or .8 s, and comes back gently", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        out = {};
      // the phone leaning deg (left is negative) while a button is held for .4 s, then for s seconds after it; then deg is what then(t) says
      const after = (deg, button, then, s) => {
        T.P.vx = T.P.vz = 0;
        hold("wheel", 60, deg);
        for (let i = 0; i < 30; i++) T.stepPlayer(1 / 60);
        const before = T.steerIn();
        T.pad[button] = true;
        for (let i = 0; i < 24; i++) T.stepPlayer(1 / 60);
        const during = T.steerIn();
        T.pad[button] = false;
        const seen = [];
        for (let i = 0; i < s * 60; i++) {
          hold("wheel", 60, then(i / 60));
          T.stepPlayer(1 / 60);
          seen.push(T.steerIn());
        }
        return { before, during, seen };
      };
      out.still = after(-25, "R", () => -25, 1.4);
      out.level = after(-25, "R", (t) => (t < 0.2 ? -25 : t < 0.4 ? 0 : 20), 1);
      out.same = after(25, "R", () => 25, 0.6);
      return out;
    });
    const jump = (a) => Math.max(...a.slice(1).map((x, i) => Math.abs(x - a[i])));
    // still leaning left: nothing for .8 s, then all of it again within .35 s
    expect(r.still.before).toBeLessThan(-0.3);
    expect(r.still.during).toBe(1);
    expect(Math.max(...r.still.seen.slice(0, 45).map(Math.abs)), "steering in the first .75 s").toBe(0);
    expect(r.still.seen.at(-1)).toBeCloseTo(r.still.before, 3);
    expect(jump(r.still.seen), "largest step as it comes back").toBeLessThan(0.05);
    // brought level: it has the wheel back when the phone leans again
    expect(Math.max(...r.level.seen.slice(0, 11).map(Math.abs))).toBe(0);
    expect(r.level.seen.at(-1)).toBeGreaterThan(0.2);
    // leaning the way the button steered: at once, gently
    expect(r.same.seen[23], ".4 s later").toBeCloseTo(r.same.before, 3);
    expect(jump(r.same.seen)).toBeLessThan(0.05);
  });

  // with no events at all, not even empty ones, the last reading steered on: 48% after 2.5 s, and RECENTRE set straight ahead by
  // it (audit, 1 Jan 2027)
  test("a sensor that goes silent stops steering, says so, and gives RECENTRE nothing to go by", async ({ game, page }) => {
    const r = await game.eval(() => {
      const T = __T,
        out = {};
      out.on = hold("wheel", 60, 28);
      T.TILT.at -= 1000;
      out.late = T.steerIn();
      T.TILT.at -= 1000;
      out.silent = T.steerIn();
      return out;
    });
    expect(r.on).toBeGreaterThan(0.3);
    expect(r).toMatchObject({ late: r.on, silent: 0 });
    const bar = page.locator("#tiltBar");
    await expect(bar).toHaveText("NO TILT DATA");
    await bar.tap();
    await page.waitForTimeout(600);
    expect(await game.eval(() => Object.keys(__T.TILT.zero).length), "centres set").toBe(0);
    expect(await game.eval(() => hold("wheel", 60, 28)), "and it steers again with the next reading").toBeCloseTo(r.on, 5);
  });

  // RECENTRE went on through a pause and with tilt switched off, and took the way the phone was held in the menu: 21.7 degrees,
  // and 31% to the left with the phone level (audit, 1 Jan 2027)
  test("a pause or switching tilt off ends a RECENTRE; switched on again it waits for a new reading", async ({ game, page }) => {
    const bar = page.locator("#tiltBar");
    await game.eval(() => {
      let i = 0;
      window.__shake = setInterval(() => hold("wheel", 60, i++ % 2 ? 4 : 14), 20);
    });
    await bar.tap();
    await expect(bar).toHaveText("HOLD STILL");
    await game.eval(() => {
      __T.pauseOn();
      clearInterval(window.__shake);
      hold("wheel", 60, 22);
    });
    await page.waitForTimeout(700);
    expect(await game.eval(() => Object.keys(__T.TILT.zero).length), "centres set in the menu").toBe(0);
    await page.locator("#pTilt").tap();
    await expect(page.locator("#pTilt")).toHaveText("TILT STEERING: OFF");
    await game.eval(() => (window.DeviceOrientationEvent.requestPermission = async () => "granted"));
    await page.locator("#pTilt").tap();
    await expect(page.locator("#pTilt")).toHaveText("TILT STEERING: ON");
    const r = await game.eval(() => {
      __T.pauseOff();
      return [__T.save.tilt, __T.steerIn(), hold("wheel", 60, 0), hold("wheel", 60, 28)];
    });
    expect(r[0]).toBe(true);
    expect(r[1], "before the first new reading").toBe(0);
    expect(r[2], "the phone level").toBe(0);
    expect(r[3]).toBeGreaterThan(0.3);
  });

  test("a second RECENTRE takes the place of the first one's message", async ({ game, page }) => {
    const bar = page.locator("#tiltBar");
    await game.eval(() => hold("wheel", 60, 2));
    await bar.tap();
    await expect(page.locator("#toasts")).toContainText("STRAIGHT AHEAD SET");
    await game.eval(() => {
      let i = 0;
      window.__shake = setInterval(() => hold("wheel", 60, i++ % 2 ? 4 : 14), 20);
    });
    await bar.tap();
    await expect(page.locator("#toasts")).toContainText("COULDN'T RECENTRE");
    await expect(page.locator("#toasts")).not.toContainText("STRAIGHT AHEAD SET");
    await game.eval(() => clearInterval(window.__shake));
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
