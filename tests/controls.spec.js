// Controls: STEERING sensitivity, a game controller (simulated through the browser's Gamepad API) and tilt-to-steer
// on phones (simulated orientation events). A real controller and a real phone still need a check by hand.
const { test, expect } = require("./support/game");

// a fake standard-layout controller the test can press: window.__pad
const FAKE_PAD = () => {
  const pad = { id: "Test pad", index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], buttons: [] };
  for (let i = 0; i < 17; i++) pad.buttons.push({ pressed: false, touched: false, value: 0 });
  window.__pad = pad;
  window.__press = (i, v = 1) => {
    pad.buttons[i].value = v;
    pad.buttons[i].pressed = v > 0.5;
  };
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad, null, null, null] });
};

// a run at a steady 80 km/h on a straight, with a 0.3 s press of D, and the heading change 1 s later
const TAP = () => {
  const T = __T,
    P = T.P;
  T.save.assist = false;
  T.resetToRoad(false);
  const f = { x: Math.sin(P.h), z: Math.cos(P.h) };
  P.vx = f.x * 22.2;
  P.vz = f.z * 22.2;
  const h0 = P.h;
  T.keys.d = true;
  for (let i = 0; i < 18; i++) T.driveUpdate(1 / 60);
  T.keys.d = false;
  for (let i = 0; i < 42; i++) T.driveUpdate(1 / 60);
  return Math.abs(((P.h - h0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
};

test.describe("controls", () => {
  test("STEERING sensitivity: LOW turns in more slowly than NORMAL, HIGH faster; it's saved", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    const turn = {};
    for (const s of [0, 1, 2]) {
      await game.eval((s) => (__T.save.steer = s), s);
      await game.park();
      turn[s] = await game.eval(TAP);
    }
    test.info().annotations.push({ type: "heading change (rad) after a 0.3 s press at 80 km/h", description: JSON.stringify(turn) });
    expect(turn[0]).toBeLessThan(turn[1] * 0.9);
    expect(turn[2]).toBeGreaterThan(turn[1] * 1.1);
    await game.eval(() => (__T.save.steer = 1));
    await game.key("Escape");
    await game.waitState("PAUSE");
    await expect(page.locator("#pSteer")).toHaveText("STEERING: NORMAL");
    await page.locator("#pSteer").click();
    await expect(page.locator("#pSteer")).toHaveText("STEERING: HIGH");
    expect((await game.readSave()).steer).toBe(2);
    // on a computer there's no tilt switch
    await expect(page.locator("#pTilt")).toBeHidden();
  });

  test("a controller drives: triggers as gas and brake (part-way is gentler), the stick steers, buttons pause and open the map", async ({ game, page }) => {
    await page.addInitScript(FAKE_PAD);
    await game.open();
    await game.driveOut();
    await game.park();
    // real frames read the controller once each; the steps below run inside one evaluate, so they read it themselves
    await game.eval(() => (window.__poll = __T.pollPad));
    const full = await game.eval(() => {
      const T = __T,
        P = T.P;
      T.save.assist = false;
      T.resetToRoad(false);
      __press(7, 1);
      for (let i = 0; i < 180; i++) {
        __poll();
        T.driveUpdate(1 / 60);
      }
      __press(7, 0);
      return Math.hypot(P.vx, P.vz) * 3.6;
    });
    await game.park();
    const half = await game.eval(() => {
      const T = __T,
        P = T.P;
      T.resetToRoad(false);
      __press(7, 0.4);
      for (let i = 0; i < 180; i++) {
        __poll();
        T.driveUpdate(1 / 60);
      }
      __press(7, 0);
      return Math.hypot(P.vx, P.vz) * 3.6;
    });
    expect(full, "km/h after 3 s, trigger all the way").toBeGreaterThan(40);
    expect(half, "km/h after 3 s, trigger 40% of the way").toBeLessThan(full * 0.85);
    expect(half).toBeGreaterThan(5);
    // stick right at speed: the car turns right (heading decreases), half the stick turns it less
    const turn = await game.eval(() => {
      const T = __T,
        P = T.P,
        out = {};
      for (const x of [1, 0.4]) {
        T.resetToRoad(false);
        const f = { x: Math.sin(P.h), z: Math.cos(P.h) };
        P.vx = f.x * 20;
        P.vz = f.z * 20;
        const h0 = P.h;
        __pad.axes[0] = x;
        for (let i = 0; i < 30; i++) {
          __poll();
          T.driveUpdate(1 / 60);
        }
        __pad.axes[0] = 0;
        out[x] = ((h0 - P.h + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      }
      return out;
    });
    expect(turn[1], "radians turned right, full stick").toBeGreaterThan(0.05);
    expect(turn[0.4]).toBeGreaterThan(0);
    expect(turn[0.4]).toBeLessThan(turn[1]);
    // the left trigger brakes
    const braked = await game.eval(() => {
      const T = __T,
        P = T.P;
      T.resetToRoad(false);
      const f = { x: Math.sin(P.h), z: Math.cos(P.h) };
      P.vx = f.x * 20;
      P.vz = f.z * 20;
      __press(6, 1);
      for (let i = 0; i < 30; i++) {
        __poll();
        T.driveUpdate(1 / 60);
      }
      __press(6, 0);
      return Math.hypot(P.vx, P.vz) * 3.6;
    });
    // (the brake builds up from 6 to 13 m/s² over a second, so half a second takes off about 13 km/h)
    expect(braked, "km/h after 0.5 s of full brake from 72").toBeLessThan(63);
    // Start pauses and resumes; View opens and closes the map; Y changes camera (real frames read the pad)
    const tap = async (i) => {
      await game.eval((i) => __press(i, 1), i);
      await game.frames(3);
      await game.eval((i) => __press(i, 0), i);
      await game.frames(3);
    };
    await tap(9);
    await game.waitState("PAUSE");
    // B closes a screen opened from the pause menu first, then the menu
    await page.locator("#pJobs").click();
    await expect(page.locator("#jobs")).toBeVisible();
    await tap(1);
    await expect(page.locator("#jobs")).toBeHidden();
    expect(await game.state()).toBe("PAUSE");
    await tap(9);
    await game.waitState("DRIVE");
    await tap(8);
    await game.waitState("MAP");
    await tap(1);
    await game.waitState("DRIVE");
    // in the dealership, A buys the car shown and X takes it for a test drive
    await game.eval(() => __T.openDealer());
    await game.waitState("DEALER");
    const buy = await game.eval(() => ({ cr: __T.save.cr, owned: __T.save.owned.length, id: __T.CARS[__T.dSel].id, price: __T.CARS[__T.dSel].price }));
    await tap(0);
    expect(await game.eval(() => ({ cr: __T.save.cr, owned: __T.save.owned.length }))).toEqual({ cr: buy.cr - buy.price, owned: buy.owned + 1 });
    await game.eval(() => __T.dPick(__T.CARS.findIndex((c) => !__T.save.owned.includes(c.id))));
    await tap(2);
    await game.waitState("DRIVE");
    expect(await game.eval(() => !!__T.testDrive)).toBe(true);
    await game.eval(() => __T.endTestDrive());
    await game.waitState("DEALER");
    await tap(1);
    await game.waitState("DRIVE");
    const cam0 = await game.eval(() => __T.camMode);
    await tap(3);
    expect(await game.eval(() => __T.camMode)).toBe((cam0 + 1) % 4);
  });
});

test.describe("controller throttle", () => {
  test("a light trigger never gives more throttle than it asks for, from a standstill or easing off", async ({ game, page }) => {
    await page.addInitScript(FAKE_PAD);
    await game.open();
    await game.driveOut();
    await game.park();
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        out = {};
      T.save.assist = false;
      T.save.auto = false;
      for (const v of [0.2, 0.5]) {
        T.resetToRoad(false);
        P.vx = P.vz = 0;
        P.thr = 0;
        __press(7, v);
        let most = 0;
        for (let i = 0; i < 120; i++) {
          T.pollPad();
          T.driveUpdate(1 / 60);
          most = Math.max(most, P.thr);
        }
        out[v] = +most.toFixed(4);
      }
      // easing off while moving: down to the new amount, not below or above it
      __press(7, 0.3);
      for (let i = 0; i < 60; i++) {
        T.pollPad();
        T.driveUpdate(1 / 60);
      }
      out.eased = +P.thr.toFixed(4);
      __press(7, 0);
      T.pollPad();
      return out;
    });
    test.info().annotations.push({ type: "most throttle for a light trigger", description: JSON.stringify(r) });
    // it used to build to 87% for a 20% trigger in a second at a crawl
    expect(r[0.2]).toBeLessThanOrEqual(0.2);
    expect(r[0.2]).toBeGreaterThan(0.19);
    expect(r[0.5]).toBeLessThanOrEqual(0.5);
    expect(r.eased).toBeCloseTo(0.3, 3);
  });
});

test.describe("tilt steering", () => {
  test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test("is off until switched on in the pause menu; then level is straight ahead and tilting the phone steers", async ({ game, page }) => {
    // the player allows motion access when asked (phones that ask, such as iPhones, need a tap on the switch for it)
    await page.addInitScript(() => {
      if (window.DeviceOrientationEvent) DeviceOrientationEvent.requestPermission = () => Promise.resolve("granted");
    });
    await game.open();
    await game.driveOut();
    await game.park();
    const tilt = (beta, gamma) => game.eval(([b, g]) => window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: 0, beta: b, gamma: g })), [beta, gamma]);
    // held in landscape (screen turned 90 degrees), leaning back a little, one side lower
    await game.eval(() => Object.defineProperty(screen.orientation, "angle", { configurable: true, get: () => 90 }));
    await tilt(20, -60);
    expect(await game.eval(() => __T.steerIn())).toBe(0);
    await expect(page.locator("#tiltBar")).toBeHidden();
    await game.key("Escape");
    await game.waitState("PAUSE");
    await expect(page.locator("#pTilt")).toHaveText("TILT STEERING: OFF");
    await expect(page.locator("#pTiltSens")).toBeHidden();
    await page.locator("#pTilt").click();
    await expect(page.locator("#pTilt")).toHaveText("TILT STEERING: ON");
    await expect(page.locator("#pTiltSens")).toHaveText("TILT SENSITIVITY: NORMAL");
    await page.locator("#pRes").click();
    await game.waitState("DRIVE");
    await expect(page.locator("#tiltBar")).toBeVisible();
    const turned = async (b, g) => {
      await tilt(b, g);
      return game.eval(() => __T.steerIn());
    };
    // where the phone happened to be at RESUME doesn't count: level is straight ahead
    expect(await turned(0, -60)).toBe(0);
    // turned like a wheel to the right (clockwise, about 15 degrees), then to the left
    const right = await turned(15, -57),
      left = await turned(-15, -57);
    test.info().annotations.push({ type: "steering from tilt", description: JSON.stringify({ right, left }) });
    expect(right).toBeGreaterThan(0.2);
    expect(left).toBeCloseTo(-right, 6);
    // the on-screen pads still win
    await game.eval(() => (__T.pad.L = true));
    expect(await game.eval(() => __T.steerIn())).toBe(-1);
    await game.eval(() => (__T.pad.L = false));
    expect((await game.readSave()).tilt).toBe(true);
  });
});

test.describe("controller in menus", () => {
  test("controller B over the map: closes the Island Passport first, then the map", async ({ game, page }) => {
    await page.addInitScript(FAKE_PAD);
    await game.open();
    await game.driveOut();
    await game.park();
    const tap = async (i) => {
      await game.eval((i) => __press(i, 1), i);
      await game.frames(3);
      await game.eval((i) => __press(i, 0), i);
      await game.frames(3);
    };
    await game.eval(() => __T.openMap());
    await game.waitState("MAP");
    await game.eval(() => __T.passportOpen());
    await expect(page.locator("#passport")).toBeVisible();
    await tap(1);
    // it used to close the map and drive on behind the Passport
    await expect(page.locator("#passport")).toBeHidden();
    expect(await game.eval(() => __T.state)).toBe("MAP");
    await tap(1);
    await game.waitState("DRIVE");
  });

  test("controller in the garage: the right stick turns the view and stops SPIN; while customising the D-pad doesn't switch cars, B cancels", async ({ game, page }) => {
    await page.addInitScript(FAKE_PAD);
    await game.open();
    await game.waitState("GARAGE");
    const tap = async (i) => {
      await game.eval((i) => __press(i, 1), i);
      await game.frames(3);
      await game.eval((i) => __press(i, 0), i);
      await game.frames(3);
    };
    await page.locator("#gCust").click();
    await page.locator("#cuSpin").click();
    const y0 = await game.eval(() => __T.GO.yaw);
    await game.eval(() => (__pad.axes[2] = 0.8));
    await game.frames(20);
    await game.eval(() => (__pad.axes[2] = 0));
    const r = await game.eval(() => ({ yaw: __T.GO.yaw, spin: __T.GO.spin, aria: document.getElementById("cuSpin").getAttribute("aria-pressed") }));
    expect(Math.abs(r.yaw - y0), "radians turned by the stick").toBeGreaterThan(0.3);
    expect(r).toMatchObject({ spin: false, aria: "false" });
    const sel = await game.eval(() => __T.gSel);
    await tap(15);
    expect(await game.eval(() => __T.gSel), "D-pad right while customising").toBe(sel);
    await expect(page.locator("#cust")).toBeVisible();
    await tap(1);
    await expect(page.locator("#cust")).toBeHidden();
    expect(await game.eval(() => __T.state)).toBe("GARAGE");
    // the stick turns the view by time, not by frame: one second at 30 fps and at 120 fps turns it the same
    // (it used to turn four times as far at 120)
    const turn = await game.eval(() => {
      const T = __T,
        out = [];
      for (const fps of [30, 120]) {
        T.GO.yaw = T.GO.yawS = 0;
        T.GO.pitch = 0;
        __pad.axes[2] = 1;
        for (let i = 0; i < fps; i++) {
          T.pollPad();
          T.garageCam(1 / fps);
        }
        __pad.axes[2] = 0;
        T.pollPad();
        out.push(-T.GO.yaw);
      }
      return out;
    });
    expect(turn[0], "radians in 1 s at 30 fps").toBeGreaterThan(2);
    expect(Math.abs(turn[1] - turn[0]), "difference between 30 and 120 fps").toBeLessThan(0.01);
    // A applies with the plate field still being typed in: the typed plate is what's saved (it used to be lost)
    await page.locator("#gCust").click();
    await page.locator("#cuPlate").fill("PAD 77");
    await expect(page.locator("#cuPlate")).toBeFocused();
    await tap(0);
    await expect(page.locator("#cust")).toBeHidden();
    expect(await game.eval(() => __T.save.mods[__T.save.owned[__T.gSel]].plate)).toBe("PAD 77");
  });
});

for (const [name, width, height] of [["a computer", 1280, 720], ["a phone sideways", 844, 390], ["a phone upright", 390, 844]])
  test(`a controller works the pause menu on ${name}: the D-pad reaches every button and A presses it`, async ({ game, page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(FAKE_PAD);
    await game.open();
    await game.driveOut();
    await game.park();
    const r = await game.eval(() => {
      const T = __T, $ = (id) => document.getElementById(id), out = {};
      const tap = (i) => { __press(i, 1); T.pollPad(); __press(i, 0); T.pollPad(); };
      const buttons = (id) => [...$(id).querySelectorAll("button,a.mbtn")].filter((b) => b.offsetParent && !b.disabled);
      // every button the D-pad can get to from the first one it picks
      const reach = (id) => {
        tap(13);
        const all = buttons(id), seen = new Set([document.activeElement]), next = [document.activeElement];
        while (next.length) { const from = next.pop(); for (const d of [12, 13, 14, 15]) { from.focus(); tap(d); const to = document.activeElement; if (!seen.has(to)) { seen.add(to); next.push(to); } } }
        return { missed: all.filter((b) => !seen.has(b)).map((b) => b.id || b.textContent), outside: [...seen].filter((b) => !all.includes(b)).length };
      };
      tap(9);
      out.paused = T.state;
      out.pause = reach("pause");
      const t0 = $("pTime").textContent;
      $("pTime").focus(); tap(0);
      out.timeChanged = $("pTime").textContent !== t0;
      for (const [opener, id] of [["pRepair", "repair"], ["pPass", "passport"], ["pCups", "cups"], ["pJobs", "jobs"]]) {
        $(opener).focus(); tap(0);
        out[id] = $(id).classList.contains("hide") ? "not opened" : reach(id);
        if (id !== "jobs") { tap(1); out[id + "Closed"] = $(id).classList.contains("hide"); }
      }
      // A on a contract's START begins it and goes back to the road
      buttons("jobs").find((b) => b.textContent === "START")?.focus(); tap(0);
      out.job = !!T.job; out.after = T.state;
      // A held down as RESUME closes the menu isn't the handbrake; pressed again, it is
      tap(9); $("pRes").focus(); __press(0, 1); T.pollPad();
      out.resumed = T.state; T.pollPad(); out.heldBrake = T.GP.hb;
      __press(0, 0); T.pollPad(); __press(0, 1); T.pollPad(); out.freshBrake = T.GP.hb; __press(0, 0); T.pollPad();
      return out;
    });
    const all = { missed: [], outside: 0 };
    expect(r).toEqual({ paused: "PAUSE", pause: all, timeChanged: true, repair: all, repairClosed: true, passport: all, passportClosed: true, cups: all, cupsClosed: true, jobs: all, job: true, after: "DRIVE", resumed: "DRIVE", heldBrake: false, freshBrake: true });
  });

test("the first Start press after reconnecting a controller resumes the game", async ({ game, page }) => {
  await page.addInitScript(FAKE_PAD);
  await game.open();
  await game.driveOut();
  const states = await game.eval(() => {
    __press(9);
    __T.pollPad();
    const paused = __T.state;
    __pad.connected = false;
    __T.pollPad();
    __pad.connected = true;
    __T.pollPad();
    __press(9, 0);
    return [paused, __T.state];
  });
  expect(states).toEqual(["PAUSE", "DRIVE"]);
});

// Each hint is written twice, for the keyboard (.kb) and for a controller (.gp); the page shows the one for whichever
// was used last. innerText leaves out what isn't shown
const hint = (page, id) => page.evaluate((id) => document.getElementById(id).innerText.replace(/\s+/g, " ").trim(), id);
const pressA = async (page) => {
  await page.evaluate(() => __press(0, 1));
  await page.waitForFunction(() => __T.GP.prev[0]);
  await page.evaluate(() => __press(0, 0));
  await page.waitForFunction(() => !__T.GP.prev[0]);
};

test("hints show a controller's buttons once one connects, and the keys again when it goes", async ({ game, page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(FAKE_PAD);
  await page.addInitScript(() => { window.__pad.connected = false; });
  await game.open({ autostart: false, realFonts: true });
  await expect(page.locator("#lstart")).toBeVisible({ timeout: 180_000 });
  expect(await hint(page, "lhint")).toBe("or press any key to play");
  await page.evaluate(() => { __pad.connected = true; });
  await expect.poll(() => hint(page, "lhint")).toBe("or press A to play");

  await pressA(page);
  await expect(page.locator("#howto")).toBeVisible();
  const how = await hint(page, "howGrid");
  for (const s of ["RT", "LT", "Left stick", "LB", "View", "Start", "press X"]) expect(how).toContain(s);
  for (const s of ["Space", "Esc", "arrow keys", "press E", "GAS", "tap the prompt"]) expect(how).not.toContain(s);
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => { const g = document.getElementById("howGrid"); return g.scrollHeight - g.clientHeight; }), "nothing to scroll").toBeLessThanOrEqual(1);

  await pressA(page);
  await game.waitState("GARAGE");
  expect(await hint(page, "ghint")).toMatch(/D-pad/i);
  await game.driveOut();
  const bar = await hint(page, "keys");
  expect(bar).toBe("RTLT gas / brake, reverse Left stick steer A handbrake View map Y camera LB hold to look behind Start pause");
  expect(await hint(page, "toasts")).toContain("Press View for the map");
  // (shown and read in one go: away from a prompt, the game hides it again)
  expect(await game.eval(() => { __T.show("prompt", true); return [...document.querySelectorAll("#prompt kbd")].filter((k) => k.getClientRects().length).map((k) => k.textContent); })).toEqual(["X"]);
  await game.eval(() => __T.openMap());
  await game.waitState("MAP");
  expect(await hint(page, "mapClose")).toBe("CLOSE B");
  await game.eval(() => __T.closeMap());
  await game.waitState("DRIVE");
  await game.eval(() => __T.photoEnter());
  await game.waitState("PHOTO");
  expect(await hint(page, "phExit")).toBe("EXIT B");
  expect(await hint(page, "phHint")).toContain("A capture");
  await game.eval(() => __T.photoExit());

  await page.evaluate(() => { __pad.connected = false; });
  await expect.poll(() => hint(page, "keys")).toMatch(/^W ?S gas/);
});

test("hints follow whichever was used last, a controller or the keyboard", async ({ game, page }) => {
  await page.addInitScript(FAKE_PAD);
  await game.open();
  await game.driveOut();
  const controller = () => hint(page, "keys").then((s) => s.startsWith("RT"));
  await expect.poll(controller).toBe(true);
  await page.keyboard.press("w");
  expect(await controller(), "after a key").toBe(false);
  await game.frames(5);
  expect(await controller(), "a controller lying still doesn't take the hints back").toBe(false);
  await page.evaluate(() => { __pad.axes[0] = 0.8; });
  await expect.poll(controller, "after the stick").toBe(true);
  await page.evaluate(() => { __pad.axes[0] = 0; });
  await page.keyboard.press("w");
  expect(await controller()).toBe(false);
  await page.evaluate(() => __press(7, 1));
  await expect.poll(controller, "after a trigger").toBe(true);
});

test.describe("hints on a phone with a controller", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  test("How to play and the prompt name the controller's buttons, and still fit", async ({ game, page }) => {
    await page.addInitScript(FAKE_PAD);
    await game.open({ autostart: false, realFonts: true });
    await expect(page.locator("#lstart")).toBeVisible({ timeout: 180_000 });
    await pressA(page);
    await expect(page.locator("#howto")).toBeVisible();
    const how = await hint(page, "howGrid");
    expect(how).toContain("RT");
    expect(how).toContain("press X");
    expect(how).not.toContain("tap the prompt");
    expect(how).not.toContain("AUTO GAS");
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of [[390, 844], [844, 390], [568, 320], [320, 568]]) {
      await page.setViewportSize({ width, height });
      const m = await page.evaluate(() => { const g = document.getElementById("howGrid"), b = document.getElementById("howGo").getBoundingClientRect(); return { sideways: g.scrollWidth - g.clientWidth, bottom: b.bottom, h: innerHeight }; });
      expect.soft(m.sideways, `no sideways scrolling at ${width}x${height}`).toBeLessThanOrEqual(1);
      expect.soft(m.bottom, `button on screen at ${width}x${height}`).toBeLessThanOrEqual(m.h);
    }
    await pressA(page);
    await game.waitState("GARAGE");
    await game.driveOut();
    // (shown and read in one go: away from a prompt, the game hides it again)
    expect(await game.eval(() => { __T.show("prompt", true); return [...document.querySelectorAll("#prompt kbd")].filter((k) => k.getClientRects().length).map((k) => k.textContent); })).toEqual(["X"]);
  });
});
