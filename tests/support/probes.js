// Page-side counters for leak checks, installed before the game's code runs (page.addInitScript):
//   __probe.listeners()  event listeners currently attached anywhere in the page
//   __probe.timers()     timeouts and intervals currently pending
// They wrap the browser's own functions and change nothing about how they behave.
function installProbes() {
  // target -> type|capture -> listener -> its registration
  const live = new WeakMap();
  let listeners = 0;
  const key = (type, fn, opt) => type + "|" + (typeof opt === "boolean" ? opt : !!(opt && opt.capture));
  const add = EventTarget.prototype.addEventListener,
    rem = EventTarget.prototype.removeEventListener;
  const find = (t, k, fn) => live.get(t)?.get(k)?.get(fn);
  // forget a registration. The listener may have been removed and added again since: then the one there now stays
  const drop = (t, k, fn, reg) => {
    if (find(t, k, fn) !== reg) return;
    live.get(t).get(k).delete(fn);
    listeners--;
    if (reg.signal) rem.call(reg.signal, "abort", reg.aborted);
  };
  EventTarget.prototype.addEventListener = function (type, fn, opt) {
    const k = key(type, fn, opt),
      signal = opt && typeof opt === "object" ? opt.signal : null;
    // with a signal already aborted, the browser adds nothing
    if (!fn || (signal && signal.aborted)) return add.call(this, type, fn, opt);
    // already there: the browser ignores a second one, whatever its options
    if (find(this, k, fn)) return undefined;
    // run: what the browser is given. aborted: aborting the signal takes the listener away, without removeEventListener
    const reg = { run: fn, signal, aborted: () => drop(this, k, fn, reg) };
    // a listener for one event ({ once: true }) also goes by itself, once it has run: a stand-in says so
    if (opt && typeof opt === "object" && opt.once)
      reg.run = function (e) {
        drop(this, k, fn, reg);
        return typeof fn === "function" ? fn.call(this, e) : fn.handleEvent(e);
      };
    if (!live.has(this)) live.set(this, new Map());
    const byKey = live.get(this);
    if (!byKey.has(k)) byKey.set(k, new Map());
    byKey.get(k).set(fn, reg);
    listeners++;
    if (signal) add.call(signal, "abort", reg.aborted, { once: true });
    return add.call(this, type, reg.run, opt);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, opt) {
    const k = key(type, fn, opt),
      reg = find(this, k, fn);
    if (reg) drop(this, k, fn, reg);
    return rem.call(this, type, reg ? reg.run : fn, opt);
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
