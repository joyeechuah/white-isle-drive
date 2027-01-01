// The reflection in the sea and the motion blur come into use on the road. Everything else is built while the game loads,
// so that nothing stalls the first drive; these two built four programs at the first sight of the sea and the first 80 km/h
const { test, expect } = require("./support/game");
test.use({ viewport: { width: 900, height: 420 }, deviceScaleFactor: 1 });

test("the first sight of the sea and the first fast drive build no new programs @webgl", async ({ game }) => {
  await game.open({ render: true, path: "/index.html?scale=1", save: { assist: false, gfx: 1, todMode: 2, tod: 13, weatherMode: 1 } });
  await game.driveOut();
  await game.frames(8);
  const count = () => game.eval(() => __T.renderer.info.programs.length);
  const before = await count();
  // to the water's edge, looking out
  await game.eval(() => {
    const T = __T,
      P = T.P;
    let best = null;
    for (const e of T.EDGES)
      for (let s = 0.1; s < 1; s += 0.2) {
        const q = T.edgePos(e, e.len * s),
          v = Math.hypot(q.x, q.z);
        if (!best || v > best.v) best = { v, x: q.x, z: q.z };
      }
    let { x, z } = best;
    for (let d = 0; d < 400 && T.surfH(x, z) > 0.8; d += 2) {
      x = best.x * (1 + d / best.v);
      z = best.z * (1 + d / best.v);
    }
    P.x = x;
    P.z = z;
    P.h = Math.atan2(x, z);
    P.vx = P.vz = 0;
    for (let i = 0; i < 10; i++) T.driveUpdate(1 / 60);
  });
  await game.frames(8);
  expect(await count(), "programs after looking at the sea").toBe(before);
  // and along the motorway at 200 km/h
  await game.eval(() => {
    const T = __T,
      P = T.P,
      e = T.EDGES.filter((e) => e.type === "highway").sort((a, b) => b.len - a.len)[0],
      q = T.edgePos(e, e.len * 0.3);
    P.x = q.x;
    P.z = q.z;
    T.resetToRoad(false);
    P.h = Math.atan2(q.dx, q.dz);
    window.__go = setInterval(() => {
      P.vx = (Math.sin(P.h) * 200) / 3.6;
      P.vz = (Math.cos(P.h) * 200) / 3.6;
    }, 4);
  });
  await game.frames(8);
  // the blurred edges of the picture, taken in the frame they are drawn in. The copy of the screen failed: they were black
  const edges = await game.eval(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => {
          const c = document.createElement("canvas"),
            x = c.getContext("2d");
          c.width = 90;
          c.height = 42;
          x.drawImage(__T.renderer.domElement, 0, 0, 90, 42);
          const at = (px, py) => [...x.getImageData(px, py, 1, 1).data.slice(0, 3)].reduce((a, b) => a + b) / 3;
          done([at(2, 10), at(87, 10), at(2, 32), at(87, 32), at(45, 40)].map(Math.round));
        })
      )
  );
  for (const e of edges) expect(e, `brightness along the edges: ${edges}`).toBeGreaterThan(25);
  await game.eval(() => clearInterval(window.__go));
  expect(await count(), "programs after a fast drive").toBe(before);
});
