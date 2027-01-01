// The road is drawn with a depth offset that pulls it towards the camera, and its paint with a larger one. Tyre marks
// lie on both, so they need the largest: without it they are in the scene, in the right place, and nobody sees them.
const { test, expect } = require("./support/game");
test.use({ viewport: { width: 912, height: 412 }, isMobile: true, hasTouch: true });

test("a handbrake slide leaves marks you can see on the road from the chase camera's height @webgl", async ({ game }) => {
  await game.open({ render: true, save: { assist: false } });
  await game.driveOut();
  const r = await game.eval(async () => {
    const T = __T,
      P = T.P;
    for (const t of T.TRAFFIC) {
      t.e = null;
      t.c.G.visible = false;
      t.wx = t.wz = 1e6;
    }
    const e = T.EDGES.filter((e) => e.type === "highway").sort((a, b) => b.len - a.len)[0],
      q = T.edgePos(e, e.len * 0.3);
    P.x = q.x;
    P.z = q.z;
    T.resetToRoad(false);
    P.h = Math.atan2(q.dx, q.dz);
    P.vx = q.dx * 30;
    P.vz = q.dz * 30;
    for (let i = 0; i < 56; i++) {
      T.keys.d = i > 3 && i < 44;
      T.keys[" "] = i > 8 && i < 48;
      T.driveUpdate(1 / 60);
    }
    T.keys.d = T.keys[" "] = false;
    T.pauseOn();
    await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
    const marks = T.scene.getObjectByName("Tyre marks"),
      R = T.renderer,
      gl = R.getContext(),
      w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight;
    // behind the car, looking along the road it came down
    const g = T.surfH(P.x, P.z);
    T.camera.position.set(P.x - q.dx * 22, g + 4, P.z - q.dz * 22);
    T.camera.up.set(0, 1, 0);
    T.camera.lookAt(P.x, g, P.z);
    T.camera.updateMatrixWorld();
    const look = (on) => {
      marks.visible = on;
      R.render(T.scene, T.camera);
      const b = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
      return b;
    };
    const without = look(false),
      withMarks = look(true);
    let darker = 0;
    for (let i = 0; i < without.length; i += 4) if (without[i + 1] - withMarks[i + 1] > 8) darker++;
    return { strips: marks.geometry.drawRange.count / 6, darker };
  });
  expect(r.strips, "strips in the scene").toBeGreaterThan(5);
  expect(r.darker, "pixels the marks darken").toBeGreaterThan(60);
});
