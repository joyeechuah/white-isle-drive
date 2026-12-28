"use strict";
// The leak detector the browser tests use (tests/support/probes.js), checked by itself.
const test = require("node:test");
const assert = require("node:assert/strict");
const { installProbes } = require("./support/probes");

// the detector wraps the browser's own functions: each test gets a fresh one, and Node gets its own functions back
function withProbes(run) {
  const proto = EventTarget.prototype, { addEventListener, removeEventListener } = proto, had = globalThis.window;
  try {
    globalThis.window = /** @type {any} */ ({});
    installProbes();
    run(() => window.__probe.listeners());
  } finally {
    Object.assign(proto, { addEventListener, removeEventListener });
    if (had === undefined) delete globalThis.window;
    else globalThis.window = had;
  }
}

test("a listener added for one event is no longer counted once it has run", () =>
  withProbes((count) => {
    const t = new EventTarget();
    let calls = 0;
    t.addEventListener("x", () => calls++, { once: true });
    assert.equal(count(), 1);
    t.dispatchEvent(new Event("x"));
    t.dispatchEvent(new Event("x"));
    assert.equal(calls, 1);
    assert.equal(count(), 0);
  }));

test("a one-event listener can still be removed by hand, counts once if added twice, and runs with the right this", () =>
  withProbes((count) => {
    const t = new EventTarget();
    let calls = 0, self = null;
    function fn() { calls++; self = this; }
    t.addEventListener("x", fn, { once: true });
    t.addEventListener("x", fn, { once: true });
    assert.equal(count(), 1);
    t.removeEventListener("x", fn);
    assert.equal(count(), 0);
    t.dispatchEvent(new Event("x"));
    assert.equal(calls, 0);
    t.addEventListener("x", fn, { once: true });
    t.dispatchEvent(new Event("x"));
    assert.deepEqual([calls, self === t, count()], [1, true, 0]);
    const obj = { n: 0, handleEvent() { this.n++; } };
    t.addEventListener("x", obj, { once: true });
    t.dispatchEvent(new Event("x"));
    assert.deepEqual([obj.n, count()], [1, 0]);
  }));

test("a listener whose signal is aborted, before or after it is added, isn't counted and doesn't block a later one", () =>
  withProbes((count) => {
    const t = new EventTarget(), early = new AbortController(), late = new AbortController();
    let calls = 0;
    const fn = () => calls++;
    early.abort();
    t.addEventListener("x", fn, { signal: early.signal });
    assert.equal(count(), 0);
    t.addEventListener("x", fn, { signal: late.signal });
    // Node, unlike a browser, listens to the signal with a listener of its own, which is counted too
    assert.ok(count() >= 1);
    late.abort();
    assert.equal(count(), 0);
    t.addEventListener("x", fn);
    t.dispatchEvent(new Event("x"));
    assert.deepEqual([calls, count()], [1, 1]);
  }));

test("a listener that is left behind is still counted", () =>
  withProbes((count) => {
    const t = new EventTarget(), fn = () => {};
    t.addEventListener("x", fn);
    t.addEventListener("x", fn, true);
    t.dispatchEvent(new Event("x"));
    assert.equal(count(), 2);
    t.removeEventListener("x", fn);
    assert.equal(count(), 1);
  }));
