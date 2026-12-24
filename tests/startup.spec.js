// The first minute: leaving the window while the garage door opens pauses the game, and a song the browser can't play is
// passed over quietly.
const { test, expect } = require("./support/game");

test("leaving the window while the garage door opens pauses the game on the road; coming back in time doesn't", async ({ game }) => {
  await game.open();
  const leave = (back) => game.eval(async (back) => {
    const T = __T;
    window.__DTMAX = 0.25;
    T.goDrive();
    window.__autostart = 0;
    dispatchEvent(new Event("blur"));
    if (back) dispatchEvent(new Event("focus"));
    while (T.state === "EXIT") await new Promise((r) => requestAnimationFrame(r));
    window.__autostart = 1; window.__DTMAX = 0;
    return T.state;
  }, back);
  expect(await leave(false)).toBe("PAUSE");
  await game.eval(() => { __T.pauseOff(); __T.goGarage(false); });
  await game.waitState("GARAGE");
  expect(await leave(true)).toBe("DRIVE");
});

test("a song the browser can't decode is tried again later, without an error", async ({ game }) => {
  await game.open();
  const r = await game.eval(async () => {
    const T = __T, errors = [], on = (e) => errors.push(String(e.reason));
    addEventListener("unhandledrejection", on);
    T.audioInit();
    const name = Object.keys(T.SONGS)[0], S = T.SONGS[name];
    S.bytes = new Uint8Array(64).buffer; S.st = "fetched";
    T.songDecode(name);
    const t0 = performance.now();
    while (S.st === "decoding" && performance.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, 300));
    removeEventListener("unhandledrejection", on);
    return { st: S.st, errors };
  });
  expect(r).toEqual({ st: "failed", errors: [] });
});
