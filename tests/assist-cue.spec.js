// The driving assist slowing the car with GAS held is said on the HUD (Port Meridien's sign, ported 29 Dec 2026 with the
// junction fix): without it the car just looks broken.
const { test, expect } = require("./support/game");
const { watchDial } = require("./support/dial");

// at speed with W held, step the physics until the assist cuts the throttle (or give up after 20 s)
const untilCut = (on) => {
  const T = __T, P = T.P;
  T.save.assist = on;
  P.laneT = null;
  P.vx = Math.sin(P.h) * 55;
  P.vz = Math.cos(P.h) * 55;
  T.keys.w = true;
  for (let i = 0; i < 1200; i++) {
    T.driveUpdate(1 / 60);
    if (P.aCut) return { step: i, kph: Math.round(Math.hypot(P.vx, P.vz) * 3.6) };
  }
  return null;
};
const sign = (game) =>
  game.eval(() => ({ sign: !document.getElementById("assistCue").classList.contains("hide"), held: document.getElementById("bG").classList.contains("held") }));

test.describe("driving assist sign", () => {
  test("with GAS held, ASSIST: SLOWING shows and the GAS pad dims while the assist holds the car back, then both clear", async ({ game, page }) => {
    await game.open({ save: { v: 3, assist: true, auto: false } });
    await game.driveOut();
    await game.park();
    expect(await sign(game)).toEqual({ sign: false, held: false });
    expect(await game.eval(untilCut, true), "the assist held the car back within 20 s at 200 km/h").not.toBeNull();
    await expect.poll(() => sign(game)).toEqual({ sign: true, held: true });
    await expect(page.locator("#assistCue")).toHaveText("ASSIST: SLOWING");
    // let go of GAS: the assist no longer holds anything back, and the sign goes after its short hold
    await game.eval(() => { __T.keys.w = false; __T.P.aCut = false; });
    await expect.poll(() => sign(game)).toEqual({ sign: false, held: false });
  });

  test("with the assist off it never holds the car back, so the sign never shows", async ({ game }) => {
    await game.open({ save: { v: 3, assist: false } });
    await game.driveOut();
    await game.park();
    expect(await game.eval(untilCut, false)).toBeNull();
    await game.eval(() => { __T.keys.w = false; });
  });

  for (const [name, width, height, touch] of [["desktop", 1366, 768, false], ["phone upright", 392, 731, true], ["small phone upright", 320, 568, true], ["phone sideways", 844, 390, true], ["small phone sideways", 480, 320, true], ["phone sideways with the address bar", 740, 320, true], ["narrow window", 600, 700, false]]) {
    test.describe(name, () => {
      test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
      test("the sign stays on the speedometer's foot, clear of the speed, KM/H, messages, the pads and the screen's edge", async ({ game, page }) => {
        await game.open({ save: { v: 3, assist: true, auto: false }, realFonts: true });
        await game.driveOut();
        await game.park();
        await game.eval(watchDial);
        await game.frames(3);
        // measured in one go: the HUD's next frame puts the sign away again, since nothing is slowing the car
        // in the game's own font, and in a much wider one: the first time, the sign can show before its font has loaded
        for (const font of ["", "monospace"]) {
          const r = await game.eval((font) => {
            Object.assign(document.getElementById("assistCue").style, font ? { fontFamily: font, letterSpacing: ".2em" } : {}); // about 150 px on one line
            __T.toast("A MESSAGE", "Two lines of text, as long as the game's own ones are");
            __T.show("assistCue", true);
            // the longest place name: the game writes it every 0.4 s, so after park() it could be the last place's or this one's
            document.getElementById("zone").textContent = "SANTA EULÀRIA";
            const box = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
            return { sign: box("#assistCue"), speedo: box("#speedo"), dial: window.__dial(), others: Object.fromEntries(["#toasts .toast", "#bG", "#bB", "#minWrap", "#tl"].map((s) => [s, box(s)])) };
          }, font);
          const c = r.sign, sp = r.speedo;
          expect(c.w, "the sign is on screen").toBeGreaterThan(60);
          // on the dial's foot: it starts inside the dial, and in the game's own font it ends there too
          expect(c.x >= 0 && c.x + c.w <= width && c.y + c.h <= height && c.y >= sp.y && c.y < sp.y + sp.h, JSON.stringify(r)).toBe(true);
          if (!font) expect(c.y + c.h, "the sign is one line, inside the dial").toBeLessThanOrEqual(sp.y + sp.h + 1);
          expect(Object.keys(r.dial).sort(), "the dial shows a speed and its unit").toEqual(["speed", "unit"]);
          for (const [s, o] of [...Object.entries(r.others), ...Object.entries(r.dial)])
            if (o.w) expect(c.x < o.x + o.w && o.x < c.x + c.w && c.y < o.y + o.h && o.y < c.y + c.h, `${s} overlaps the sign: ${JSON.stringify(r)}`).toBe(false);
        }
      });
    });
  }
});
