// Regression tests for White Isle Drive UI/UX modernization (design system, WID-08 map HUD leak,
// Customise overlap, 2-column desktop Pause menu, mobile touch targets and narrow-viewport layout).
const { test, expect } = require("./support/game");

const overlap = (a, b) =>
  a && b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;

test("WID-08: opening the map hides the driving HUD and closing restores it", async ({ game, page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await game.open();
  await game.driveOut();
  await expect(page.locator("#hud")).toBeVisible();
  await page.keyboard.press("KeyM");
  await game.waitState("MAP");
  await expect(page.locator("#map")).toBeVisible();
  await expect(page.locator("#hud")).toBeHidden();
  await expect(page.locator("#chips")).toBeHidden();
  await page.keyboard.press("Escape");
  await game.waitState("DRIVE");
  await expect(page.locator("#hud")).toBeVisible();
  await expect(page.locator("#chips")).toBeVisible();
});

test("Customise hides right-side garage pills so #gMus never overlaps #cust", async ({ game, page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await game.open();
  await game.waitState("GARAGE");
  await expect(page.locator("#gMus")).toBeVisible();
  await page.locator("#gCust").click();
  await expect(page.locator("#cust")).toBeVisible();
  await expect(page.locator("#gMus")).toBeHidden();
  await page.locator("#cuCancel").click();
  await expect(page.locator("#gMus")).toBeVisible();
});

test("Desktop Pause menu uses 2-column grid and fits inside 1366x768 without overflowing", async ({ game, page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  // the game's own fonts: the systems' stand-ins differ in height, and on Windows the menu came out too tall with them
  await game.open({ realFonts: true });
  await game.driveOut();
  await page.keyboard.press("Escape");
  await game.waitState("PAUSE");
  const m = await page.evaluate(() => {
    const card = document.querySelector("#pause .card");
    const st = getComputedStyle(card);
    const r = card.getBoundingClientRect();
    return {
      display: st.display,
      cols: st.gridTemplateColumns.split(" ").length,
      fits: r.height <= window.innerHeight && card.scrollHeight <= card.clientHeight + 2,
    };
  });
  expect(m.display).toBe("grid");
  expect(m.cols).toBe(2);
  expect(m.fits).toBe(true);
});

test("the Pause menu needs no scrolling in a laptop's browser window, which is shorter than its screen", async ({ game, page }) => {
  await page.setViewportSize({ width: 1366, height: 625 });
  await game.open({ realFonts: true });
  await game.driveOut();
  await page.keyboard.press("Escape");
  await game.waitState("PAUSE");
  for (const [width, height] of [[1366, 625], [1280, 600], [1440, 760]]) {
    await page.setViewportSize({ width, height });
    const m = await page.evaluate(() => { const c = document.querySelector("#pause .card"), r = c.getBoundingClientRect(); return { hidden: c.scrollHeight - c.clientHeight, onScreen: r.top >= 0 && r.bottom <= innerHeight }; });
    expect(m.hidden, `${width}x${height}: px that need scrolling`).toBeLessThanOrEqual(2);
    expect(m.onScreen).toBe(true);
  }
});

for (const [name, w, h, mobile] of [
  ["320x568", 320, 568, true],
  ["360x800", 360, 800, true],
  ["390x844", 390, 844, true],
  ["844x390", 844, 390, true],
  ["768x1024", 768, 1024, true],
  ["1366x768", 1366, 768, false],
  ["1920x1080", 1920, 1080, false],
]) {
  test.describe(`viewport ${name}`, () => {
    test.use({ viewport: { width: w, height: h }, isMobile: mobile && w < 700, hasTouch: mobile });
    test(`${name}: garage has zero horizontal overflow, no #gbar/#gpick overlap, and readable touch targets`, async ({ game, page }) => {
      await game.open();
      await game.waitState("GARAGE");
      const r = await page.evaluate(() => {
        const box = (sel) => {
          const e = document.querySelector(sel);
          if (!e) return null;
          const st = getComputedStyle(e);
          if (st.display === "none" || st.visibility === "hidden") return null;
          const b = e.getBoundingClientRect();
          return b.width && b.height ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height } : null;
        };
        return {
          hOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          gbar: box("#gbar"),
          gpick: box("#gpick"),
          drive: box("#drive"),
          gCust: box("#gCust"),
        };
      });
      expect(r.hOverflow).toBe(false);
      expect(overlap(r.gbar, r.gpick)).toBe(false);
      expect(r.drive.height).toBeGreaterThanOrEqual(42);
      expect(r.gCust.height).toBeGreaterThanOrEqual(42);
    });
  });
}
