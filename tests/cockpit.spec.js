// Cockpit camera (Milestone A): class-tailored dashboards (<= 350 triangles per car, shared via carShared()),
// 512x192 drawGauges() cluster throttled to <= 30 Hz in camMode === 3 only, steering wheel tracking P.steer,
// GPU memory stability across 10 rebuildCar() switches, ?models=glb fallback/compatibility, and mobile HUD safety.
const { test, expect } = require("./support/game");

const CLASS_SAMPLES = [
  { shape: "gt", id: "gtr" },
  { shape: "super", id: "r8" },
  { shape: "roadster", id: "mx5" },
  { shape: "muscle", id: "mustang" },
  { shape: "hatch", id: "golf" },
  { shape: "suv", id: "rrsport" },
];

test.describe("cockpit camera", () => {
  test("every vehicle class has a distinct dashboard with <= 350 interior triangles using shared geometry", async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    const report = await game.eval((samples) => {
      const T = __T;
      const out = {};
      for (const { shape, id } of samples) {
        T.attachCar(id);
        const c = T.pc;
        let tris = 0,
          meshes = 0;
        const geos = [];
        c.inside.traverse((o) => {
          if (!o.isMesh || !o.geometry) return;
          meshes++;
          geos.push(o.geometry);
          const idx = o.geometry.index;
          tris += idx ? idx.count / 3 : o.geometry.attributes.position.count / 3;
        });
        const cached = T.COCKPIT_CACHE[shape];
        const allShared = !!cached && geos.every((g) => g === cached.staticGeo || g === cached.paintGeo || g === cached.wheelGeo || g === cached.gaugeGeo);
        // Hash vertex colors & positions of staticGeo to verify each class has a distinct interior
        const pos = cached.staticGeo.attributes.position.array;
        const col = cached.staticGeo.attributes.color.array;
        let sig = pos.length;
        for (let i = 0; i < pos.length; i += 7) sig = (sig * 31 + Math.round(pos[i] * 1000)) | 0;
        for (let i = 0; i < col.length; i += 5) sig = (sig * 31 + Math.round(col[i] * 255)) | 0;
        cached.staticGeo.computeBoundingBox();
        cached.paintGeo.computeBoundingBox();
        const maxY = Math.max(cached.staticGeo.boundingBox.max.y, cached.paintGeo.boundingBox.max.y);
        out[shape] = { id, meshes, tris: Math.round(tris), allShared, sig, maxY: +maxY.toFixed(4), roof: T.PROF[shape].roof };
      }
      return out;
    }, CLASS_SAMPLES);

    test.info().annotations.push({ type: "interior triangles by class", description: JSON.stringify(report) });
    const sigs = new Set();
    for (const { shape } of CLASS_SAMPLES) {
      const r = report[shape];
      expect(r.allShared, `${shape}: interior geometries cached in COCKPIT_CACHE`).toBe(true);
      expect(r.meshes, `${shape}: interior draw calls`).toBeLessThanOrEqual(4);
      expect(r.tris, `${shape}: interior triangles`).toBeLessThanOrEqual(350);
      expect(r.tris, `${shape}: non-trivial interior geometry`).toBeGreaterThan(100);
      expect(r.maxY, `${shape}: interior stays within car roofline`).toBeLessThanOrEqual(r.roof + 0.005);
      sigs.add(r.sig);
    }
    expect(sigs.size, "all 6 classes have distinct static dashboard geometry/trim").toBe(6);
  });

  test("camera cycling preserves order, #chCam label, toast, and visibility of inside/shell/glass", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    await game.watchToasts();

    const labels = await game.eval(() => __T.CAMS);
    expect(labels).toEqual(["CHASE", "FAR", "BUMPER", "COCKPIT"]);
    const expectedOrder = [1, 2, 3, 0];
    for (const want of expectedOrder) {
      await game.key("c");
      await game.steps(2, {});
      const st = await game.eval(() => ({
        camMode: __T.camMode,
        saveCam: __T.save.cam,
        inside: __T.pc.inside.visible,
        shell: __T.pc.shell.visible,
        glass: __T.pc.glass.visible,
      }));
      expect(st.camMode).toBe(want);
      expect(st.saveCam).toBe(want);
      expect(st.inside).toBe(want === 3);
      expect(st.shell).toBe(want !== 3);
      expect(st.glass).toBe(want !== 3);
      await expect(page.locator("#chCam")).toHaveText("CAM: " + labels[want]);
    }
    const toasts = await game.toastLog();
    expect(toasts.filter((t) => t.startsWith("CAMERA"))).toEqual(
      expectedOrder.map((i) => "CAMERA | " + labels[i].toLowerCase())
    );
  });

  test("512x192 gauge canvas redraws only when camMode === 3 and at most 30 Hz", async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();

    const res = await game.eval(() => {
      const T = __T;
      const out = { width: T.gaugeCv.width, height: T.gaugeCv.height, nonCockpit: {} };
      // Modes 0, 1, 2 must never redraw gauges
      for (const m of [0, 1, 2]) {
        T.camMode = m;
        T.snapCam();
        const before = T.GAUGE.draws;
        for (let i = 0; i < 60; i++) T.driveUpdate(1 / 60);
        out.nonCockpit[m] = T.GAUGE.draws - before;
      }
      // Mode 3 at 60 Hz for 2.0 s -> at most 60 draws (<= 30 Hz)
      T.camMode = 3;
      T.snapCam();
      const b60 = T.GAUGE.draws;
      T.keys.w = true;
      for (let i = 0; i < 120; i++) T.driveUpdate(1 / 60);
      out.draws60hz2s = T.GAUGE.draws - b60;
      // Mode 3 at 120 Hz for 2.0 s -> still at most 61 draws (<= 30 Hz)
      const b120 = T.GAUGE.draws;
      for (let i = 0; i < 240; i++) T.driveUpdate(1 / 120);
      T.keys.w = false;
      out.draws120hz2s = T.GAUGE.draws - b120;
      // Verify the 512x192 canvas actually rendered high-contrast instrument graphics
      const d = T.gaugeCv.getContext("2d").getImageData(0, 0, T.gaugeCv.width, T.gaugeCv.height).data;
      let bright = 0;
      for (let i = 0; i < d.length; i += 16) if (d[i] + d[i + 1] + d[i + 2] > 280) bright++;
      out.brightSamples = bright;
      return out;
    });

    expect(res.width).toBe(512);
    expect(res.height).toBe(192);
    expect(res.nonCockpit).toEqual({ 0: 0, 1: 0, 2: 0 });
    expect(res.draws60hz2s).toBeGreaterThanOrEqual(58);
    expect(res.draws60hz2s).toBeLessThanOrEqual(61);
    expect(res.draws120hz2s).toBeGreaterThanOrEqual(58);
    expect(res.draws120hz2s).toBeLessThanOrEqual(61);
    expect(res.brightSamples, "instrument cluster drew visible bright elements").toBeGreaterThan(200);
  });

  test("steering wheel rotation smoothly follows P.steer left, right, and return to center", async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();

    const r = await game.eval(() => {
      const T = __T;
      T.save.assist = false;
      T.camMode = 3;
      T.snapCam();
      const step = (n, held) => {
        for (const k in held) T.keys[k] = held[k];
        for (let i = 0; i < n; i++) T.driveUpdate(1 / 60);
        for (const k in held) T.keys[k] = false;
        return { steer: T.P.steer, wheelZ: T.pc.steerWheel.rotation.z };
      };
      const right = step(45, { w: true, d: true });
      const left = step(60, { w: true, a: true });
      const center = step(60, { w: true });
      return { right, left, center };
    });

    expect(r.right.steer).toBeGreaterThan(0.5);
    expect(r.right.wheelZ).toBeGreaterThan(0.8);
    expect(r.right.wheelZ).toBeLessThanOrEqual(1.7);
    expect(r.left.steer).toBeLessThan(-0.5);
    expect(r.left.wheelZ).toBeLessThan(-0.8);
    expect(r.left.wheelZ).toBeGreaterThanOrEqual(-1.7);
    expect(Math.abs(r.center.wheelZ)).toBeLessThan(0.15);
  });

  test("?models=glb GT car cockpit stays usable and repaints A-pillars cleanly", async ({ game, page }) => {
    await game.open({ path: "/index.html?models=glb" });
    await page.waitForFunction(() => {
      const m = window.__MODELS && window.__MODELS.files.get("assets/models/hero-coupe-1.glb");
      return m && m.state === "ready";
    }, { timeout: 15000 });
    await game.driveOut();
    await game.park();
    const res = await game.eval(() => {
      const T = __T;
      T.attachCar("gtr");
      T.camMode = 3;
      T.snapCam();
      T.driveUpdate(1 / 60);
      T.pc.paint(0x2288dd);
      return {
        glbActive: T.pc.glbActive,
        inside: T.pc.inside.visible,
        shell: T.pc.shell.visible,
        glass: T.pc.glass.visible,
        sameMat: T.pc.insidePaint.material === T.pc.bodyM,
        colorHex: T.pc.insidePaint.material.color.getHex(),
        wantHex: new THREE.Color(0x2288dd).getHex(),
      };
    });
    expect(res.glbActive).toBe(true);
    expect(res.inside).toBe(true);
    expect(res.shell).toBe(false);
    expect(res.glass).toBe(false);
    expect(res.sameMat).toBe(true);
    expect(res.colorHex).toBe(res.wantHex);
  });

  test("over 10 rebuildCar() car switches, GPU geometries and textures stay level @webgl", async ({ game }) => {
    await game.open({ render: true });
    await game.driveOut();
    await game.park();
    const res = await game.eval(async () => {
      const T = __T;
      T.camMode = 3;
      T.snapCam();
      const frames = (n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
      // Warm up the 6 classes once so COCKPIT_CACHE & SHAPE_CACHE are populated
      const ids = ["gtr", "r8", "mx5", "mustang", "golf", "rrsport"];
      for (const id of ids) { T.attachCar(id); await frames(2); }
      const before = { geometries: T.renderer.info.memory.geometries, textures: T.renderer.info.memory.textures };
      // Perform 10 rebuildCar() switches changing graphics/mods so full rebuild runs each time
      for (let i = 0; i < 10; i++) {
        const id = ids[i % ids.length];
        T.attachCar(id);
        // Flip wing option to force full disposeHeroCar + buildHeroCar inside rebuildCar()
        T.rebuildCar(id, { wing: (i % 4) + 1 });
        await frames(2);
      }
      const after = { geometries: T.renderer.info.memory.geometries, textures: T.renderer.info.memory.textures };
      return { before, after };
    });
    test.info().annotations.push({ type: "GPU memory over 10 rebuildCar() switches", description: JSON.stringify(res) });
    expect(res.after.geometries).toBeLessThanOrEqual(res.before.geometries);
    expect(res.after.textures).toBeLessThanOrEqual(res.before.textures);
  });

  test("draw calls in camera modes 0-3 stay within budget @webgl", async ({ game }) => {
    await game.open({ render: true });
    await game.driveOut();
    await game.park();
    const calls = await game.eval(async () => {
      const T = __T;
      for (const t of T.TRAFFIC) { t.e = null; t.c.G.visible = false; t.wx = 1e6; t.wz = 1e6; }
      T.save.todMode = 2; T.save.tod = 13;
      T.attachCar("gtr");
      const frames = (n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
      const out = {};
      for (const m of [0, 1, 2, 3]) {
        T.camMode = m;
        T.snapCam();
        await frames(3);
        out[m] = { calls: T.renderer.info.render.calls, triangles: T.renderer.info.render.triangles };
      }
      return out;
    });
    test.info().annotations.push({ type: "draw calls by camera mode", description: JSON.stringify(calls) });
    expect(calls[0].calls).toBeLessThan(600);
    expect(calls[3].calls).toBeLessThan(600);
  });
});

for (const [name, w, h] of [["mobile portrait", 390, 844], ["mobile landscape", 844, 390]]) {
  test.describe(`cockpit HUD layout (${name} ${w}x${h})`, () => {
    test.use({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    test("touch pads and HUD remain on screen with zero overlap in cockpit mode", async ({ game }) => {
      await game.open();
      await game.driveOut();
      await game.park();
      const probe = () =>
        game.eval(() => {
          const ids = ["speedo", "mini", "chips", "bL", "bR", "bG", "bB", "bH"], box = {};
          for (const id of ids) {
            const e = document.getElementById(id);
            if (!e || e.classList.contains("hide")) continue;
            const r = e.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            box[id] = { l: r.left, t: r.top, r: r.right, b: r.bottom };
          }
          const off = Object.entries(box).filter(([, b]) => b.l < -1 || b.t < -1 || b.r > innerWidth + 1 || b.b > innerHeight + 1).map(([id]) => id);
          const ov = [], ks = Object.keys(box);
          for (let i = 0; i < ks.length; i++)
            for (let j = i + 1; j < ks.length; j++) {
              const a = box[ks[i]], b = box[ks[j]];
              if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 2 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 2) ov.push(ks[i] + "/" + ks[j]);
            }
          return { shown: ks, off, overlaps: ov };
        });
      // Measure driving HUD in chase mode (0) first, then verify cockpit mode (3) shows the exact same HUD set
      await game.eval(() => { __T.camMode = 0; __T.snapCam(); });
      await game.steps(4, {});
      await game.frames(2);
      const chase = await probe();
      await game.eval(() => { __T.camMode = 3; __T.snapCam(); });
      await game.steps(4, {});
      await game.frames(3);
      const cockpit = await probe();
      expect(cockpit.shown).toEqual(["speedo", "mini", "chips", "bL", "bR", "bG", "bB", "bH"]);
      expect(cockpit.shown).toEqual(chase.shown);
      expect(cockpit.off).toEqual([]);
      expect(cockpit.overlaps).toEqual([]);
    });
  });
}
