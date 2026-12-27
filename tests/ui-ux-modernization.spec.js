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

// Text over the 3D picture must be readable whatever is behind it: the worst case is a white car or a bright field.
// The contrast of the text with its own backing laid over white, by the WCAG formula (4.5 is the least for small text)
const OVER_WHITE = (ids) => {
  const rgba = (v) => { const n = v.match(/[\d.]+/g).map(Number); return n.length > 3 ? n : [...n, 1]; };
  const lum = (c) => c.reduce((a, v, i) => a + [0.2126, 0.7152, 0.0722][i] * ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), 0);
  return ids.map((id) => {
    const el = document.getElementById(id), chain = [];
    for (let e = el; e && !["load", "replay"].includes(e.id); e = e.parentElement) chain.unshift(rgba(getComputedStyle(e).backgroundColor));
    const over = (c, [r, g, b, a]) => [r, g, b].map((v, i) => v * a + c[i] * (1 - a)), back = chain.reduce(over, [255, 255, 255]);
    const ink = over(back, rgba(getComputedStyle(el).color).map((v, i) => (i === 3 ? v * getComputedStyle(el).opacity : v))), [x, y] = [lum(ink), lum(back)].sort((p, q) => q - p);
    return +((x + 0.05) / (y + 0.05)).toFixed(1);
  });
};

test("the start screen's messages are readable over a white car", async ({ game, page }) => {
  await game.open({ autostart: false });
  await page.locator("#lstart").waitFor({ state: "visible" });
  await expect(page.locator("#lmsg")).toHaveText("Ready");
  for (const c of await game.eval(OVER_WHITE, ["lmsg", "lcl", "lhint"])) expect(c).toBeGreaterThanOrEqual(4.5);
});

test("the replay's title is readable over bright scenery", async ({ game }) => {
  await game.open();
  await game.driveOut();
  await game.steps(120);
  await game.eval(() => { __T.pauseOn(); document.getElementById("pReplay").click(); });
  await game.waitState("REPLAY");
  for (const c of await game.eval(OVER_WHITE, ["rpMeta"])) expect(c).toBeGreaterThanOrEqual(4.5);
});

for (const [w, h] of [[390, 844], [360, 640], [430, 932]])
  test(`on an upright phone the dealership's whole car stands between the list and its name (${w}x${h})`, async ({ game, page }) => {
    await page.setViewportSize({ width: w, height: h });
    await game.open();
    await game.driveOut();
    const r = await game.eval(async () => {
      const T = __T, box = (q) => document.querySelector(q).getBoundingClientRect(), out = [];
      T.openDealer();
      // a car with a short name and one whose name takes two lines, nose to the camera (the lowest it reaches)
      const byName = T.CARS.map((c, i) => [c.md.length, i]).sort((a, b) => a[0] - b[0]);
      for (const i of [byName[0][1], byName[byName.length - 1][1]]) {
        T.dPick(i);
        for (let k = 0; k < 8; k++) await new Promise((f) => requestAnimationFrame(f));
        const cam = T.camera, to = new THREE.Vector3(cam.position.x - T.SHOW.x, 0, cam.position.z - T.SHOW.z).normalize();
        const y = (d, up) => { const v = new THREE.Vector3(T.SHOW.x + to.x * d, T.SHOW.y + up, T.SHOW.z + to.z * d).project(cam); return ((1 - v.y) / 2) * innerHeight; };
        // side-on, nose and tail stay on the screen
        const x = (d) => { const v = new THREE.Vector3(T.SHOW.x + to.z * d, T.SHOW.y + 0.6, T.SHOW.z - to.x * d).project(cam); return ((1 + v.x) / 2) * innerWidth; };
        const ends = [x(-2.15), x(2.15)], rows = new Set([...document.querySelectorAll("#dBar .acts .btn:not(.hide)")].map((b) => b.offsetTop)).size;
        out.push({ car: T.CARS[i].md, cutOff: Math.max(0, Math.round(-Math.min(...ends)), Math.round(Math.max(...ends) - innerWidth)), rows, noseOverName: Math.max(0, Math.round(y(2.2, 0.25) - box("#dBar .cname").top)), roofUnderList: Math.max(0, Math.round(box("#dList").bottom - y(0, 1.35))) });
      }
      return out;
    });
    for (const c of r) expect(c).toMatchObject({ cutOff: 0, rows: 1, noseOverName: 0, roofUnderList: 0 });
  });
