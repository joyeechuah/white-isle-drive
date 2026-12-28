// Instant Replay (Milestone D, PR 1): pre-allocated 45 s @ 20 Hz ring buffers, reset & pause rules,
// cubic Hermite interpolation + shortest-angle heading + snapped gear + wheel spin, traffic presence
// & respawn discontinuity guard, weather/TOD playback with frozen worldNight + ducked music + held
// persist(), REPLAY <-> PHOTO handoff, post-race WATCH REPLAY rival retention/cleanup, desktop &
// phone layouts, and zero shader/GPU leaks under real WebGL.
const { test, expect } = require("./support/game");

async function startDriving(game, opts) {
  await game.open(opts);
  await game.driveOut();
  await game.park();
}

// Step live driving forward deterministically so the ring buffer records real physics & traffic samples.
async function recordDrive(game, seconds, throttle = true) {
  await game.eval(
    ({ seconds, throttle }) => {
      const steps = Math.max(1, Math.round(seconds / 0.05));
      __T.keys.w = !!throttle;
      for (let i = 0; i < steps; i++) __T.driveUpdate(0.05);
      __T.keys.w = false;
    },
    { seconds, throttle }
  );
}

test.describe("instant replay", () => {
  test("ring buffer pre-allocates once, wraps cleanly past 45 s, pauses off-road, and resets on teleports/swaps", async ({ game, page }) => {
    await startDriving(game);

    const alloc = await game.eval(() => {
      const R = __T.RPL;
      window.__rplRefs = [R.t, R.p, R.env, R.tr, R.trGen, R.ai, R.aiGen];
      return {
        cap: R.cap,
        trN: R.trN,
        trafficLen: __T.TRAFFIC.length,
        tBytes: R.t ? R.t.byteLength : 0,
        pBytes: R.p ? R.p.byteLength : 0,
        envBytes: R.env ? R.env.byteLength : 0,
        trBytes: R.tr ? R.tr.byteLength : 0,
        trGenBytes: R.trGen ? R.trGen.byteLength : 0,
        aiBytes: R.ai ? R.ai.byteLength : 0,
        aiGenBytes: R.aiGen ? R.aiGen.byteLength : 0,
      };
    });

    expect(alloc.cap).toBe(900);
    expect(alloc.trN).toBe(alloc.trafficLen);
    expect(alloc.tBytes).toBe(900 * 8);
    expect(alloc.pBytes).toBe(900 * 14 * 4);
    expect(alloc.envBytes).toBe(900 * 6 * 4);
    expect(alloc.trBytes).toBe(900 * alloc.trN * 5 * 4);
    expect(alloc.trGenBytes).toBe(900 * alloc.trN);
    expect(alloc.aiBytes).toBe(900 * 3 * 5 * 4);
    expect(alloc.aiGenBytes).toBe(900 * 3);

    // Record > 50 s (exceeds 45 s ring capacity) and confirm wrap with zero buffer reallocations.
    await recordDrive(game, 50.5, true);
    const wrapped = await game.eval(() => {
      const R = __T.RPL;
      const b = __T.replayBounds();
      const refs = window.__rplRefs;
      const sameRefs =
        refs[0] === R.t &&
        refs[1] === R.p &&
        refs[2] === R.env &&
        refs[3] === R.tr &&
        refs[4] === R.trGen &&
        refs[5] === R.ai &&
        refs[6] === R.aiGen;
      return { len: R.len, dur: b.dur, sameRefs, clock: R.clock };
    });
    expect(wrapped.len).toBe(900);
    expect(wrapped.dur).toBeGreaterThanOrEqual(44.9);
    expect(wrapped.dur).toBeLessThanOrEqual(45.05);
    expect(wrapped.sameRefs).toBe(true);

    // Pause menu stops recording even if replayRecord is called.
    await game.key("Escape");
    await game.waitState("PAUSE");
    await expect(page.locator("#pReplay")).toBeEnabled();
    const pausedTick = await game.eval(() => {
      const before = { head: __T.RPL.head, len: __T.RPL.len, clock: __T.RPL.clock };
      __T.replayRecord(0.25);
      return { before, after: { head: __T.RPL.head, len: __T.RPL.len, clock: __T.RPL.clock } };
    });
    expect(pausedTick.after).toEqual(pausedTick.before);

    // Return to DRIVE, then verify resetToRoad resets buffer immediately and disables #pReplay until >= 1 s recorded.
    await game.key("Escape");
    await game.waitState("DRIVE");
    const afterReset = await game.eval(() => {
      __T.resetToRoad(false);
      const len = __T.RPL.len;
      __T.pauseOn();
      return len;
    });
    expect(afterReset).toBe(0);
    await game.waitState("PAUSE");
    await expect(page.locator("#pReplay")).toBeDisabled();

    // Switching cars via attachCar resets buffer immediately (checked synchronously before rAF records new DRIVE frames).
    await game.key("Escape");
    await game.waitState("DRIVE");
    await recordDrive(game, 2, true);
    const afterSwap = await game.eval(() => {
      const before = __T.RPL.len;
      const other = __T.CARS.find((c) => c.id !== __T.curId);
      if (other) __T.attachCar(other.id);
      return { before, after: __T.RPL.len };
    });
    expect(afterSwap.before).toBeGreaterThan(20);
    expect(afterSwap.after).toBe(0);

    // Entering garage or dealer resets buffer.
    await recordDrive(game, 2, true);
    expect(await game.eval(() => __T.RPL.len)).toBeGreaterThan(20);
    await game.eval(() => __T.openDealer());
    await game.waitState("DEALER");
    expect(await game.eval(() => __T.RPL.len)).toBe(0);
    await game.eval(() => __T.closeDealer());
    await game.waitState("DRIVE");
    await recordDrive(game, 2, true);
    expect(await game.eval(() => __T.RPL.len)).toBeGreaterThan(20);
    await game.eval(() => __T.goGarage(false));
    await game.waitState("GARAGE");
    expect(await game.eval(() => __T.RPL.len)).toBe(0);
  });

  test("interpolation uses cubic Hermite position, shortest-angle heading, snapped gear, and speed-integrated wheel spin", async ({ game }) => {
    await startDriving(game);

    const res = await game.eval(() => {
      const R = __T.RPL;
      __T.replayReset();
      // Inject two controlled samples separated by 1.0 s with strong curve & velocity so Hermite differs from linear.
      const x0 = 10, z0 = 20, vx0 = 24, vz0 = 0;
      const x1 = 30, z1 = 32, vx1 = 0, vz1 = 24;
      const h0 = 3.05, h1 = -3.05; // crosses +pi / -pi seam (shortest delta ~ +0.183 rad)
      const write = (idx, t, x, z, vx, vz, h, gear, vF) => {
        R.t[idx] = t;
        const po = idx * 14;
        R.p[po] = x;
        R.p[po + 1] = __T.groundH(x, z) + 0.1;
        R.p[po + 2] = z;
        R.p[po + 3] = vx;
        R.p[po + 4] = vz;
        R.p[po + 5] = h;
        R.p[po + 6] = 0;
        R.p[po + 7] = 0;
        R.p[po + 8] = 0.4;
        R.p[po + 9] = vF;
        R.p[po + 10] = 0;
        R.p[po + 11] = gear;
        R.p[po + 12] = 0;
        R.p[po + 13] = 0;
        const eo = idx * 6;
        R.env[eo] = 13;
        R.env[eo + 1] = 1;
        R.env[eo + 2] = 0;
        R.env[eo + 3] = 0;
        R.env[eo + 4] = 0;
        R.env[eo + 5] = 0;
      };
      write(0, 0, x0, z0, vx0, vz0, h0, 2, 24);
      write(1, 1, x1, z1, vx1, vz1, h1, 3, 24);
      R.head = 2;
      R.len = 2;
      R.clock = 1;

      __T.replayEnter("PAUSE");
      const wBefore = __T.pc.wheels[0].rotation.x;
      __T.replayApplyAt(0.5, 0);
      const midPause = {
        x: R.curSample.x,
        z: R.curSample.z,
        h: R.curSample.h,
        gear: R.curSample.gear,
        wAfterPause: __T.pc.wheels[0].rotation.x,
      };
      // Advance wheel spin with playDt = 0.1 s
      __T.replayApplyAt(0.5, 0.1);
      const wAfterPlay = __T.pc.wheels[0].rotation.x;
      __T.replayExit();
      return {
        midPause,
        wBefore,
        wAfterPlay,
        // Exact Hermite midpoint at u=0.5, dtSeg=1: 0.5*(p0+p1) + 0.125*(v0 - v1)
        expectedX: 0.5 * (x0 + x1) + 0.125 * (vx0 - vx1),
        expectedZ: 0.5 * (z0 + z1) + 0.125 * (vz0 - vz1),
        linearX: 0.5 * (x0 + x1),
        linearZ: 0.5 * (z0 + z1),
      };
    });

    expect(res.midPause.x).toBeCloseTo(res.expectedX, 4);
    expect(res.midPause.z).toBeCloseTo(res.expectedZ, 4);
    expect(Math.abs(res.midPause.x - res.linearX)).toBeGreaterThan(2.5);
    expect(Math.abs(res.midPause.z - res.linearZ)).toBeGreaterThan(2.5);
    // Heading must wrap across pi (around +3.1416), never jump through 0
    expect(Math.abs(Math.abs(res.midPause.h) - Math.PI)).toBeLessThan(0.01);
    // Gear must snap discretely to sample i0 (never 2.5)
    expect(res.midPause.gear).toBe(2);
    // Wheel spin holds still when paused and advances when playing
    expect(res.midPause.wAfterPause).toBeCloseTo(res.wBefore, 6);
    expect(res.wAfterPlay).not.toBeCloseTo(res.wBefore, 2);
  });

  test("traffic and rivals stand at the height they were recorded at, not above the road", async ({ game }) => {
    await startDriving(game);
    const r = await game.eval(() => {
      const T = __T, R = T.RPL, off = { traffic: [], rivals: [] };
      T.startEvent(T.EVENTS.find((e) => e.type === "race"));
      T.replayReset();
      T.keys.w = true;
      for (let i = 0; i < 160; i++) T.driveUpdate(0.05);
      T.keys.w = false;
      T.replayEnter("PAUSE");
      const first = T.replayBounds().first;
      for (let i = 0; i < R.len; i += 4) {
        const q = (first + i) % R.cap;
        T.replayApplyAt(R.t[q], 0);
        for (let k = 0; k < R.trN; k++) if (R.trGen[q * R.trN + k]) off.traffic.push(T.TRAFFIC[k].c.G.position.y - R.tr[(q * R.trN + k) * 5 + 1]);
        R.rivals.forEach((m, k) => { const n = R.aiGen.length / R.cap; if (R.aiGen[q * n + k]) off.rivals.push(m.G.position.y - R.ai[(q * n + k) * 5 + 1]); });
      }
      T.replayExit();
      const sum = (l) => ({ n: l.length, typical: [...l].sort((a, b) => a - b)[l.length >> 1], worst: Math.max(...l.map(Math.abs)) });
      return { traffic: sum(off.traffic), rivals: sum(off.rivals) };
    });
    test.info().annotations.push({ type: "metres above the recorded height", description: JSON.stringify(r) });
    for (const [who, s] of Object.entries(r)) {
      expect(s.n, who + " samples").toBeGreaterThan(50);
      expect(Math.abs(s.typical), who + ", typically").toBeLessThan(0.02);
      expect(s.worst, who + ", at worst").toBeLessThan(0.1);
    }
  });

  test("traffic despawn hides mesh and respawn discontinuity never interpolates across the island", async ({ game }) => {
    await startDriving(game);
    await recordDrive(game, 1.5, true);

    const res = await game.eval(() => {
      const R = __T.RPL;
      const b = __T.replayBounds();
      const i0 = b.first;
      const i1 = (b.first + 1) % R.cap;
      const tMid = 0.5 * (R.t[i0] + R.t[i1]);
      const tLate = R.t[i0] + 0.75 * (R.t[i1] - R.t[i0]);
      const N = R.trN;

      // Slot 0: despawned in both samples -> must be hidden.
      R.trGen[i0 * N + 0] = 0;
      R.trGen[i1 * N + 0] = 0;

      // Slot 1: despawns between i0 and i1 -> visible before midpoint, hidden after midpoint.
      R.trGen[i0 * N + 1] = 3;
      R.trGen[i1 * N + 1] = 0;
      const o10 = (i0 * N + 1) * 5;
      R.tr[o10] = 50; R.tr[o10 + 1] = 5; R.tr[o10 + 2] = 50; R.tr[o10 + 3] = 0; R.tr[o10 + 4] = 10;

      // Slot 2: respawns 600 m away with incremented generation (gen 4 -> gen 5) -> must snap, never sit in the middle.
      R.trGen[i0 * N + 2] = 4;
      R.trGen[i1 * N + 2] = 5;
      const o20 = (i0 * N + 2) * 5;
      const o21 = (i1 * N + 2) * 5;
      R.tr[o20] = -300; R.tr[o20 + 1] = 5; R.tr[o20 + 2] = -300; R.tr[o20 + 3] = 0; R.tr[o20 + 4] = 12;
      R.tr[o21] = 300;  R.tr[o21 + 1] = 5; R.tr[o21 + 2] = 300;  R.tr[o21 + 3] = 1; R.tr[o21 + 4] = 12;

      __T.replayEnter("PAUSE");
      __T.replayApplyAt(R.t[i0] + 0.25 * (R.t[i1] - R.t[i0]), 0);
      const early = {
        s0Vis: __T.TRAFFIC[0].c.G.visible,
        s1Vis: __T.TRAFFIC[1].c.G.visible,
        s2x: __T.TRAFFIC[2].c.G.position.x,
        s2z: __T.TRAFFIC[2].c.G.position.z,
      };
      __T.replayApplyAt(tLate, 0);
      const late = {
        s0Vis: __T.TRAFFIC[0].c.G.visible,
        s1Vis: __T.TRAFFIC[1].c.G.visible,
        s2x: __T.TRAFFIC[2].c.G.position.x,
        s2z: __T.TRAFFIC[2].c.G.position.z,
      };
      __T.replayApplyAt(tMid, 0);
      const midS2x = __T.TRAFFIC[2].c.G.position.x;
      __T.replayExit();
      return { early, late, midS2x };
    });

    expect(res.early.s0Vis).toBe(false);
    expect(res.late.s0Vis).toBe(false);
    expect(res.early.s1Vis).toBe(true);
    expect(res.late.s1Vis).toBe(false);
    expect(res.early.s2x).toBeCloseTo(-300, 1);
    expect(res.late.s2x).toBeCloseTo(300, 1);
    // At exact midpoint, snapped to endpoint (+300 or -300), never interpolated near 0.
    expect(Math.abs(res.midS2x)).toBeGreaterThan(290);
  });

  test("scrubbing replays recorded weather and TOD, keeps worldNight frozen, ducks music only, and holds persist()", async ({ game }) => {
    await startDriving(game);

    // Segment 1: CLEAR midday (tod = 13, wet = 0)
    await game.eval(() => {
      __T.save.todMode = 2;
      __T.save.tod = 13;
      __T.save.weatherMode = 1;
      __T.weatherSet(1, false);
      __T.WTH.wet = 0;
      __T.applyWeather();
      __T.applyDayNight();
    });
    await recordDrive(game, 2, true);

    // Segment 2: RAIN night (tod = 22.5, wet = 1)
    await game.eval(() => {
      __T.save.tod = 22.5;
      __T.save.weatherMode = 3;
      __T.weatherSet(3, false);
      __T.WTH.wet = 1;
      __T.applyWeather();
      __T.applyDayNight();
    });
    await recordDrive(game, 2, true);

    const check = await game.eval(() => {
      const liveNight = __T.worldNight;
      const liveTod = __T.save.tod;
      const liveWet = __T.WTH.wet;
      const liveRough = [...__T.ROAD_MATS][0].roughness;
      const lsBefore = localStorage.getItem(__T.SAVE_KEY);

      __T.pauseOn();
      __T.replayEnter("PAUSE");
      const musicInReplay = __T.musicWant();

      // Scrub to start (CLEAR midday)
      __T.replaySeek(0.05);
      const atStart = {
        rplTod: __T.RPL.tod,
        saveTod: __T.save.tod,
        wClear: __T.WTH.w[0],
        wRain: __T.WTH.w[2],
        wet: __T.WTH.wet,
        rough: [...__T.ROAD_MATS][0].roughness,
        fogFar: __T.scene.fog.far,
        lamp: __T.lampFactor,
        worldNight: __T.worldNight,
      };

      // Try calling persist() in REPLAY and in nested REPLAY -> PHOTO: must NOT touch localStorage
      __T.save.cr += 12345;
      __T.persist();
      const lsDuringReplay = localStorage.getItem(__T.SAVE_KEY);
      __T.photoEnter();
      __T.persist();
      const lsDuringNestedPhoto = localStorage.getItem(__T.SAVE_KEY);
      __T.photoExit();
      __T.save.cr -= 12345;

      // Scrub to end (RAIN night)
      __T.replaySeek(0.95);
      const atEnd = {
        rplTod: __T.RPL.tod,
        saveTod: __T.save.tod,
        wClear: __T.WTH.w[0],
        wRain: __T.WTH.w[2],
        wet: __T.WTH.wet,
        rough: [...__T.ROAD_MATS][0].roughness,
        fogFar: __T.scene.fog.far,
        lamp: __T.lampFactor,
        worldNight: __T.worldNight,
      };

      __T.replayExit();
      return {
        liveNight,
        liveTod,
        liveWet,
        liveRough,
        musicInReplay,
        atStart,
        atEnd,
        lsUnchangedReplay: lsDuringReplay === lsBefore,
        lsUnchangedNestedPhoto: lsDuringNestedPhoto === lsBefore,
        afterExit: {
          tod: __T.save.tod,
          wet: __T.WTH.wet,
          worldNight: __T.worldNight,
          rough: [...__T.ROAD_MATS][0].roughness,
        },
      };
    });

    // Ducked music only: volume 0.6 during REPLAY
    expect(check.musicInReplay).not.toBeNull();
    expect(check.musicInReplay[1]).toBeCloseTo(0.6, 5);

    // worldNight never flips when scrubbing across dusk
    expect(check.atStart.worldNight).toBe(check.liveNight);
    expect(check.atEnd.worldNight).toBe(check.liveNight);

    // Start of clip is dry clear midday; end is wet rainy night; save.tod never mutates during replay
    expect(check.atStart.rplTod).toBeCloseTo(13, 1);
    expect(check.atStart.saveTod).toBeCloseTo(check.liveTod, 5);
    expect(check.atStart.wClear).toBeGreaterThan(0.9);
    expect(check.atStart.wet).toBeLessThan(0.05);
    expect(check.atStart.rough).toBeGreaterThan(0.9);
    expect(check.atStart.lamp).toBeLessThan(0.1);

    expect(check.atEnd.rplTod).toBeCloseTo(22.5, 1);
    expect(check.atEnd.saveTod).toBeCloseTo(check.liveTod, 5);
    expect(check.atEnd.wRain).toBeGreaterThan(0.9);
    expect(check.atEnd.wet).toBeGreaterThan(0.95);
    expect(check.atEnd.rough).toBeLessThan(0.35);
    expect(check.atEnd.lamp).toBeGreaterThan(0.9);
    expect(check.atEnd.fogFar).toBeLessThan(check.atStart.fogFar);

    // persist() held in REPLAY and REPLAY -> PHOTO
    expect(check.lsUnchangedReplay).toBe(true);
    expect(check.lsUnchangedNestedPhoto).toBe(true);

    // Live world restored on exit
    expect(check.afterExit.tod).toBeCloseTo(check.liveTod, 5);
    expect(check.afterExit.wet).toBeCloseTo(check.liveWet, 5);
    expect(check.afterExit.worldNight).toBe(check.liveNight);
    expect(check.afterExit.rough).toBeCloseTo(check.liveRough, 5);
  });

  test("REPLAY <-> PHOTO round-trip restores world state bit-for-bit and 15 visits leak zero DOM nodes", async ({ game, page }) => {
    await startDriving(game);
    await recordDrive(game, 3, true);

    const snap = () =>
      game.eval(() => ({
        P: [__T.P.x, __T.P.y, __T.P.z, __T.P.h, __T.P.vx, __T.P.vz],
        pcPos: __T.pc.G.position.toArray(),
        pcRot: [__T.pc.G.rotation.x, __T.pc.G.rotation.y, __T.pc.G.rotation.z],
        traffic: __T.TRAFFIC.map((t) => [t.c.G.visible, t.c.G.position.x, t.c.G.position.z]),
        wth: { cur: __T.WTH.cur, next: __T.WTH.next, t: __T.WTH.t, w: __T.WTH.w.slice(), wet: __T.WTH.wet },
        tod: __T.save.tod,
        worldNight: __T.worldNight,
        saveJson: JSON.stringify(__T.save),
      }));

    await game.key("Escape");
    await game.waitState("PAUSE");
    const before = await snap();

    // Enter REPLAY from Pause menu button
    await page.locator("#pReplay").click();
    await game.waitState("REPLAY");
    await expect(page.locator("#replay")).toBeVisible();
    await expect(page.locator("#hud")).toBeHidden();

    // Cycle all 4 PR 1 cameras (HELICOPTER -> LOW WHEEL -> HOOD -> FREE ORBIT)
    const camNames = [await page.locator("#rpCam").textContent()];
    for (let i = 0; i < 3; i++) {
      await page.locator("#rpCam").click();
      camNames.push(await page.locator("#rpCam").textContent());
    }
    expect(camNames).toEqual(["HELICOPTER", "LOW WHEEL", "HOOD", "FREE ORBIT"]);

    // Verify FREE ORBIT drag & wheel change orbitYaw / orbitDist cleanly
    const orbitRes = await game.eval(() => {
      const pad = document.getElementById("rpPad");
      const R = __T.RPL;
      const y0 = R.orbitYaw, d0 = R.orbitDist;
      const send = (type, x) =>
        pad.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: "mouse", clientX: x, clientY: 200, button: 0 }));
      send("pointerdown", 200);
      send("pointermove", 260);
      send("pointerup", 260);
      pad.dispatchEvent(new WheelEvent("wheel", { deltaY: -180, cancelable: true }));
      return { yawChanged: R.orbitYaw !== y0, distChanged: R.orbitDist !== d0, ptrLeft: R.ptr.size };
    });
    expect(orbitRes).toEqual({ yawChanged: true, distChanged: true, ptrLeft: 0 });

    // Cycle playback speed and scrub to 40%
    await page.locator("#rpSpd").click();
    await expect(page.locator("#rpSpd")).toHaveText("2×");
    await game.eval(() => {
      __T.RPL.playing = false;
      __T.replaySeek(0.4);
    });
    const playTBeforePhoto = await game.eval(() => __T.RPL.playT);

    // Handoff REPLAY -> PHOTO via PHOTO button
    await page.locator("#rpPhoto").click();
    await game.waitState("PHOTO");
    await expect(page.locator("#photo")).toBeVisible();
    await expect(page.locator("#replay")).toBeHidden();
    await game.eval(() => {
      __T.photoLookSet(1);
      __T.photoTrafficSet(false);
    });

    // Exit PHOTO -> returns to paused REPLAY at identical playT
    await game.key("Escape");
    await game.waitState("REPLAY");
    await expect(page.locator("#replay")).toBeVisible();
    const afterPhoto = await game.eval(() => ({
      playing: __T.RPL.playing,
      playT: __T.RPL.playT,
    }));
    expect(afterPhoto.playing).toBe(false);
    expect(afterPhoto.playT).toBeCloseTo(playTBeforePhoto, 6);

    // Exit REPLAY -> returns to PAUSE with exact world state restored
    await game.key("Escape");
    await game.waitState("PAUSE");
    await expect(page.locator("#pause")).toBeVisible();
    const after = await snap();
    expect(after).toEqual(before);

    // 15 repeated open/close replay cycles must leak zero DOM nodes
    const domCheck = await game.eval(() => {
      const start = document.querySelectorAll("*").length;
      for (let i = 0; i < 15; i++) {
        __T.replayEnter("PAUSE");
        __T.replaySeek((i % 5) / 4);
        __T.replayExit();
      }
      return { start, end: document.querySelectorAll("*").length };
    });
    expect(domCheck.end).toBe(domCheck.start);
  });

  test("post-race WATCH REPLAY keeps race rivals visible during replay and cleans them up when #result closes", async ({ game, page }) => {
    await startDriving(game);

    // Start the first race event (which spawns 3 AI rivals), drive >= 2 s, then trigger finish screen
    const setup = await game.eval(() => {
      const race = __T.EVENTS.find((e) => e.type === "race");
      __T.startEvent(race);
      __T.keys.w = true;
      for (let i = 0; i < 45; i++) __T.driveUpdate(0.05);
      __T.keys.w = false;
      const aiCount = __T.ev && __T.ev.ai ? __T.ev.ai.length : 0;
      __T.finishEvent(2.25);
      __T.showResult();
      return {
        aiCount,
        resRivalsLen: __T.resRivals.length,
        rivalsHiddenOnResult: __T.resRivals.every((m) => !m.G.visible),
      };
    });
    await game.waitState("RESULT");
    expect(setup.aiCount).toBeGreaterThan(0);
    expect(setup.resRivalsLen).toBe(setup.aiCount);
    expect(setup.rivalsHiddenOnResult).toBe(true);
    await expect(page.locator("#rReplay")).toBeVisible();

    // Open WATCH REPLAY from #result
    await page.locator("#rReplay").click();
    await game.waitState("REPLAY");
    const inReplay = await game.eval(() => {
      __T.replaySeek(0.5);
      return {
        replayRivalsLen: __T.RPL.rivals.length,
        anyVisible: __T.RPL.rivals.some((m) => m && m.G && m.G.visible),
      };
    });
    expect(inReplay.replayRivalsLen).toBe(setup.aiCount);
    expect(inReplay.anyVisible).toBe(true);

    // Exit replay back to #result, then click CONTINUE (#rOk) -> rivals cleaned up and hidden
    await game.key("Escape");
    await game.waitState("RESULT");
    await expect(page.locator("#result")).toBeVisible();
    await page.locator("#rOk").click();
    await game.waitState("DRIVE");

    const afterClose = await game.eval(() => ({
      resRivalsLen: __T.resRivals.length,
      rplRivalsLen: __T.RPL.rivals.length,
    }));
    expect(afterClose).toEqual({ resRivalsLen: 0, rplRivalsLen: 0 });
  });

  test("cloud sync never uploads during REPLAY (pending timer or visibilitychange) and syncs live save on exit", async ({ game, page }) => {
    await page.addInitScript(() => {
      const K = "__fakeCloud";
      const st = () =>
        JSON.parse(localStorage.getItem(K) || "null") || {
          docs: {},
          user: null,
          puts: 0,
          acct: { uid: "u1", name: "Jo", email: "jo@example.com" },
        };
      const keep = (s) => localStorage.setItem(K, JSON.stringify(s));
      window.__cloudGap = 0;
      window.__cloudAdapter = {
        init() {
          return Promise.resolve(st().user);
        },
        signIn() {
          const s = st();
          s.user = s.acct;
          keep(s);
          return Promise.resolve(s.user);
        },
        signOut() {
          const s = st();
          s.user = null;
          keep(s);
          return Promise.resolve();
        },
        get: (uid) => Promise.resolve(st().docs[uid] || null),
        put(uid, data, rev) {
          const s = st();
          const cur = s.docs[uid] || null;
          if (((cur && cur.rev) || 0) !== rev) return Promise.resolve({ ok: false, doc: cur });
          s.docs[uid] = Object.assign({}, data, { rev: rev + 1, at: Date.now() });
          s.puts++;
          keep(s);
          return Promise.resolve({ ok: true, rev: rev + 1 });
        },
      };
    });

    await game.open();
    await page.locator("#gCloud").click();
    await expect(page.locator("#cloud")).toBeVisible();
    await page.locator("#clIn").click();
    await expect.poll(() => game.eval(() => __T.CL.st)).toBe("synced");
    await game.key("Escape");
    await game.driveOut();
    await game.park();

    // Record midday (13.0) then dusk (21.5)
    await game.eval(() => {
      __T.save.todMode = 2;
      __T.save.tod = 13;
      __T.applyDayNight();
    });
    await recordDrive(game, 1.5, true);
    await game.eval(() => {
      __T.save.tod = 21.5;
      __T.applyDayNight();
    });
    await recordDrive(game, 1.5, true);

    const during = await game.eval(async () => {
      const readCloud = () => JSON.parse(localStorage.getItem("__fakeCloud") || "null");
      // Make a real live save change and arm CL.timer right before entering REPLAY
      __T.save.cr += 777;
      const expectedCr = __T.save.cr;
      __T.persist();
      const hadTimer = !!__T.CL.timer;
      const putsBefore = readCloud().puts;

      __T.pauseOn();
      __T.replayEnter("PAUSE");
      __T.replaySeek(0.05); // scrub back to tod = 13.0
      const rplTod = __T.RPL.tod;
      const liveTod = __T.save.tod;

      // Trigger both a timer-style clSync() and a visibilitychange while hidden
      await __T.clSync();
      const putsAfterSyncCall = readCloud().puts;

      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      const putsAfterHidden = readCloud().puts;
      const replayDue = __T.CL.replayDue;

      __T.replayExit();
      return { expectedCr, hadTimer, putsBefore, rplTod, liveTod, putsAfterSyncCall, putsAfterHidden, replayDue };
    });

    expect(during.hadTimer).toBe(true);
    expect(during.rplTod).toBeCloseTo(13, 1);
    expect(during.liveTod).toBeCloseTo(21.5, 4);
    expect(during.putsAfterSyncCall).toBe(during.putsBefore);
    expect(during.putsAfterHidden).toBe(during.putsBefore);
    expect(during.replayDue).toBe(2);

    // Exiting replay must flush the deferred sync with live progress & live tod (never scrubbed 13.0)
    await expect
      .poll(() => game.eval(() => JSON.parse(localStorage.getItem("__fakeCloud") || "null").puts))
      .toBe(during.putsBefore + 1);
    const uploaded = await game.eval(() => {
      const doc = JSON.parse(localStorage.getItem("__fakeCloud") || "null").docs.u1;
      return JSON.parse(doc.save);
    });
    expect(uploaded.cr).toBe(during.expectedCr);
    expect(uploaded.tod).toBeCloseTo(21.5, 4);
  });

  test("uneven frame times (1/60 and 1/30) stamp exact capture times and replay smoothly without sawtooth shake", async ({ game }) => {
    await startDriving(game);

    const res = await game.eval(() => {
      __T.replayReset();
      const P = __T.P;
      const h0 = P.h;
      const fx = Math.sin(h0), fz = Math.cos(h0);
      const speed = 40; // 144 km/h where a 16.7 ms timestamp offset would cause ~0.67 m sawtooth
      // Alternate uneven frame steps (1/30, 1/30, 1/60) so RPL.acc crosses 50 ms with varying leftovers (0 ms vs 16.7 ms)
      const pattern = [1 / 30, 1 / 30, 1 / 60];
      __T.keys.w = true;
      for (let i = 0; i < 90; i++) {
        const dt = pattern[i % pattern.length];
        P.h = h0;
        P.r = 0;
        P.steer = 0;
        P.vx = fx * speed;
        P.vz = fz * speed;
        __T.driveUpdate(dt);
      }
      __T.keys.w = false;

      // Also verify a single large frame hitch (dt = 0.12 s) never writes duplicate poses under different timestamps
      const lenBeforeHitch = __T.RPL.len;
      P.h = h0;
      P.vx = fx * speed;
      P.vz = fz * speed;
      __T.driveUpdate(0.12);
      const addedByHitch = __T.RPL.len - lenBeforeHitch;

      // Sample replayed positions at evenly spaced playT (every 0.025 s) in the middle of the clip
      __T.pauseOn();
      __T.replayEnter("PAUSE");
      const b = __T.replayBounds();
      const tStart = b.t0 + 0.25;
      const tEnd = b.t0 + 1.5;
      const stepT = 0.025;
      const pts = [];
      for (let t = tStart; t <= tEnd + 1e-6; t += stepT) {
        __T.replayApplyAt(t, 0);
        pts.push([__T.RPL.curSample.x, __T.RPL.curSample.z]);
      }
      __T.replayExit();

      const steps = [];
      for (let i = 1; i < pts.length; i++) {
        steps.push(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      }
      const mean = steps.reduce((a, v) => a + v, 0) / steps.length;
      const maxDev = Math.max(...steps.map((s) => Math.abs(s - mean)));
      return { mean, maxDev, addedByHitch, sampleCount: pts.length };
    });

    expect(res.addedByHitch).toBe(1);
    expect(res.mean).toBeGreaterThan(0.9);
    expect(res.mean).toBeLessThan(1.1);
    // Smooth constant step within a few cm (old bug produced ~0.5-0.7 m sawtooth spikes)
    expect(res.maxDev).toBeLessThan(0.05);
  });

  test("paused replay freezes scenery clocks and DOM writes, and hides/restores the time-trial ghost car", async ({ game }) => {
    await startDriving(game);

    // Start a time trial with a recorded ghost so GH.m and #evGhost are visible before entering replay
    const tt = await game.eval(() => {
      const E = __T.EVENTS.find((e) => e.type === "tt");
      const pts = [];
      for (let i = 0; i < 60; i++) {
        const p = __T.edgePos(E.route, Math.min(E.route.len, i * 6));
        pts.push(+p.x.toFixed(1), +p.z.toFixed(1), +Math.atan2(p.dx, p.dz).toFixed(2), +(i * 6).toFixed(1));
      }
      __T.save.ghostOn = true;
      __T.save.ghost[E.id] = { c: __T.curId, t: 30, d: pts };
      __T.startEvent(E);
      __T.keys.w = true;
      for (let i = 0; i < 40; i++) __T.driveUpdate(0.05);
      __T.keys.w = false;
      __T.pauseOn();
      return {
        ghostVisBefore: !!(__T.GH.m && __T.GH.m.G && __T.GH.m.G.visible),
        evGhostVisBefore: !document.getElementById("evGhost").classList.contains("hide"),
        sceneryBefore: {
          seaT: __T.seaT,
          grassT: __T.grassT.value,
          skyClock: __T.skyClock,
          fishT: __T.fishT,
          boats: __T.BOATS.filter((b) => b.move).map((b) => [b.a, b.x, b.z]),
        },
      };
    });
    expect(tt.ghostVisBefore).toBe(true);
    expect(tt.evGhostVisBefore).toBe(true);

    // Enter REPLAY: ghost & #evGhost must hide; while paused, scenery clocks & #replay DOM must not mutate
    await game.eval(() => {
      __T.replayEnter("PAUSE");
      __T.replayTogglePlay(); // pause replay
    });
    await game.waitState("REPLAY");
    await game.frames(2);

    const pausedCheck = await game.eval(async () => {
      const ghostVisDuring = !!(__T.GH.m && __T.GH.m.G && __T.GH.m.G.visible);
      const evGhostVisDuring = !document.getElementById("evGhost").classList.contains("hide");
      const snap = () => ({
        seaT: __T.seaT,
        grassT: __T.grassT.value,
        skyClock: __T.skyClock,
        fishT: __T.fishT,
        boats: __T.BOATS.filter((b) => b.move).map((b) => [b.a, b.x, b.z]),
      });
      const before = snap();
      let mutations = 0;
      const obs = new MutationObserver((list) => {
        mutations += list.length;
      });
      obs.observe(document.getElementById("replay"), { subtree: true, childList: true, characterData: true, attributes: true });
      for (let i = 0; i < 12; i++) await new Promise((r) => requestAnimationFrame(r));
      obs.disconnect();
      const after = snap();
      // Resume playing briefly so seaT/skyClock advance, then exit and confirm pre-replay scenery is restored
      __T.replayTogglePlay();
      for (let i = 0; i < 8; i++) await new Promise((r) => requestAnimationFrame(r));
      const playedSeaT = __T.seaT;
      __T.replayExit();
      return {
        ghostVisDuring,
        evGhostVisDuring,
        before,
        after,
        mutations,
        playedSeaT,
        ghostVisAfter: !!(__T.GH.m && __T.GH.m.G && __T.GH.m.G.visible),
        evGhostVisAfter: !document.getElementById("evGhost").classList.contains("hide"),
        sceneryAfter: snap(),
      };
    });

    expect(pausedCheck.ghostVisDuring).toBe(false);
    expect(pausedCheck.evGhostVisDuring).toBe(false);
    expect(pausedCheck.after).toEqual(pausedCheck.before);
    expect(pausedCheck.mutations).toBe(0);
    expect(pausedCheck.playedSeaT).toBeGreaterThan(pausedCheck.before.seaT);
    expect(pausedCheck.ghostVisAfter).toBe(true);
    expect(pausedCheck.evGhostVisAfter).toBe(true);
    expect(pausedCheck.sceneryAfter.seaT).toBeCloseTo(pausedCheck.before.seaT, 5);
    expect(pausedCheck.sceneryAfter.grassT).toBeCloseTo(pausedCheck.before.grassT, 5);
    expect(pausedCheck.sceneryAfter.skyClock).toBeCloseTo(pausedCheck.before.skyClock, 5);
    expect(pausedCheck.sceneryAfter.fishT).toBeCloseTo(pausedCheck.before.fishT, 5);
    expect(pausedCheck.sceneryAfter.boats).toEqual(pausedCheck.before.boats);
  });

  // narrow and short at once: the rule for short screens put everything back on one row, which ran off the right edge
  test("every replay control stays on screen and clear of the others on small screens, upright and sideways", async ({ game, page }) => {
    await startDriving(game);
    await recordDrive(game, 2);
    await game.key("Escape");
    await game.waitState("PAUSE");
    await page.locator("#pReplay").click();
    await game.waitState("REPLAY");
    const wrong = {};
    for (const [width, height] of [[480, 320], [533, 320], [560, 360], [568, 320], [640, 360], [667, 375], [320, 480], [320, 568], [360, 640]]) {
      await page.setViewportSize({ width, height });
      const found = await page.evaluate(() => {
        const box = (id) => ({ id, r: document.getElementById(id).getBoundingClientRect() });
        const all = ["rpExit", "rpPlay", "rpScrub", "rpTime", "rpSpd", "rpCam", "rpPhoto"].map(box), out = [];
        for (const { id, r } of all) if (r.width < 1 || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(id + " off screen");
        all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
          if (a.r.left < b.r.right - 1 && a.r.right > b.r.left + 1 && a.r.top < b.r.bottom - 1 && a.r.bottom > b.r.top + 1) out.push(a.id + " over " + b.id);
        }));
        return out;
      });
      if (found.length) wrong[width + "x" + height] = found;
    }
    expect(wrong).toEqual({});
  });

  // 9.97 s was padded as a one-digit number and then rounded up to 10.0: "0:010.0"
  test("the replay's clock never shows an extra digit when tenths round up to ten seconds", async ({ game, page }) => {
    await startDriving(game);
    await recordDrive(game, 12, false);
    await game.key("Escape");
    await game.waitState("PAUSE");
    await page.locator("#pReplay").click();
    await game.waitState("REPLAY");
    const shown = await game.eval(() => {
      const R = __T.RPL, at = (k) => R.t[(R.head - 1 - k + R.cap) % R.cap], dur = at(0) - at(R.len - 1), bar = document.getElementById("rpScrub");
      R.playing = false;
      return [9.9, 9.975, 10.1].map((s) => {
        bar.value = String(Math.round((s / dur) * 1000));
        bar.dispatchEvent(new Event("input"));
        return document.getElementById("rpTime").textContent.split(" / ")[0];
      });
    });
    expect(shown).toEqual(["0:09.9", "0:10.0", "0:10.1"]);
  });

  for (const vp of [
    { name: "desktop", width: 1280, height: 720, landscapeBar: true },
    { name: "phone portrait", width: 390, height: 844, landscapeBar: false },
    { name: "phone landscape", width: 844, height: 390, landscapeBar: true },
  ]) {
    test(`replay director UI fits ${vp.name} (${vp.width}x${vp.height}) with >=44px touch targets and zero overlap`, async ({ game, page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await startDriving(game);
      await recordDrive(game, 2, true);
      await game.key("Escape");
      await game.waitState("PAUSE");
      await page.locator("#pReplay").click();
      await game.waitState("REPLAY");
      await expect(page.locator("#replay")).toBeVisible();

      const layout = await page.evaluate(() => {
        const bar = document.getElementById("rpBar");
        const barR = bar.getBoundingClientRect();
        const ids = ["rpExit", "rpPlay", "rpSpd", "rpCam", "rpPhoto", "rpScrub"];
        const rects = ids.map((id) => {
          const r = document.getElementById(id).getBoundingClientRect();
          return { id, left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
        });
        const overlaps = [];
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i], b = rects[j];
            if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) {
              overlaps.push([a.id, b.id]);
            }
          }
        }
        const barBtns = ["rpPlay", "rpSpd", "rpCam", "rpPhoto"].map((id) => document.getElementById(id).getBoundingClientRect());
        const sameRow = barBtns.every((r) => Math.abs(r.top - barBtns[0].top) < 4);
        return {
          docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          barOverflowX: bar.scrollWidth > bar.clientWidth + 1,
          barHeight: barR.height,
          allInViewport: rects.every((r) => r.left >= -1 && r.right <= window.innerWidth + 1 && r.top >= -1 && r.bottom <= window.innerHeight + 1),
          minButtonH: Math.min(...rects.map((r) => r.h)),
          minButtonW: Math.min(...rects.filter((r) => r.id !== "rpScrub").map((r) => r.w)),
          overlaps,
          sameRow,
        };
      });

      expect(layout.docOverflowX, `${vp.name} page horizontal overflow`).toBe(false);
      expect(layout.barOverflowX, `${vp.name} replay bar horizontal overflow`).toBe(false);
      expect(layout.allInViewport, `${vp.name} controls inside viewport`).toBe(true);
      expect(layout.overlaps, `${vp.name} overlapping controls`).toEqual([]);
      expect(layout.minButtonH, `${vp.name} touch target height >= 44px`).toBeGreaterThanOrEqual(43.5);
      expect(layout.minButtonW, `${vp.name} touch target width >= 44px`).toBeGreaterThanOrEqual(43.5);
      if (vp.landscapeBar) {
        expect(layout.sameRow, `${vp.name} single compact bottom bar row`).toBe(true);
        expect(layout.barHeight, `${vp.name} compact bar height`).toBeLessThanOrEqual(66);
      }
    });
  }

  test("replay scrubbing, camera switching, and nested Photo Mode PNG capture add zero shader programs, lights, or GPU leaks @webgl", async ({ game }) => {
    await game.open({ render: true });
    await game.driveOut();
    await game.park();

    // Record clear then rain samples before pausing
    await game.eval(() => {
      __T.save.todMode = 2;
      __T.save.tod = 13;
      __T.save.weatherMode = 1;
      __T.weatherSet(1, false);
      __T.WTH.wet = 0;
      __T.applyWeather();
      __T.applyDayNight();
    });
    await recordDrive(game, 1.5, true);
    await game.eval(() => {
      __T.save.weatherMode = 3;
      __T.weatherSet(3, false);
      __T.WTH.wet = 1;
      __T.applyWeather();
      __T.applyDayNight();
    });
    await recordDrive(game, 1.5, true);

    // Pause and wait 8 frames so updateVegetation()'s 6-frame visibility sweep finishes uploading
    // parked-location tiles before snapshotting baseline GPU memory counts.
    await game.key("Escape");
    await game.waitState("PAUSE");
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

    const runReplayAndPhotoPass = async () => {
      await game.eval(() => __T.replayEnter("PAUSE"));
      await game.waitState("REPLAY");
      for (let i = 0; i < 4; i++) {
        await game.eval((idx) => {
          __T.replaySeek(idx / 3);
          __T.replayCamNext(1);
        }, i);
        await game.frames(1);
      }
      const captured = await game.eval(async () => {
        __T.photoEnter();
        const ok = await __T.photoCapture();
        __T.photoExit();
        __T.replayExit();
        return ok;
      });
      expect(captured).toBe(true);
      await game.waitState("PAUSE");
      await game.frames(2);
    };

    // Pass 1: proves first-ever entry adds zero shader programs, zero lights, zero scene geometries, and zero textures.
    // (The camera moves along the recorded track, so Three.js lazily uploads pre-existing island tiles seen for the first time.)
    const beforeFirst = await snapshot();
    await runReplayAndPhotoPass();
    const afterFirst = await snapshot();
    expect(afterFirst.programs, "shader programs compiled on first replay & photo pass").toBe(beforeFirst.programs);
    expect(afterFirst.lights, "scene light count on first replay & photo pass").toBe(beforeFirst.lights);
    expect(afterFirst.sceneGeos, "scene & env-map geometry count on first replay & photo pass").toBe(beforeFirst.sceneGeos);
    expect(afterFirst.textures, "GPU texture count on first replay & photo pass").toBe(beforeFirst.textures);

    // Pass 2: programs, lights, scene geometries and textures stay exactly flat. GPU geometries may still rise by one or
    // two: three.js uploads a geometry that already exists the first time it is drawn, and on Linux CI one tile reached
    // the view only on the second pass. The scene's own geometry count above stays exact, so nothing new was built, and
    // four passes run locally stayed flat after the first (582, 634, 634, 634, 634); a leak would grow every pass.
    await runReplayAndPhotoPass();
    const afterSecond = await snapshot();
    expect(afterSecond.programs, "shader programs compiled on second replay & photo pass").toBe(afterFirst.programs);
    expect(afterSecond.lights, "scene light count on second replay & photo pass").toBe(afterFirst.lights);
    expect(afterSecond.sceneGeos, "scene & env-map geometry count on second replay & photo pass").toBe(afterFirst.sceneGeos);
    expect(afterSecond.geometries - afterFirst.geometries, "GPU geometries first drawn on the second replay & photo pass").toBeGreaterThanOrEqual(0);
    expect(afterSecond.geometries - afterFirst.geometries, "GPU geometries first drawn on the second replay & photo pass").toBeLessThanOrEqual(2);
    expect(afterSecond.textures, "GPU texture count on second replay & photo pass").toBe(afterFirst.textures);
    expect(afterSecond.calls, "draw calls stay within budget").toBeLessThan(600);
  });
});
