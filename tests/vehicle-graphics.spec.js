// Regression tests for Vehicle Graphics Modernization:
// - Outward-offset headlight/taillight glow shells (prevents curved-surface Z-fighting)
// - Shared brake rotor metallic texture & zero GPU resource leaks on rebuild/dispose
// - Continuous painted cabin roof rail above the B-pillar (no dark notch on side windows)
const { test, expect } = require("./support/game");

test.describe("vehicle graphics modernization", () => {
  test("every body type builds outward-offset light shells shared per shape with no GPU leaks", async ({ game }) => {
    await game.open();
    const res = await game.eval(() => {
      const T = __T;
      const beforeInfo = {
        geo: T.renderer.info.memory.geometries,
        tex: T.renderer.info.memory.textures,
      };
      const built = [];
      const shellChecks = [];
      const seenShapes = new Set();
      for (const cd of T.CARS) {
        if (seenShapes.has(cd.shape)) continue;
        seenShapes.add(cd.shape);
        const a = T.buildHeroCar(cd, 0xcc2222);
        const b = T.buildHeroCar(cd, 0x2255aa);
        built.push(a, b);
        const bodyMesh = a.shell.children[0];
        const hlMesh = a.shell.children.find((m) => m.material === a.headM);
        const tlMesh = a.shell.children.find((m) => m.material === a.tailM);
        const hlB = b.shell.children.find((m) => m.material === b.headM);
        const tlB = b.shell.children.find((m) => m.material === b.tailM);
        shellChecks.push({
          shape: cd.shape,
          distinctHeadGeo: !!hlMesh && hlMesh.geometry !== bodyMesh.geometry,
          distinctTailGeo: !!tlMesh && tlMesh.geometry !== bodyMesh.geometry,
          sharedHeadGeo: !!hlMesh && !!hlB && hlMesh.geometry === hlB.geometry,
          sharedTailGeo: !!tlMesh && !!tlB && tlMesh.geometry === tlB.geometry,
          headVerts: hlMesh ? hlMesh.geometry.attributes.position.count : 0,
          tailVerts: tlMesh ? tlMesh.geometry.attributes.position.count : 0,
        });
      }
      for (const c of built) T.disposeHeroCar(c);
      // Rebuild a second cycle and dispose to confirm shared geometries/textures remain intact & zero leaks
      const midGeo = T.renderer.info.memory.geometries;
      const midTex = T.renderer.info.memory.textures;
      for (let i = 0; i < 6; i++) {
        const c = T.buildHeroCar(T.CARS[i], 0x3377aa);
        T.disposeHeroCar(c);
      }
      return {
        beforeInfo,
        shellChecks,
        geoDeltaAfterCycle: T.renderer.info.memory.geometries - midGeo,
        texDeltaAfterCycle: T.renderer.info.memory.textures - midTex,
      };
    });

    expect(res.shellChecks.length).toBe(6);
    for (const s of res.shellChecks) {
      expect(s.distinctHeadGeo, `${s.shape} headlight offset shell`).toBe(true);
      expect(s.distinctTailGeo, `${s.shape} taillight offset shell`).toBe(true);
      expect(s.sharedHeadGeo, `${s.shape} headlight shell shared`).toBe(true);
      expect(s.sharedTailGeo, `${s.shape} taillight shell shared`).toBe(true);
      expect(s.headVerts, `${s.shape} headlight vertices`).toBeGreaterThan(20);
      expect(s.tailVerts, `${s.shape} taillight vertices`).toBeGreaterThan(20);
    }
    expect(res.geoDeltaAfterCycle).toBe(0);
    expect(res.texDeltaAfterCycle).toBe(0);
  });

  test("closed cabins keep a continuous painted roof rail above the B-pillar", async ({ game }) => {
    await game.open();
    const res = await game.eval(() => {
      const T = __T;
      const out = {};
      for (const shape of ["gt", "hatch", "muscle", "super", "suv"]) {
        const pr = T.PROF[shape];
        const K = T.carShape(pr, shape);
        const paint = T.cabinPaint(K);
        const zB = K.cz0 + (K.cz1 - K.cz0) * 0.48;
        const topY = K.cp.top(zB);
        const rail = {};
        paint(K.halfW(zB) * 0.72, topY - 0.015, zB, 1, 0, 0, rail);
        const pillar = {};
        paint(K.halfW(zB) * 0.72, topY - 0.14, zB, 1, 0, 0, pillar);
        out[shape] = { railPainted: rail.c === 1, pillarDark: pillar.c < 0.05 };
      }
      return out;
    });
    for (const [shape, v] of Object.entries(res)) {
      expect(v.railPainted, `${shape} roof rail painted above B-pillar`).toBe(true);
      expect(v.pillarDark, `${shape} B-pillar stays dark below roof rail`).toBe(true);
    }
  });
});
