// Cockpit camera (Milestone A): class-tailored dashboards (<= 350 triangles per car, shared via carShared()),
// 512x192 drawGauges() cluster throttled to <= 30 Hz in camMode === 3 only, steering wheel tracking P.steer,
// GPU memory stability across 10 rebuildCar() switches, ?models=glb fallback/compatibility, and mobile HUD safety.
const fs = require("fs");
const path = require("path");
const { test, expect } = require("./support/game");
const V1027 = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "save-2026-10-27.json"), "utf8"));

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

  test("an old save without cockpitFov gets the default 80°, plus min(12, v*0.14) with speed", async ({ game }) => {
    await game.open({ save: V1027.raw });
    await game.driveOut();
    await game.park();
    const res = await game.eval(() => {
      const T = __T;
      T.save.assist = false;
      T.camMode = 3;
      T.snapCam();
      const x0 = T.P.x, z0 = T.P.z, h0 = T.P.h, fx = Math.sin(h0), fz = Math.cos(h0);
      const curve = [];
      for (const v of [0, 25, 60, 100]) {
        // Pin position & heading on the road so the car stays at steady speed v without driving off-road
        for (let i = 0; i < 180; i++) {
          T.P.x = x0;
          T.P.z = z0;
          T.P.h = h0;
          T.P.r = 0;
          T.P.vx = fx * v;
          T.P.vz = fz * v;
          T.driveUpdate(1 / 60);
        }
        const vActual = Math.abs(T.P.vx * Math.sin(T.P.h) + T.P.vz * Math.cos(T.P.h));
        curve.push({ v, vActual: +vActual.toFixed(4), fov: +T.camera.fov.toFixed(4), expected: +(80 + Math.min(12, vActual * 0.14)).toFixed(4) });
      }
      return { cockpitFov: T.save.cockpitFov, curve };
    });
    expect(res.cockpitFov).toBe(80);
    for (const pt of res.curve) expect(pt.fov, `v=${pt.v} m/s`).toBeCloseTo(pt.expected, 2);
  });

  test("invalid stored cockpitFov values fall back to 80", async ({ game }) => {
    for (const bad of ["wide", 0, 50, -10, 999, null]) {
      await game.open({ save: { v: 3, cockpitFov: bad } });
      expect(await game.eval(() => __T.save.cockpitFov), `cockpitFov=${JSON.stringify(bad)}`).toBe(80);
    }
  });

  test("a 66° saved while that was the default moves to 80° once; 66° picked since then, and any other angle, stays", async ({ game }) => {
    for (const [save, want] of [
      [{ v: 3, cockpitFov: 66 }, 80],
      [{ v: 3, cockpitFov: 54 }, 54],
      [{ v: 3, cockpitFov: 66, fovSet: true }, 66],
    ]) {
      await game.open({ save });
      expect(await game.eval(() => [__T.save.cockpitFov, __T.save.fovSet]), JSON.stringify(save)).toEqual([want, true]);
    }
  });

  test("COCKPIT FOV setting cycles presets in Pause, persists in save.cockpitFov, and only affects mode 3", async ({ game, page }) => {
    await game.open({ save: { v: 3, cockpitFov: 66, fovSet: true } });
    expect(await game.eval(() => __T.save.cockpitFov)).toBe(66);
    await game.driveOut();
    await game.park();

    // Open Pause and cycle COCKPIT FOV from 66° MEDIUM -> 72° WIDE -> 80° ULTRA-WIDE
    await game.key("Escape");
    await game.waitState("PAUSE");
    await expect(page.locator("#pFov")).toHaveText("COCKPIT FOV: 66° MEDIUM");
    await page.locator("#pFov").click();
    await expect(page.locator("#pFov")).toHaveText("COCKPIT FOV: 72° WIDE");
    await page.locator("#pFov").click();
    await expect(page.locator("#pFov")).toHaveText("COCKPIT FOV: 80° ULTRA-WIDE");
    expect((await game.readSave()).cockpitFov).toBe(80);

    // Reload and confirm 80° persisted and applies ONLY in mode 3 (mode 2 stays at 70° base)
    await game.reload();
    expect(await game.eval(() => __T.save.cockpitFov)).toBe(80);
    await game.driveOut();
    await game.park();
    const fovs = await game.eval(() => {
      const T = __T;
      T.P.vx = T.P.vz = 0;
      const settle = (m) => {
        T.camMode = m;
        T.snapCam();
        for (let i = 0; i < 180; i++) {
          T.P.vx = T.P.vz = 0;
          T.driveUpdate(1 / 60);
        }
        return +T.camera.fov.toFixed(3);
      };
      return { mode0: settle(0), mode1: settle(1), mode2: settle(2), mode3: settle(3) };
    });
    expect(fovs.mode0).toBeCloseTo(58, 1);
    expect(fovs.mode1).toBeCloseTo(60, 1);
    expect(fovs.mode2).toBeCloseTo(70, 1);
    expect(fovs.mode3).toBeCloseTo(80, 1);
  });

  test("head motion reacts to cornering, heavy braking, and off-road vibration, and can be toggled in Pause", async ({ game, page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await game.open();
    await game.driveOut();
    await game.park();

    const active = await game.eval(() => {
      const T = __T;
      T.save.assist = false;
      T.camMode = 3;
      T.snapCam();
      // 1) Cornering right at speed -> lateral sway + apex look-into-turn yaw
      T.P.vx = Math.sin(T.P.h) * 30;
      T.P.vz = Math.cos(T.P.h) * 30;
      T.keys.w = true;
      T.keys.d = true;
      for (let i = 0; i < 30; i++) T.driveUpdate(1 / 60);
      const turn = { swayX: T.COCKPIT_CAM.swayX, yaw: T.COCKPIT_CAM.yaw };
      T.keys.w = false;
      T.keys.d = false;
      // 2) Heavy braking from speed -> negative pitch dip
      T.P.vx = Math.sin(T.P.h) * 35;
      T.P.vz = Math.cos(T.P.h) * 35;
      T.snapCam();
      T.keys.s = true;
      for (let i = 0; i < 20; i++) T.driveUpdate(1 / 60);
      const brakePitch = T.COCKPIT_CAM.pitch;
      T.keys.s = false;
      // 3) Speed vibration amplitude: tarmac vs off-road
      T.P.vx = Math.sin(T.P.h) * 40;
      T.P.vz = Math.cos(T.P.h) * 40;
      let roadVib = 0;
      for (let i = 0; i < 40; i++) {
        T.P.onRoad = true;
        T.driveUpdate(1 / 60);
        roadVib = Math.max(roadVib, Math.hypot(T.COCKPIT_CAM.vibX, T.COCKPIT_CAM.vibY));
      }
      // Move far off-road so surf === 2
      T.P.x += 50;
      T.P.vx = Math.sin(T.P.h) * 40;
      T.P.vz = Math.cos(T.P.h) * 40;
      let offVib = 0;
      for (let i = 0; i < 40; i++) {
        T.driveUpdate(1 / 60);
        offVib = Math.max(offVib, Math.hypot(T.COCKPIT_CAM.vibX, T.COCKPIT_CAM.vibY));
      }
      return { turn, brakePitch, roadVib, offVib };
    });

    expect(Math.abs(active.turn.swayX)).toBeGreaterThan(0.005);
    expect(Math.abs(active.turn.swayX)).toBeLessThanOrEqual(0.036);
    expect(active.turn.yaw).toBeLessThan(-0.01);
    expect(Math.abs(active.turn.yaw)).toBeLessThanOrEqual(0.071);
    expect(active.brakePitch).toBeLessThan(-0.004);
    expect(Math.abs(active.brakePitch)).toBeLessThanOrEqual(0.027);
    expect(active.roadVib).toBeGreaterThan(0.0005);
    expect(active.offVib).toBeGreaterThan(active.roadVib * 1.5);

    // Toggle HEAD MOTION OFF in Pause -> all offsets become exact 0
    await game.key("Escape");
    await game.waitState("PAUSE");
    await expect(page.locator("#pMotion")).toHaveText("HEAD MOTION: ON");
    await page.locator("#pMotion").click();
    await expect(page.locator("#pMotion")).toHaveText("HEAD MOTION: OFF");
    await page.locator("#pRes").click();
    await game.waitState("DRIVE");
    const offState = await game.eval(() => {
      const T = __T;
      T.P.vx = Math.sin(T.P.h) * 35;
      T.P.vz = Math.cos(T.P.h) * 35;
      T.keys.s = true;
      T.keys.d = true;
      for (let i = 0; i < 25; i++) T.driveUpdate(1 / 60);
      T.keys.s = false;
      T.keys.d = false;
      const C = T.COCKPIT_CAM;
      return { swayX: C.swayX, yaw: C.yaw, pitch: C.pitch, vibX: C.vibX, vibY: C.vibY };
    });
    expect(offState).toEqual({ swayX: 0, yaw: 0, pitch: 0, vibX: 0, vibY: 0 });
  });

  test("with prefers-reduced-motion enabled, head-motion offsets are exact 0", async ({ game, page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await game.open();
    await game.driveOut();
    await game.park();

    const res = await game.eval(() => {
      const T = __T;
      T.save.assist = false;
      T.camMode = 3;
      T.snapCam();
      T.P.vx = Math.sin(T.P.h) * 40;
      T.P.vz = Math.cos(T.P.h) * 40;
      T.keys.d = true;
      T.keys.s = true;
      for (let i = 0; i < 30; i++) T.driveUpdate(1 / 60);
      T.keys.d = false;
      T.keys.s = false;
      const C = T.COCKPIT_CAM;
      T.pc.G.updateMatrixWorld(true);
      const staticEyeWorld = T.pc.G.localToWorld(T.pc.eye.clone());
      const camDelta = T.camera.position.distanceTo(staticEyeWorld);
      return { swayX: C.swayX, yaw: C.yaw, pitch: C.pitch, vibX: C.vibX, vibY: C.vibY, camDelta };
    });
    expect(res.swayX).toBe(0);
    expect(res.yaw).toBe(0);
    expect(res.pitch).toBe(0);
    expect(res.vibX).toBe(0);
    expect(res.vibY).toBe(0);
    expect(res.camDelta).toBe(0);

    await game.key("Escape");
    await game.waitState("PAUSE");
    await expect(page.locator("#pMotion")).toHaveText("HEAD MOTION: OFF (REDUCED)");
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
