// Details of the island a player drives up to: the dealership's forecourt, the villas on the hills, and road signs and
// stop lines on the side people drive on. The road and
// forecourt checks read the shapes the game built, not the numbers it built them from.
const { test, expect } = require("./support/game");

// speed limit signs and stop lines now showing: which side of the road each is on for the driver it is meant for
const SIDES = () => {
  const T = __T, out = { signs: [], lines: [] };
  T.scene.updateMatrixWorld(true);
  T.scene.traverseVisible((m) => {
    if (!m.isMesh || !m.geometry.attributes.position) return;
    const p = m.geometry.attributes.position, uv = m.geometry.attributes.uv, n = m.geometry.attributes.normal, ix = m.geometry.index;
    // signs are quads: a speed limit is 0.9 m square, and its picture is in the top row of the sheet of signs
    if (m.material.map && m.material.alphaTest === 0.5 && !m.isInstancedMesh && uv && n && p.count % 4 === 0)
      for (let i = 0; i < p.count; i += 4) {
        const w = Math.hypot(p.getX(i) - p.getX(i + 1), p.getZ(i) - p.getZ(i + 1)), h = Math.abs(p.getY(i) - p.getY(i + 2));
        if (Math.abs(w - 0.9) > 0.01 || Math.abs(h - 0.9) > 0.01 || Math.max(uv.getY(i), uv.getY(i + 2)) < 0.75) continue;
        const x = (p.getX(i) + p.getX(i + 1)) / 2, z = (p.getZ(i) + p.getZ(i + 1)) / 2, r = T.nearestRoad(x, z, 14);
        // the driver it is for comes towards its face
        if (r) out.signs.push(Math.sign(r.side * (-n.getX(i) * r.dx - n.getZ(i) * r.dz)));
      }
    // a stop line is 0.35 m deep; the stripes of the crossing beside it are 3 m
    if (m.material.type === "MeshBasicMaterial" && m.material.polygonOffset && m.material.polygonOffsetUnits === -24) {
      const c = ix ? ix.count : p.count, at = (i) => { const k = ix ? ix.getX(i) : i; return [p.getX(k), p.getZ(k)]; };
      for (let i = 0; i < c; i += 3) {
        const t = [at(i), at(i + 1), at(i + 2)], d = [0, 1, 2].map((k) => Math.hypot(t[k][0] - t[(k + 1) % 3][0], t[k][1] - t[(k + 1) % 3][1]));
        if (Math.abs(Math.min(...d) - 0.35) > 0.01) continue;
        const r = T.nearestRoad((t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3, 10);
        // drivers reach it just before the end of the road it is nearest to
        if (r) out.lines.push(Math.sign(r.side) * (r.s > r.e.len / 2 ? 1 : -1));
      }
    }
  });
  const count = (l) => ({ left: l.filter((v) => v < 0).length, right: l.filter((v) => v > 0).length });
  return { signs: count(out.signs), lines: count(out.lines) };
};

test("speed signs and stop lines are on the side people drive on, and change over with DRIVE ON", async ({ game, page }) => {
  await game.open();
  await game.driveOut();
  const left = await game.eval(SIDES);
  await game.key("Escape");
  await game.waitState("PAUSE");
  await page.locator("#pSide").click();
  const right = await game.eval(SIDES);
  test.info().annotations.push({ type: "signs and lines", description: JSON.stringify({ left, right }) });
  for (const what of ["signs", "lines"]) {
    expect(left[what].left, what + " for driving on the left").toBeGreaterThan(20);
    expect(left[what].right, what + " on the wrong side").toBe(0);
    expect(right[what].right, what + " for driving on the right").toBeGreaterThan(20);
    expect(right[what].left, what + " on the wrong side").toBe(0);
  }
});

test("the dealership's forecourt is level with the ground cars drive on", async ({ game }) => {
  await game.open();
  const r = await game.eval(() => {
    const T = __T, V = T.camera.position.constructor;
    let slab = null;
    T.scene.traverse((m) => { const q = m.isMesh && m.geometry.parameters; if (q && q.width === 46 && q.depth === 16) slab = m; });
    slab.updateMatrixWorld(true);
    const c = new V().setFromMatrixPosition(slab.matrixWorld), top = c.y + slab.geometry.parameters.height / 2, d = [];
    for (let x = c.x - 23; x <= c.x + 23; x += 1) for (let z = c.z - 8; z <= c.z + 8; z += 1) d.push(top - T.surfH(x, z));
    return { lowest: Math.min(...d), highest: Math.max(...d) };
  });
  expect(r.lowest, "metres above the ground, at least").toBeGreaterThan(-0.05);
  expect(r.highest, "metres above the ground, at most").toBeLessThan(0.08);
});

test("villas stand on the ground, keep clear of trees, and are solid", async ({ game }) => {
  await game.open();
  const r = await game.eval(() => {
    const T = __T, bad = { floating: [], buried: [], trees: [], open: [] };
    T.VILLAS.forEach((v, i) => {
      const cs = Math.cos(v.yaw), sn = Math.sin(v.yaw), at = (lx, lz) => [v.x + lx * cs + lz * sn, v.z - lx * sn + lz * cs];
      const parts = [[0, 0, v.W / 2, v.D / 2], [0, v.D / 2 + 3.6, v.W * 0.525, 3.6]];
      if (v.x3 !== null) parts.push([v.x3, v.D / 2 - 2.5, 1.7, 1.9]);
      let gap = 0, over = 0, trees = 0;
      for (const [cx, cz, hx, hz] of parts)
        for (let a = -1; a <= 1; a += 0.25) for (let b = -1; b <= 1; b += 0.25) {
          const g = T.meshH(...at(cx + a * hx, cz + b * hz));
          gap = Math.max(gap, v.low - g); over = Math.max(over, g - v.h - 0.16);
        }
      if (gap > 0.02) bad.floating.push([i, +gap.toFixed(2)]);
      if (over > 0.02) bad.buried.push([i, +over.toFixed(2)]);
      T.obstaclesNear(v.x, v.z, 20, (o) => {
        if (!o.c) return;
        const dx = o.x - v.x, dz = o.z - v.z, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        if (parts.some(([cx, cz, hx, hz]) => Math.abs(lx - cx) < hx && Math.abs(lz - cz) < hz)) trees++;
      });
      if (trees) bad.trees.push([i, trees]);
      // walls: just inside the front of the house and of its side wing
      for (const [cx, cz, , hz] of parts.filter((q, k) => k !== 1)) {
        const [x, z] = at(cx, cz + hz - 0.15); let hit = false;
        T.obstaclesNear(x, z, 1, (o) => {
          if (o.c) return;
          const dx = x - o.x, dz = z - o.z;
          if (Math.abs(dx * o.cs - dz * o.sn) < o.hx && Math.abs(dx * o.sn + dz * o.cs) < o.hz) hit = true;
        });
        if (!hit) bad.open.push(i);
      }
    });
    return { villas: T.VILLAS.length, bad, tallest: Math.max(...T.VILLAS.map((v) => v.h - v.low)) };
  });
  expect(r.villas).toBe(100);
  expect(r.tallest, "metres of foundation at the lowest corner").toBeLessThanOrEqual(2.5);
  expect(r.bad).toEqual({ floating: [], buried: [], trees: [], open: [] });
});

test("each bush slows the car once", async ({ game }) => {
  await game.open();
  await game.driveOut();
  const r = await game.eval(() => {
    const T = __T, P = T.P, out = [];
    for (const cell of T.CRUSH.values()) {
      const c = cell.find((q) => !q.grass && !q.done);
      if (!c) continue;
      P.x = c.x; P.z = c.z; P.h = 0; P.vx = 0; P.vz = 10;
      // the bushes under the car: the same place counts once
      const under = new Set();
      for (const l of T.CRUSH.values()) for (const q of l) if (!q.grass && !q.done && Math.abs(q.z - P.z) <= 2.3 + q.r && Math.abs(q.x - P.x) <= 1 + q.r) under.add(q.x + "," + q.z);
      T.updateCrush(1 / 60);
      out.push([P.vz, 10 * Math.pow(0.97, under.size)]);
      if (out.length === 12) break;
    }
    P.vx = P.vz = 0;
    return out;
  });
  expect(r.length).toBe(12);
  for (const [speed, want] of r) expect(speed).toBeCloseTo(want, 6);
});
