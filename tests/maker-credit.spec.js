// The credit on the start screen: who makes the game and where, readable on every screen and clear of the buttons.
const { test, expect } = require("./support/game");

const SIZES = [[1280, 720], [1024, 768], [844, 390], [667, 375], [568, 320], [412, 800], [320, 568]];

test("the start screen says who makes the game and where, clear of everything else on it", async ({ game, page }) => {
  await game.open({ autostart: false });
  await expect(page.locator("#lstart")).toBeVisible({ timeout: 180_000 });
  const credit = page.locator("#lby");
  await expect(credit).toHaveText("Made by joyeechuah · George Town, Penang, Malaysia");
  // the fullest the start screen gets: the cloud save button and its line show too, as on the game's own site
  await page.evaluate(() => {
    document.getElementById("lcloud").classList.remove("hide");
    document.getElementById("lcl").textContent = "Sign in with Google to back up your cars and credits and play on any device";
  });
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    const at = await page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect(), by = box(document.getElementById("lby"));
      const rest = [...document.querySelectorAll("#load > :not(#lby)")].filter((e) => box(e).height > 0);
      return { top: by.top, bottom: by.bottom, above: Math.max(...rest.map((e) => box(e).bottom)), first: Math.min(...rest.map((e) => box(e).top)), h: innerHeight };
    });
    expect.soft(at.bottom, `on screen at ${width}x${height}`).toBeLessThanOrEqual(at.h);
    expect.soft(at.top, `below the rest at ${width}x${height}`).toBeGreaterThanOrEqual(at.above);
    expect.soft(at.first, `the title still fits at ${width}x${height}`).toBeGreaterThanOrEqual(0);
  }
  await page.locator("#lstart").click();
  await page.locator("#howGo").click();
  await expect(page.locator("#gui")).toBeVisible({ timeout: 15_000 });
  await expect(credit, "gone once the game starts").toBeHidden();
});
