// The free-ride streak: points for speed, near misses, the oncoming lane and drifts, paid as credits once no
// new action comes for a few seconds, or when you leave free driving. Only a crash, or being put
// back on the road, loses them.
const { test, expect } = require("./support/game");

const START = 120000;

// on the road with 4,321 points on the line and 3 s left before they are paid
async function withStreak(game) {
  await game.open();
  await game.driveOut();
  await game.park();
  await game.watchToasts();
  await game.eval(() => Object.assign(__T.FR, { pts: 4321, mult: 2, timer: 3, label: "DRIFT" }));
}
const paid = async (game) => ({
  credits: (await game.eval(() => __T.save.cr)) - START,
  saved: (await game.readSave()).cr - START,
  points: await game.eval(() => __T.FR.pts),
  messages: (await game.toastLog()).filter((t) => /STREAK/.test(t)),
});
const ONCE = { credits: 4321, saved: 4321, points: 0, messages: ["STREAK BANKED | +4,321 CR"] };

test("going without a new action pays the streak, once", async ({ game }) => {
  await withStreak(game);
  await game.steps(400);
  expect(await paid(game)).toEqual(ONCE);
});

test("a streak is paid 4 s after a near miss, and 3.2 s after speed, the oncoming lane or a drift", async ({ game }) => {
  await game.open();
  await game.driveOut();
  await game.park();
  const seconds = await game.eval(() => Object.fromEntries([["NEAR MISS", true], ["SPEED", false], ["ONCOMING", false], ["DRIFT", false]].map(([what, discrete]) => {
    const T = __T, before = T.save.cr;
    let n = 0;
    T.streakReset();
    T.streakAction(what, 100, discrete);
    while (T.save.cr === before && n < 600) { T.driveUpdate(1 / 60); n++; }
    return [what, n / 60];
  })));
  expect(seconds["NEAR MISS"]).toBeCloseTo(4, 1);
  for (const what of ["SPEED", "ONCOMING", "DRIFT"]) expect(seconds[what], what).toBeCloseTo(3.2, 1);
});

// map travel, the dealership and a race used to throw the points away without a word, and going home left them unpaid
// until the next drive
for (const [what, leave, state] of [
  ["travelling from the map", () => { const T = __T; T.openMap(); T.fastTravel(T.mapMarkers().find((m) => m.act === "event")); }, "DRIVE"],
  ["opening the dealership", () => { __T.openDealer(); document.getElementById("dExit").click(); }, "DRIVE"],
  ["starting a race", () => { __T.openIntro(__T.EVENTS[1]); document.getElementById("iGo").click(); }, "DRIVE"],
  ["starting a contract", () => { __T.jobStart(__T.JOBS[0]); }, "DRIVE"],
  ["going home", () => { __T.goGarage(false); }, "GARAGE"],
])
  test(`${what} pays the streak in progress, once`, async ({ game }) => {
    await withStreak(game);
    await game.eval(leave);
    await game.waitState(state);
    expect(await paid(game)).toEqual(ONCE);
  });

test("a crash still loses the streak", async ({ game }) => {
  await withStreak(game);
  await game.eval(() => __T.streakCrash());
  expect(await paid(game)).toEqual({ credits: 0, saved: 0, points: 0, messages: ["STREAK LOST | Crashed with 4,321 pts on the line"] });
});

test("being put back on the road loses the streak and says so, like a crash", async ({ game }) => {
  await withStreak(game);
  await game.key("r");
  await game.waitState("DRIVE");
  await expect.poll(() => game.eval(() => __T.FR.pts)).toBe(0);
  expect(await paid(game)).toEqual({ credits: 0, saved: 0, points: 0, messages: ["STREAK LOST | Put back on the road with 4,321 pts on the line"] });
});

test("a streak worth less than half a credit ends without a +0 CR message", async ({ game }) => {
  await withStreak(game);
  await game.eval(() => (__T.FR.pts = 0.2));
  await game.steps(400);
  expect(await paid(game)).toEqual({ credits: 0, saved: 0, points: 0, messages: [] });
});
