// Photo Mode: where it opens, the world standing still (car, traffic and scenery) and carrying on without a jump,
// the camera and looks, a real PNG of the 3D view only, everything restored on exit, turning a phone, and no
// leftovers after many visits.
const { test, expect } = require("./support/game");
const { installProbes } = require("./support/probes");

// everything that moves on its own: car, traffic, boats and their bobbing, sea, foam, grass, fish, clouds, the clock
const WORLD = () => {
  const T = __T,
    r = (v, d = 4) => +v.toFixed(d);
  return {
    car: [r(T.P.x), r(T.P.z), r(T.P.h)],
    traffic: T.TRAFFIC.map((t) => [r(t.wx, 3), r(t.wz, 3)]),
    boats: T.BOATS.filter((b) => b.move).map((b) => [r(b.x), r(b.z)]),
    bob: T.BOATS.map((b) => r(b.m.position.y, 5)),
    sea: r(T.seaT, 5),
    foam: T.foam ? r(T.foam.material.map.offset.x, 6) : null,
    grass: r(T.grassT.value, 5),
    fish: r(T.fishT, 5),
    clouds: r(T.skyU.cT.value, 4),
    clock: r(T.save.tod, 5),
  };
};

async function driving(game, opts) {
  await game.open(opts);
  await game.driveOut();
  await game.park();
}

test.describe("photo mode", () => {
  test("losing pointer capture leaves the next drag free to orbit", async ({ game }) => {
    await driving(game);
    await game.key("v");
    const result = await game.eval(() => {
      const pad = document.getElementById("phPad"), PH = __T.PH;
      const send = (type, id, x, button = 0) => pad.dispatchEvent(new PointerEvent(type, {
        pointerId: id, pointerType: "mouse", clientX: x, clientY: 200, button
      }));
      send("pointerdown", 1, 200, 2);
      const afterRight = PH.ptr.size;
      send("pointerup", 1, 200, 2);
      send("pointerdown", 2, 200);
      send("lostpointercapture", 2, 200);
      const afterLoss = PH.ptr.size, yaw = PH.yaw;
      send("pointerdown", 3, 200);
      send("pointermove", 3, 245);
      send("pointerup", 3, 245);
      return { afterRight, afterLoss, orbited: PH.yaw !== yaw, remaining: PH.ptr.size };
    });
    expect(result).toEqual({ afterRight: 0, afterLoss: 0, orbited: true, remaining: 0 });
  });

  test("opens from free ride (V), the PHOTO chip and the pause menu, and goes back where it came from", async ({ game, page }) => {
    await driving(game);
    await game.key("v");
    await game.waitState("PHOTO");
    await expect(page.locator("#photo")).toBeVisible();
    await expect(page.locator("#hud")).toBeHidden();
    await game.key("Escape");
    await game.waitState("DRIVE");
    await expect(page.locator("#hud")).toBeVisible();
    await page.locator("#chPhoto").click();
    await game.waitState("PHOTO");
    await game.key("v");
    await game.waitState("DRIVE");
    await game.key("Escape");
    await game.waitState("PAUSE");
    await page.locator("#pPhoto").click();
    await game.waitState("PHOTO");
    await game.key("Escape");
    await game.waitState("PAUSE");
    await expect(page.locator("#pause")).toBeVisible();
  });

  test("controller B closes the picture just taken first, as Escape does, then leaves Photo Mode", async ({ game, page }) => {
    await page.addInitScript(() => {
      const pad = { id: "Test pad", index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], buttons: [] };
      for (let i = 0; i < 17; i++) pad.buttons.push({ pressed: false, touched: false, value: 0 });
      window.__pad = pad;
      Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad, null, null, null] });
    });
    await driving(game);
    await game.key("v");
    await game.waitState("PHOTO");
    // the preview of a picture just taken (as SNAP shows it)
    await game.eval(() => {
      __T.show("phShot", true);
      document.getElementById("photo").classList.add("shot");
    });
    const pressB = async () => {
      await game.eval(() => (__pad.buttons[1].pressed = true));
      await game.frames(3);
      await game.eval(() => (__pad.buttons[1].pressed = false));
      await game.frames(3);
    };
    await pressB();
    await expect(page.locator("#phShot")).toBeHidden();
    expect(await game.eval(() => __T.state)).toBe("PHOTO");
    await pressB();
    await game.waitState("DRIVE");
  });

  test("shortcuts still work with a slider focused; leaving to the pause menu keeps the rear lights' colour", async ({ game, page }) => {
    await driving(game);
    // after dragging ZOOM the slider has focus: Escape still leaves (it used to be swallowed, like V, R and Enter)
    await game.key("v");
    await game.waitState("PHOTO");
    await page.locator("#phZoom").focus();
    // its arrow keys move the slider, not the camera (they used to be taken for camera keys)
    const z0 = +(await page.locator("#phZoom").inputValue());
    await page.keyboard.press("ArrowRight");
    await game.frames(5);
    expect(+(await page.locator("#phZoom").inputValue()), "ZOOM after ArrowRight").toBe(z0 + 1);
    expect(await game.eval(() => __T.keys.arrowright || false)).toBe(false);
    await expect(page.locator("#phZoom")).toBeFocused();
    await game.key("Escape");
    await game.waitState("DRIVE");
    // at night, from the pause menu into photo mode and back, three times: the rear lights stay the same colour
    // (each trip used to darken them: the colour was saved as hex and converted from sRGB again when put back)
    await game.eval(() => {
      __T.save.tod = 23;
      __T.applyDayNight && __T.applyDayNight();
    });
    await game.frames(3);
    await game.key("Escape");
    await game.waitState("PAUSE");
    const col = () => game.eval(() => __T.pc.tailM.color.toArray().map((v) => +v.toFixed(5)));
    const before = await col();
    for (let i = 0; i < 3; i++) {
      await page.locator("#pPhoto").click();
      await game.waitState("PHOTO");
      await game.key("Escape");
      await game.waitState("PAUSE");
    }
    expect(await col()).toEqual(before);
  });

  test("doesn't open over the map, a screen fade, the garage or the dealership", async ({ game }) => {
    await driving(game);
    const tries = await game.eval(async () => {
      const T = __T,
        out = {};
      T.openMap();
      out.map = [T.photoEnter(), T.state];
      T.closeMap();
      T.fadeThen(400, () => {});
      out.fade = [T.photoEnter(), T.state];
      return out;
    });
    expect(tries.map).toEqual([false, "MAP"]);
    expect(tries.fade).toEqual([false, "FADE"]);
    await game.waitState("DRIVE");
    await game.eval(() => __T.openDealer());
    await game.waitState("DEALER");
    expect(await game.eval(() => [__T.photoEnter(), __T.state])).toEqual([false, "DEALER"]);
  });

  test("the whole world stands still while it's open, for 60 frames, and carries on without a jump", async ({ game }) => {
    await driving(game);
    // moving traffic and a moving car make the test meaningful
    await game.steps(120, { w: true });
    await game.eval(() => {
      __T.keys.w = true;
    });
    await game.frames(5);
    await game.eval(() => {
      __T.keys.w = false;
    });
    const a = await game.eval(() => {
      __T.photoEnter();
      return null;
    });
    expect(a).toBeNull();
    const w0 = await game.eval(WORLD);
    await game.frames(60);
    const w1 = await game.eval(WORLD);
    expect(w1).toEqual(w0);
    // and after leaving, things move again from where they stopped (one frame is at most 0.05 s of game time)
    await game.eval(() => __T.photoExit());
    await game.frames(1);
    const w2 = await game.eval(WORLD);
    expect(w2.sea).toBeGreaterThan(w1.sea);
    expect(w2.sea - w1.sea).toBeLessThanOrEqual(0.05 * 3 + 1e-6);
    expect(w2.fish - w1.fish).toBeLessThanOrEqual(0.05 * 3 + 1e-6);
    await game.frames(30);
    const w3 = await game.eval(WORLD);
    expect(w3.boats).not.toEqual(w1.boats);
    expect(w3.clouds).not.toEqual(w1.clouds);
  });

  test("the camera orbits with a drag and the keys, zooms, resets, and the looks relight only the photo", async ({ game, page }) => {
    await driving(game);
    // a fixed hour, so only the looks change the light
    await game.eval(() => {
      __T.save.todMode = 2;
      __T.save.tod = 13;
    });
    await game.key("v");
    await game.waitState("PHOTO");
    const cam = () => game.eval(() => ({ p: __T.camera.position.toArray().map((v) => +v.toFixed(3)), fov: +__T.camera.fov.toFixed(3) }));
    const c0 = await cam();
    await page.mouse.move(640, 360);
    await page.mouse.down();
    await page.mouse.move(760, 330, { steps: 8 });
    await page.mouse.up();
    await game.frames(3);
    const c1 = await cam();
    expect(c1.p).not.toEqual(c0.p);
    await page.keyboard.down("ArrowLeft");
    await game.frames(10);
    await page.keyboard.up("ArrowLeft");
    const c2 = await cam();
    expect(c2.p).not.toEqual(c1.p);
    const d0 = await game.eval(() => __T.PH.dist);
    await page.mouse.wheel(0, -600);
    await game.frames(2);
    expect(await game.eval(() => __T.PH.dist)).toBeLessThan(d0);
    await game.key("r");
    await game.frames(2);
    expect(await game.eval(() => ({ pitch: __T.PH.pitch, fov: __T.PH.fov }))).toEqual({ pitch: 0.22, fov: 50 });
    // looks: each lights the scene differently, without moving the clock
    // (not counting the lamp in the garage's aquarium, which pulses all the time)
    const light = () =>
      game.eval(() => {
        let s = 0;
        __T.scene.traverse((o) => {
          if (o.isLight && o !== __T.aquaLight) s += o.intensity * (o.color.r + o.color.g * 2 + o.color.b);
        });
        return { s: +s.toFixed(4), tod: __T.save.tod };
      });
    const looks = [];
    for (const k of ["1", "2", "3", "4"]) {
      await game.key(k);
      await game.frames(1);
      looks.push(await light());
    }
    expect(new Set(looks.map((l) => l.s)).size).toBe(4);
    expect(new Set(looks.map((l) => l.tod)).size).toBe(1);
    await game.key("Escape");
    await game.waitState("DRIVE");
    await game.frames(1);
    // back to the real light of the hour (street lamps near the car may differ a touch), far from any look
    const back = (await light()).s;
    expect(Math.abs(back - looks[0].s) / looks[0].s, "relative difference from AS IS").toBeLessThan(0.01);
    for (const l of looks.slice(1)) expect(Math.abs(back - l.s) / l.s, "relative difference from a look").toBeGreaterThan(0.02);
  });

  test("leaving restores the camera, lens, HUD, speed and heading, and the drive carries on as if it never opened", async ({ game }) => {
    await driving(game);
    await game.steps(180, { w: true });
    // the same 3 s of driving twice from the same moment, the second time with a photo stop half way; all inside
    // one evaluate, with traffic moved out of the way, so nothing else differs between the two runs
    const r = await game.eval(() => {
      const T = __T,
        P = T.P;
      for (const t of T.TRAFFIC) {
        t.e = null;
        t.wx = 1e6;
        t.wz = 1e6;
      }
      const copy = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v === null || typeof v !== "object"));
      const p0 = copy(P),
        nr0 = P.nr,
        cam0 = [T.camera.position.clone(), T.camera.quaternion.clone(), T.camera.fov];
      const camNow = () => JSON.stringify([T.camera.position.toArray(), T.camera.quaternion.toArray(), T.camera.fov, T.camera.zoom]);
      const drive = (photoAt) => {
        Object.assign(P, p0);
        P.nr = nr0;
        T.camera.position.copy(cam0[0]);
        T.camera.quaternion.copy(cam0[1]);
        T.camera.fov = cam0[2];
        T.camera.updateProjectionMatrix();
        let restored = null;
        for (let i = 0; i < 180; i++) {
          T.keys.w = true;
          T.driveUpdate(1 / 60);
          if (i === photoAt) {
            const before = camNow(),
              kph = Math.hypot(P.vx, P.vz),
              h = P.h;
            T.photoEnter();
            T.PH.yaw += 1.3;
            T.PH.dist = 12;
            T.PH.fov = 30;
            T.photoFrame(1 / 60);
            const moved = camNow() !== before;
            T.photoExit();
            restored = { moved, same: camNow() === before, hud: !document.getElementById("hud").classList.contains("hide"), state: T.state, kph: Math.hypot(P.vx, P.vz) === kph, h: P.h === h };
          }
        }
        T.keys.w = false;
        return { end: [P.x, P.z, P.h, P.vx, P.vz], restored };
      };
      const a = drive(-1),
        b = drive(90);
      return { a: a.end, b: b.end, restored: b.restored };
    });
    expect(r.restored).toEqual({ moved: true, same: true, hud: true, state: "DRIVE", kph: true, h: true });
    expect(r.b).toEqual(r.a);
  });

  test("turning a phone while photo mode is open: the view fits the new shape on the way out", async ({ game, page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await driving(game);
    await game.key("v");
    await game.waitState("PHOTO");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => game.eval(() => +__T.camera.aspect.toFixed(4)), { timeout: 30_000 }).toBe(+(390 / 844).toFixed(4));
    await game.key("Escape");
    await game.waitState("DRIVE");
    expect(await game.eval(() => __T.camera.zoom)).toBeCloseTo(Math.sqrt(390 / 844), 4);
    await game.key("v");
    await game.waitState("PHOTO");
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => game.eval(() => +__T.camera.aspect.toFixed(4)), { timeout: 30_000 }).toBe(+(844 / 390).toFixed(4));
    await game.key("Escape");
    await game.waitState("DRIVE");
    expect(await game.eval(() => __T.camera.zoom)).toBe(1);
  });

  test("25 visits leave no listeners, timers, page elements or pictures behind", async ({ game, page }) => {
    await page.addInitScript(installProbes);
    await driving(game);
    const count = () =>
      game.eval(() => ({ listeners: __probe.listeners(), timers: __probe.timers(), // on-screen messages come and go on their own (the FREE RIDE one may still be up at the first count), so
      // they're left out, as in the stability tests
      nodes: document.getElementsByTagName("*").length - document.querySelectorAll("#toasts *").length, blobs: !!__T.PH.shot }));
    const once = async () => {
      await game.key("v");
      await game.waitState("PHOTO");
      await game.key("Escape");
      await game.waitState("DRIVE");
    };
    await once();
    await game.frames(10);
    const a = await count();
    for (let i = 0; i < 25; i++) await once();
    await game.frames(10);
    const b = await count();
    // (the first key press of a session also removes the game's one-time "first gesture" listeners)
    expect(b.listeners).toBeLessThanOrEqual(a.listeners);
    expect(b.nodes).toBe(a.nodes);
    expect(b.timers).toBeLessThanOrEqual(a.timers + 2);
    expect(b.blobs).toBe(false);
  });
});

test.describe("photo mode capture (real WebGL rendering)", () => {
  test("captures a non-blank PNG of the 3D view at full resolution, with nothing from the page on top @webgl", async ({ game, page }) => {
    await driving(game, { render: true });
    await game.key("v");
    await game.waitState("PHOTO");
    // a bright magenta layer over the whole page: if the picture took anything from the page, it would show
    await game.eval(() => {
      const d = document.createElement("div");
      d.id = "__overlay";
      d.style.cssText = "position:fixed;inset:0;background:#ff00ff;z-index:99999;pointer-events:none";
      document.body.appendChild(d);
    });
    const ok = await game.eval(() => __T.photoCapture());
    expect(ok).toBe(true);
    const stats = await game.eval(async () => {
      const blob = __T.PH.shot.blob,
        bmp = await createImageBitmap(blob),
        c = document.createElement("canvas");
      c.width = bmp.width;
      c.height = bmp.height;
      const x = c.getContext("2d");
      x.drawImage(bmp, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let n = 0,
        sum = 0,
        sum2 = 0,
        magenta = 0;
      for (let i = 0; i < d.length; i += 4 * 97) {
        const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
        sum += l;
        sum2 += l * l;
        n++;
        if (d[i] > 240 && d[i + 1] < 20 && d[i + 2] > 240) magenta++;
      }
      // the photo is the 3D view at the quality setting's full resolution, even if Auto has lowered the live picture,
      // and the live picture is back at its own resolution
      const src = __T.renderer.domElement, at = (pr) => [Math.floor(__T.W * pr), Math.floor(__T.H * pr)];
      return { type: blob.type, w: bmp.width, h: bmp.height, cw: at(__T.PR_MAX)[0], ch: at(__T.PR_MAX)[1], live: [src.width, src.height], liveWant: at(__T.prNow), mean: sum / n, sd: Math.sqrt(sum2 / n - (sum / n) ** 2), magenta, bytes: blob.size };
    });
    await game.eval(() => document.getElementById("__overlay").remove());
    expect(stats.type).toBe("image/png");
    expect([stats.w, stats.h]).toEqual([stats.cw, stats.ch]);
    expect(stats.live, "the live picture is back at its own resolution").toEqual(stats.liveWant);
    expect(stats.sd, "brightness variation (a blank frame has none)").toBeGreaterThan(8);
    expect(stats.mean).toBeGreaterThan(10);
    expect(stats.magenta).toBe(0);
    await expect(page.locator("#phShot")).toBeVisible();
    test.info().annotations.push({ type: "capture", description: `${stats.w}x${stats.h}, ${Math.round(stats.bytes / 1024)} KB` });
  });

  test("rule-of-thirds grid overlay never appears in the captured PNG @webgl", async ({ game, page }) => {
    await driving(game, { render: true });
    await game.key("v");
    await game.waitState("PHOTO");
    await page.locator("#phGrid").click();
    await expect(page.locator("#phThirds")).toBeVisible();
    // Tint #phThirds's rule-of-thirds lines bright magenta so any leak of the grid element into the PNG is unmistakable
    const gridRect = await page.evaluate(() => {
      const g = document.getElementById("phThirds");
      g.style.background =
        "linear-gradient(to right,transparent calc(33.333% - 3px),#ff00ff 33.333%,transparent calc(33.333% + 3px),transparent calc(66.667% - 3px),#ff00ff 66.667%,transparent calc(66.667% + 3px))," +
        "linear-gradient(to bottom,transparent calc(33.333% - 3px),#ff00ff 33.333%,transparent calc(33.333% + 3px),transparent calc(66.667% - 3px),#ff00ff 66.667%,transparent calc(66.667% + 3px))";
      const r = g.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), vis: getComputedStyle(g).visibility };
    });
    expect(gridRect.vis).toBe("visible");
    expect(gridRect.w).toBeGreaterThan(200);
    expect(gridRect.h).toBeGreaterThan(200);
    const ok = await game.eval(() => __T.photoCapture());
    expect(ok).toBe(true);
    const res = await game.eval(async () => {
      const bmp = await createImageBitmap(__T.PH.shot.blob);
      const c = document.createElement("canvas");
      c.width = bmp.width;
      c.height = bmp.height;
      const x = c.getContext("2d");
      x.drawImage(bmp, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let magenta = 0, n = 0, sum = 0, sum2 = 0;
      for (const frac of [1 / 3, 2 / 3]) {
        const rx = Math.round(c.width * frac), ry = Math.round(c.height * frac);
        for (let px = 0; px < c.width; px += 2) {
          const i = (ry * c.width + px) * 4;
          const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
          sum += l; sum2 += l * l; n++;
          if (d[i] > 240 && d[i + 1] < 20 && d[i + 2] > 240) magenta++;
        }
        for (let py = 0; py < c.height; py += 2) {
          const i = (py * c.width + rx) * 4;
          const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
          sum += l; sum2 += l * l; n++;
          if (d[i] > 240 && d[i + 1] < 20 && d[i + 2] > 240) magenta++;
        }
      }
      return {
        type: __T.PH.shot.blob.type,
        magenta,
        sd: Math.sqrt(sum2 / n - (sum / n) ** 2),
        shotGridVis: getComputedStyle(document.getElementById("phThirds")).visibility,
      };
    });
    expect(res.type).toBe("image/png");
    expect(res.sd, "captured PNG is non-blank along thirds lines").toBeGreaterThan(5);
    expect(res.magenta, "magenta rule-of-thirds grid pixels in captured PNG").toBe(0);
    expect(res.shotGridVis, "grid hidden while previewing captured photo").toBe("hidden");
  });
});

test.describe("enhanced photo mode (Milestone B)", () => {
  async function attachFakePad(page) {
    await page.addInitScript(() => {
      const pad = { id: "Test pad", index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], buttons: [] };
      for (let i = 0; i < 17; i++) pad.buttons.push({ pressed: false, touched: false, value: 0 });
      window.__pad = pad;
      Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad, null, null, null] });
    });
  }

  async function tapPadButton(game, idx) {
    await game.eval((i) => { __pad.buttons[i].pressed = true; __pad.buttons[i].value = 1; }, idx);
    await game.frames(3);
    await game.eval((i) => { __pad.buttons[i].pressed = false; __pad.buttons[i].value = 0; }, idx);
    await game.frames(3);
  }

  test("steering angle control poses front wheels Straight, Left and Right via click, keyboard and controller without mutating P", async ({ game, page }) => {
    await attachFakePad(page);
    await driving(game);
    await game.key("v");
    await game.waitState("PHOTO");
    const steerBefore = await game.eval(() => ({ pSteer: __T.P.steer, pSteerS: __T.P.steerS }));
    const wheelY = () => game.eval(() => __T.pc.front.map((f) => +f.rotation.y.toFixed(4)));
    await expect(page.locator("#phSteer")).toHaveText("WHEELS: STRAIGHT");
    // Mouse click -> LEFT
    await page.locator("#phSteer").click();
    await expect(page.locator("#phSteer")).toHaveText("WHEELS: LEFT");
    const leftY = await wheelY();
    for (const y of leftY) expect(y).toBeGreaterThan(0.4);
    // Mouse click -> RIGHT
    await page.locator("#phSteer").click();
    await expect(page.locator("#phSteer")).toHaveText("WHEELS: RIGHT");
    const rightY = await wheelY();
    for (const y of rightY) expect(y).toBeLessThan(-0.4);
    // Keyboard F -> STRAIGHT
    await game.key("f");
    await expect(page.locator("#phSteer")).toHaveText("WHEELS: STRAIGHT");
    expect(await wheelY()).toEqual([0, 0]);
    // Controller D-pad Right (15) -> LEFT, D-pad Left (14) -> STRAIGHT
    await tapPadButton(game, 15);
    await expect(page.locator("#phSteer")).toHaveText("WHEELS: LEFT");
    for (const y of await wheelY()) expect(y).toBeGreaterThan(0.4);
    await tapPadButton(game, 14);
    await expect(page.locator("#phSteer")).toHaveText("WHEELS: STRAIGHT");
    expect(await wheelY()).toEqual([0, 0]);
    expect(await game.eval(() => ({ pSteer: __T.P.steer, pSteerS: __T.P.steerS }))).toEqual(steerBefore);
  });

  test("camera roll spans -25 to +25 degrees via slider, Q/E keys and controller right stick, and resets on R", async ({ game, page }) => {
    await attachFakePad(page);
    await driving(game);
    await game.key("v");
    await game.waitState("PHOTO");
    await expect(page.locator("#phRoll")).toHaveAttribute("min", "-25");
    await expect(page.locator("#phRoll")).toHaveAttribute("max", "25");
    await expect(page.locator("#phRollVal")).toHaveText("0°");
    const camRollState = () =>
      game.eval(() => {
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(__T.camera.quaternion);
        return { roll: __T.PH.roll, upY: +up.y.toFixed(4), q: __T.camera.quaternion.toArray().map((v) => +v.toFixed(4)) };
      });
    const level = await camRollState();
    // Slider to +25
    await page.locator("#phRoll").fill("25");
    await page.locator("#phRoll").dispatchEvent("input");
    await expect(page.locator("#phRollVal")).toHaveText("+25°");
    const plus25 = await camRollState();
    expect(plus25.roll).toBe(25);
    expect(plus25.q).not.toEqual(level.q);
    expect(plus25.upY).toBeLessThan(level.upY);
    // Slider to -25
    await page.locator("#phRoll").fill("-25");
    await page.locator("#phRoll").dispatchEvent("input");
    await expect(page.locator("#phRollVal")).toHaveText("-25°");
    const minus25 = await camRollState();
    expect(minus25.roll).toBe(-25);
    expect(minus25.q).not.toEqual(plus25.q);
    // Clamping out-of-range values
    await game.eval(() => __T.photoRollSet(90));
    expect(await game.eval(() => __T.PH.roll)).toBe(25);
    // R resets roll back to 0
    await game.key("r");
    await game.frames(2);
    expect(await game.eval(() => __T.PH.roll)).toBe(0);
    await expect(page.locator("#phRollVal")).toHaveText("0°");
    // Keyboard E tilts positive, Q tilts back
    await page.keyboard.down("e");
    await game.frames(10);
    await page.keyboard.up("e");
    const afterE = await game.eval(() => __T.PH.roll);
    expect(afterE).toBeGreaterThan(0);
    await page.keyboard.down("q");
    await game.frames(20);
    await page.keyboard.up("q");
    expect(await game.eval(() => __T.PH.roll)).toBeLessThan(afterE);
    // Controller right stick X tilts roll
    await game.key("r");
    await game.frames(2);
    await game.eval(() => { __pad.axes[2] = 0.9; });
    await game.frames(10);
    await game.eval(() => { __pad.axes[2] = 0; });
    expect(await game.eval(() => __T.PH.roll)).toBeGreaterThan(0);
  });

  test("focal length maps the single #phZoom control across 16-85 mm onto PH.fov via slider, [ ] keys and controller", async ({ game, page }) => {
    await attachFakePad(page);
    await driving(game);
    await game.key("v");
    await game.waitState("PHOTO");
    // Single zoom control: #phZoom has range 16..85 mm (no second zoom slider)
    expect(await page.locator("#phCtl input[type='range']").count()).toBe(3);
    await expect(page.locator("#phZoom")).toHaveAttribute("min", "16");
    await expect(page.locator("#phZoom")).toHaveAttribute("max", "85");
    // Long-side FOV against 36 mm full-frame sensor on 16:9 (1280x720): 16mm ~96.7°, 24mm ~73.7°, 50mm ~39.6°, 85mm ~23.9°
    const longFovDeg = () =>
      game.eval(() => {
        const c = __T.camera;
        const longTan = (Math.max(c.aspect, 1) / c.zoom) * Math.tan((c.fov * Math.PI) / 360);
        return { ph: __T.PH.fov, cam: c.fov, longDeg: (2 * Math.atan(longTan) * 180) / Math.PI };
      });
    await page.locator("#phZoom").fill("16");
    await page.locator("#phZoom").dispatchEvent("input");
    await expect(page.locator("#phLensVal")).toHaveText("16mm");
    const ultraWideFov = await longFovDeg();
    await page.locator("#phZoom").fill("24");
    await page.locator("#phZoom").dispatchEvent("input");
    await expect(page.locator("#phLensVal")).toHaveText("24mm");
    const wideFov = await longFovDeg();
    await page.locator("#phZoom").fill("50");
    await page.locator("#phZoom").dispatchEvent("input");
    await expect(page.locator("#phLensVal")).toHaveText("50mm");
    const stdFov = await longFovDeg();
    await page.locator("#phZoom").fill("85");
    await page.locator("#phZoom").dispatchEvent("input");
    await expect(page.locator("#phLensVal")).toHaveText("85mm");
    const teleFov = await longFovDeg();
    expect(ultraWideFov.ph).toBeCloseTo(ultraWideFov.cam, 4);
    expect(wideFov.ph).toBeCloseTo(wideFov.cam, 4);
    expect(stdFov.ph).toBeCloseTo(stdFov.cam, 4);
    expect(teleFov.ph).toBeCloseTo(teleFov.cam, 4);
    expect(ultraWideFov.longDeg).toBeCloseTo(96.73, 1);
    expect(wideFov.longDeg).toBeCloseTo(73.74, 1);
    expect(stdFov.longDeg).toBeCloseTo(39.6, 1);
    expect(teleFov.longDeg).toBeCloseTo(23.91, 1);
    // Exact round-trip across every integer focal length 16..85 mm on 16:9 landscape
    const rt = await game.eval(() => {
      const bad = [];
      for (let mm = 16; mm <= 85; mm++) {
        const got = __T.phFovToMm(__T.phMmToFov(mm));
        if (got !== mm) bad.push([mm, got]);
      }
      return bad;
    });
    expect(rt).toEqual([]);
    // Portrait phone (390x844): long side is vertical (widened by fitZoom); 50mm still spans ~39.6° along the long side
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => game.eval(() => +__T.camera.aspect.toFixed(4))).toBe(+(390 / 844).toFixed(4));
    await page.locator("#phZoom").fill("50");
    await page.locator("#phZoom").dispatchEvent("input");
    const portStd = await longFovDeg();
    expect(portStd.longDeg).toBeCloseTo(39.6, 1);
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect.poll(() => game.eval(() => +__T.camera.aspect.toFixed(4))).toBe(+(1280 / 720).toFixed(4));
    await page.locator("#phZoom").fill("85");
    await page.locator("#phZoom").dispatchEvent("input");
    // Keyboard [ widens (increases FOV), ] zooms in (decreases FOV)
    await page.keyboard.down("[");
    await game.frames(12);
    await page.keyboard.up("[");
    const afterWideKey = await game.eval(() => __T.PH.fov);
    expect(afterWideKey).toBeGreaterThan(teleFov.ph);
    await page.keyboard.down("]");
    await game.frames(12);
    await page.keyboard.up("]");
    expect(await game.eval(() => __T.PH.fov)).toBeLessThan(afterWideKey);
    // Controller right stick Y adjusts focal length
    const beforeStick = await game.eval(() => __T.PH.fov);
    await game.eval(() => { __pad.axes[3] = 0.9; });
    await game.frames(10);
    await game.eval(() => { __pad.axes[3] = 0; });
    expect(await game.eval(() => __T.PH.fov)).toBeGreaterThan(beforeStick);
  });

  test("opening focal length matches true FOV across desktop and phone viewports, and [ / ] never move FOV the wrong way", async ({ game, page }) => {
    await driving(game);
    const viewports = [
      { name: "desktop 1280x720", width: 1280, height: 720, resetMm: 22 },
      { name: "landscape phone 844x390", width: 844, height: 390, resetMm: 18 },
      { name: "portrait phone 390x844", width: 390, height: 844, resetMm: 26 },
    ];
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expect.poll(() => game.eval(() => +__T.camera.aspect.toFixed(4))).toBe(+(vp.width / vp.height).toFixed(4));
      await game.key("v");
      await game.waitState("PHOTO");
      // Opening view displays the true rounded 36 mm long-side focal length (not clamped upward to 24mm)
      const openInfo = await game.eval(() => {
        const c = __T.camera;
        const longFactor = Math.max(c.aspect || 1, 1) / (c.zoom || 1);
        const trueMm = Math.round(36 / (2 * longFactor * Math.tan((__T.PH.fov * Math.PI) / 360)));
        return { fov: __T.PH.fov, trueMm };
      });
      await expect(page.locator("#phLensVal"), `${vp.name} opening lens label`).toHaveText(`${openInfo.trueMm}mm`);
      // Holding [ from the opening view (even if wider than 16mm, e.g. 58° on 844x390) never decreases PH.fov
      await page.keyboard.down("[");
      await game.frames(8);
      await page.keyboard.up("[");
      const afterOpenWide = await game.eval(() => __T.PH.fov);
      expect(afterOpenWide, `${vp.name} holding [ from opening view never narrows FOV`).toBeGreaterThanOrEqual(openInfo.fov);
      // Reset camera (50° vertical) shows its exact true focal length and widens cleanly with [ / narrows with ]
      await game.key("r");
      await game.frames(2);
      const resetFov = await game.eval(() => __T.PH.fov);
      expect(resetFov).toBe(50);
      await expect(page.locator("#phLensVal"), `${vp.name} reset lens label`).toHaveText(`${vp.resetMm}mm`);
      await page.keyboard.down("[");
      await game.frames(8);
      await page.keyboard.up("[");
      const afterResetWide = await game.eval(() => __T.PH.fov);
      expect(afterResetWide, `${vp.name} holding [ widens from 50°`).toBeGreaterThan(resetFov);
      await page.keyboard.down("]");
      await game.frames(8);
      await page.keyboard.up("]");
      const afterResetTele = await game.eval(() => __T.PH.fov);
      expect(afterResetTele, `${vp.name} holding ] narrows FOV`).toBeLessThan(afterResetWide);
      // Holding ] at the 85mm stop never increases PH.fov
      await page.locator("#phZoom").fill("85");
      await page.locator("#phZoom").dispatchEvent("input");
      const at85 = await game.eval(() => __T.PH.fov);
      await page.keyboard.down("]");
      await game.frames(8);
      await page.keyboard.up("]");
      expect(await game.eval(() => __T.PH.fov), `${vp.name} holding ] at 85mm never widens FOV`).toBeLessThanOrEqual(at85);
      await game.key("v");
      await game.waitState("DRIVE");
    }
  });

  test("rule-of-thirds grid toggles a DOM overlay via click, G key and controller Y without adding render passes", async ({ game, page }) => {
    await attachFakePad(page);
    await driving(game);
    await game.key("v");
    await game.waitState("PHOTO");
    await expect(page.locator("#phThirds")).toBeHidden();
    await expect(page.locator("#phGrid")).toHaveText("GRID: OFF");
    await expect(page.locator("#phGrid")).toHaveAttribute("aria-pressed", "false");
    const callsBefore = await game.eval(() => __T.renderer.info.render.calls);
    await page.locator("#phGrid").click();
    await expect(page.locator("#phThirds")).toBeVisible();
    await expect(page.locator("#phGrid")).toHaveText("GRID: ON");
    await expect(page.locator("#phGrid")).toHaveAttribute("aria-pressed", "true");
    await game.frames(2);
    expect(await game.eval(() => __T.renderer.info.render.calls)).toBe(callsBefore);
    // Keyboard G toggles off
    await game.key("g");
    await expect(page.locator("#phThirds")).toBeHidden();
    await expect(page.locator("#phGrid")).toHaveAttribute("aria-pressed", "false");
    // Controller Y (button 3) toggles on
    await tapPadButton(game, 3);
    await expect(page.locator("#phThirds")).toBeVisible();
    await expect(page.locator("#phGrid")).toHaveAttribute("aria-pressed", "true");
  });

  test("traffic toggle hides and restores traffic cleanly via click, T key and controller without GPU or scene leaks", async ({ game, page }) => {
    await attachFakePad(page);
    await driving(game);
    // Set mixed traffic visibility and enter Photo Mode atomically so updateTraffic doesn't spawn between them
    await game.eval(() => {
      __T.TRAFFIC.forEach((t, i) => { t.c.G.visible = i < 3; });
      __T.photoEnter();
    });
    await game.waitState("PHOTO");
    const snap = () =>
      game.eval(() => ({
        vis: __T.TRAFFIC.map((t) => t.c.G.visible),
        children: __T.scene.children.length,
        mem: { ...__T.renderer.info.memory },
      }));
    const s0 = await snap();
    expect(s0.vis.filter(Boolean).length).toBe(3);
    await expect(page.locator("#phTraffic")).toHaveText("TRAFFIC: ON");
    // Click -> OFF
    await page.locator("#phTraffic").click();
    await expect(page.locator("#phTraffic")).toHaveText("TRAFFIC: OFF");
    await expect(page.locator("#phTraffic")).toHaveAttribute("aria-pressed", "false");
    const sOff = await snap();
    expect(sOff.vis.every((v) => v === false)).toBe(true);
    expect(sOff.children).toBe(s0.children);
    expect(sOff.mem).toEqual(s0.mem);
    // Keyboard T -> ON (restores exact 3 visible cars, keeps others hidden)
    await game.key("t");
    await expect(page.locator("#phTraffic")).toHaveText("TRAFFIC: ON");
    const sOn = await snap();
    expect(sOn.vis).toEqual(s0.vis);
    // Controller D-pad Up (12) toggles OFF then ON; D-pad Down (13) leaves traffic unchanged
    await tapPadButton(game, 12);
    expect(await game.eval(() => __T.TRAFFIC.every((t) => !t.c.G.visible))).toBe(true);
    await tapPadButton(game, 13);
    expect(await game.eval(() => __T.TRAFFIC.every((t) => !t.c.G.visible))).toBe(true);
    await tapPadButton(game, 12);
    expect(await game.eval(() => __T.TRAFFIC.map((t) => t.c.G.visible))).toEqual(s0.vis);
  });

  test("exiting photo mode restores wheels, traffic, camera roll/FOV/up and P physics without changing saved data", async ({ game, page }) => {
    await driving(game);
    // Steer left briefly so front wheels and steering wheel have non-zero live angles, and set mixed traffic visibility.
    // All in one go: between two calls the game's own frames run and straighten the wheels
    const before = await game.eval(() => {
      __T.keys.w = __T.keys.a = true;
      for (let i = 0; i < 25; i++) __T.driveUpdate(1 / 60);
      __T.keys.w = __T.keys.a = false;
      __T.TRAFFIC.forEach((t, i) => { t.c.G.visible = i % 2 === 0; });
      const snap = {
        saveRaw: localStorage.getItem(__T.SAVE_KEY),
        frontY: __T.pc.front.map((f) => f.rotation.y),
        steerZ: __T.pc.steerWheel.rotation.z,
        traffic: __T.TRAFFIC.map((t) => t.c.G.visible),
        camPos: __T.camera.position.toArray(),
        camQ: __T.camera.quaternion.toArray(),
        camUp: __T.camera.up.toArray(),
        camFov: __T.camera.fov,
        p: { x: __T.P.x, z: __T.P.z, h: __T.P.h, vx: __T.P.vx, vz: __T.P.vz, steer: __T.P.steer, steerS: __T.P.steerS },
      };
      __T.photoEnter();
      return snap;
    });
    expect(Math.abs(before.frontY[0])).toBeGreaterThan(0.05);
    await game.waitState("PHOTO");
    // Exercise every new control via real UI interactions
    await page.locator("#phSteer").click();
    await page.locator("#phSteer").click(); // RIGHT (opposite of left turn)
    await page.locator("#phRoll").fill("20");
    await page.locator("#phRoll").dispatchEvent("input");
    await page.locator("#phZoom").fill("85");
    await page.locator("#phZoom").dispatchEvent("input");
    await page.locator("#phGrid").click();
    await page.locator("#phTraffic").click();
    await game.key("2"); // GOLDEN HOUR
    await game.frames(2);
    // Exit and capture state immediately (before the next driving animation frame advances steering return)
    const after = await game.eval(() => {
      __T.photoExit();
      return {
        state: __T.state,
        hudVisible: !document.getElementById("hud").classList.contains("hide"),
        saveRaw: localStorage.getItem(__T.SAVE_KEY),
        frontY: __T.pc.front.map((f) => f.rotation.y),
        steerZ: __T.pc.steerWheel.rotation.z,
        traffic: __T.TRAFFIC.map((t) => t.c.G.visible),
        camPos: __T.camera.position.toArray(),
        camQ: __T.camera.quaternion.toArray(),
        camUp: __T.camera.up.toArray(),
        camFov: __T.camera.fov,
        p: { x: __T.P.x, z: __T.P.z, h: __T.P.h, vx: __T.P.vx, vz: __T.P.vz, steer: __T.P.steer, steerS: __T.P.steerS },
        roll: __T.PH.roll,
        gridHidden: document.getElementById("phThirds").classList.contains("hide"),
      };
    });
    expect(after.state).toBe("DRIVE");
    expect(after.hudVisible).toBe(true);
    expect(after.frontY).toEqual(before.frontY);
    expect(after.steerZ).toBe(before.steerZ);
    expect(after.traffic).toEqual(before.traffic);
    expect(after.camPos).toEqual(before.camPos);
    expect(after.camQ).toEqual(before.camQ);
    expect(after.camUp).toEqual(before.camUp);
    expect(after.camFov).toBe(before.camFov);
    expect(after.p).toEqual(before.p);
    expect(after.roll).toBe(0);
    expect(after.gridHidden).toBe(true);
    expect(after.saveRaw).toBe(before.saveRaw);
  });

  for (const [label, vw, vh] of [
    ["small portrait phone 320x568", 320, 568],
    ["portrait phone 390x844", 390, 844],
    ["small landscape phone 800x360", 800, 360],
    ["landscape phone 844x390", 844, 390],
    ["desktop 1280x720", 1280, 720],
  ]) {
    test(`layout (${label}): fits viewport with zero overlap and >= 44px touch targets`, async ({ game, page }) => {
      await page.setViewportSize({ width: vw, height: vh });
      await driving(game);
      await game.key("v");
      await game.waitState("PHOTO");
      await game.frames(2);
      const report = await page.evaluate(() => {
        const W = window.innerWidth, H = window.innerHeight;
        const rectOf = (el) => {
          const r = el.getBoundingClientRect();
          return { id: el.id || el.textContent.trim(), l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
        };
        const top = rectOf(document.getElementById("phTop"));
        const low = rectOf(document.getElementById("phLow"));
        const controls = [
          document.getElementById("phExit"),
          ...document.querySelectorAll("#phLooks .chip"),
          ...document.querySelectorAll("#phOpts .chip"),
          ...document.querySelectorAll("#phCtl .phs"),
          document.getElementById("phReset"),
          document.getElementById("phSnap"),
        ].map(rectOf);
        const outOfBounds = controls.filter((c) => c.l < -1 || c.t < -1 || c.r > W + 1 || c.b > H + 1);
        const tooSmall = controls.filter((c) => c.w < 43.5 || c.h < 43.5);
        const overlaps = [];
        for (let i = 0; i < controls.length; i++) {
          for (let j = i + 1; j < controls.length; j++) {
            const a = controls[i], b = controls[j];
            const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
            const oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
            if (ox > 1 && oy > 1) overlaps.push([a.id, b.id, +ox.toFixed(1), +oy.toFixed(1)]);
          }
        }
        return {
          vw: W,
          vh: H,
          topBottomGap: +(low.t - top.b).toFixed(1),
          outOfBounds,
          tooSmall,
          overlaps,
          scrollOverflowX: document.documentElement.scrollWidth - W,
        };
      });
      expect(report.scrollOverflowX, "horizontal page overflow").toBeLessThanOrEqual(0);
      expect(report.outOfBounds, "controls outside viewport").toEqual([]);
      expect(report.tooSmall, "touch targets under 44px").toEqual([]);
      expect(report.overlaps, "overlapping controls").toEqual([]);
      expect(report.topBottomGap, "clear viewport between #phTop and #phLow").toBeGreaterThan(80);
    });
  }
});
