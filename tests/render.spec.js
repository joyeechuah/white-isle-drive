// Rendering smoke tests with real WebGL. On machines without a GPU (like CI runners) Chrome draws with its
// software renderer, SwiftShader: this proves the scene builds and draws, not how fast a real GPU runs it.
const { test, expect } = require("./support/game");

// brightness statistics of what is on screen, read back from a real screenshot. Drawing pauses while the picture is
// decoded in the page, so a slow software GPU doesn't hold the decoding up
async function picture(page) {
  const png = await page.screenshot();
  await page.evaluate(() => {
    const R = __T.renderer;
    R.__resume = R.render;
    R.render = function () {};
  });
  try {
    return await decode(page, png);
  } finally {
    await page.evaluate(() => {
      const R = __T.renderer;
      R.render = R.__resume;
    });
  }
}

function decode(page, png) {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const x = c.getContext("2d");
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let n = 0,
      s = 0,
      s2 = 0,
      sky = 0,
      green = 0;
    for (let i = 0; i < d.length; i += 4 * 53) {
      const r = d[i],
        g = d[i + 1],
        b = d[i + 2],
        l = 0.3 * r + 0.59 * g + 0.11 * b;
      s += l;
      s2 += l * l;
      n++;
      if (b > r + 15 && b > 90) sky++;
      if (g > r + 8 && g > b) green++;
    }
    return { mean: s / n, sd: Math.sqrt(s2 / n - (s / n) ** 2), skyShare: sky / n, greenShare: green / n };
  }, png.toString("base64"));
}

test.describe("rendering (real WebGL, software GPU) @webgl", () => {
  test("WebGL starts without errors and the garage is drawn", async ({ game, page }) => {
    await game.open({ render: true });
    const gl = await game.eval(() => {
      const R = __T.renderer,
        g = R.getContext();
      return { webgl2: R.capabilities.isWebGL2, err: g.getError(), lost: g.isContextLost(), maxTex: R.capabilities.maxTextureSize };
    });
    expect(gl).toMatchObject({ err: 0, lost: false });
    await game.frames(3);
    const p = await picture(page);
    expect(p.sd, "brightness variation (a blank frame has none)").toBeGreaterThan(10);
    test.info().annotations.push({ type: "webgl", description: `WebGL${gl.webgl2 ? "2" : "1"}, max texture ${gl.maxTex}` });
  });

  test("the island is drawn by day and by night, and night is darker", async ({ game, page }) => {
    await game.open({ render: true });
    await game.driveOut();
    await game.park();
    const shot = async (tod) => {
      // the pause menu's fixed hours: NOON (13:00) and NIGHT (22:30)
      await game.eval((tod) => {
        __T.save.todMode = tod > 20 ? 4 : 2;
        __T.save.tod = tod;
      }, tod);
      await game.frames(4);
      return picture(page);
    };
    const day = await shot(13);
    const night = await shot(22.5);
    expect(day.sd).toBeGreaterThan(10);
    expect(day.skyShare + day.greenShare, "share of the picture that is sky or vegetation").toBeGreaterThan(0.05);
    expect(night.mean).toBeLessThan(day.mean - 20);
    expect(await game.eval(() => __T.renderer.getContext().getError())).toBe(0);
    const info = await game.eval(() => {
      const i = __T.renderer.info;
      return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures };
    });
    test.info().annotations.push({ type: "renderer.info at night", description: JSON.stringify(info) });
    expect(info.calls).toBeGreaterThan(10);
  });

  test("after the graphics are lost and come back, the car and the road look as they did", async ({ game, page }) => {
    await page.setViewportSize({ width: 480, height: 270 });
    await game.open({ render: true });
    await game.driveOut();
    await game.park();
    await game.frames(3);
    await game.key("Escape");
    await game.waitState("PAUSE");
    // the reflections are drawn on the graphics card and so are lost with it: the car's windows stayed black
    const look = () => game.eval(() => {
      const T = __T, cam = T.camera, at = (window.__at ||= [cam.position.clone(), cam.quaternion.clone(), cam.fov]), gl = T.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
      cam.position.copy(at[0]);
      cam.quaternion.copy(at[1]);
      cam.fov = at[2];
      cam.updateProjectionMatrix();
      T.renderer.render(T.scene, cam);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const out = [];
      // the lower half only: clouds drift while the game is paused
      for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) {
        let s = 0, n = 0;
        for (let y = Math.floor((r * h) / 6); y < Math.floor(((r + 1) * h) / 6); y += 2) for (let x = Math.floor((c * w) / 8); x < Math.floor(((c + 1) * w) / 8); x += 2) { const i = (y * w + x) * 4; s += px[i] + px[i + 1] + px[i + 2]; n += 3; }
        out.push(s / n);
      }
      return out;
    });
    // three.js leaves a "clean up" listener on every shape and picture it sends to the graphics card. It starts afresh
    // when the graphics come back, and used to add a second one, which kept its old records in memory
    const cleanUps = () => game.eval(() => {
      const seen = new Set();
      __T.scene.traverse((o) => {
        if (o.isInstancedMesh) seen.add(o);
        if (o.geometry) seen.add(o.geometry);
        for (const m of [].concat(o.material || [])) for (const t of Object.values(m)) if (t && t.isTexture) seen.add(t);
      });
      const n = [...seen].map((x) => (x._listeners && x._listeners.dispose ? x._listeners.dispose.length : 0));
      return { once: n.filter((k) => k === 1).length, more: n.filter((k) => k > 1).length };
    });
    const before = await look(), kept = await cleanUps();
    await game.eval(async () => {
      const cv = __T.renderer.domElement, ext = __T.renderer.getContext().getExtension("WEBGL_lose_context");
      const on = (t) => new Promise((r) => cv.addEventListener(t, r, { once: true }));
      const lost = on("webglcontextlost"); ext.loseContext(); await lost;
      await new Promise((r) => setTimeout(r, 100));
      const back = on("webglcontextrestored"); ext.restoreContext(); await back;
    });
    await expect(page.locator("#glGone")).toBeHidden({ timeout: 120_000 });
    await game.frames(3);
    const after = await look(), keptAfter = await cleanUps();
    test.info().annotations.push({ type: "clean-up listeners", description: JSON.stringify({ kept, keptAfter }) });
    expect(kept.once, "shapes and pictures on the graphics card").toBeGreaterThan(100);
    expect(keptAfter.more, "shapes and pictures with a left-over listener").toBe(0);
    expect(Math.max(...before), "the scene was drawn at all").toBeGreaterThan(30);
    expect(Math.max(...after.map((v, i) => Math.abs(v - before[i]))), "largest change in any of 24 parts of the picture, of 255").toBeLessThan(8);
    expect(await game.eval(() => __T.renderer.getContext().getError())).toBe(0);
  });

  test("every graphics quality setting draws without WebGL errors", async ({ game, page }) => {
    await game.open({ render: true });
    await game.driveOut();
    await game.park();
    const res = [];
    for (let q = 0; q < 3; q++) {
      await game.key("Escape");
      await game.waitState("PAUSE");
      // press GRAPHICS until it shows the setting we want
      for (let k = 0; k < 3; k++) {
        const t = await page.locator("#pGfx").textContent();
        if (t.endsWith(["AUTO", "SHARP", "SMOOTH"][q])) break;
        await page.locator("#pGfx").click();
      }
      await expect(page.locator("#pGfx")).toHaveText("GRAPHICS: " + ["AUTO", "SHARP", "SMOOTH"][q]);
      await game.key("Escape");
      await game.waitState("DRIVE");
      await game.frames(4);
      const p = await picture(page);
      const r = await game.eval(() => ({ err: __T.renderer.getContext().getError(), pr: __T.renderer.getPixelRatio(), calls: __T.renderer.info.render.calls }));
      res.push({ q, ...r, sd: Math.round(p.sd) });
      expect(r.err).toBe(0);
      expect(p.sd).toBeGreaterThan(10);
    }
    test.info().annotations.push({ type: "graphics settings", description: JSON.stringify(res) });
  });
});
