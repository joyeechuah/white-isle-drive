// What the game needs to start comes with it: three.js r128 from vendor/ (checked in tests against the same hash as
// cdnjs's copy) and the Barlow fonts from fonts/. The page asks no other site for anything until you turn on cloud saves.
const { test, expect } = require("./support/game");
const path = require("path");
const { pathToFileURL } = require("url");

// The README's "open index.html" way to play: the exact file in the repository, from disk, with no network at all.
// A page opened from disk has no origin the browser can check a script's integrity hash against, so a hash on
// vendor/three.min.js made Chrome refuse it and the game never started (a regression from shipping three.js locally)
test("opened straight from disk with no network, the game loads three.js, shows START and opens the garage @webgl", async ({ page }) => {
  const offDisk = [];
  const errors = [];
  await page.route((u) => u.protocol !== "file:", (r) => (offDisk.push(r.request().url()), r.abort("internetdisconnected")));
  page.on("pageerror", (e) => errors.push("page error: " + e.message));
  page.on("console", (m) => m.type() === "error" && errors.push("console error: " + m.text()));
  await page.goto(pathToFileURL(path.join(__dirname, "..", "index.html")).href);
  expect(await page.evaluate(() => window.THREE && THREE.REVISION), "three.js from vendor/").toBe("128");
  await expect(page.locator("#lstart")).toBeVisible({ timeout: 180_000 });
  await page.locator("#lstart").click();
  await page.locator("#howGo").click();
  await expect(page.locator("#gui")).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
  expect(offDisk, "requests that left the disk").toEqual([]);
});

test("three.js and the fonts load from the game's own files, and nothing else is fetched from another site", async ({ game, page }) => {
  const asked = [];
  page.on("request", (r) => asked.push(r.url()));
  await game.open({ realFonts: true });
  await game.waitState("GARAGE");
  const r = await game.eval(async () => {
    await document.fonts.ready;
    return {
      three: typeof THREE !== "undefined" && THREE.REVISION,
      barlow: document.fonts.check("700 16px Barlow"),
      condensed: document.fonts.check("800 16px 'Barlow Condensed'"),
      loaded: [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, "") + " " + f.weight),
    };
  });
  expect(r.three).toBe("128");
  expect(r.barlow).toBe(true);
  expect(r.condensed).toBe(true);
  expect(r.loaded.length).toBeGreaterThan(0);
  expect(asked.filter((u) => /\/vendor\/three\.min\.js$/.test(u)).length).toBe(1);
  expect(asked.filter((u) => /\/fonts\/[\w-]+\.woff2$/.test(u)).length).toBeGreaterThan(0);
  expect(game.external).toEqual([]);
});

test("the page's security policy allows fonts only from the game's own site", async ({ game }) => {
  await game.open();
  const csp = await game.eval(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content);
  expect(csp).toContain("font-src 'self';");
  expect(csp).not.toMatch(/fonts\.g(oogleapis|static)\.com/);
});
