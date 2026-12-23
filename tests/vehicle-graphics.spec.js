// Regression tests for Vehicle Graphics Modernization:
// - Outward-offset headlight/taillight glow shells (prevents curved-surface Z-fighting)
// - Shared brake rotor metallic texture & zero GPU resource leaks on rebuild/dispose
// - Continuous painted cabin roof rail above the B-pillar (no dark notch on side windows)
// - Wheel arches dark right through, with no body colour on their end walls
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

  test("the end walls inside the wheel arches carry no body colour, on any body type at either graphics level", async ({ game }) => {
    await game.open();
    const res = await game.eval(() => {
      const T = __T, out = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
      for (const gfx of [1, 2]) for (const shape of [...new Set(T.CARS.map((cd) => cd.shape))]) {
        T.save.gfx = gfx;
        const cd = T.CARS.find((x) => x.shape === shape), car = T.buildHeroCar(cd, 0xcc2222), mesh = car.shell.children[0];
        const g = mesh.geometry, pos = g.attributes.position, uv = g.attributes.uv, nor = g.attributes.normal, idx = g.index.array;
        const cv = mesh.material.map.image, px = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
        car.G.position.set(0, 0, 0); car.G.rotation.set(0, 0, 0); car.G.updateMatrixWorld(true);
        const at0 = car.wheels.map((w) => w.getWorldPosition(new THREE.Vector3())), wheels = at0.map((w) => w.z), r = at0[0].y;
        let samples = 0, painted = 0;
        for (let i = 0; i < idx.length; i += 3) {
          const v = [idx[i], idx[i + 1], idx[i + 2]];
          a.fromBufferAttribute(pos, v[0]); b.fromBufferAttribute(pos, v[1]); c.fromBufferAttribute(pos, v[2]);
          n.crossVectors(b.clone().sub(a), e.copy(c).sub(a)); if (n.lengthSq() < 1e-10) continue; n.normalize();
          e.fromBufferAttribute(nor, v[0]); if (n.dot(e) < 0) n.negate();
          const z = (a.z + b.z + c.z) / 3, zw = z > 0 ? Math.max(...wheels) : Math.min(...wheels), d = z - zw;
          // an end wall: steep, facing the wheel, about a wheel's radius from its centre
          if (Math.abs(d) < r * .8 || Math.abs(d) > r + .14 || (d > 0 ? -n.z : n.z) < .85) continue;
          for (const [p, q] of [[1 / 3, 1 / 3], [.6, .2], [.2, .6], [.2, .2]]) {
            const o = 1 - p - q, at = (f) => f(v[0]) * o + f(v[1]) * p + f(v[2]) * q;
            const x = Math.min(cv.width - 1, Math.floor(at((k) => uv.getX(k)) * cv.width));
            const y = Math.min(cv.height - 1, Math.floor((1 - at((k) => uv.getY(k))) * cv.height));
            samples++; if (px[(y * cv.width + x) * 4] > 110) painted++;
          }
        }
        out.push({ car: `${shape} gfx ${gfx}`, samples, painted });
      }
      return out;
    });
    expect(res).toHaveLength(12);
    for (const { car, samples, painted } of res) {
      expect(samples, car).toBeGreaterThan(40);
      expect(painted / samples, `${car}: ${painted} of ${samples} painted`).toBeLessThan(.02);
    }
  });
});
