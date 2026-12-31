// Phones and tablets: the on-screen pedals and steering work with real touch input, the HUD fits and nothing
// overlaps on common screen sizes (including short ones), and turning the device refits the view.
// These are emulated screens in desktop Chromium, not physical devices.
const { test, expect } = require("./support/game");

const SIZES = [
  { name: "phone landscape", width: 844, height: 390 },
  { name: "phone portrait", width: 390, height: 844 },
  { name: "small phone portrait", width: 360, height: 640 },
  { name: "short landscape", width: 640, height: 360 },
  { name: "common Android landscape", width: 800, height: 360 },
  { name: "tablet", width: 1024, height: 768 },
];

// boxes of the HUD parts that must be on screen, and any pair of them that overlap
const LAYOUT = () => {
  const ids = ["speedo", "mini", "gpsTxt", "jobhud", "chips", "bL", "bR", "bG", "bB", "bH", "turnChip"],
    box = {};
  for (const id of ids) {
    const e = document.getElementById(id);
    if (!e || !e.offsetParent) continue;
    const r = e.getBoundingClientRect();
    box[id] = { l: r.left, t: r.top, r: r.right, b: r.bottom };
  }
  const off = Object.entries(box)
    .filter(([, b]) => b.l < -1 || b.t < -1 || b.r > innerWidth + 1 || b.b > innerHeight + 1)
    .map(([id]) => id);
  const ov = [];
  const ks = Object.keys(box);
  for (let i = 0; i < ks.length; i++)
    for (let j = i + 1; j < ks.length; j++) {
      const a = box[ks[i]],
        b = box[ks[j]],
        w = Math.min(a.r, b.r) - Math.max(a.l, b.l),
        h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      if (w > 2 && h > 2) ov.push(ks[i] + "/" + ks[j]);
    }
  return { shown: ks, off, overlaps: ov };
};

test.describe("touch controls", () => {
  test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test("holding the on-screen pedals and steering drives the car (real touch input)", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    await game.eval(() => {
      __T.save.assist = false;
      __T.save.auto = false;
    });
    const cdp = await page.context().newCDPSession(page);
    const centre = (id) => game.eval((id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, id);
    const g = await centre("bG"),
      l = await centre("bL"),
      b = await centre("bB");
    const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([id, p]) => ({ id, x: p.x, y: p.y })) });
    await touch("touchStart", [[1, g]]);
    expect(await game.eval(() => __T.pad.G)).toBe(true);
    const gas = await game.steps(180, {});
    expect(gas.fwd, "km/h after 3 s on the gas button").toBeGreaterThan(40);
    const h0 = await game.eval(() => __T.P.h);
    await touch("touchStart", [[1, g], [2, l]]);
    const turned = await game.steps(40, {});
    expect(Math.abs(Math.atan2(Math.sin(turned.h - h0), Math.cos(turned.h - h0))), "heading change with the steering button").toBeGreaterThan(0.1);
    await touch("touchEnd", [[1, g], [2, l]]);
    expect(await game.eval(() => [__T.pad.G, __T.pad.L])).toEqual([false, false]);
    await touch("touchStart", [[3, b]]);
    const slow = await game.steps(120, {});
    await touch("touchEnd", [[3, b]]);
    expect(slow.kph).toBeLessThan(gas.kph - 20);
  });
});

test.describe("no zooming on phones and tablets", () => {
  test.use({ viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test("a double tap or a pinch doesn't zoom the page, buttons still take quick taps, and a zoomed page can be zoomed back out", async ({ game, page }) => {
    await game.open();
    const set = await game.eval(() => ({
      meta: document.querySelector('meta[name="viewport"]').content,
      html: getComputedStyle(document.documentElement).touchAction,
      body: getComputedStyle(document.body).touchAction,
      list: getComputedStyle(document.getElementById("jbList")).touchAction,
      dealer: getComputedStyle(document.getElementById("dList")).touchAction,
    }));
    expect(set.meta).toContain("user-scalable=no");
    expect(set.meta).toContain("maximum-scale=1");
    expect([set.html, set.body]).toEqual(["none", "none"]);
    // lists that scroll still scroll
    expect(set.list).toBe("pan-y");
    expect(set.dealer).toBe("pan-x pan-y");
    const cdp = await page.context().newCDPSession(page);
    // The game tells a double tap by the time between two touchends (under 0.3 s on performance.now()). However quickly
    // the taps are sent, a busy machine can deliver them further apart than that, so while a touchend is being handled
    // the clock says when that tap is meant to have landed. Everything else in the game keeps the real clock.
    await game.eval(() => {
      window.addEventListener("touchend", () => { performance.now = () => window.__tapAt; }, true);
      window.addEventListener("touchend", () => { delete performance.now; });
    });
    // two taps in the same place, this many milliseconds apart, and a second or more after the taps before them
    const tapTwice = async (x, y, apart) => {
      const first = await game.eval(() => Math.max(performance.now(), (window.__tapAt || 0) + 1000));
      for (const at of [first, first + apart]) {
        await game.eval((at) => { window.__tapAt = at; }, at);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 1, x, y }] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      }
    };
    // in the garage: a double tap on NEXT picks two cars on (the second tap isn't lost)
    const g0 = await game.eval(() => __T.gSel);
    const b = await game.eval(() => {
      const r = document.getElementById("gnext").getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await tapTwice(b.x, b.y, 120);
    await game.frames(2);
    expect(await game.eval(() => __T.gSel)).toBe((g0 + 2) % (await game.eval(() => __T.save.owned.length)));
    // on the road: the second tap of a double tap is held back from the browser, so it can't zoom
    await game.driveOut();
    await game.park();
    await game.eval(() => {
      window.__ends = [];
      window.addEventListener("touchend", (e) => window.__ends.push(e.defaultPrevented));
    });
    await tapTwice(512, 300, 290);
    expect(await game.eval(() => window.__ends)).toEqual([false, true]);
    // two taps further apart than Safari's 0.3 s are no double tap, and are left alone
    await game.eval(() => { window.__ends.length = 0; });
    await tapTwice(512, 300, 310);
    expect(await game.eval(() => window.__ends)).toEqual([false, false]);
    expect(await game.eval(() => window.visualViewport.scale)).toBe(1);
    // a two-finger move is held back too (an iPad zoomed in on one), and so are Safari's own pinch events
    const held = () =>
      game.eval(() => {
        const out = {};
        for (const t of ["gesturestart", "gesturechange"]) {
          const e = new Event(t, { bubbles: true, cancelable: true });
          document.body.dispatchEvent(e);
          out[t] = e.defaultPrevented;
        }
        const pt = (id, x) => new Touch({ identifier: id, target: document.body, clientX: x, clientY: 300 });
        const mv = (n) => {
          const e = new TouchEvent("touchmove", { bubbles: true, cancelable: true, touches: [pt(1, 300), pt(2, 500)].slice(0, n) });
          document.body.dispatchEvent(e);
          return e.defaultPrevented;
        };
        out.two = mv(2);
        out.one = mv(1);
        return out;
      });
    expect(await held()).toEqual({ gesturestart: true, gesturechange: true, two: true, one: false });
    // if the page does end up zoomed in: a button says so, and everything that stops zooming steps aside, so a pinch
    // out works (it used to be stopped as well: an iPad stayed zoomed in whatever you did)
    const zoom = (s) =>
      game.eval((s) => {
        Object.defineProperty(visualViewport, "scale", { configurable: true, get: () => s });
        visualViewport.dispatchEvent(new Event("resize"));
        return !document.getElementById("zoomed").classList.contains("hide");
      }, s);
    const meta0 = set.meta;
    expect(await zoom(2)).toBe(true);
    expect(await held()).toEqual({ gesturestart: false, gesturechange: false, two: false, one: false });
    const z = await game.eval(() => ({
      canvas: getComputedStyle(document.getElementById("c")).touchAction,
      body: getComputedStyle(document.body).touchAction,
      pad: getComputedStyle(document.querySelector(".pb")).touchAction,
      meta: document.querySelector('meta[name="viewport"]').content,
    }));
    expect([z.canvas, z.body, z.pad].every((t) => t === "manipulation"), JSON.stringify(z)).toBe(true);
    // and the game asks the browser to go back to its normal size by itself (the viewport tag, fixed at 1, then restored)
    expect(z.meta).toContain("minimum-scale=1");
    await expect.poll(() => game.eval(() => document.querySelector('meta[name="viewport"]').content)).toBe(meta0);
    // the button asks again
    await game.eval(() => document.getElementById("zoomed").click());
    expect(await game.eval(() => document.querySelector('meta[name="viewport"]').content)).toContain("minimum-scale=1");
    await expect.poll(() => game.eval(() => document.querySelector('meta[name="viewport"]').content)).toBe(meta0);
    // a double tap is the browser's again too (in Safari it zooms back out)
    await game.eval(() => (window.__ends = []));
    await tapTwice(512, 300, 120);
    expect(await game.eval(() => window.__ends)).toEqual([false, false]);
    // back at normal size, zooming is stopped again
    expect(await zoom(1)).toBe(false);
    expect(await game.eval(() => getComputedStyle(document.body).touchAction)).toBe("none");
    expect((await held()).two).toBe(true);
  });
});

test.describe("garage view on a phone held upright", () => {
  test.use({ viewport: { width: 412, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test("pinching out works with a finger on the car's name and figures, or on a button there, and presses nothing", async ({ game, page }) => {
    await game.open();
    const cdp = await page.context().newCDPSession(page);
    // two fingers one above the other, d apart around the middle of the view: 420 apart, the lower one is on the bar
    // at the bottom (on a paint colour), which is where a pinch out starts and a pinch in ends
    const pts = (d) => [
      { id: 1, x: 206, y: 420 - d / 2 },
      { id: 2, x: 206, y: 420 + d / 2 },
    ];
    const pinch = async (d0, d1) => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pts(d0)[0]] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(d0) });
      for (let i = 1; i <= 10; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(d0 + ((d1 - d0) * i) / 10) });
        await page.waitForTimeout(16);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [pts(d1)[0]] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(350);
    };
    const now = () => game.eval(() => ({ zoom: +__T.GO.zoom.toFixed(2), held: __T.GO.ptr.size, state: __T.state, cur: __T.save.cur, paint: JSON.stringify(__T.save.paint) }));
    const under = await game.eval(() => !!document.elementFromPoint(206, 630).closest("#gbar button"));
    expect(under, "the lower finger starts on a button in the bar").toBe(true);
    const a = await now();
    await pinch(80, 420);
    expect((await now()).zoom).toBe(0.55);
    // it used to stay at 0.55: the finger on the bar didn't count, so the view only turned
    await pinch(420, 80);
    const b = await now();
    expect(b.zoom).toBe(1.6);
    expect([b.held, b.state, b.cur, b.paint]).toEqual([0, "GARAGE", a.cur, a.paint]);
    // one finger on a paint colour still picks it
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 1, x: 206, y: 630 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => now().then((n) => n.paint)).not.toBe(a.paint);
    expect((await now()).state).toBe("GARAGE");
  });
});

test.describe("brake and reverse button", () => {
  test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test("says REVERSE when stopped or backing up and BRAKE while moving forward; held from moving it stops and stays; a fresh press reverses, and the first reverse explains it", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    await game.watchToasts();
    await game.eval(() => {
      __T.save.auto = false;
    });
    await game.steps(5, {});
    await expect(page.locator("#bB")).toHaveText("REVERSE");
    await game.steps(120, { w: true });
    await game.steps(1, {});
    await expect(page.locator("#bB")).toHaveText("BRAKE");
    const cdp = await page.context().newCDPSession(page);
    const c = await game.eval(() => {
      const r = document.getElementById("bB").getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    // hold the button: it brakes to a stop and keeps the car there (it used to reverse away at up to 40 km/h)
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 1, x: c.x, y: c.y }] });
    const stop = await game.steps(300, {});
    await game.steps(1, {});
    expect(Math.abs(stop.fwd), "km/h after holding it from moving").toBeLessThan(0.5);
    await expect(page.locator("#bB")).toHaveText("BRAKE");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await game.steps(2, {});
    await expect(page.locator("#bB")).toHaveText("REVERSE");
    // press again at a standstill: now it backs up
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 2, x: c.x, y: c.y }] });
    const back = await game.steps(180, {});
    await game.steps(1, {});
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    expect(back.fwd, "km/h after a fresh press").toBeLessThan(-3);
    await expect(page.locator("#bB")).toHaveText("REVERSE");
    await game.frames(2);
    expect((await game.toastLog()).filter((t) => t.startsWith("REVERSING"))).toHaveLength(1);
    // only the first time
    await game.steps(120, { w: true });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 3, x: c.x, y: c.y }] });
    await game.steps(300, {});
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 4, x: c.x, y: c.y }] });
    await game.steps(120, {});
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await game.frames(2);
    expect((await game.toastLog()).filter((t) => t.startsWith("REVERSING"))).toHaveLength(1);
  });

  // Jo Yee's video, 31 Dec 2026: on the buttons, with driving assist off, holding GAS and a steering button slid the car
  test("GAS and a steering button held never slide the car; a thumb from GAS to the handbrake and back does, and steering back catches it", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    const at = await game.eval(() => {
      const c = (id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      };
      const T = __T;
      for (const t of T.TRAFFIC) {
        t.e = null;
        t.c.G.visible = false;
        t.wx = t.wz = 1e6;
      }
      T.save.assist = false;
      return { L: c("bL"), R: c("bR"), G: c("bG"), H: c("bH") };
    });
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts });
    // steps the car with whatever the fingers are on, in one go, and gives the widest slip angle and the last (positive =
    // nose to the right). From 70 km/h on the island's longest highway, or on from where the last call ended: the page's own
    // frames go on while the fingers move
    const drive = (n, on) =>
      game.eval(([n, on]) => {
        const T = __T,
          P = T.P,
          e = T.EDGES.filter((e) => e.type === "highway").sort((a, b) => b.len - a.len)[0],
          q = T.edgePos(e, e.len / 2);
        if (on) Object.assign(P, window.__car);
        else {
          P.x = q.x;
          P.z = q.z;
          T.resetToRoad(false);
          P.h = Math.atan2(q.dx, q.dz);
          P.vx = q.dx * 19.4;
          P.vz = q.dz * 19.4;
        }
        let widest = 0,
          a = 0;
        for (let i = 0; i < n; i++) {
          T.stepPlayer(1 / 60);
          const f = P.vx * Math.sin(P.h) + P.vz * Math.cos(P.h),
            s = P.vz * Math.sin(P.h) - P.vx * Math.cos(P.h);
          a = (Math.atan2(-s, Math.abs(f)) * 180) / Math.PI;
          if (Math.abs(a) > Math.abs(widest)) widest = a;
        }
        window.__car = Object.fromEntries(Object.entries(P).filter(([, v]) => typeof v === "number"));
        return { widest, a, pads: { ...T.pad }, kph: Math.hypot(P.vx, P.vz) * 3.6 };
      }, [n, on]);
    let down = false;
    const held = async (...fingers) => {
      if (down) await touch("touchEnd", []);
      down = true;
      for (let k = 1; k <= fingers.length; k++) await touch("touchStart", fingers.slice(0, k).map((f, id) => ({ id, ...f })));
    };
    await held(at.R, at.G);
    const corner = await drive(75);
    expect(corner.pads).toMatchObject({ R: true, G: true });
    expect(Math.abs(corner.widest), "slip angle in an ordinary corner, degrees").toBeLessThan(6);
    // the right thumb on the handbrake instead
    await held(at.R, at.H);
    const hand = await drive(30);
    expect(hand.pads).toMatchObject({ R: true, H: true });
    expect(hand.a, "slip angle after half a second of handbrake, degrees").toBeGreaterThan(20);
    // back on GAS, and the left thumb on the other steering button
    await held(at.L, at.G);
    const caught = await drive(36, true);
    expect(caught.pads).toMatchObject({ L: true, G: true });
    expect(caught.pads.H || caught.pads.R || false).toBe(false);
    expect(caught.a, "slip angle 0.6 s later, degrees").toBeLessThan(3);
    expect(caught.a, "slip angle 0.6 s later, degrees").toBeGreaterThan(-9);
    expect(caught.kph, "km/h kept").toBeGreaterThan(50);
    await touch("touchEnd", []);
  });

  test("a thumb rolled from BRAKE onto GAS without lifting switches to the throttle; with two fingers down the last one counts", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    await game.eval(() => {
      __T.save.auto = false;
    });
    const cdp = await page.context().newCDPSession(page);
    const at = (id) =>
      game.eval((id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, id);
    const g = await at("bG"),
      b = await at("bB"),
      L = await at("bL"),
      R = await at("bR");
    const pads = () => game.eval(() => ({ G: !!__T.pad.G, B: !!__T.pad.B, L: !!__T.pad.L, R: !!__T.pad.R }));
    const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts });
    // brake, then roll onto gas: the car pulls away (before, the press stayed a brake and it reversed)
    await touch("touchStart", [{ id: 1, ...b }]);
    await game.steps(30, {});
    expect(await pads()).toMatchObject({ G: false, B: true });
    await touch("touchMove", [{ id: 1, x: (b.x + g.x) / 2, y: g.y + (b.y - g.y) * 0.3 }]);
    await touch("touchMove", [{ id: 1, ...g }]);
    expect(await pads()).toMatchObject({ G: true, B: false });
    const go = await game.steps(90, {});
    expect(go.fwd, "km/h 1.5 s after rolling onto GAS").toBeGreaterThan(20);
    await expect(page.locator("#bG")).toHaveClass(/\bon\b/);
    await expect(page.locator("#bB")).not.toHaveClass(/\bon\b/);
    // a second finger on BRAKE takes over; lifting it hands back to the first finger, still on GAS
    // (the device protocol can't lift one of two fingers, so the second finger's events are sent to the button directly)
    const finger2 = (type) =>
      game.eval(
        ([type, p]) => document.getElementById("bB").dispatchEvent(new PointerEvent(type, { pointerId: 77, pointerType: "touch", bubbles: true, cancelable: true, clientX: p.x, clientY: p.y })),
        [type, b],
      );
    await finger2("pointerdown");
    expect(await pads()).toMatchObject({ G: false, B: true });
    await finger2("pointerup");
    expect(await pads()).toMatchObject({ G: true, B: false });
    await touch("touchEnd", []);
    expect(await pads()).toMatchObject({ G: false, B: false });
    // the steering pads slide the same way, left to right
    await touch("touchStart", [{ id: 3, ...L }]);
    expect(await pads()).toMatchObject({ L: true, R: false });
    await touch("touchMove", [{ id: 3, ...R }]);
    expect(await pads()).toMatchObject({ L: false, R: true });
    await touch("touchEnd", []);
    expect(await pads()).toMatchObject({ L: false, R: false });
  });
});

for (const size of SIZES) {
  test.describe(`layout: ${size.name} ${size.width}x${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

    test("the HUD and controls are on screen and don't overlap; the pause menu fits", async ({ game, page }) => {
      await game.open();
      await expect(page.locator("#drive")).toBeInViewport();
      await game.driveOut();
      await game.park();
      // a contract under way, so its panel and the GPS line under the minimap show too
      await game.eval(() => __T.jobStart(__T.JOBS[0]));
      await game.frames(3);
      const l = await game.eval(LAYOUT);
      expect(l.shown).toEqual(expect.arrayContaining(["speedo", "mini", "gpsTxt", "jobhud", "bL", "bR", "bG", "bB"]));
      expect(l.off, "off screen").toEqual([]);
      expect(l.overlaps, "overlapping").toEqual([]);
      await game.key("Escape");
      await game.waitState("PAUSE");
      const menu = await game.eval(() =>
        [...document.querySelectorAll("#pause button")]
          .filter((b) => b.offsetParent)
          .map((b) => {
            const r = b.getBoundingClientRect();
            return { id: b.id || b.textContent, in: r.top >= -1 && r.left >= -1 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1, h: r.height };
          })
      );
      const panel = await game.eval(() => {
        const p = document.querySelector("#pause > *") || document.getElementById("pause");
        return { scrolls: p.scrollHeight > p.clientHeight + 1, overflowY: getComputedStyle(p).overflowY };
      });
      // every button is on screen, or the menu scrolls to reach it
      const out = menu.filter((m) => !m.in).map((m) => m.id);
      if (out.length) expect(panel.scrolls && /auto|scroll/.test(panel.overflowY), `buttons off screen (${out.join(", ")}) and the menu doesn't scroll`).toBe(true);
      for (const m of menu) expect(m.h, `${m.id} touch target height`).toBeGreaterThanOrEqual(32);
    });
  });
}

// The game never turned itself, and nothing said tilt steering is meant for a phone held sideways (Jo Yee, 31 Dec 2026)
test.describe("going landscape from an upright phone", () => {
  test.use({ viewport: { width: 412, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  // what Chrome on Android does for full screen and the screen's direction; can: false is a browser that refuses, as iPhones do
  const phone = (page, can) =>
    page.addInitScript((can) => {
      window.__asked = [];
      // the player allows motion access when asked
      if (window.DeviceOrientationEvent) DeviceOrientationEvent.requestPermission = () => Promise.resolve("granted");
      let full = null;
      Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => full });
      const change = (el) => {
        full = el;
        document.dispatchEvent(new Event("fullscreenchange"));
      };
      Element.prototype.requestFullscreen = async function () {
        window.__asked.push("full screen");
        change(this);
      };
      document.exitFullscreen = async () => {
        window.__asked.push("leave");
        change(null);
      };
      screen.orientation.lock = async (way) => {
        window.__asked.push(way);
        if (!can) throw new DOMException("no", "NotSupportedError");
      };
    }, can);

  test("PLAY turns the game sideways by itself, and leaving full screen from the pause menu is remembered", async ({ game, page }) => {
    await phone(page, true);
    await game.open({ autostart: false });
    await page.locator("#lstart").tap({ timeout: 180_000 });
    await expect(page.locator("#howto")).toBeVisible();
    expect(await game.eval(() => window.__asked)).toEqual(["full screen", "landscape"]);
    await expect(page.locator("#turn")).toBeHidden();
    await page.setViewportSize({ width: 915, height: 412 });
    await page.locator("#howGo").tap();
    await game.waitState("GARAGE");
    await game.driveOut();
    await game.park();
    // the phone's back gesture leaves full screen: the game pauses, and that isn't taken for a wish to stay upright
    await game.eval(() => document.exitFullscreen());
    await game.waitState("PAUSE");
    expect(await game.eval(() => __T.save.upright)).toBe(false);
    await page.setViewportSize({ width: 412, height: 780 });
    await page.locator("#pLand").tap();
    await expect(page.locator("#pLand")).toHaveText("LEAVE FULL SCREEN");
    await page.locator("#pLand").tap();
    expect((await game.readSave()).upright).toBe(true);
  });

  test("PLAY leaves the game upright for a player who chose that", async ({ game, page }) => {
    await phone(page, true);
    await game.open({ autostart: false, save: { upright: true } });
    await page.locator("#lstart").tap({ timeout: 180_000 });
    await expect(page.locator("#howto")).toBeVisible();
    expect(await game.eval(() => window.__asked)).toEqual([]);
    await expect(page.locator("#turn")).toBeHidden();
  });

  test("where the browser can't turn the screen, PLAY asks for the phone to be turned, over How to play", async ({ game, page }) => {
    await phone(page, false);
    await game.open({ autostart: false });
    await page.locator("#lstart").tap({ timeout: 180_000 });
    await expect(page.locator("#howto")).toBeVisible();
    await expect(page.locator("#turn")).toBeVisible();
    await page.locator("#turnNo").tap();
    await expect(page.locator("#turn")).toBeHidden();
    await expect(page.locator("#howto")).toBeVisible();
    expect((await game.readSave()).upright).toBe(true);
  });

  test("switching tilt steering on asks for landscape at once, and one tap turns the game", async ({ game, page }) => {
    await phone(page, true);
    await game.open();
    await game.driveOut();
    await game.park();
    await game.key("Escape");
    await game.waitState("PAUSE");
    await page.locator("#pTilt").tap();
    await expect(page.locator("#turn")).toBeVisible();
    await expect(page.locator("#turnGo")).toBeInViewport();
    await page.locator("#turnGo").tap();
    await expect(page.locator("#turn")).toBeHidden();
    expect(await game.eval(() => window.__asked)).toEqual(["full screen", "landscape"]);
    // still paused, so there's time to take hold of the phone; and there's a way back
    expect(await game.eval(() => __T.state)).toBe("PAUSE");
    expect((await game.readSave()).tilt).toBe(true);
    await expect(page.locator("#pRes")).toBeInViewport();
    await page.setViewportSize({ width: 915, height: 412 });
    await expect(page.locator("#pLand")).toHaveText("LEAVE FULL SCREEN");
    await page.locator("#pLand").tap();
    expect(await game.eval(() => window.__asked.at(-1))).toBe("leave");
    await expect(page.locator("#pLand")).toBeHidden();
  });

  test("the LANDSCAPE button is on the screen while driving upright, and pauses the game to turn it", async ({ game, page }) => {
    await phone(page, true);
    await game.open();
    await game.driveOut();
    await game.park();
    await expect(page.locator("#turnChip")).toBeInViewport();
    expect((await page.locator("#turnChip").boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.locator("#turnChip").tap();
    await game.waitState("PAUSE");
    expect(await game.eval(() => window.__asked)).toEqual(["full screen", "landscape"]);
    await expect(page.locator("#turn")).toBeHidden();
    await page.setViewportSize({ width: 915, height: 412 });
    await page.locator("#pRes").tap();
    await game.waitState("DRIVE");
    await expect(page.locator("#turnChip")).toBeHidden();
  });

  // PLAY turns the picture before the phone: half a second later, with the phone on its way round, that was taken for straight
  // ahead, and level was full lock from then on
  test("after the screen turns, tilt steering waits until the phone is held to match it, and level is straight ahead", async ({ game, page }) => {
    await phone(page, true);
    await game.open();
    await game.driveOut();
    await game.park();
    const tilt = (beta, gamma) => game.eval(([b, g]) => (window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: 0, beta: b, gamma: g })), __T.steerIn()), [beta, gamma]);
    for (const angle of [90, 270]) {
      const side = angle === 90 ? -1 : 1;
      await game.eval(() => {
        Object.defineProperty(screen.orientation, "angle", { configurable: true, get: () => 0 });
        screen.orientation.dispatchEvent(new Event("change"));
        __T.save.tilt = true;
      });
      expect(await tilt(60, 0), "level, upright").toBe(0);
      expect(await tilt(60, 40), "steering, upright").toBeGreaterThan(0.1);
      await game.eval((angle) => {
        Object.defineProperty(screen.orientation, "angle", { configurable: true, get: () => angle });
        screen.orientation.dispatchEvent(new Event("change"));
      }, angle);
      await page.setViewportSize({ width: 915, height: 412 });
      // no reading since: nothing steers, and the old one isn't used
      expect(await game.eval(() => [__T.TILT.phi, __T.steerIn()])).toEqual([null, 0]);
      // still upright for a while, then halfway round, even with a pause in between: nothing steers
      for (let i = 0; i < 8; i++) {
        expect(await tilt(60 + (i % 2), 0), "still upright").toBe(0);
        await page.waitForTimeout(100);
      }
      expect(await tilt(40, side * 40), "halfway").toBe(0);
      await game.eval(() => {
        __T.pauseOn();
        __T.pauseOff();
      });
      expect(await tilt(20, side * 50), "nearly round").toBe(0);
      await expect(page.locator("#tiltTxt")).toHaveText("HOLD PHONE SIDEWAYS");
      // held sideways and level: straight ahead, and it steers from there
      expect(await tilt(1, side * 60), "level").toBe(0);
      await expect(page.locator("#tiltTxt")).toHaveText("TAP TO RECENTRE");
      const down = await tilt(20, side * 60),
        up = await tilt(-20, side * 60);
      expect(Math.abs(down), "one side down").toBeGreaterThan(0.3);
      expect(up).toBeCloseTo(-down, 6);
      // screen turned the other way round: the same side of the phone is now on the other hand
      expect(Math.sign(down)).toBe(angle === 90 ? 1 : -1);
    }
  });

  test("where the browser can't turn the screen, it says how to, and the card goes once the phone is turned", async ({ game, page }) => {
    await phone(page, false);
    await game.open();
    await game.driveOut();
    await game.park();
    await page.locator("#turnChip").tap();
    await expect(page.locator("#turnText")).toContainText("auto-rotate");
    await expect(page.locator("#turnGo")).toBeHidden();
    // full screen upright would be no use
    expect(await game.eval(() => window.__asked)).toEqual(["full screen", "landscape", "leave"]);
    await page.setViewportSize({ width: 780, height: 412 });
    await expect(page.locator("#turn")).toBeHidden();
    // Escape closes only the card, not the pause menu behind it
    await page.setViewportSize({ width: 412, height: 780 });
    await page.locator("#pTilt").tap();
    await expect(page.locator("#turn")).toBeVisible();
    await game.key("Escape");
    await expect(page.locator("#turn")).toBeHidden();
    expect(await game.eval(() => __T.state)).toBe("PAUSE");
  });
});

test.describe("turning the device", () => {
  test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test("landscape to portrait and back refits the camera, the drawing size and the HUD", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    for (const [w, h] of [
      [390, 844],
      [844, 390],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await expect.poll(() => game.eval(() => +__T.camera.aspect.toFixed(4)), { timeout: 30_000 }).toBe(+(w / h).toFixed(4));
      await game.frames(3);
      const r = await game.eval(() => {
        const c = __T.renderer.domElement;
        return { zoom: __T.camera.zoom, css: [c.clientWidth, c.clientHeight], W: __T.W, H: __T.H };
      });
      expect(r.css).toEqual([w, h]);
      expect([r.W, r.H]).toEqual([w, h]);
      expect(r.zoom).toBeCloseTo(w < h ? Math.sqrt(w / h) : 1, 4);
      const l = await game.eval(LAYOUT);
      expect(l.off, `off screen at ${w}x${h}`).toEqual([]);
      expect(l.overlaps, `overlapping at ${w}x${h}`).toEqual([]);
    }
  });
});

// the race panel (position, time, checkpoint) must stay clear of the car, the road just ahead of it and the
// rest of the HUD
for (const [w, h] of [
  [412, 780],
  [390, 844],
  [360, 640],
  [844, 390],
  [800, 360],
]) {
  test.describe(`race panel: ${w}x${h}`, () => {
    test.use({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

    test("stays clear of the car, the road ahead and the rest of the HUD", async ({ game }) => {
      await game.open();
      await game.driveOut();
      await game.eval(() => __T.startEvent(__T.EVENTS[1]));
      await game.steps(200, {});
      await game.steps(240, { w: true });
      await game.frames(3);
      const r = await game.eval(PANEL);
      expect(r.shown).toBe(true);
      expect(r.onScreen).toBe(true);
      expect(r.hit, "covers").toEqual([]);
    });

    test("with the ghost's gap in a time trial, it still stays clear", async ({ game }) => {
      await game.open();
      await game.driveOut();
      await game.eval(() => {
        const T = __T,
          R = T.EVENTS[0].route,
          d = [];
        for (let k = 0; k * 3 < R.len; k++) {
          const q = T.edgePos(R, k * 3);
          d.push(+q.x.toFixed(1), +q.z.toFixed(1), +Math.atan2(q.dx, q.dz).toFixed(2), k * 3);
        }
        T.save.ghost.cubells = { c: "golf", t: R.len / 30, d };
        T.startEvent(T.EVENTS[0]);
      });
      await game.steps(200, {});
      await game.steps(240, { w: true });
      await game.frames(3);
      const r = await game.eval(PANEL);
      expect(await game.eval(() => !document.getElementById("evGhost").classList.contains("hide"))).toBe(true);
      expect(r.shown).toBe(true);
      expect(r.onScreen).toBe(true);
      expect(r.hit, "covers").toEqual([]);
    });
  });
}

// boxes of the race panel, the car (with a margin of road above it) and the rest of the HUD, and what the panel covers
const PANEL = () => {
  const T = __T,
    cam = T.camera;
  cam.updateMatrixWorld();
  T.pc.G.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(T.pc.G);
  let l = 1e9,
    t = 1e9,
    rr = -1e9,
    bb = -1e9;
  for (const x of [b.min.x, b.max.x])
    for (const y of [b.min.y, b.max.y])
      for (const z of [b.min.z, b.max.z]) {
        const v = new THREE.Vector3(x, y, z).project(cam),
          sx = ((v.x + 1) / 2) * innerWidth,
          sy = ((1 - v.y) / 2) * innerHeight;
        l = Math.min(l, sx);
        rr = Math.max(rr, sx);
        t = Math.min(t, sy);
        bb = Math.max(bb, sy);
      }
  const box = (el) => {
    const q = el.getBoundingClientRect();
    return { l: q.left, t: q.top, r: q.right, b: q.bottom };
  };
  const e = box(document.getElementById("evhud"));
  // the car, and a margin of road above it
  const others = { car: { l, t: t - 20, r: rr, b: bb } };
  for (const id of ["speedo", "mini", "gpsTxt", "chips", "tl", "bL", "bR", "bG", "bB", "bH"]) {
    const el = document.getElementById(id);
    if (el && el.offsetParent) others[id] = box(el);
  }
  const hit = Object.entries(others)
    .filter(([, o]) => Math.min(e.r, o.r) - Math.max(e.l, o.l) > 1 && Math.min(e.b, o.b) - Math.max(e.t, o.t) > 1)
    .map(([k]) => k);
  return { evhud: e, onScreen: e.l >= 0 && e.t >= 0 && e.r <= innerWidth && e.b <= innerHeight, hit, shown: !document.getElementById("evhud").classList.contains("hide") };
};
