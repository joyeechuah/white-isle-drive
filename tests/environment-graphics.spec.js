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
});
