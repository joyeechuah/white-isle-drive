// Dynamic weather (Milestone C, PR 1): state machine, sky/fog/headlight lighting, wet-road materials,
// Web Audio rain bed, opt-in free-ride-only WET GRIP, save/cloud preferences, Pause layout, and WebGL stability.
const { test, expect } = require("./support/game");

test.describe("dynamic weather (Milestone C PR 1)", () => {
  test("state machine: deterministic Clear boot, locked boot modes, smooth AUTO transitions, asymmetric wetness, and clock gating", async ({ game }) => {
    // Default AUTO boots settled in CLEAR so existing gameplay/tests stay deterministic
    await game.open();
    const init = await game.eval(() => ({
      mode: __T.save.weatherMode,
      wetGrip: __T.save.wetGrip,
      v: __T.save.v,
      WTH: JSON.parse(JSON.stringify(__T.WTH)),
    }));
    expect(init.mode).toBe(0);
    expect(init.wetGrip).toBe(false);
    expect(init.v).toBe(3);
    expect(init.WTH).toMatchObject({ cur: 0, next: 0, t: 1, hold: 120, w: [1, 0, 0, 0], wet: 0, rainT: 0 });

    // Clocks stay frozen in GARAGE, PAUSE, MAP, DEALER, PHOTO and only advance in DRIVE
    await game.eval(() => {
      __T.WTH.hold = 10;
      __T.WTH.rainT = 1.5;
      __T.updateWeather(5); // currently GARAGE
    });
    expect(await game.eval(() => ({ hold: __T.WTH.hold, rainT: __T.WTH.rainT }))).toEqual({ hold: 10, rainT: 1.5 });

    await game.driveOut();
    await game.park();
    // Freeze checks in PAUSE, MAP, PHOTO
    await game.key("Escape");
    await game.waitState("PAUSE");
    await game.eval(() => { __T.WTH.hold = 10; __T.updateWeather(5); });
    expect(await game.eval(() => __T.WTH.hold)).toBe(10);
    await game.key("Escape");
    await game.waitState("DRIVE");

    await game.key("m");
    await game.waitState("MAP");
    await game.eval(() => { __T.WTH.hold = 10; __T.updateWeather(5); });
    expect(await game.eval(() => __T.WTH.hold)).toBe(10);
    await game.key("m");
    await game.waitState("DRIVE");

    await game.key("v");
    await game.waitState("PHOTO");
    await game.eval(() => { __T.WTH.hold = 10; __T.updateWeather(5); });
    expect(await game.eval(() => __T.WTH.hold)).toBe(10);
    await game.key("v");
    await game.waitState("DRIVE");

    // In DRIVE, AUTO transitions pick a new state, keep weights normalized to 1, build wetness in Rain and dry slowly
    const autoCheck = await game.eval(() => {
      const T = __T;
      T.save.weatherMode = 0;
      T.weatherSet(0, true);
      T.WTH.hold = 0.5;
      T.updateWeather(1.0);
      const pickedNew = T.WTH.next !== 0 && T.WTH.t === 0;
      let badSum = false;
      for (let i = 0; i < 10; i++) {
        T.updateWeather(T.WTH.dur / 10);
        const sum = T.WTH.w[0] + T.WTH.w[1] + T.WTH.w[2] + T.WTH.w[3];
        if (Math.abs(sum - 1) > 1e-6) badSum = true;
      }
      // Wetness builds during rain, dries faster in Clear than Overcast
      T.weatherSet(3, false); // RAIN
      T.WTH.wet = 0;
      T.updateWeather(10);
      const wetAfter10sRain = T.WTH.wet;
      T.updateWeather(15);
      const wetFull = T.WTH.wet;
      T.weatherSet(1, false); // CLEAR (wet stays 1 until manually snapped; set to 1 to test dry rate)
      T.WTH.wet = 1;
      T.updateWeather(15);
      const dryClear = 1 - T.WTH.wet;
      T.weatherSet(2, false); // OVERCAST
      T.WTH.wet = 1;
      T.updateWeather(15);
      const dryOvercast = 1 - T.WTH.wet;
      return { pickedNew, badSum, wetAfter10sRain, wetFull, dryClear, dryOvercast };
    });
    expect(autoCheck.pickedNew).toBe(true);
    expect(autoCheck.badSum).toBe(false);
    expect(autoCheck.wetAfter10sRain).toBeGreaterThan(0.4);
    expect(autoCheck.wetFull).toBe(1);
    expect(autoCheck.dryClear).toBeGreaterThan(autoCheck.dryOvercast);
    expect(autoCheck.dryOvercast).toBeGreaterThan(0.1);

    // Locked boot modes initialize immediately
    await game.open({ save: { v: 3, weatherMode: 3 } });
    expect(await game.eval(() => ({ w: __T.WTH.w.slice(), wet: __T.WTH.wet }))).toEqual({ w: [0, 0, 1, 0], wet: 1 });
    await game.open({ save: { v: 3, weatherMode: 4 } });
    expect(await game.eval(() => ({ w: __T.WTH.w.slice(), wet: __T.WTH.wet }))).toEqual({ w: [0, 0, 0, 1], wet: 0 });
  });

  test("lighting, fog distances, daytime headlights (lampFactor), and daytime rain keeping daytime music", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    await game.park();

    // Fix time to noon (13:00) so astronomical worldNight is 0
    await game.eval(() => {
      __T.save.todMode = 2;
      __T.save.tod = 13;
      __T.applyDayNight();
    });

    // Cycle Pause #pWeather through CLEAR -> OVERCAST -> RAIN -> FOG -> AUTO
    await game.key("Escape");
    await game.waitState("PAUSE");
    await expect(page.locator("#pWeather")).toHaveText("WEATHER: AUTO");

    const sample = () =>
      game.eval(() => {
        const T = __T;
        T.applyWeather();
        T.applyDayNight();
        const trafficEm = [...T.TRAFFIC_MATS].map((m) => m.emissiveIntensity);
        return {
          mode: T.save.weatherMode,
          near: Math.round(T.scene.fog.near),
          far: Math.round(T.scene.fog.far),
          cloudCov: +T.skyU.cloudCov.value.toFixed(2),
          haze: +T.skyU.haze.value.toFixed(2),
          sunI: T.sun.intensity,
          worldNight: T.worldNight,
          lampFactor: +T.lampFactor.toFixed(2),
          music: T.musicWant()[0],
          trafficEm: trafficEm.length ? trafficEm[0] : 0,
          envT: T.CAR_ENV.t,
        };
      });

    await page.locator("#pWeather").click();
    await expect(page.locator("#pWeather")).toHaveText("WEATHER: CLEAR");
    const clear = await sample();

    await page.locator("#pWeather").click();
    await expect(page.locator("#pWeather")).toHaveText("WEATHER: OVERCAST");
    const overcast = await sample();

    await page.locator("#pWeather").click();
    await expect(page.locator("#pWeather")).toHaveText("WEATHER: RAIN");
    const rain = await sample();

    await page.locator("#pWeather").click();
    await expect(page.locator("#pWeather")).toHaveText("WEATHER: FOG");
    const fog = await sample();

    await page.locator("#pWeather").click();
    await expect(page.locator("#pWeather")).toHaveText("WEATHER: AUTO");

    expect([clear.near, clear.far]).toEqual([260, 1700]);
    expect([overcast.near, overcast.far]).toEqual([180, 1150]);
    expect([rain.near, rain.far]).toEqual([110, 780]);
    expect([fog.near, fog.far]).toEqual([55, 420]);
    expect(clear.cloudCov).toBe(0);
    expect(overcast.cloudCov).toBe(0.38);
    expect(rain.cloudCov).toBe(0.62);
    expect(fog.haze).toBe(0.9);
    expect(rain.sunI).toBeLessThan(clear.sunI * 0.4);

    // Decision #5: daytime rain/fog turns headlights & traffic emissives on while keeping worldNight === 0 and daytime music ("coast")
    expect(rain.worldNight).toBe(0);
    expect(rain.lampFactor).toBe(0.5);
    expect(rain.music).toBe("coast");
    expect(rain.trafficEm).toBeGreaterThan(clear.trafficEm);
    expect(fog.worldNight).toBe(0);
    expect(fog.lampFactor).toBe(0.4);
    expect(fog.music).toBe("coast");

    // Verify player car headlights & taillights respond to lampFactor in DRIVE during daytime rain
    await game.key("Escape");
    await game.waitState("DRIVE");
    await game.eval(() => {
      __T.save.todMode = 2;
      __T.save.tod = 13;
      __T.save.weatherMode = 3;
      __T.weatherSet(3, false);
      __T.applyWeather();
      __T.applyDayNight();
    });
    await game.frames(2);
    const driveLights = await game.eval(() => ({
      head: __T.headLight.intensity,
      fill: __T.fillLight.intensity,
      worldNight: __T.worldNight,
      song: __T.musicWant()[0],
    }));
    expect(driveLights.head).toBeCloseTo(2.3, 1);
    expect(driveLights.fill).toBeCloseTo(0.45, 1);
    expect(driveLights.worldNight).toBe(0);
    expect(driveLights.song).toBe("coast");

    // Night rain boosts lamp-pool opacity over night clear
    const pools = await game.eval(() => {
      const T = __T;
      T.save.todMode = 4;
      T.save.tod = 22.5;
      T.weatherSet(1, false);
      T.applyWeather();
      T.applyDayNight();
      const dryOp = T.poolMat.opacity;
      T.weatherSet(3, false);
      T.applyWeather();
      T.applyDayNight();
      const wetOp = T.poolMat.opacity;
      return { dryOp, wetOp };
    });
    expect(pools.wetOp).toBeGreaterThan(pools.dryOp * 1.3);
  });

  test("wet roads: all 6 ROAD_MATS are PBR MeshStandardMaterial across all gfx tiers, separate from CAR_ENV.mats, with LinearEncoding puddle map", async ({ game }) => {
    await game.open();
    const info = await game.eval(() => {
      const T = __T;
      const mats = T.ROAD_MATS;
      const allStandard = mats.every((m) => m.isMeshStandardMaterial);
      const linearRough = mats.every((m) => m.roughnessMap && m.roughnessMap.encoding === 3000); // THREE.LinearEncoding === 3000
      const envOk = mats.every((m) => m.envMap === T.CAR_ENV.tex);
      const separateFromCars = mats.every((m) => !T.CAR_ENV.mats.has(m));
      T.weatherSet(1, false);
      T.applyWeather();
      const dry = { uWet: T.ROAD_WET_U.value, rough: mats[0].roughness, ei: mats[0].envMapIntensity, lum: mats[0].color.r };
      T.weatherSet(3, false);
      T.applyWeather();
      const wet = { uWet: T.ROAD_WET_U.value, rough: mats[0].roughness, ei: mats[0].envMapIntensity, lum: mats[0].color.r };
      // Verify all graphics tiers keep MeshStandardMaterial (Decision #2)
      const tiersOk = [0, 1, 2].every((g) => {
        T.save.gfx = g;
        return T.ROAD_MATS.every((m) => m.isMeshStandardMaterial && !!m.roughnessMap);
      });
      // Indoors studio switch never replaces road envMap with STUDIO_ENV.tex
      T.carIndoors(true);
      const roadEnvIndoors = mats.every((m) => m.envMap === T.CAR_ENV.tex && m.envMap !== T.STUDIO_ENV.tex);
      return { count: mats.length, allStandard, linearRough, envOk, separateFromCars, dry, wet, tiersOk, roadEnvIndoors };
    });
    expect(info.count).toBe(6);
    expect(info.allStandard).toBe(true);
    expect(info.linearRough).toBe(true);
    expect(info.envOk).toBe(true);
    expect(info.separateFromCars).toBe(true);
    expect(info.tiersOk).toBe(true);
    expect(info.roadEnvIndoors).toBe(true);
    expect(info.dry.uWet).toBe(0);
    expect(info.dry.rough).toBeCloseTo(0.94, 2);
    expect(info.dry.ei).toBeCloseTo(0.06, 2);
    expect(info.wet.uWet).toBe(1);
    expect(info.wet.rough).toBeCloseTo(0.28, 2);
    expect(info.wet.ei).toBeCloseTo(0.95, 2);
    expect(info.wet.lum).toBeLessThan(info.dry.lum * 0.5);
  });

  test("WET GRIP physics: cosmetic by default, free-ride-only when realistic, dry during races/time trials and fog", async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();

    const results = await game.eval(() => {
      const T = __T;
      // Pick a long straight asphalt segment to run deterministic stepPlayer sequences
      const edge = T.EDGES.find((e) => e.type === "highway" && e.len > 300) || T.EDGES.find((e) => e.len > 200);
      const start = T.edgePos(edge, 30);
      const startH = Math.atan2(start.dx, start.dz);

      function runSteerTest(weatherMode, wetGrip, speedMs, activeEvent) {
        T.save.assist = false;
        T.save.wetGrip = wetGrip;
        T.save.weatherMode = weatherMode;
        T.weatherSet(weatherMode, false);
        T.applyWeather();
        if (activeEvent) T.startEvent(activeEvent, null);
        else if (T.ev) T.endEvent();
        // Force running phase if event is in countdown
        if (T.ev) T.ev.phase = "run";
        const P = T.P;
        P.x = start.x; P.z = start.z; P.h = startH;
        P.vx = Math.sin(startH) * speedMs; P.vz = Math.cos(startH) * speedMs;
        P.vy = 0; P.r = 0; P.steer = 0; P.steerS = 0; P.thr = 1; P.brkT = 0; P.brkHold = false;
        P.holdT = 0; P.holdDir = 0; P.asSat = false; P.laneT = null; P.damage = 0; P.air = false;
        T.keys.w = true; T.keys.d = true; T.keys.s = false; T.keys[" "] = false;
        let maxYaw = 0;
        for (let i = 0; i < 45; i++) {
          T.stepPlayer(1 / 60);
          maxYaw = Math.max(maxYaw, Math.abs(P.r));
        }
        T.keys.w = false; T.keys.d = false;
        const out = { pos: [P.x, P.z, P.h, P.vx, P.vz], maxYaw, onRoad: P.onRoad, hasEv: !!T.ev };
        if (T.ev) T.endEvent();
        return out;
      }

      function runBrakeTest(weatherMode, wetGrip, speedMs) {
        T.save.assist = false;
        T.save.wetGrip = wetGrip;
        T.save.weatherMode = weatherMode;
        T.weatherSet(weatherMode, false);
        T.applyWeather();
        if (T.ev) T.endEvent();
        const P = T.P;
        P.x = start.x; P.z = start.z; P.h = startH;
        P.vx = Math.sin(startH) * speedMs; P.vz = Math.cos(startH) * speedMs;
        P.vy = 0; P.r = 0; P.steer = 0; P.steerS = 0; P.thr = 0; P.brkT = 0; P.brkHold = false;
        P.damage = 0; P.air = false;
        T.keys.w = false; T.keys.d = false; T.keys.s = true; T.keys[" "] = false;
        for (let i = 0; i < 360; i++) {
          T.stepPlayer(1 / 60);
          if (Math.hypot(P.vx, P.vz) < 0.05) break;
        }
        T.keys.s = false;
        return Math.hypot(P.x - start.x, P.z - start.z);
      }

      const ev0 = T.EVENTS.find((E) => E.kind === "tt") || T.EVENTS[0];
      const evRace = T.EVENTS.find((E) => E.kind === "race") || T.EVENTS[0];

      const cosmeticClear = runSteerTest(1, false, 30, null);
      const cosmeticRain = runSteerTest(3, false, 30, null);
      const realisticClear = runSteerTest(1, true, 30, null);
      const realisticRain = runSteerTest(3, true, 30, null);
      const realisticFog = runSteerTest(4, true, 30, null);
      const ttDry = runSteerTest(1, true, 30, ev0);
      const ttRain = runSteerTest(3, true, 30, ev0);
      const raceDry = runSteerTest(1, true, 30, evRace);
      const raceRain = runSteerTest(3, true, 30, evRace);
      const stopDry = runBrakeTest(1, true, 120 / 3.6);
      const stopWet = runBrakeTest(3, true, 120 / 3.6);

      return { cosmeticClear, cosmeticRain, realisticClear, realisticRain, realisticFog, ttDry, ttRain, raceDry, raceRain, stopDry, stopWet };
    });

    // Cosmetic mode (default): bit-for-bit identical in Clear vs Rain
    expect(results.cosmeticRain.pos).toEqual(results.cosmeticClear.pos);
    // Realistic free ride: cornering yaw rate drops ~14% and 120 km/h stopping distance increases
    expect(results.realisticRain.onRoad).toBe(true);
    expect(results.realisticRain.maxYaw / results.realisticClear.maxYaw).toBeGreaterThan(0.82);
    expect(results.realisticRain.maxYaw / results.realisticClear.maxYaw).toBeLessThan(0.90);
    expect(results.stopWet).toBeGreaterThan(results.stopDry * 1.08);
    // Realistic Fog (wet === 0): bit-for-bit identical to Clear
    expect(results.realisticFog.pos).toEqual(results.realisticClear.pos);
    // Decision #3: Time Trial and Race with wetGrip=true in full Rain drive bit-for-bit identically to dry
    expect(results.ttRain.hasEv).toBe(true);
    expect(results.ttRain.pos).toEqual(results.ttDry.pos);
    expect(results.raceRain.hasEv).toBe(true);
    expect(results.raceRain.pos).toEqual(results.raceDry.pos);
  });

  test("Web Audio rain bed: scales in Rain, mutes when sound is off or outside DRIVE, and softens cutoff in Cockpit", async ({ game, page }) => {
    await game.open();
    await page.mouse.click(2, 2); // user gesture to initialize AudioContext
    await game.driveOut();
    await game.park();

    const audioCheck = await game.eval(() => {
      const T = __T;
      if (!T.AU || !T.AC) return { missing: true };
      const log = [];
      const origGain = T.AU.rainG.gain.setTargetAtTime.bind(T.AU.rainG.gain);
      const origFreq = T.AU.rainF.frequency.setTargetAtTime.bind(T.AU.rainF.frequency);
      let lastGain = 0, lastFreq = T.AU.rainF.frequency.value;
      T.AU.rainG.gain.setTargetAtTime = (v, t, tc) => { lastGain = v; log.push(["g", v]); return origGain(v, t, tc); };
      T.AU.rainF.frequency.setTargetAtTime = (v, t, tc) => { lastFreq = v; log.push(["f", v]); return origFreq(v, t, tc); };

      T.save.sound = true;
      T.camMode = 0;
      T.weatherSet(3, false); // RAIN
      T.driveUpdate(1 / 60);
      const rainDrive = { gain: lastGain, freq: lastFreq };

      T.camMode = 3; // Cockpit attenuation
      T.driveUpdate(1 / 60);
      const rainCockpitFreq = lastFreq;

      T.save.sound = false;
      T.driveUpdate(1 / 60);
      const mutedGain = lastGain;

      T.save.sound = true;
      T.pauseOn();
      const pauseGain = lastGain;
      T.pauseOff();
      T.photoEnter();
      const photoGain = lastGain;
      T.photoExit();

      T.weatherSet(1, false); // CLEAR
      T.driveUpdate(1 / 60);
      const clearGain = lastGain;

      return { missing: false, rainDrive, rainCockpitFreq, mutedGain, pauseGain, photoGain, clearGain };
    });

    expect(audioCheck.missing).toBe(false);
    expect(audioCheck.rainDrive.gain).toBeGreaterThan(0.05);
    expect(audioCheck.rainDrive.freq).toBe(1400);
    expect(audioCheck.rainCockpitFreq).toBe(750);
    expect(audioCheck.mutedGain).toBe(0);
    expect(audioCheck.pauseGain).toBe(0);
    expect(audioCheck.photoGain).toBe(0);
    expect(audioCheck.clearGain).toBe(0);
  });

  test("cloud preferences (CL_PREFS) ignore weatherMode/wetGrip for progress conflicts, and QuotaExceededError never breaks toggles", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    await game.park();

    const prog = await game.eval(() => {
      const T = __T;
      const p0 = T.clProg(T.save);
      T.save.weatherMode = 3;
      T.save.wetGrip = true;
      const p1 = T.clProg(T.save);
      return { p0, p1 };
    });
    expect(prog.p1).toBe(prog.p0);

    // Clicking #pWeather and #pWetGrip under QuotaExceededError does not throw and still updates state/UI
    await game.key("Escape");
    await game.waitState("PAUSE");
    await page.evaluate(() => {
      Storage.prototype.setItem = function () {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      };
    });
    await page.locator("#pWeather").click();
    await expect(page.locator("#pWeather")).toHaveText("WEATHER: FOG");
    await page.locator("#pWetGrip").click();
    await expect(page.locator("#pWetGrip")).toHaveText("WET GRIP: COSMETIC");
    expect(await game.eval(() => ({ mode: __T.save.weatherMode, wetGrip: __T.save.wetGrip }))).toEqual({ mode: 4, wetGrip: false });
  });

  for (const vp of [
    { name: "desktop 1280x720", width: 1280, height: 720 },
    { name: "portrait phone 390x844", width: 390, height: 844 },
    { name: "landscape phone 844x390", width: 844, height: 390 },
  ]) {
    test(`pause menu layout (${vp.name}): #pWeather and #pWetGrip fit cleanly with zero horizontal overflow or overlap`, async ({ game, page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await game.open();
      await game.driveOut();
      await game.park();
      await game.key("Escape");
      await game.waitState("PAUSE");
      await expect(page.locator("#pWeather")).toBeVisible();
      await expect(page.locator("#pWetGrip")).toBeVisible();

      const layout = await page.evaluate(() => {
        const card = document.querySelector("#pause .card");
        const cr = card.getBoundingClientRect();
        const btns = [...card.querySelectorAll(".mbtn")].filter((b) => !b.classList.contains("hide"));
        const rects = btns.map((b) => ({ id: b.id, r: b.getBoundingClientRect() }));
        const overlaps = [];
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i].r, b = rects[j].r;
            if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) {
              overlaps.push([rects[i].id, rects[j].id]);
            }
          }
        }
        return {
          docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          cardOverflowX: card.scrollWidth > card.clientWidth + 1,
          cardWithinX: cr.left >= -1 && cr.right <= window.innerWidth + 1,
          overlaps,
        };
      });
      expect(layout.docOverflowX, `${vp.name} horizontal page overflow`).toBe(false);
      expect(layout.cardOverflowX, `${vp.name} horizontal pause card overflow`).toBe(false);
      expect(layout.cardWithinX, `${vp.name} pause card within viewport width`).toBe(true);
      expect(layout.overlaps, `${vp.name} overlapping pause buttons`).toEqual([]);
    });
  }

  test("cycling weather states adds zero shader programs, zero lights, and zero GPU memory leaks @webgl", async ({ game }) => {
    test.setTimeout(300000);
    await game.open({ render: true });
    await game.driveOut();
    await game.park();
    // Pause traffic/world motion (where #pWeather lives) and wait >= 7 frames so updateVegetation()'s
    // 6-frame visibility sweep finishes uploading parked-location tiles before snapshotting baseline GPU counts.
    await game.key("Escape");
    await game.waitState("PAUSE");
    await game.eval(() => {
      __T.save.todMode = 2;
      __T.save.tod = 13;
      __T.applyDayNight();
    });
    await game.frames(8);

    const snapshot = () =>
      game.eval(() => {
        let lights = 0;
        const geos = new Set();
        const scan = (root) => {
          if (!root) return;
          root.traverse((o) => {
            if (o.isLight) lights++;
            if (o.geometry) geos.add(o.geometry.uuid);
          });
        };
        scan(__T.scene);
        scan(__T.CAR_ENV.scene);
        const m = __T.renderer.info.memory;
        return {
          programs: __T.renderer.info.programs.length,
          lights,
          sceneGeos: geos.size,
          geometries: m.geometries,
          textures: m.textures,
          calls: __T.renderer.info.render.calls,
        };
      });

    const before = await snapshot();
    // 20 weather transitions across CLEAR -> OVERCAST -> RAIN -> FOG -> CLEAR
    for (let i = 0; i < 20; i++) {
      const mode = (i % 4) + 1;
      await game.eval((m) => {
        __T.save.weatherMode = m;
        __T.weatherSet(m, false);
        __T.CAR_ENV.dirty = true;
        __T.applyWeather();
        __T.applyDayNight();
      }, mode);
      await game.frames(1);
    }
    const after = await snapshot();
    expect(after.programs, "shader programs compiled during weather cycling").toBe(before.programs);
    expect(after.lights, "scene light count during weather cycling").toBe(before.lights);
    expect(after.sceneGeos, "scene & env-map geometry count during weather cycling").toBe(before.sceneGeos);
    expect(after.geometries, "GPU geometry count during weather cycling").toBe(before.geometries);
    expect(after.textures, "GPU texture count during weather cycling").toBe(before.textures);
    expect(after.calls, "draw calls stay within budget").toBeLessThan(600);
  });
});
