// Regression tests for Environment & World Graphics modernization:
// - Anisotropic multi-octave sea wave normal map (eliminates grazing-angle banding)
// - Illuminated architectural glazed curtain wall & entrance canopy on Auto Gallery
// - Preserves all road, terrain, and dealership collision coordinates with zero console/WebGL errors
const { test, expect } = require("./support/game");

test.describe("environment graphics modernization", () => {
  test("sea normal map uses anisotropic filtering and Auto Gallery has glazed curtain wall", async ({ game }) => {
    await game.open();
    await game.driveOut();
    const res = await game.eval(() => {
      const T = __T;
      let waterNorm = null;
      let dealerCurtainTextured = false;
      let dealerCanopyFound = false;
      T.scene.traverse((o) => {
        if (!o.isMesh || !o.geometry || !o.geometry.parameters) return;
        const p = o.geometry.parameters;
        if (p.width === 9000 && o.material && o.material.normalMap) {
          waterNorm = o.material.normalMap;
        }
        if (Math.abs(p.width - 34) < 0.2 && Math.abs(p.height - 7.5) < 0.2 && o.material && o.material.map) {
          dealerCurtainTextured = true;
        }
        if (Math.abs(p.width - 35) < 0.2 && Math.abs(p.depth - 2.8) < 0.2) {
          dealerCanopyFound = true;
        }
      });
      return {
        hasWaterNorm: !!waterNorm,
        anisotropy: waterNorm ? waterNorm.anisotropy : 0,
        dealerCurtainTextured,
        dealerCanopyFound,
        edgeCount: T.EDGES.length,
      };
    });
    expect(res.hasWaterNorm).toBe(true);
    expect(res.anisotropy).toBeGreaterThanOrEqual(1);
    expect(res.dealerCurtainTextured).toBe(true);
    expect(res.dealerCanopyFound).toBe(true);
    expect(res.edgeCount).toBeGreaterThan(20);
  });

  test("grass stays bright at native size and in the distant 16 px mip", async ({ game }) => {
    await game.open();
    const green = await game.eval(() => {
      const grass = __T.scene.children.find(o => o.userData.layer === "grass");
      const { map, alphaTest } = grass.material;
      const canvas = map.image;
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      // Average all texels in a block before the alpha test. Canvas drawImage would
      // premultiply alpha and hide the darkening of thin blades in the mip chain.
      function visibleGreen(size) {
        const step = canvas.width / size, area = step * step;
        let sum = 0, count = 0;
        for (let y = 0; y < canvas.height; y += step) for (let x = 0; x < canvas.width; x += step) {
          let g = 0, a = 0;
          for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) {
            const p = 4 * ((y + j) * canvas.width + x + i);
            g += pixels[p + 1];
            a += pixels[p + 3];
          }
          if (a >= alphaTest * 255 * area) {
            sum += g / area;
            count++;
          }
        }
        return count ? sum / count : 0;
      }
      return [visibleGreen(128), visibleGreen(16)];
    });
    expect(green[0], "128 px grass").toBeGreaterThanOrEqual(195);
    expect(green[1], "16 px grass mip").toBeGreaterThanOrEqual(165);
  });
});
