// On a phone, with the damage pill showing in the top-left column (money, damage, level, place), the minimap stays
// clear of that column: it moves down as the column grows in portrait, and in landscape the pill sits beside the
// money so the column keeps its height. A phone video showed the minimap over the place and the clock after a crash.
const { test, expect } = require("./support/game");
const { watchDial } = require("./support/dial");

const overlap = (a, b) => a && b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;

for (const [name, w, h] of [["portrait", 390, 844], ["landscape", 844, 390], ["small landscape", 740, 360]])
  test.describe(name, () => {
    test.use({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    test(`${name}: with the damage pill showing, the minimap covers nothing in the column`, async ({ game, page }) => {
      await game.open();
      await game.driveOut();
      await game.park();
      await game.eval(() => { __T.P.damage = 40; document.getElementById("damageHud").classList.remove("hide"); });
      await page.waitForTimeout(100);
      const r = await game.eval(() => {
        const box = (sel) => { const e = document.querySelector(sel); if (!e || e.classList.contains("hide")) return null; const b = e.getBoundingClientRect(); return b.width && b.height ? b : null; };
        return { col: ["#tl .money", "#damageHud", "#tl .lvl", "#tl .loc"].map(box), mini: box("#mini") };
      });
      expect(r.col.every(Boolean), "the whole column is on screen").toBe(true);
      expect(r.mini, "the minimap is on screen").toBeTruthy();
      for (const b of r.col) expect(overlap(b, r.mini), "the minimap covers part of the column").toBe(false);
      expect(r.mini.bottom, "the minimap stays on screen").toBeLessThanOrEqual(h);
    });
  });

// Every part of the HUD against every other, whatever is on at the time: a contract, a race or a time trial with its
// ghost, a test drive, a free-ride streak, a message, the damage button, WRONG WAY. The sizes are those a phone's
// browser leaves with its address bar showing (a phone held sideways is then only 280 to 340 px tall) as well as the
// whole screen. The game's own fonts, and the longest texts it shows: the camera's name, the contract, the GPS line.
const PARTS = (o = {}) => {
  const $ = (id) => document.getElementById(id), M = {};
  if (o.wrong) $("wrong").classList.remove("hide");
  if (o.objective) $("jbObj").textContent = o.objective;
  const add = (name, e) => {
    if (!e || !(e.textContent.trim() || e.tagName === "CANVAS")) return;
    for (let q = e; q; q = q.parentElement) { const s = getComputedStyle(q); if (s.display === "none" || s.visibility === "hidden" || +s.opacity < 0.15) return; }
    const r = e.getBoundingClientRect();
    if (r.width > 2 && r.height > 2) M[name] = r;
  };
  for (const id of ["chMap", "chCam", "chRear", "chPhoto", "chPause", "damageHud", "speedo", "mini", "gpsTxt", "evhud", "jobhud", "streak", "tdPill", "wrong", "prompt", "bL", "bR", "bH", "bG", "bB"]) add(id, $(id));
  for (const c of ["money", "lvl", "loc"]) add(c, document.querySelector("#tl ." + c));
  add("message", document.querySelector("#toasts .toast"));
  // the driving assist's sign can come up at any time. It hangs on the dial's foot, so it's checked against the dial's text
  $("assistCue").classList.remove("hide");
  add("sign", $("assistCue"));
  $("assistCue").classList.add("hide");
  for (const [n, b] of Object.entries(window["__dial"]())) M[n] = new DOMRect(b.x, b.y, b.w, b.h);
  const ON = { sign: ["speedo"], speed: ["speedo"], unit: ["speedo"] };
  const bad = [], k = Object.keys(M);
  for (const n of k) if (M[n].left < -1 || M[n].top < -1 || M[n].right > innerWidth + 1 || M[n].bottom > innerHeight + 1) bad.push(n + " off screen");
  for (let i = 0; i < k.length; i++)
    for (let j = i + 1; j < k.length; j++) {
      if (ON[k[j]]?.includes(k[i])) continue;
      const a = M[k[i]], b = M[k[j]], w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 2 && h > 2) bad.push(`${k[i]}/${k[j]} ${Math.round(w)}x${Math.round(h)}`);
    }
  if (o.wrong) $("wrong").classList.add("hide");
  return { bad, shown: k };
};

// goes through the situations in turn, at every size, with and without damage; returns what overlapped where
async function everySituation(game, page, sizes) {
  const found = [], seen = new Set();
  await game.open({ realFonts: true });
  await game.driveOut();
  await game.eval(watchDial);
  await game.eval(() => { const T = __T; T.save.cr = 987654; T.save.xp = 3000 * 14 * 14; T.earn(0); while (T.camMode !== 3) T.cycleCam(); });
  const longest = await game.eval(() => {
    const n = __T.JOBS.flatMap((J) => J.stops.map((s, i) => [J.type === "tour" ? `Stop ${i + 1} of ${J.stops.length}: ${s.name}` : (i ? "Deliver it to " : "Pick up the parcel in ") + s.name, "Slow down to stop at " + s.name])).flat();
    return n.sort((a, b) => b.length - a.length)[0];
  });
  const at = async (name, o = {}) => {
    for (const damage of [0, 100])
      for (const [w, h] of sizes) {
        await page.setViewportSize({ width: w, height: h });
        await game.eval(([d, msg]) => {
          const T = __T; T.P.damage = d; T.P.vx = T.P.vz = 0; document.getElementById("toasts").innerHTML = ""; if (msg) T.toast(...msg);
        }, [damage, o.message]);
        await game.frames(3);
        const r = await game.eval(PARTS, o);
        r.shown.forEach((n) => seen.add(n));
        for (const b of r.bad) found.push(`${w}x${h} ${name}${damage ? ", damaged" : ""}: ${b}`);
      }
  };
  await at("free ride");
  await game.eval(() => { __T.FR.pts = 12345; __T.FR.mult = 5; __T.FR.timer = 1e9; });
  await at("streak", { message: ["CAMERA", "cockpit"] });
  await game.eval(() => __T.streakReset());
  // the contract with the longest names, waiting at home, where the prompt is longest too
  await game.eval(() => { const T = __T, n = (J) => Math.max(...J.stops.map((s) => s.name.length)), home = T.gW(0, -8); T.jobStart([...T.JOBS].sort((a, b) => n(b) - n(a))[0]); T.P.x = home.x; T.P.z = home.z; });
  await at("contract", { objective: longest, message: ["PARCEL COLLECTED", "Deliver it to Santa Eulària within 3:20"] });
  await game.eval(() => __T.jobEnd("abandoned"));
  for (const type of ["race", "tt"]) {
    await game.eval((type) => { const T = __T; T.startEvent(T.EVENTS.find((E) => E.type === type)); T.ev.phase = "run"; T.ev.t = 72; T.show("count", false); }, type);
    if (type === "tt") await game.eval(() => { const E = __T.ev.E, R = E.route, d = []; for (let k = 0; k * 3 < R.len; k++) { const q = __T.edgePos(R, k * 3); d.push(q.x, q.z, 0, k * 3); } __T.ev.ghost = { c: "golf", t: R.len / 30, d }; });
    await at(type === "race" ? "race" : "time trial with a ghost", { wrong: true, message: ["MISSED CHECKPOINT", "Drive back through gate 3 to continue", "bad"] });
    // another car can hit the player's at any moment, here too: the longest of the damage warnings
    await at(type + ", hit by another car", { message: ["VEHICLE DAMAGED", "Tap DAMAGE for repair options. Garage repairs are free."] });
    await game.eval(() => __T.endEvent());
  }
  await game.eval(() => { const T = __T; T.openDealer(); T.dPick(T.CARS.findIndex((c) => !T.save.owned.includes(c.id))); T.startTestDrive(T.CARS[T.dSel].id); });
  await game.waitState("DRIVE");
  await at("test drive", { message: ["TEST DRIVE", "Lamborghini Huracán · 90 seconds, then it goes back to the dealer"] });
  return { found, seen: [...seen] };
}

for (const [name, sizes] of [
  ["held sideways", [[640, 360], [667, 331], [667, 375], [740, 360], [780, 284], [844, 340], [844, 390], [932, 430]]],
  ["held upright", [[320, 568], [360, 560], [360, 640], [375, 553], [375, 667], [390, 664], [430, 932]]],
])
  test.describe(`phone ${name}`, () => {
    test.use({ viewport: { width: sizes[0][0], height: sizes[0][1] }, isMobile: true, hasTouch: true });
    test(`phone ${name}: no part of the HUD covers another, whatever is on`, async ({ game, page }) => {
      const r = await everySituation(game, page, sizes);
      for (const part of ["damageHud", "gpsTxt", "evhud", "jobhud", "streak", "tdPill", "message", "wrong", "prompt", "bB", "sign", "speed", "unit"]) expect(r.seen, "the check has looked at every part").toContain(part);
      expect(r.found, r.found.length + " overlaps").toEqual([]);
    });
  });

test("a small window on a computer: no part of the HUD covers another, whatever is on", async ({ game, page }) => {
  const r = await everySituation(game, page, [[600, 700], [700, 600], [860, 600], [1000, 640], [1280, 625]]);
  for (const part of ["damageHud", "gpsTxt", "evhud", "jobhud", "streak", "tdPill", "message", "wrong", "prompt", "sign", "speed", "unit"]) expect(r.seen, "the check has looked at every part").toContain(part);
  expect(r.found, r.found.length + " overlaps").toEqual([]);
});

test("a contract started during a streak: the streak's panel is gone at once, not fading out behind the contract", async ({ game, page }) => {
  await page.setViewportSize({ width: 600, height: 700 });
  await game.open();
  await game.driveOut();
  await game.eval(() => { __T.FR.pts = 12345; __T.FR.timer = 1e9; });
  await expect.poll(() => game.eval(() => +getComputedStyle(document.getElementById("streak")).opacity)).toBe(1);
  // looked at in the same frame as the change, so it doesn't depend on how fast the computer is
  const r = await game.eval(() => {
    const T = __T, streak = document.getElementById("streak");
    T.jobStart(T.JOBS[0]);
    T.streakReset();
    document.getElementById("jobhud").classList.remove("hide");
    streak.classList.add("off");
    return { opacity: +getComputedStyle(streak).opacity };
  });
  expect(r.opacity).toBe(0);
});

test.describe("phone screens outside driving", () => {
  test.use({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true });

  test("garage and dealership upright: the cloud save button is clear of the title, and the paint colours are on one row", async ({ game, page }) => {
    await game.open({ realFonts: true });
    for (const [width, height] of [[390, 664], [360, 640], [430, 932], [375, 553]]) {
      await page.setViewportSize({ width, height });
      await game.frames(3);
      const r = await game.eval(() => {
        // the button is there on the game's own site only, and the game hides it again whenever it updates it
        const b = document.getElementById("gCloud"); b.classList.remove("hide"); b.textContent = "SAVE MY PROGRESS";
        const [t, m, c] = ["gtitle", "gMus", "gCloud"].map((id) => document.getElementById(id).getBoundingClientRect()); return { button: c.width, title: Math.min(t.right - c.left, t.bottom - c.top), music: m.bottom - c.top };
      });
      expect(r.button).toBeGreaterThan(50);
      expect(r.title, `${width}x${height}: px over the title`).toBeLessThanOrEqual(0);
      expect(r.music, `${width}x${height}: px over the music button`).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize({ width: 390, height: 664 });
    const rows = await game.eval(() => {
      const T = __T, out = {};
      T.openDealer();
      T.CARS.forEach((c, i) => { T.dPick(i); out[c.id] = new Set([...document.querySelectorAll("#dSw .swb")].map((e) => Math.round(e.getBoundingClientRect().top))).size; });
      return out;
    });
    expect(Object.entries(rows).filter(([, n]) => n !== 1), "cars whose colours take more than one row").toEqual([]);
  });

  test("the repair screen sideways shows all its buttons without scrolling", async ({ game, page }) => {
    await page.setViewportSize({ width: 844, height: 340 });
    await game.open({ realFonts: true });
    await game.driveOut();
    await game.park();
    await game.eval(() => { __T.P.damage = 67; });
    await game.key("Escape");
    await game.waitState("PAUSE");
    await page.locator("#pRepair").click();
    for (const [width, height] of [[844, 340], [667, 331], [844, 390]]) {
      await page.setViewportSize({ width, height });
      const low = await game.eval(() => ["repairHome", "repairNow", "repairClose"].filter((id) => { const r = document.getElementById(id).getBoundingClientRect(); return !r.height || r.top < 0 || r.bottom > innerHeight; }));
      expect(low, `${width}x${height}: buttons off the screen`).toEqual([]);
    }
  });
});

// On the shortest phone screens one message fits between a panel and BRAKE. An older one still showing under it (a missed
// checkpoint, then a hit from another car) ran down over the pedal. WRONG WAY can be up at the same time, and takes some
// of that room: the check above met it only when another car happened to hit the player's just then
for (const [name, sizes] of [
  ["upright", [[320, 568], [360, 560], [360, 640], [375, 553], [375, 667], [390, 664], [430, 932]]],
  ["sideways", [[640, 360], [667, 331], [780, 284], [844, 390]]],
])
  test.describe(`phone ${name}`, () => {
    test.use({ viewport: { width: sizes[0][0], height: sizes[0][1] }, isMobile: true, hasTouch: true });
    test(`phone ${name}: two messages at once stay clear of the pads and the panels, in a race or a contract`, async ({ game, page }) => {
      await game.open({ realFonts: true });
      await game.driveOut();
      const bad = [], start = {
        race: () => { const T = __T; T.startEvent(T.EVENTS.find((E) => E.type === "race")); T.ev.phase = "run"; T.ev.t = 72; T.show("count", false); },
        "race, WRONG WAY": () => {},
        contract: () => { __T.endEvent(); __T.jobStart(__T.JOBS[0]); },
      };
      for (const [what, begin] of Object.entries(start)) {
        await game.eval(begin);
        for (const damage of [0, 100])
          for (const [w, h] of sizes) {
            await page.setViewportSize({ width: w, height: h });
            await game.eval((damage) => { __T.P.damage = damage; __T.P.vx = __T.P.vz = 0; }, damage);
            await game.frames(3);
            const r = await game.eval((wrong) => {
              document.getElementById("toasts").innerHTML = "";
              document.getElementById("wrong").classList.toggle("hide", !wrong); // the game sets it again next frame
              __T.toast("MISSED CHECKPOINT", "Drive back through gate 3 to continue", "bad");
              __T.toast("VEHICLE DAMAGED", "Tap DAMAGE for repair options. Garage repairs are free.");
              const box = (e) => { const b = e.getBoundingClientRect(); return b.width && b.height ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; };
              return {
                messages: [...document.querySelectorAll("#toasts .toast")].map((e) => ({ text: e.firstChild.textContent, box: box(e) })).filter((m) => m.box),
                parts: ["bB", "bG", "bH", "bL", "bR", "evhud", "jobhud", "speedo", "mini", "wrong"].map((id) => [id, box(document.getElementById(id))]),
              };
            }, what.includes("WRONG"));
            const at = `${what} ${w}x${h}${damage ? ", damaged" : ""}`;
            if (r.messages[0]?.text !== "VEHICLE DAMAGED") bad.push(`${at}: the newest message isn't shown`);
            for (const { text, box: m } of r.messages) {
              if (m.b > h || m.r > w || m.l < 0) bad.push(`${at}: ${text} runs off the screen`);
              for (const [id, p] of r.parts)
                if (p && Math.min(m.r, p.r) - Math.max(m.l, p.l) > 2 && Math.min(m.b, p.b) - Math.max(m.t, p.t) > 2)
                  bad.push(`${at}: ${text} over ${id} by ${Math.round(Math.min(m.b, p.b) - Math.max(m.t, p.t))} px`);
            }
          }
      }
      expect(bad).toEqual([]);
    });
  });
