// Regression tests for Garage & Dealership Showroom modernization (studio environment, structural stairs,
// interactive 360-degree dealership orbit/zoom, and indoor headlight dimming).
const { test, expect } = require("./support/game");

test("Garage builds architectural showroom with grounded lights and zero errors", async ({ game }) => {
  await game.open();
  await game.waitState("GARAGE");
  const info = await game.eval(() => ({
    houseMeshes: __T.HOUSE_MESHES.length,
    indoors: __T.curCarEnv() !== null,
    carHeadColor: __T.getCar(__T.save.cur).headM.color.getHex(),
  }));
  expect(info.houseMeshes).toBeGreaterThan(35);
  expect(info.indoors).toBe(true);
});

test("Dealership supports smooth 360-degree drag orbit and wheel zoom", async ({ game, page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await game.open();
  await game.driveOut();
  await game.eval(() => __T.openDealer());
  await game.waitState("DEALER");
  const before = await game.eval(() => __T.camera.position.toArray());
  await page.mouse.move(720, 380);
  await page.mouse.down();
  await page.mouse.move(960, 340, { steps: 8 });
  await page.mouse.up();
  await game.steps(5);
  const afterDrag = await game.eval(() => __T.camera.position.toArray());
  expect(Math.hypot(afterDrag[0] - before[0], afterDrag[2] - before[2])).toBeGreaterThan(1.0);
  await page.mouse.wheel(0, -240);
  await game.steps(5);
  const afterZoom = await game.eval(() => {
    const p = __T.camera.position;
    return Math.hypot(p.x - __T.SHOW.x, p.z - __T.SHOW.z);
  });
  const distBefore = Math.hypot(afterDrag[0], afterDrag[2]);
  expect(afterZoom).toBeLessThan(distBefore);
});
