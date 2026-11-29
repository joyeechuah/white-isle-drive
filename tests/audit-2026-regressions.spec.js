// Regressions from the 2026 browser gameplay, graphics and UI/UX audit (WID-01..WID-07).
const { test, expect } = require("./support/game");

test.describe("2026 audit regressions — desktop", () => {
  test("WID-01: #repair closes automatically on state transitions to map, dealer, event, or garage", async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    const r = await game.eval(() => {
      const T = __T;
      T.P.damage = 78;
      document.getElementById("damageHud").classList.remove("hide");
      document.getElementById("damageHud").click();
      const opened = !document.getElementById("repair").classList.contains("hide");
      document.getElementById("pMap").click();
      const afterMap = document.getElementById("repair").classList.contains("hide");
      T.closeMap();
      document.getElementById("damageHud").click();
      T.openDealer();
      const afterDealer = document.getElementById("repair").classList.contains("hide");
      T.closeDealer();
      document.getElementById("damageHud").click();
      T.goGarage(false);
      const afterGarage = document.getElementById("repair").classList.contains("hide");
      return { opened, afterMap, afterDealer, afterGarage };
    });
    expect(r).toEqual({ opened: true, afterMap: true, afterDealer: true, afterGarage: true });
  });

  test("WID-04 & WID-06 & WID-07: offset light shells, dimmed indoor headlights, accessible garage dots & swatches", async ({ game, page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await game.open();
    const r = await game.eval(() => {
      const T = __T;
      const shapes = [];
      for (const shape of [...new Set(T.CARS.map((c) => c.shape))]) {
        const cd = T.CARS.find((c) => c.shape === shape);
        const hero = T.buildHeroCar(cd, cd.body);
        const p = T.SHAPE_CACHE[shape + ":" + hero.q] || T.SHAPE_CACHE[shape + ":" + hero.q + ":open"];
        const indoorDimmed = hero.headM.color.r < 0.5;
        shapes.push({
          shape,
          headOK: !!p.headGeo && p.headGeo !== p.body && p.headGeo.attributes.position.count > 0,
          tailOK: !!p.tailGeo && p.tailGeo !== p.body && p.tailGeo.attributes.position.count > 0,
          indoorDimmed,
        });
        T.disposeHeroCar(hero);
      }
      const dot = document.querySelector(".gdot").getBoundingClientRect();
      const sw = document.querySelector(".swb").getBoundingClientRect();
      return { shapes, dotW: dot.width, dotH: dot.height, swW: sw.width, swH: sw.height };
    });
    for (const s of r.shapes) {
      expect(s.headOK, `${s.shape} headGeo`).toBe(true);
      expect(s.tailOK, `${s.shape} tailGeo`).toBe(true);
      expect(s.indoorDimmed, `${s.shape} indoor headM dimmed`).toBe(true);
    }
    expect(r.dotW).toBeGreaterThanOrEqual(24);
    expect(r.dotH).toBeGreaterThanOrEqual(30);
    expect(r.swW).toBeGreaterThanOrEqual(22);
    expect(r.swH).toBeGreaterThanOrEqual(22);
  });
});

for (const [name, w, h] of [["portrait 390x844", 390, 844], ["landscape 844x390", 844, 390]])
  test.describe(`2026 audit regressions — ${name}`, () => {
    test.use({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

    test(`WID-02 & WID-03 & WID-07 (${name}): toasts stay off centre road, touch chips >= 44px, high-contrast pads`, async ({ game }) => {
      await game.open();
      await game.driveOut();
      const r = await game.eval(() => {
        const tb = document.getElementById("toasts").getBoundingClientRect().toJSON();
        const chips = [...document.querySelectorAll("#chips .chip")].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().height);
        const pbBg = getComputedStyle(document.getElementById("bG")).backgroundColor;
        const countTop = getComputedStyle(document.getElementById("count")).top;
        return { tb, chips, pbBg, countTop, iw: innerWidth, ih: innerHeight };
      });
      for (const ch of r.chips) expect(ch, "touch chip height >= 44px").toBeGreaterThanOrEqual(44);
      expect(r.pbBg, "dark high-contrast touch pad background").toContain("18, 25, 31");
      // toast must not cover the horizontal centre of the road ahead
      expect(r.tb.left > r.iw * 0.35 || r.tb.bottom < r.ih * 0.38, "toast clear of centre road sightline").toBe(true);
    });
  });
