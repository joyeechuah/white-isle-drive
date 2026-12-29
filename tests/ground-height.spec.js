// The height cars stand at (surfH) against the ground that is drawn. A phone recording (29 Dec 2026) had the car hovering
// over the grass with its wheels hanging, turning off the driveway: round a junction the game took a whole circle as
// asphalt, up to 3 m past the asphalt you see, and the gravel verge that eases a road down to the ground stopped short of it.
const { test, expect } = require("./support/game");

// every metre round each junction given, in a square 1.8 junction radii each way: how far surfH is above what is drawn
const compare = (picked) => {
  const T = __T, ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3(), meshes = [];
  T.scene.updateMatrixWorld(true);
  const terrain = T.scene.children.find((m) => m.isMesh && m.geometry.type === "PlaneGeometry" && m.geometry.parameters.width === 2800 && m.receiveShadow);
  T.scene.traverse((m) => {
    if (!m.isMesh || m === terrain || !m.receiveShadow || m.castShadow) return;
    if (m.userData.layer) return;   // grass and shrubs, which cars flatten
    for (let q = m; q; q = q.parent) if (!q.visible || q === T.pc.G) return;
    meshes.push(m);
  });
  const junctions = T.NODES.filter((n) => n.r).sort((a, b) => Math.hypot(a.x - T.HOUSE.x, a.z - T.HOUSE.z) - Math.hypot(b.x - T.HOUSE.x, b.z - T.HOUSE.z));
  const worst = [];
  let points = 0, off = 0;
  junctions.forEach((n, k) => {
    if (!picked(k)) return;
    const R = Math.ceil(n.r * 1.8);
    for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
      // (off the lines where one surface ends and the next begins: there either height is right)
      const x = n.x + dx + 0.37, z = n.z + dz + 0.41, s = T.surfH(x, z);
      o.set(x, s + 0.8, z); ray.set(o, down); ray.far = 4;
      const hit = ray.intersectObjects(meshes, false)[0], e = s - Math.max(T.meshH(x, z), hit ? hit.point.y : -1e9);
      points++;
      if (Math.abs(e) > 0.1) { off++; worst.push([+e.toFixed(2), n.adj.map((a) => a.e.type).join("+"), k, dx, dz]); }
    }
  });
  worst.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
  return { junctions: junctions.length, points, offPct: +((off / points) * 100).toFixed(2), worst: worst.slice(0, 12) };
};
const check = (page) => page.evaluate(`(${compare})((k) => k === 0 || k % 6 === 3)`);

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("round junctions, cars stand on the ground you see", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    const r = await check(page);
      expect(Math.abs(r.worst[0]?.[0] ?? 0), JSON.stringify(r.worst)).toBeLessThan(0.25);
    expect(r.offPct, "% of points more than 10 cm off").toBeLessThan(1);
  });
});

test("round junctions on a computer, cars stand on the ground you see", async ({ game, page }) => {
  await game.open();
  await game.driveOut();
  const r = await check(page);
  expect(Math.abs(r.worst[0]?.[0] ?? 0), JSON.stringify(r.worst)).toBeLessThan(0.25);
  expect(r.offPct, "% of points more than 10 cm off").toBeLessThan(1);
});
