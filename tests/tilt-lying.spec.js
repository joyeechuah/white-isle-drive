// Tilt steering lying on your side. Jo Yee, 1 Jan 2027: that is how she plays, and the phone is then 45 to 90 degrees from
// level: full lock the whole time, and RECENTRE refused. Straight ahead has to follow the way the phone is held, and not
// follow a phone that is being steered, or one on its way round after PLAY turned the picture.
const { test, expect } = require("./support/game");

// in the page: a phone held sideways (the picture turned 90 degrees), d degrees from level, standing up by lean
const HELPERS = () => {
  const D = Math.PI / 180;
  window.turnScreen = (angle) => {
    Object.defineProperty(screen.orientation, "angle", { configurable: true, get: () => angle });
    screen.orientation.dispatchEvent(new Event("change"));
  };
  window.hold = (d, lean = 80) => {
    const e = lean * D,
      x = -Math.sin(d * D) * Math.sin(e),
      y = Math.cos(d * D) * Math.sin(e),
      z = Math.cos(e),
      a = screen.orientation.angle,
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
  // a real hand: 50 readings a second, 1 degree of sway
  window.keep = (d) => {
    clearInterval(window.__hand);
    let i = 0;
    window.__hand = d === null ? 0 : setInterval(() => hold(d + Math.sin(i++ / 9)), 20);
  };
};

test.describe("tilt steering, lying down", () => {
  test.use({ viewport: { width: 915, height: 412 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  test.beforeEach(async ({ game }) => {
    await game.open({ save: { tilt: true } });
    await game.driveOut();
    await game.park();
    await game.eval(HELPERS);
    await game.eval(() => {
      turnScreen(90);
      hold(0);
      __T.TILT.zero = {};
    });
  });

  test("RECENTRE takes any way of holding the phone, and it steers from there just as from level", async ({ game, page }) => {
    const level = await game.eval(() => [20, -20, 45, -45, 0].map((d) => hold(d)));
    expect(level[0]).toBeGreaterThan(0.2);
    for (const mid of [90, -90, 50, -60, 120]) {
      await game.eval((mid) => hold(mid), mid);
      await page.locator("#tiltBar").tap();
      await expect(page.locator("#tiltBar")).toHaveText("HOLD STILL");
      await expect(page.locator("#tiltBar")).toHaveText("TAP TO RECENTRE");
      await expect(page.locator("#toasts")).toContainText("STRAIGHT AHEAD SET");
      const r = await game.eval((mid) => [20, -20, 45, -45, 0].map((d) => hold(mid + d)), mid);
      r.forEach((x, i) => expect(x, `straight ahead at ${mid} degrees, move ${i}`).toBeCloseTo(level[i], 5));
      // nothing jumps on the way from one lock to the other, with the phone leaning any way
      const jump = await game.eval((mid) => {
        let j = 0;
        for (let lean = 32; lean <= 148; lean += 4) for (let d = -60; d < 60; d++) j = Math.max(j, Math.abs(hold(mid + d + 1, lean) - hold(mid + d, lean)));
        return j;
      }, mid);
      expect(jump, `largest change for one degree at ${mid}`).toBeLessThan(0.09);
    }
  });

  test("setting off lying on either side: nothing steers for a moment, then that is straight ahead; sitting up again is level", async ({ game, page }) => {
    for (const side of [50, -85, 75]) {
      await game.eval(() => __T.pauseOn());
      await game.eval((side) => keep(side), side);
      await page.waitForTimeout(100);
      const first = await game.eval(async () => {
        __T.pauseOff();
        __T.TILT.since = performance.now();
        let most = 0;
        for (let i = 0; i < 12; i++) {
          await new Promise((r) => setTimeout(r, 30));
          most = Math.max(most, Math.abs(__T.steerIn()));
        }
        return most;
      });
      expect(first, `${side}: steering before it has found straight ahead`).toBe(0);
      await expect(page.locator("#toasts")).toContainText("STRAIGHT AHEAD SET");
      await expect(page.locator("#tiltBar")).toHaveText("TAP TO RECENTRE");
      await game.eval(() => keep(null));
      const r = await game.eval((side) => [hold(side), hold(side + 30), hold(side - 30)], side);
      expect(r[0], `${side}: as held`).toBe(0);
      expect(r[1]).toBeGreaterThan(0.3);
      expect(r[2]).toBeLessThan(-0.3);
    }
    // up again, without a pause
    await game.eval(() => keep(3));
    await expect.poll(() => game.eval(() => __T.TILT.zero[90].r)).toBe(0);
    await game.eval(() => keep(null));
    expect(await game.eval(() => [hold(0), hold(30) > 0.3])).toEqual([0, true]);
  });

  test("a phone that is steering doesn't move straight ahead: full lock and beyond, in a bend, at a stop and through a pause", async ({ game, page }) => {
    for (const [d, kph] of [[60, 80], [-62, 80], [90, 80], [55, 0]]) {
      await game.eval(
        ([d, kph]) => {
          const P = __T.P;
          hold(0);
          window.__go = setInterval(() => {
            P.vx = (Math.sin(P.h) * kph) / 3.6;
            P.vz = (Math.cos(P.h) * kph) / 3.6;
          }, 5);
          keep(d);
        },
        [d, kph]
      );
      await page.waitForTimeout(1800);
      await game.eval(() => {
        clearInterval(window.__go);
        keep(null);
      });
      expect(await game.eval(() => Object.keys(__T.TILT.zero)), `held at ${d} degrees at ${kph} km/h`).toEqual([]);
      expect(Math.abs(await game.eval((d) => hold(d), d)), `${d} at ${kph} km/h still steers`).toBe(1);
    }
    // a pause in the middle of a bend, 28 degrees round
    await game.eval(() => {
      keep(28);
      __T.pauseOn();
    });
    await page.waitForTimeout(700);
    await game.eval(() => __T.pauseOff());
    await page.waitForTimeout(900);
    await game.eval(() => keep(null));
    expect(await game.eval(() => [Object.keys(__T.TILT.zero).length, hold(28) > 0.3, hold(0)])).toEqual([0, true, 0]);
  });

  test("after PLAY turned the picture: a phone on its way round isn't taken for one held on its side, unless you drive off like that", async ({ game, page }) => {
    // sitting: the phone is still upright for 1.5 s, then it comes round
    await game.eval(() => {
      turnScreen(0);
      turnScreen(90);
      keep(-90);
    });
    await page.waitForTimeout(1500);
    expect(await game.eval(() => [__T.steerIn(), Object.keys(__T.TILT.zero).length])).toEqual([0, 0]);
    await expect(page.locator("#tiltBar")).toHaveText("HOLD SIDEWAYS");
    await game.eval(() => keep(2));
    await expect(page.locator("#tiltBar")).toHaveText("TAP TO RECENTRE");
    await game.eval(() => keep(null));
    expect(await game.eval(() => [Object.keys(__T.TILT.zero).length, hold(0), hold(30) > 0.3])).toEqual([0, 0, true]);
    // lying down: the same picture to the sensor, but there is a foot on the gas
    await game.eval(() => {
      turnScreen(0);
      turnScreen(90);
      keep(-90);
      __T.pad.G = true;
    });
    await expect.poll(() => game.eval(() => [__T.TILT.wait, Object.keys(__T.TILT.zero).length])).toEqual([false, 1]);
    await game.eval(() => {
      __T.pad.G = false;
      keep(null);
    });
    expect(await game.eval(() => [hold(-90), hold(-60) > 0.3, hold(-120) < -0.3])).toEqual([0, true, true]);
  });

  // held on its side, a phone turned 45 degrees further is upside down to the system, which turns the picture over
  test("lying down in full screen, the picture stays the way it is while driving, and may turn again in the pause menu", async ({ game }) => {
    await game.eval(() => {
      window.__asked = [];
      let full = null;
      Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => full });
      Object.defineProperty(screen.orientation, "type", { configurable: true, get: () => "landscape-primary" });
      Element.prototype.requestFullscreen = async function () {
        full = this;
      };
      screen.orientation.lock = async (way) => void window.__asked.push(way);
      __T.pauseOn();
      document.getElementById("pLand").onclick();
    });
    await expect.poll(() => game.eval(() => window.__asked)).toEqual(["landscape"]);
    await game.eval(() => {
      keep(-80);
      __T.pauseOff();
    });
    await expect.poll(() => game.eval(() => window.__asked)).toEqual(["landscape", "landscape-primary"]);
    await game.eval(() => __T.pauseOn());
    await expect.poll(() => game.eval(() => window.__asked)).toEqual(["landscape", "landscape-primary", "landscape"]);
    await game.eval(() => __T.pauseOff());
    await expect.poll(() => game.eval(() => window.__asked.at(-1))).toBe("landscape-primary");
    await game.eval(() => keep(null));
  });
});
