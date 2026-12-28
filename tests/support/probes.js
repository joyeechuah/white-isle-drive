// Page-side counters for leak checks, installed before the game's code runs (page.addInitScript):
//   __probe.listeners()  event listeners currently attached anywhere in the page
//   __probe.timers()     timeouts and intervals currently pending
// They wrap the browser's own functions and change nothing about how they behave.
function installProbes() {
  const live = new WeakMap();
  let listeners = 0;
  const key = (type, fn, opt) => type + "|" + (typeof opt === "boolean" ? opt : !!(opt && opt.capture));
  const add = EventTarget.prototype.addEventListener,
    rem = EventTarget.prototype.removeEventListener;
  // a listener for one event ({ once: true }) goes by itself once it has run, without removeEventListener: the browser is
  // given a stand-in that says so. type|capture -> listener -> stand-in, for each target
  const once = new WeakMap();
  const standIn = (t, k, fn) => once.get(t)?.get(k)?.get(fn);
  EventTarget.prototype.addEventListener = function (type, fn, opt) {
    const signal = opt && typeof opt === "object" ? opt.signal : null;
    // with a signal already aborted, the browser adds nothing
    if (fn && !(signal && signal.aborted)) {
      let m = live.get(this);
      if (!m) live.set(this, (m = new Map()));
      const k = key(type, fn, opt);
      let s = m.get(k);
      if (!s) m.set(k, (s = new Set()));
      // already there: the browser ignores a second one, whatever its options
      if (s.has(fn)) return undefined;
      s.add(fn);
      listeners++;
      // aborting the signal later takes the listener away, without removeEventListener
      if (signal) add.call(signal, "abort", () => {
        if (s.delete(fn)) listeners--;
        once.get(this)?.get(k)?.delete(fn);
      }, { once: true });
      if (opt && typeof opt === "object" && opt.once) {
        const run = function (e) {
          if (s.delete(fn)) listeners--;
          once.get(this)?.get(k)?.delete(fn);
          return typeof fn === "function" ? fn.call(this, e) : fn.handleEvent(e);
        };
        if (!once.has(this)) once.set(this, new Map());
        const byKey = once.get(this);
        if (!byKey.has(k)) byKey.set(k, new Map());
        byKey.get(k).set(fn, run);
        return add.call(this, type, run, opt);
      }
    }
    return add.call(this, type, fn, opt);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, opt) {
    const k = key(type, fn, opt),
      s = live.get(this)?.get(k),
      run = standIn(this, k, fn);
    if (s && s.delete(fn)) listeners--;
    if (run) once.get(this).get(k).delete(fn);
    return rem.call(this, type, run || fn, opt);
  };
  const pending = new Set();
  const st = window.setTimeout,
    ct = window.clearTimeout,
    si = window.setInterval,
    ci = window.clearInterval;
  window.setTimeout = function (fn, ms, ...a) {
    const id = st.call(
      window,
      function () {
        pending.delete(id);
        return typeof fn === "function" ? fn.apply(this, arguments) : undefined;
      },
      ms,
      ...a
    );
    pending.add(id);
    return id;
  };
  window.clearTimeout = function (id) {
    pending.delete(id);
    return ct.call(window, id);
  };
  window.setInterval = function (fn, ms, ...a) {
    const id = si.call(window, fn, ms, ...a);
    pending.add(id);
    return id;
  };
  window.clearInterval = function (id) {
    pending.delete(id);
    return ci.call(window, id);
  };
  window.__probe = { listeners: () => listeners, timers: () => pending.size };
}

module.exports = { installProbes };
