// Crossing the line. A review video (30 Dec 2026) had LEVEL 4 on top of the word FINISH; on small phones held upright the
// word also ran under the time panel.
const { test, expect } = require("./support/game");

const SIZES = {
  "phone upright": { touch: true, sizes: [[320, 568], [360, 560], [360, 640], [375, 553], [375, 667], [390, 664], [390, 844], [430, 932]] },
  "phone sideways": { touch: true, sizes: [[640, 360], [667, 331], [780, 284], [844, 390], [932, 430]] },
  computer: { touch: false, sizes: [[1280, 720], [800, 600], [640, 480], [500, 700]] },
};

// A time trial with its ghost's row showing (the tallest panel), over the line with enough credits for a new level. Gives the
// messages on screen at that moment. hold: stay in it; the results open once the car has stopped, and here it stands still
const finish = (game, hold) => game.eval((hold) => {
  const T = __T;
  T.startEvent(T.EVENTS.find((E) => E.type === "tt"));
  T.ev.phase = "run";
  T.ev.t = 30;
  T.show("evGhost", true);
  T.toast("MISSED CHECKPOINT", "Drive back through the finish line to continue", "bad");
  T.finishEvent(30);
  T.show("evhud", true);
  if (hold) T.ev.phase = "run";
  return [...document.querySelectorAll("#toasts .toast b")].map((b) => b.textContent);
}, hold);
const texts = (game) => game.eval(() => [...document.querySelectorAll("#toasts .toast b")].map((b) => b.textContent));

for (const [name, { touch, sizes }] of Object.entries(SIZES)) {
  test.describe(name, () => {
    test.use(touch ? { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } });
    test(`${name}: nothing covers the word FINISH`, async ({ game, page }) => {
      await game.open({ realFonts: true });
      await game.driveOut();
      await finish(game, true);
      await expect(page.locator("#count")).toHaveText("FINISH");
      const bad = [];
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await game.frames(3);
        bad.push(...await game.eval((size) => {
          __T.show("evGhost", true);
          const box = (e) => e.getBoundingClientRect(), f = box(document.getElementById("count")), out = [];
          if (!f.width) out.push(`${size}: FINISH isn't showing`);
          if (f.left < 0 || f.right > innerWidth) out.push(`${size}: off the screen`);
          for (const e of [...["evhud", "speedo", "bB", "bG", "bH"].map((id) => document.getElementById(id)), ...document.querySelectorAll("#toasts .toast")]) {
            const b = box(e), x = Math.min(b.right, f.right) - Math.max(b.left, f.left), y = Math.min(b.bottom, f.bottom) - Math.max(b.top, f.top);
            if (b.width && x > 1 && y > 1) out.push(`${size}: ${e.id || e.textContent} ${Math.round(x)}x${Math.round(y)}`);
          }
          return out;
        }, `${width}x${height}`));
      }
      expect(bad).toEqual([]);
    });
  });
}

test("a new level reached over the line is announced once the results are closed", async ({ game, page }) => {
  await game.open();
  await game.driveOut();
  expect(await finish(game), "messages while FINISH shows").toEqual([]);
  await expect(page.locator("#result")).toBeVisible();
  await page.locator("#rOk").click();
  await game.waitState("DRIVE");
  expect((await texts(game)).filter((t) => /^LEVEL \d+$/.test(t))).toHaveLength(1);
});
