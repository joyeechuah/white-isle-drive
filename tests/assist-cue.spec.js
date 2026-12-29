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
    // the words are only up for 1.5 s, so every change is noted in the page: looked at from here, a slow machine could miss them
    await game.eval(() => {
      const cue = document.getElementById("assistCue"), pad = document.getElementById("bG"), seen = (window.__cue = []);
      const o = new MutationObserver(() => seen.push({ sign: !cue.classList.contains("hide"), held: pad.classList.contains("held") }));
      for (const e of [cue, pad]) o.observe(e, { attributes: true, attributeFilter: ["class"] });
    });
    expect(await game.eval(untilCut, true), "the assist held the car back within 20 s at 200 km/h").not.toBeNull();
    await expect.poll(() => game.eval(() => window.__cue)).toContainEqual({ sign: true, held: true });
    await expect(page.locator("#assistCue")).toHaveText("ASSIST: SLOWING");
    // let go of GAS: the assist no longer holds anything back, and the sign goes after its short hold
    await game.eval(() => { __T.keys.w = false; __T.P.aCut = false; });
    await expect.poll(() => sign(game)).toEqual({ sign: false, held: false });
  });

  // GAS held in a fast car, the assist slows it for one bend after another: the sign was up for 57% of the time on the
  // island's roads (Dec 2026). It says so at the start of each slowdown; the pad shows how long it lasts
  test("the words show for the first 1.5 s of each slowdown, and the GAS pad stays dim until it ends", async ({ game }) => {
    await game.open({ save: { v: 3, assist: true, auto: false } });
    await game.driveOut();
    await game.park();
    // the HUD's own steps, in one go, so the time is the game's and not the machine's: seconds of words and of dimmed pad
    const r = await game.eval(() => {
      const T = __T, cue = document.getElementById("assistCue"), pad = document.getElementById("bG");
      const run = (cut, seconds) => {
        const o = { words: 0, dim: 0, from: null };
        for (let i = 0; i < Math.round(seconds * 60); i++) {
          T.P.aCut = cut;
          T.updateHUD(1 / 60);
          if (!cue.classList.contains("hide")) { o.words += 1 / 60; o.from ??= i / 60; }
          if (pad.classList.contains("held")) o.dim += 1 / 60;
        }
        T.P.aCut = false;
        return o;
      };
      run(false, 1);
      const out = { long: run(true, 5), gap: run(false, 0.3), again: run(true, 2), after: run(false, 2), next: run(true, 1), ended: run(false, 2), brief: run(true, 0.1), hold: run(false, 2) };
      return out;
    });
    const near = (o, words, dim, what) => { expect(o.words, `${what}: words, ${JSON.stringify(r)}`).toBeCloseTo(words, 1); expect(o.dim, `${what}: dimmed pad, ${JSON.stringify(r)}`).toBeCloseTo(dim, 1); };
    near(r.long, 1.5, 5, "a slowdown of 5 s");
    expect(r.long.from, "the words are there from its first frame").toBe(0);
    // the limit comes and goes in a bend: a gap this short is the same slowdown, so the words don't come back
    near(r.gap, 0, 0.3, "the assist lets go for 0.3 s");
    near(r.again, 0, 2, "and holds on");
    near(r.after, 0, 0.6, "then lets go: the pad's short hold");
    near(r.next, 1, 1, "the next slowdown says so again");
    near(r.ended, 0.5, 0.6, "and its words end with it");
    // a touch of it still shows long enough to read
    near(r.brief, 0.1, 0.1, "a slowdown of 0.1 s");
    near(r.hold, 0.6, 0.6, "and its short hold");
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
