// Runtime verification for the opt-in ?models=glb experimental GT coupé prototype:
// 1. Default mode (no ?models=glb) makes zero requests for GLTFLoader.js or .glb
// 2. ?models=glb loads hero-coupe-1.glb, skins GT cars with dynamic repainting, and preserves wheels/physics
// 3. Network failure on .glb falls back cleanly to the procedural GT body without crashing
const { test, expect } = require("./support/game");

test.describe("experimental GLB vehicle prototype", () => {
  test("default mode never fetches GLTFLoader.js or any .glb file", async ({ game, page }) => {
    const fetched = [];
    page.on("request", (req) => {
      if (/GLTFLoader|\.glb/i.test(req.url())) fetched.push(req.url());
    });
    await game.open();
    await game.waitState("GARAGE");
    expect(fetched).toEqual([]);
    const flag = await page.evaluate(() => window.__MODELS && window.__MODELS.on);
    expect(flag).toBe(false);
  });

  test("?models=glb loads hero-coupe-1.glb, applies to GT cars, supports repainting, and disposes cleanly", async ({ game, page }) => {
    await game.open({ path: "/index.html?models=glb" });
    await game.waitState("GARAGE");
    await page.waitForFunction(() => {
      const m = window.__MODELS && window.__MODELS.files.get("assets/models/hero-coupe-1.glb");
      return m && m.state === "ready";
    }, { timeout: 15000 });

    const info = await game.eval(() => {
      const T = __T;
      const gtDef = T.CARS.find((c) => c.shape === "gt");
      const progsBefore = T.renderer.info.programs ? T.renderer.info.programs.length : 0;
      const car = T.buildHeroCar(gtDef, 0x2266aa);
      car.paint(0xcc3322);
      const paintedHex = car.bodyM.color.getHex();
      const shellChildren = car.shell.children.length;
      const wheelCount = car.wheels.length;
      const glbActive = car.glbActive;
      T.disposeHeroCar(car);
      // Rebuild once more to verify shared GLB buffers survived disposal
      const car2 = T.buildHeroCar(gtDef, 0x33aa55);
      const survived = car2.glbActive && car2.shell.children[0].geometry.attributes.position.count > 100;
      T.disposeHeroCar(car2);
      const progsAfter = T.renderer.info.programs ? T.renderer.info.programs.length : 0;
      return { glbActive, shellChildren, wheelCount, paintedHex, wantHex: new THREE.Color(0xcc3322).getHex(), survived, progsBefore, progsAfter };
    });

    expect(info.glbActive).toBe(true);
    expect(info.shellChildren).toBe(2);
    expect(info.wheelCount).toBe(4);
    expect(info.paintedHex).toBe(info.wantHex);
    expect(info.survived).toBe(true);
    expect(info.progsAfter).toBe(info.progsBefore);
  });

  test("missing GLB falls back cleanly to the procedural GT car", async ({ game, page }) => {
    game.allowErrors.push(/404|Not Found|hero-coupe-1\.glb/i);
    await page.route("**/assets/models/hero-coupe-1.glb", (route) => route.fulfill({ status: 404, body: "missing" }));
    await game.open({ path: "/index.html?models=glb" });
    await game.waitState("GARAGE");
    await page.waitForFunction(() => {
      const m = window.__MODELS && window.__MODELS.files.get("assets/models/hero-coupe-1.glb");
      return m && m.state === "failed";
    }, { timeout: 15000 });
    const fallback = await game.eval(() => {
      const T = __T;
      const gtDef = T.CARS.find((c) => c.shape === "gt");
      const car = T.buildHeroCar(gtDef, 0x2266aa);
      const ok = !car.glbActive && car.shell.children[0].geometry.attributes.position.count > 1000;
      T.disposeHeroCar(car);
      return ok;
    });
    expect(fallback).toBe(true);
  });
});
