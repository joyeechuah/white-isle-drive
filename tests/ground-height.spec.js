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
    // (nor your car, nor the cars driving past: their wheels take shadows too, and one on a junction was ground 68 cm high)
    for (let q = m; q; q = q.parent) if (!q.visible || q === T.pc.G || T.TRAFFIC.some((t) => t.c.G === q)) return;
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

// how far the ground rises above the asphalt, in cm, on every junction's paving and along every road (below 0: it's under
// it), and whether the terrain drawn is the one meshH gives, which cars, plants and verges stand on
const through = () => {
  const T = __T, out = { junctions: { cm: -1e9 }, roads: { cm: -1e9 }, drawnOff: 0 };
  const look = (kind, x, z, where) => {
    const cm = Math.round((T.meshH(x, z) - T.surfH(x, z)) * 1000) / 10;
    if (cm > out[kind].cm) out[kind] = { cm, ...where() };
  };
  const inside = (H, x, z) => H.every((p, i) => { const q = H[(i + 1) % H.length]; return (q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x) >= 0; });
  for (const n of T.NODES) {
    if (!n.pad) continue;
    for (let x = n.x - n.padR; x <= n.x + n.padR; x += 0.5) for (let z = n.z - n.padR; z <= n.z + n.padR; z += 0.5)
      if (inside(n.pad, x, z)) look("junctions", x, z, () => ({ junction: n.id, dx: Math.round(x - n.x), dz: Math.round(z - n.z) }));
  }
  T.EDGES.forEach((e, road) => {
    for (let s = 0; s <= e.len; s += 2) {
      const p = T.edgePos(e, s);
      for (let o = 0.1 - e.half; o < e.half; o += 1) look("roads", p.x - p.dz * o, p.z + p.dx * o, () => ({ road, type: e.type, s, len: Math.round(e.len) }));
    }
  });
  const g = T.scene.children.find((m) => m.isMesh && m.geometry.type === "PlaneGeometry" && m.geometry.parameters.width === 2800 && m.receiveShadow).geometry.attributes.position;
  // (just inside the last row and column, past which meshH has no triangle)
  for (let i = 0; i < g.count; i++) if (Math.abs(g.getX(i)) < 1399 && Math.abs(g.getZ(i)) < 1399) out.drawnOff = Math.max(out.drawnOff, Math.abs(g.getY(i) - T.meshH(g.getX(i), g.getZ(i))));
  return out;
};
// The ground is drawn in triangles up to 15 m wide on a phone (11 m on a computer), and one that crosses a junction or a
// bend cut through the asphalt: grass 6 cm above the junction by the house, 27 cm at another and 37 cm on a highway
const clear = (r) => {
  expect(r.junctions.cm, "ground above a junction's paving, cm: " + JSON.stringify(r.junctions)).toBeLessThan(0);
  expect(r.roads.cm, "ground above a road, cm: " + JSON.stringify(r.roads)).toBeLessThan(0);
  expect(r.drawnOff, "m between the ground drawn and the ground things stand on").toBeLessThan(0.001);
};

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("round junctions, cars stand on the ground you see", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    const r = await check(page);
      expect(Math.abs(r.worst[0]?.[0] ?? 0), JSON.stringify(r.worst)).toBeLessThan(0.25);
    expect(r.offPct, "% of points more than 10 cm off").toBeLessThan(1);
  });
  test("no ground shows through the asphalt", async ({ game }) => {
    await game.open();
    clear(await game.eval(through));
  });
});

test("round junctions on a computer, cars stand on the ground you see", async ({ game, page }) => {
  await game.open();
  await game.driveOut();
  const r = await check(page);
  expect(Math.abs(r.worst[0]?.[0] ?? 0), JSON.stringify(r.worst)).toBeLessThan(0.25);
  expect(r.offPct, "% of points more than 10 cm off").toBeLessThan(1);
});

test("no ground shows through the asphalt on a computer", async ({ game }) => {
  await game.open();
  clear(await game.eval(through));
});
