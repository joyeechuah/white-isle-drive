// Smoke tests: the page as shipped loads and the main screens open. The first two use the exact index.html in the
// repository, with no test hooks at all.
const { test, expect } = require("./support/game");

test.describe("smoke", () => {
  test("the shipping page loads three.js, shows START and opens the garage @webgl", async ({ game, page }) => {
    // record Content Security Policy violations, which the browser reports as events
    await page.addInitScript(() => {
      window.__csp = [];
      document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI));
    });
    await game.open({ instrument: false, autostart: false });
    await expect(page).toHaveTitle(/White Isle Drive/);
    await expect(page.locator("#lstart")).toBeVisible({ timeout: 180_000 });
    expect(await page.evaluate(() => window.THREE && THREE.REVISION)).toBe("128");
    await page.locator("#lstart").click();
    await page.locator("#howGo").click();
    await expect(page.locator("#gui")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("#drive")).toBeVisible();
    expect(await page.evaluate(() => window.__csp)).toEqual([]);
    expect(game.external, "requests to other sites").toEqual([]);
  });

  test("a key press on the start screen starts the game too @webgl", async ({ game, page }) => {
    await game.open({ instrument: false, autostart: false });
    await expect(page.locator("#lstart")).toBeVisible({ timeout: 180_000 });
    await page.keyboard.press("Enter");
    await expect(page.locator("#howto")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator("#gui")).toBeVisible({ timeout: 15_000 });
  });

  test("studio reflection map is ready before START and clicking START compiles no new programs @webgl", async ({ game, page }) => {
    await game.open({ autostart: false, render: true });
    await expect(page.locator("#lstart")).toBeVisible({ timeout: 180_000 });
    await game.frames(2);
    const before = await game.eval(() => ({
      hasStudioTex: !!__T.STUDIO_ENV.tex,
      programs: __T.renderer.info.programs.length,
    }));
    expect(before.hasStudioTex, "studio reflection map exists before START").toBe(true);
    await page.locator("#lstart").click();
    await page.locator("#howGo").click();
    await expect(page.locator("#gui")).toBeVisible({ timeout: 15_000 });
    await game.waitState("GARAGE");
    await game.frames(3);
    const after = await game.eval(() => ({
      hasStudioTex: !!__T.STUDIO_ENV.tex,
      programs: __T.renderer.info.programs.length,
    }));
    expect(after.hasStudioTex).toBe(true);
    expect(after.programs, "new WebGL programs created after clicking START").toBe(before.programs);
  });

  test("garage, drive, pause, resume and home", async ({ game, page }) => {
    await game.open();
    await game.driveOut();
    await expect(page.locator("#hud")).toBeVisible();
    await expect(page.locator("#speedo")).toBeVisible();
    await expect(page.locator("#mini")).toBeVisible();
    await game.park();
    await game.key("Escape");
    await game.waitState("PAUSE");
    await expect(page.locator("#pause")).toBeVisible();
    await expect(page.locator("#pTitle")).toHaveText("Free ride");
    await game.key("Escape");
    await game.waitState("DRIVE");
    await expect(page.locator("#pause")).toBeHidden();
    await game.key("p");
    await game.waitState("PAUSE");
    await page.locator("#pHome").click();
    await game.waitState("GARAGE", 30_000);
    await expect(page.locator("#gui")).toBeVisible();
  });
});

test.describe("site files", () => {
  test("the files the page and README refer to are served with the right types", async ({ request }) => {
    for (const [path, type] of [
      ["/index.html", "text/html"],
      ["/404.html", "text/html"],
      ["/audio/cruise.mp3", "audio/mpeg"],
      ["/audio/highway.mp3", "audio/mpeg"],
      ["/audio/showroom.mp3", "audio/mpeg"],
      ["/docs/screenshot.jpg", "image/jpeg"],
      ["/docs/social-preview.jpg", "image/jpeg"],
    ]) {
      const r = await request.get(path);
      expect(r.status(), path).toBe(200);
      expect(r.headers()["content-type"], path).toContain(type);
      expect((await r.body()).length, path).toBeGreaterThan(500);
    }
  });

  test("the 404 page links back to the game", async ({ page, request }) => {
    await page.goto("/a/missing/road");
    await expect(page.locator("h1")).toBeVisible();
    const href = await page.locator("main a").first().getAttribute("href");
    const home = await request.get(new URL(href, page.url()).href);
    expect(home.status()).toBe(200);
    expect(await home.text()).toContain('id="lstart"');
  });
});
