// Falling rain: drawn when it rains and only outside, at one draw call, still in a photo. Before, RAIN changed the sky, the
// road and the sound, but nothing fell (noticed in a review video, 30 Dec 2026).
const { test, expect } = require("./support/game");

const setWeather = (game, mode) => game.eval((mode) => { __T.save.weatherMode = mode; __T.weatherSet(mode, false); }, mode);
const rain = (game) => game.eval(() => { const R = __T.RAIN; return { on: R.m.material.visible, t: R.t, shift: R.U.uShift.value.toArray(), alpha: R.U.uA.value, drops: R.m.geometry.drawRange.count / 6, near: R.U.uNear.value, speed: R.vel.length() }; });

test("it falls in RAIN and in no other weather, as strong as the rain you hear", async ({ game }) => {
  await game.open();
  await game.driveOut();
  for (const [mode, name] of [[1, "CLEAR"], [2, "OVERCAST"], [4, "FOG"]]) {
    await setWeather(game, mode);
    await game.frames(2);
    expect((await rain(game)).on, name).toBe(false);
  }
  await setWeather(game, 3);
  await game.frames(2);
  const a = await rain(game);
  expect(a.on).toBe(true);
  expect(a.alpha).toBeGreaterThan(0.4);
  await game.frames(3);
  expect((await rain(game)).t, "it moves").toBeGreaterThan(a.t);
  // half way in from overcast it is lighter
  const half = await game.eval(async () => { const T = __T; T.save.weatherMode = 0; Object.assign(T.WTH, { cur: 1, next: 2, t: 0.55, dur: 1e6 }); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return T.RAIN.U.uA.value; });
  expect(half).toBeGreaterThan(0);
  expect(half).toBeLessThan(a.alpha);
});

test("not in the garage, nor in the dealership", async ({ game }) => {
  await game.open();
  await setWeather(game, 3);
  await game.frames(2);
  expect((await rain(game)).on, "garage").toBe(false);
  await game.eval(() => __T.openDealer());
  await game.waitState("DEALER");
  await game.frames(2);
  expect((await rain(game)).on, "dealership").toBe(false);
});

test("a photo holds the drops still, and a jump across the island isn't taken for speed", async ({ game }) => {
  await game.open();
  await game.driveOut();
  await setWeather(game, 3);
  await game.frames(3);
  await game.eval(() => { __T.P.x += 300; __T.P.vx = __T.P.vz = 0; __T.snapCam(); });
  await game.frames(1);
  expect((await rain(game)).speed).toBeLessThan(60);
  await game.eval(() => document.getElementById("chPhoto").click());
  await game.waitState("PHOTO");
  await game.frames(2);
  const a = await rain(game);
  await game.frames(5);
  const b = await rain(game);
  expect(a.on, "rain in the photo").toBe(true);
  expect(b.t).toBe(a.t);
});

test("one draw call, and fewer drops on SMOOTH", async ({ game }) => {
  await game.open();
  const n = await game.eval(() => [0, 1, 2].map((g) => { const was = __T.save.gfx; __T.save.gfx = g; const d = __T.rainDrops(); __T.save.gfx = was; return d; }));
  expect(n[2]).toBeLessThan(n[0]);
  expect(n[0]).toBeLessThan(n[1]);
  expect(await game.eval(() => { const g = __T.RAIN.m.geometry; return g.index.count / 6; }), "room for the most").toBeGreaterThanOrEqual(n[1]);
});

test("you can see it, outside the car and never in the cabin @webgl", async ({ game }) => {
  test.setTimeout(240_000);
  await game.open({ render: true });
  await game.driveOut();
  await setWeather(game, 3);
  await game.eval(() => { __T.save.todMode = 1; __T.save.tod = 12; });
  // the same frame with and without the rain: how much of the picture changes, in all and on the car's inside
  const seen = () => game.eval(() => {
    const T = __T, r = T.renderer, gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, m = T.RAIN.m.material;
    const draw = (on) => { m.visible = on; (r.__draw || r.render).call(r, T.scene, T.camera); const calls = r.info.render.calls, a = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a); return { a, calls }; };
    const wet = draw(true), dry = draw(false);
    m.visible = true;
    const inside = T.pc.inside.visible;
    T.pc.inside.visible = false;
    const noCabin = draw(false).a;
    T.pc.inside.visible = inside;
    let changed = 0, cabin = 0, cabinWet = 0;
    const d = (p, q, i) => Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]);
    for (let i = 0; i < wet.a.length; i += 4) {
      const c = d(wet.a, dry.a, i) > 15, k = d(dry.a, noCabin, i) > 40;
      changed += c; cabin += k; cabinWet += c && k;
    }
    return { pct: (changed / (w * h)) * 100, cabinPct: (cabin / (w * h)) * 100, cabinWetPct: cabin ? (cabinWet / cabin) * 100 : 0, calls: wet.calls - dry.calls };
  });
  await game.frames(3);
  const chase = await seen();
  expect(chase.calls).toBe(1);
  expect(chase.pct, "% of the picture").toBeGreaterThan(0.5);
  expect(chase.pct, "% of the picture: it mustn't hide the road").toBeLessThan(12);
  for (let i = 0; i < 6 && (await game.eval(() => __T.camMode)) !== 3; i++) { await game.eval(() => document.getElementById("chCam").click()); await game.frames(1); }
  await game.frames(3);
  const cockpit = await seen();
  test.info().annotations.push({ type: "rain in the picture", description: JSON.stringify({ chase, cockpit }) });
  expect(cockpit.pct, "% of the picture, from the cockpit").toBeGreaterThan(0.2);
  expect(cockpit.cabinPct, "the cabin is in the picture").toBeGreaterThan(10);
  expect(cockpit.cabinWetPct, "% of the cabin with rain on it").toBeLessThan(0.5);
});
