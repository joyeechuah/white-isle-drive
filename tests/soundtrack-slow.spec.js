// The soundtrack on a slow connection. A phone recording (29 Dec 2026) had the composed backup music for a whole night
// drive: DRIVE was pressed before the 2.7 MB night song had arrived. The backup also overloads a phone's audio thread, heard
// as the sound breaking up (found in Port Meridien, 17 Nov 2026), so phones don't play it at all.
const { test, expect } = require("./support/game");

// Songs arrive at window.__songRate bytes a second each, in ten pieces a second, once the page asks for them
const slowSongs = () => {
  window.__songRate = 60000;
  window.__osc = 0;
  const osc = AudioContext.prototype.createOscillator;
  AudioContext.prototype.createOscillator = function () { window.__osc++; return osc.apply(this, arguments); };
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, options) => {
    if (!String(url).endsWith(".mp3")) return realFetch(url, options);
    const all = new Uint8Array(await (await realFetch(url)).arrayBuffer());
    let at = 0;
    return new Response(new ReadableStream({
      async pull(c) {
        await new Promise((r) => setTimeout(r, 100));
        const n = Math.round(window.__songRate / 10);
        c.enqueue(all.slice(at, at + n));
        at += n;
        if (at >= all.length) c.close();
      },
    }));
  };
};
const night = (game) => game.eval(() => { const S = __T.SONGS.night; return { st: S.st, playing: !!S.p && !S.p.end, osc: window.__osc, now: __T.AC.currentTime }; });

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("driving off at night before the song has arrived plays the song's first part, never the backup", async ({ game, page }) => {
    await page.addInitScript(slowSongs);
    await game.open();
    await game.eval(() => { __T.save.tod = 21.5; __T.applyDayNight(); });
    await page.touchscreen.tap(195, 300);
    await expect.poll(() => game.eval(() => __T.AC && __T.AC.state), { timeout: 30000 }).toBe("running");
    await page.waitForTimeout(5000);
    await game.driveOut();
    const osc = await game.eval(() => window.__osc);
    await expect.poll(() => night(game).then((s) => s.playing), { timeout: 15000 }).toBe(true);
    const s = await night(game);
    expect(s.st, "most of the file is still on its way").toBe("loading");
    expect(s.osc - osc, "notes of the backup music").toBeLessThan(5);
  });

  test("with no song able to load there is no backup music, only the engine", async ({ game, page }) => {
    game.allowErrors.push(/Failed to load resource/);
    await page.route("**/audio/*.mp3", (r) => r.fulfill({ status: 404, body: "" }));
    await page.addInitScript(slowSongs);
    await game.open();
    await page.touchscreen.tap(195, 300);
    await expect.poll(() => game.eval(() => __T.AC && __T.AC.state), { timeout: 30000 }).toBe("running");
    const before = await game.eval(() => window.__osc);
    await page.waitForTimeout(6000);
    expect((await game.eval(() => window.__osc)) - before).toBeLessThan(5);
  });
});

test("the first part of every song matches the whole song, so one can take over from the other", async ({ game, page }) => {
  await game.open();
  const urls = await game.eval(() => Object.values(__T.SONGS).map((S) => S.url));
  const out = await page.evaluate(async (urls) => {
    const ctx = new OfflineAudioContext(2, 1, 48000), out = [];
    for (const url of urls) {
      const all = await (await fetch(url)).arrayBuffer(), head = await ctx.decodeAudioData(all.slice(0, 320000)), full = await ctx.decodeAudioData(all);
      const a = head.getChannelData(0), b = full.getChannelData(0);
      let worst = 0;
      for (let i = 0; i < a.length - 48000 * 0.05; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
      out.push({ url, seconds: head.duration, worst });
    }
    return out;
  }, urls);
  for (const o of out) {
    expect(o.seconds, o.url).toBeGreaterThan(15);
    expect(o.worst, o.url + ": largest difference between the two").toBeLessThan(0.001);
  }
});

test("a song that started from its first part carries on in the same place when the rest arrives", async ({ game, page }) => {
  await page.addInitScript(slowSongs);
  await game.open();
  await page.mouse.click(2, 2);
  const lounge = () => game.eval(() => { const S = __T.SONGS.lounge, P = S.p; return { st: S.st, t0: P && P.t0, buf: P && P.buf.duration, whole: !!P && P.buf === S.buf }; });
  await expect.poll(() => lounge().then((s) => s.t0 > 0), { timeout: 30000 }).toBe(true);
  const before = await lounge();
  expect(before.st).toBe("loading");
  expect(before.buf).toBeLessThan(60);
  await page.evaluate(() => { window.__songRate = 5e6; });
  await expect.poll(() => lounge().then((s) => s.whole), { timeout: 20000 }).toBe(true);
  const after = await lounge();
  expect(after.buf).toBeGreaterThan(100);
  expect(Math.abs(after.t0 - before.t0), "seconds the song jumped").toBeLessThan(0.001);
});

test("a first part that runs out before more has arrived: the song carries on from where it stopped", async ({ game, page }) => {
  await page.addInitScript(slowSongs);
  await game.open();
  await page.mouse.click(2, 2);
  await expect.poll(() => game.eval(() => !!(__T.SONGS.lounge.p && __T.SONGS.lounge.st === "loading")), { timeout: 30000 }).toBe(true);
  // the connection all but stops, and the first part has been over for a while
  const end = await game.eval(() => { window.__songRate = 1000; const P = __T.SONGS.lounge.p; P.t0 -= P.buf.duration + 5; return P.buf.duration; });
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.__songRate = 5e6; });
  await expect.poll(() => game.eval(() => { const S = __T.SONGS.lounge; return !!S.p && S.p.buf === S.buf; }), { timeout: 20000 }).toBe(true);
  const at = await game.eval(() => __T.AC.currentTime - __T.SONGS.lounge.p.t0);
  expect(at, "place in the song").toBeGreaterThan(end - 1);
  expect(at, "place in the song").toBeLessThan(end + 12);
});
