// On-screen ?perf measurement panel: inactive and DOM-free without ?perf, updates every second with ?perf,
// and stays clear of HUD and touch controls on desktop and phone viewports (390x844 and 844x390).
const { test, expect } = require("./support/game");

test.describe("?perf measurement panel", () => {
  test("without ?perf nothing is added to the page and PERF stays off with zero buffers", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    await game.frames(10);
    await expect(page.locator("#perf")).toHaveCount(0);
    const st = await game.eval(() => ({
      on: __T.PERF.on,
      el: __T.PERF.el,
      ts: __T.PERF.ts,
      ms: __T.PERF.ms,
      buf: __T.PERF.buf,
      last: __T.PERF.last,
    }));
    expect(st).toEqual({ on: false, el: null, ts: null, ms: null, buf: null, last: null });
  });

  test("with ?perf the panel appears and updates each second with fps, p50/p95/p99, draws/tris, dpr and graphics tier", async ({ game, page }) => {
    await game.open({ path: "/index.html?perf" });
    await game.driveOut();
    await game.park();
    const panel = page.locator("#perf");
    await expect(panel).toBeVisible();
    await expect
      .poll(() => game.eval(() => __T.PERF.last !== null), { timeout: 5000 })
      .toBe(true);

    const text1 = await panel.textContent();
    expect(text1).toMatch(/\d+ fps\s+p50 \d+ p95 \d+ p99 \d+ ms \(10s\)/);
    expect(text1).toMatch(/draws \d+\s+tris [\d.]+k\s+dpr [\d.]+\/[\d.]+\s+(AUTO|SHARP|SMOOTH)/);

    // Switch graphics tier to SMOOTH and wait for the next 1-second tick to confirm live updates
    await game.key("Escape");
    await game.waitState("PAUSE");
    await page.locator("#pGfx").click(); // AUTO -> SHARP
    await page.locator("#pGfx").click(); // SHARP -> SMOOTH
    await game.key("Escape");
    await game.waitState("DRIVE");
    await expect.poll(() => panel.textContent(), { timeout: 5000 }).toContain("SMOOTH");
  });

  for (const vp of [
    { name: "portrait phone 390x844", width: 390, height: 844, touch: true },
    { name: "landscape phone 844x390", width: 844, height: 390, touch: true },
    { name: "desktop 1280x720", width: 1280, height: 720, touch: false },
  ]) {
    test(`layout (${vp.name}): ?perf panel stays inside viewport without overlapping HUD or touch controls`, async ({ browser }) => {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.touch,
        hasTouch: vp.touch,
        deviceScaleFactor: vp.touch ? 2 : 1,
      });
      const page = await ctx.newPage();
      const { Game } = require("./support/game");
      const game = new Game(page);
      try {
        await game.open({ path: "/index.html?perf" });
        await game.driveOut();
        await game.park();
        await expect.poll(() => game.eval(() => __T.PERF.last !== null), { timeout: 5000 }).toBe(true);

        const check = await page.evaluate(() => {
          const perf = document.getElementById("perf");
          const pr = perf.getBoundingClientRect();
          const ids = ["tl", "minWrap", "speedo", "chips", "bL", "bR", "bH", "bG", "bB", "keys"];
          const hits = [];
          for (const id of ids) {
            const el = document.getElementById(id);
            if (!el) continue;
            const cs = getComputedStyle(el);
            if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (pr.left < r.right - 1 && pr.right > r.left + 1 && pr.top < r.bottom - 1 && pr.bottom > r.top + 1) {
              hits.push({ id, perf: [pr.left, pr.top, pr.right, pr.bottom], el: [r.left, r.top, r.right, r.bottom] });
            }
          }
          return {
            inViewport: pr.left >= 0 && pr.top >= 0 && pr.right <= window.innerWidth + 1 && pr.bottom <= window.innerHeight + 1,
            w: Math.round(pr.width),
            h: Math.round(pr.height),
            hits,
          };
        });
        expect(check.inViewport, `${vp.name} #perf within viewport`).toBe(true);
        expect(check.hits, `${vp.name} #perf overlapping HUD/touch controls`).toEqual([]);
        expect(game.errors).toEqual([]);
      } finally {
        await ctx.close();
      }
    });
  }
});
