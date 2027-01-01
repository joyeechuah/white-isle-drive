const { test, expect } = require("./support/game");

for (const density of [1, 2]) {
  test(`Auto lowers render scale at ${density}x and recovers when frames improve`, async ({ game, page }) => {
    await page.addInitScript(density => {
      Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: density });
    }, density);
    await game.open({ save: { v: 3, gfx: 0 } });
    const scales = await game.eval(() => {
      const T = __T, ratio = () => T.renderer.getPixelRatio();
      const advance = (hz, seconds) => {
        for (let i = 0; i < hz * seconds; i++) T.adaptRes(1 / hz);
        return ratio();
      };
      const initial = ratio();
      // only the frame times below count: real ones from a computer at about 30 fps, measured just before, made the
      // first trial look fruitless
      T.RES.frames.length = 0; T.RES.elapsed = 0;
      // Model a GPU-bound scene: the frame time improves at each lower resolution.
      for (let seconds = 0; seconds < 20;) {
        const dt = .04 * ratio();
        T.adaptRes(dt);
        seconds += dt;
      }
      const slow = ratio(), recovered = advance(60, 22);
      const settings = document.getElementById("pGfx");
      settings.click();
      const sharp = advance(24, 18);
      settings.click();
      const smooth = advance(24, 18);
      return { initial, slow, recovered, sharp, smooth };
    });
    expect(scales).toEqual({ initial: density, slow: .75, recovered: density, sharp: density, smooth: 1 });
  });
}

test("changing graphics quality preserves a paused test drive's paint and pose", async ({ game }) => {
  await game.open({ save: { v: 3, gfx: 1 } });
  const result = await game.eval(() => {
    const T = __T, rental = T.CARS.find(car => !T.save.owned.includes(car.id));
    T.openDealer(rental.id);
    document.querySelector("#dSw button:last-child").click();
    T.startTestDrive(rental.id);
    T.pauseOn();
    const old = T.pc;
    old.inside.visible = true;
    old.shell.visible = old.glass.visible = false;
    old.blurOn = true;
    old.wheels[0].rotation.x = .7;
    old.wheels[0].parent.position.y += .04;
    old.wheels[0].userData.blur.visible = true;
    old.wheels[0].userData.spokes.forEach(spoke => { spoke.visible = false; });
    old.front[0].rotation.y = .3;
    const appearance = car => ({
      paint: car.bodyM.color.getHex(),
      cockpit: [car.inside.visible, car.shell.visible, car.glass.visible],
      wheel: [car.wheels[0].rotation.x, car.wheels[0].parent.position.y, car.front[0].rotation.y],
      blur: [car.blurOn, car.wheels[0].userData.blur.visible, ...car.wheels[0].userData.spokes.map(spoke => spoke.visible)]
    });
    const before = appearance(old);
    T.save.gfx = 2;
    T.rebuildCarModels();
    return { rebuilt: T.pc !== old, before, after: appearance(T.pc), ownedPaint: T.save.paint[rental.id] };
  });
  expect(result.rebuilt).toBe(true);
  expect(result.after).toEqual(result.before);
  expect(result.ownedPaint).toBeUndefined();
});

test("resizing picks up the screen's current pixel density", async ({ game }) => {
  await game.open({ save: { v: 3, gfx: 1 } });
  const sizes = await game.eval(() => [2, 1].map(density => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: density });
    window.dispatchEvent(new Event("resize"));
    return [__T.renderer.getPixelRatio(), __T.renderer.domElement.width];
  }));
  expect(sizes).toEqual([[2, 2560], [1, 1280]]);
});

test("a photo taken immediately after orbiting uses the new camera's sky position", async ({ game }) => {
  await game.open();
  await game.driveOut();
  const centred = await game.eval(async () => {
    const T = __T;
    T.photoEnter();
    const sky = T.scene.children.find(object => object.geometry?.parameters?.radius === 3800);
    const render = T.renderer.render;
    let matches;
    T.renderer.render = (_, camera) => { matches = sky.position.equals(camera.position); };
    T.PH.yaw += 1;
    const capture = T.photoCapture();
    T.renderer.render = render;
    await capture;
    return matches;
  });
  expect(centred).toBe(true);
});

// A phone held back by its processor (or by battery saving) runs no faster at a lower scale: the trial is undone,
// so the picture stays sharp instead of sliding to the lowest scale (a phone video showed 20 fps throughout, blurry)
test("Auto restores sharpness after an ineffective trial and ignores isolated stalls", async ({ game, page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 }));
  await game.open({ save: { v: 3, gfx: 0 } });
  const result = await game.eval(() => {
    const T = __T, ratio = () => T.renderer.getPixelRatio(), sampled = new Set();
    for (let i = 0; i < 1500; i++) { T.adaptRes(i % 11 === 10 ? .1 : .022); sampled.add(ratio()); }
    const trial = new Set();
    for (let i = 0; i < 600; i++) { T.adaptRes(1 / 24); trial.add(ratio()); }
    return { spikes: [...sampled], trial: [...trial], end: ratio() };
  });
  expect(result.spikes).toEqual([2]);
  expect(result.trial).toContain(1.75);
  expect(result.end).toBe(2);
});

// Jo Yee's bug hunt, 2 Jan 2027: AUTO tries the sharper picture again for 3 s in every 33, and the sea's reflection and the
// motion blur came and went with it, so near the coast the water changed colour each time
test("at the edge of its speed a computer gives the sea's reflection up once, and doesn't switch it on and off", async ({ game }) => {
  await game.open({ save: { v: 3, gfx: 0 } });
  const r = await game.eval(() => {
    const T = __T, out = {};
    const on = () => T.seaReflectionSize(T.save.gfx, false, T.resLow()) > 0;
    // ms a frame: the pixels' share, which falls with the scale, the rest, and the reflection's own
    const play = (seconds, pixels, rest, mirror) => {
      let was = on(), changes = 0, t = 0;
      while (t < seconds) {
        const k = T.renderer.getPixelRatio() / T.PR_MAX, dt = (pixels * k * k + rest + (was ? mirror : 0)) / 1000;
        T.adaptRes(dt); t += dt;
        if (on() !== was) { was = !was; changes++; }
      }
      return { changes, on: was, scale: T.renderer.getPixelRatio() / T.PR_MAX };
    };
    const fresh = () => { T.resetResolutionSample(); };
    fresh(); out.edge = play(600, 20, 6, 7);
    // GRAPHICS pressed round to AUTO again: a new try
    for (let i = 0; i < 3; i++) document.getElementById("pGfx").click();
    out.again = on();
    fresh(); out.fast = play(120, 8, 4, 2);
    // held back by its processor: the step down doesn't help, so nothing is taken away for it
    fresh(); out.cpu = play(40, .2, 30, .2);
    return out;
  });
  test.info().annotations.push({ type: "reflection", description: JSON.stringify(r) });
  expect(r.edge.changes, "times the reflection came or went in 10 minutes").toBe(1);
  expect(r.edge.on).toBe(false);
  expect(r.edge.scale, "without it the full picture runs").toBe(1);
  expect(r.again, "after GRAPHICS is changed").toBe(true);
  expect(r.fast).toEqual({ changes: 0, on: true, scale: 1 });
  expect(r.cpu.on, "a step down that didn't help").toBe(true);
});
