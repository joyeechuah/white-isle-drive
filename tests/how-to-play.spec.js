const { test, expect } = require("./support/game");

// How to play (index.html #howto, howShow): after PLAY, before the garage. A computer is shown the keys, a phone the
// touch controls; the page fits the screen and its button stays in reach.
const layout = (page) =>
  page.evaluate(() => {
    const grid = document.getElementById("howGrid"), go = document.getElementById("howGo").getBoundingClientRect();
    const panel = document.getElementById("howPanel").getBoundingClientRect();
    return { scroll: grid.scrollHeight - grid.clientHeight, sideways: grid.scrollWidth - grid.clientWidth, overflowY: getComputedStyle(grid).overflowY, gridH: grid.clientHeight,
      left: panel.left, right: panel.right, top: panel.top, goBottom: go.bottom, goHeight: go.height, w: innerWidth, h: innerHeight };
  });

test("PLAY opens How to play with the keys, and its button goes on to the garage", async ({ game, page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await game.open({ autostart: false, realFonts: true });
  await page.locator("#lstart").click({ timeout: 180_000 });
  await expect(page.locator("#howto")).toBeVisible();
  await expect(page.locator("#load")).toBeHidden();
  await expect(page.locator("#gui")).toBeHidden();
  await expect(page.locator("#howNew li")).toHaveCount(4);
  await expect(page.locator("#howto .kb").first()).toBeVisible();
  await expect(page.locator("#howto .tc").first()).toBeHidden();
  // on a laptop it all fits, with nothing to scroll
  await page.evaluate(() => document.fonts.ready);
  const m = await layout(page);
  expect(m.scroll).toBeLessThanOrEqual(1);
  expect(m.goBottom).toBeLessThanOrEqual(m.h);
  await page.locator("#howGo").click();
  await game.waitState("GARAGE");
  await expect(page.locator("#howto")).toBeHidden();
  await expect(page.locator("#gui")).toBeVisible();
});

test("the keyboard: a held Enter doesn't skip How to play, a fresh Enter or Escape goes on, once", async ({ game, page }) => {
  for (const key of ["Enter", "Escape"]) {
    await game.open({ autostart: false });
    await expect(page.locator("#lstart")).toBeVisible({ timeout: 180_000 });
    await page.keyboard.down("Enter");
    await expect(page.locator("#howto")).toBeVisible();
    await page.keyboard.down("Enter"); // the key repeating
    await page.keyboard.up("Enter");
    await expect(page.locator("#howto")).toBeVisible();
    await expect(page.locator("#howGo")).toBeFocused();
    await page.keyboard.press(key);
    await expect(page.locator("#howto")).toBeHidden();
    // Enter also means DRIVE in the garage: the same press mustn't do both
    expect(await game.eval(() => __T.state)).toBe("GARAGE");
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  test("How to play shows the touch controls and fits upright and sideways", async ({ game, page }) => {
    // a player who stays upright: PLAY would turn the game sideways otherwise (tests/mobile.spec.js)
    await game.open({ autostart: false, realFonts: true, save: { upright: true } });
    await page.locator("#lstart").tap({ timeout: 180_000 });
    await expect(page.locator("#howto")).toBeVisible();
    await expect(page.locator("#howto .tc").first()).toBeVisible();
    await expect(page.locator("#howto .kb").first()).toBeHidden();
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of [[390, 844], [844, 390], [640, 360], [568, 320], [320, 568]]) {
      await page.setViewportSize({ width, height });
      const m = await layout(page), at = `at ${width}x${height}`;
      expect.soft(m.left, at).toBeGreaterThanOrEqual(0);
      expect.soft(m.right, at).toBeLessThanOrEqual(m.w);
      expect.soft(m.top, at).toBeGreaterThanOrEqual(0);
      expect.soft(m.goBottom, "button on screen " + at).toBeLessThanOrEqual(m.h);
      expect.soft(m.goHeight, "button big enough to tap " + at).toBeGreaterThanOrEqual(44);
      expect.soft(m.sideways, "no sideways scrolling " + at).toBeLessThanOrEqual(1);
      expect.soft(m.gridH, "room to read " + at).toBeGreaterThan(150);
      expect.soft(m.overflowY).toBe("auto");
    }
    await page.locator("#howGo").tap();
    await game.waitState("GARAGE");
  });
});
