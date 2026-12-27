const { test, expect } = require("./support/game");

async function damagedDrive(game, amount = 75) {
  await game.open();
  await game.driveOut();
  await game.park();
  await game.eval(damage => {
    __T.P.damage = damage;
    __T.P.damageT = 0;
  }, amount);
  await game.steps(2);
}

test("repair screen explains damage, charges credits only after a second confirmation, and clears smoke", async ({ game, page }) => {
  await damagedDrive(game, 75);
  const before = await game.eval(() => __T.save.cr);
  const hud = page.locator("#damageHud");
  await expect(hud).toHaveText("DAMAGE 75% · REPAIR");
  await hud.click();
  await expect(page.locator("#repair")).toBeVisible();
  await expect(page.locator("#repairDetails")).toContainText("26%");
  await expect(page.locator("#repairHome")).toContainText("FREE");
  const pay = page.locator("#repairNow");
  await expect(pay).toBeEnabled();
  await expect(pay).toContainText("2,500 CR");
  await pay.click();
  await expect(pay).toContainText("CONFIRM SPEND 2,500 CR");
  expect(await game.eval(() => __T.save.cr)).toBe(before);
  expect(await game.eval(() => __T.P.damage)).toBe(75);
  await pay.click();
  await expect(page.locator("#repair")).toBeHidden();
  await expect(hud).toBeHidden();
  expect(await game.eval(() => ({ cr: __T.save.cr, damage: __T.P.damage, smoke: __T.pc.damageSmoke.visible, state: __T.state })))
    .toEqual({ cr: before - 2500, damage: 0, smoke: false, state: "DRIVE" });
});

test("free garage repair leaves credits unchanged and works from the paused menu", async ({ game, page }) => {
  await damagedDrive(game, 100);
  const before = await game.eval(() => __T.save.cr);
  await game.eval(() => __T.pauseOn());
  await page.locator("#pRepair").click();
  await expect(page.locator("#repair")).toBeVisible();
  await expect(page.locator("#repairTitle")).toHaveText("DAMAGE 100%");
  await expect(page.locator("#repairNow")).toContainText("3,000 CR");
  await page.locator("#repairHome").click();
  await game.waitState("GARAGE");
  expect(await game.eval(() => ({ damage: __T.P.damage, cr: __T.save.cr })))
    .toEqual({ damage: 0, cr: before });
});

test("repair cancels without spending credits and is blocked while moving or racing", async ({ game, page }) => {
  await damagedDrive(game, 55);
  const before = await game.eval(() => __T.save.cr);
  await game.eval(() => { __T.P.vx = 3; __T.P.vz = 0; });
  await page.locator("#damageHud").click();
  await expect(page.locator("#repairNow")).toBeDisabled();
  await expect(page.locator("#repairRule")).toContainText("Stop the vehicle");
  await page.locator("#repairClose").click();
  expect(await game.eval(() => __T.save.cr)).toBe(before);
  await game.park();
  await game.eval(() => __T.startEvent(__T.EVENTS.find(e => e.type === "race")));
  await game.eval(() => { __T.P.damage = 35; });
  await game.steps(2);
  await page.locator("#damageHud").click();
  await expect(page.locator("#repairNow")).toBeDisabled();
  await expect(page.locator("#repairRule")).toContainText("race or time trial");
});

test("insufficient credits disables roadside repair; canceling confirmation never deducts credits", async ({ game, page }) => {
  await damagedDrive(game, 100);
  await game.eval(() => { __T.save.cr = 500; });
  await page.locator("#damageHud").click();
  await expect(page.locator("#repairNow")).toBeDisabled();
  await expect(page.locator("#repairRule")).toContainText("Not enough credits");
  await page.locator("#repairClose").click();
  expect(await game.eval(() => ({ cr: __T.save.cr, damage: __T.P.damage }))).toEqual({ cr: 500, damage: 100 });
  await page.locator("#damageHud").click();
  await expect(page.locator("#repairNow")).toBeDisabled();
});

test("a paid repair updates the condition shown in Pause immediately", async ({ game, page }) => {
  await damagedDrive(game, 67);
  await game.eval(() => __T.pauseOn());
  const condition = page.locator("#pRepair");
  await expect(condition).toHaveText("VEHICLE CONDITION: 67% DAMAGED");
  await condition.click();
  await page.locator("#repairNow").click();
  await page.locator("#repairNow").click();
  await expect(condition).toBeVisible();
  await expect(condition).toHaveText("VEHICLE CONDITION: GOOD");
});

test("swapping cars at the dealership keeps each car's damage; going home repairs them all", async ({ game }) => {
  await damagedDrive(game, 60);
  const r = await game.eval(() => {
    const T = __T, first = T.curId, other = T.CARS.find((c) => !T.save.owned.includes(c.id)).id, swap = (id) => {
      T.dPick(T.CARS.findIndex((c) => c.id === id));
      document.getElementById("dDrive").click();
      return { id: T.curId === id, damage: T.P.damage };
    };
    T.save.owned.push(other);
    T.openDealer(other);
    const away = swap(other);
    T.P.damage = 25;
    return { first, other, away, back: swap(first), smoke: T.pc.damageSmoke.visible, again: swap(other) };
  });
  expect(r).toMatchObject({ away: { id: true, damage: 0 }, back: { id: true, damage: 60 }, smoke: true, again: { id: true, damage: 25 } });
  await game.eval(() => __T.goGarage(true));
  await game.waitState("GARAGE");
  const home = await game.eval((first) => {
    __T.attachCar(first);
    __T.openDealer(first);
    __T.dPick(__T.CARS.findIndex((c) => c.id !== first && __T.save.owned.includes(c.id)));
    document.getElementById("dDrive").click();
    return __T.P.damage;
  }, r.first);
  expect(home, "damage of the parked car after going home").toBe(0);
});

test("a race starts with a fresh car, but quitting it brings the old damage back", async ({ game, page }) => {
  await damagedDrive(game, 60);
  const quit = async (type, inRace) => {
    await game.eval((type) => __T.startEvent(__T.EVENTS.find((E) => E.type === type)), type);
    const fresh = await game.eval(() => __T.P.damage);
    await game.eval((d) => (__T.P.damage = d), inRace);
    await game.key("Escape");
    await game.waitState("PAUSE");
    await page.locator("#pQuit").click();
    await game.waitState("DRIVE");
    await game.steps(2);
    return { fresh, after: await game.eval(() => __T.P.damage), smoke: await game.eval(() => __T.pc.damageSmoke.visible) };
  };
  expect(await quit("race", 0)).toEqual({ fresh: 0, after: 60, smoke: true });
  // damage taken in the event is added to it, never past 100%
  expect(await quit("tt", 15)).toEqual({ fresh: 0, after: 75, smoke: true });
  expect(await quit("race", 50)).toEqual({ fresh: 0, after: 100, smoke: true });
});
