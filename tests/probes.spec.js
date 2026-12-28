// The leak detector (tests/support/probes.js) against the browser's own behaviour. Its other tests run in Node
// (tests/probes.node.cjs); these can't, because Node takes a listener away by itself when an old signal aborts.
const { test, expect } = require("@playwright/test");
const { installProbes } = require("./support/probes");

// each adds a listener with a signal, lets it go, adds it again without one, then aborts the old signal
const AGAIN = {
  "removed by hand": (t, fn, signal) => { t.addEventListener("x", fn, { signal }); t.removeEventListener("x", fn); },
  "gone after its one event": (t, fn, signal) => { t.addEventListener("x", fn, { signal, once: true }); t.dispatchEvent(new Event("x")); },
};

for (const [how, letGo] of Object.entries(AGAIN))
  test(`aborting the signal of a listener ${how} leaves a newer one counted, working and removable`, async ({ page }) => {
    const check = (letGo) => {
      const seen = [], t = new EventTarget(), n = () => window.__probe && window.__probe.listeners();
      let calls = 0;
      const fn = () => calls++, fire = () => { calls = 0; t.dispatchEvent(new Event("x")); seen.push(calls); };
      const start = n(), count = [];
      for (const opt of [{ once: true }, {}]) {
        const s = new AbortController();
        (0, eval)("(" + letGo + ")")(t, fn, s.signal);
        t.addEventListener("x", fn, opt);
        s.abort();
        count.push(n() - start);
        t.removeEventListener("x", fn);
        count.push(n() - start);
        fire();
        t.addEventListener("x", fn, opt);
        fire();
        t.removeEventListener("x", fn);
      }
      return { seen, count };
    };
    const own = await page.evaluate(check, letGo.toString());
    expect(own.seen, "calls after removing it, and after adding it back").toEqual([0, 1, 0, 1]);
    await page.evaluate(installProbes);
    expect(await page.evaluate(check, letGo.toString())).toEqual({ seen: own.seen, count: [1, 0, 1, 0] });
  });
