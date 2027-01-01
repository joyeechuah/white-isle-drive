// Driving: the car responds to the controls, the sea puts you back on the road, travel and menus leave the car in
// a sane state. Simulation steps run inside the page (game.steps), so results don't depend on the machine's speed.
const { test, expect } = require("./support/game");
const { measureJunctions, measureApproaches, measureJunctionBraking } = require("./support/drive-scenarios");
const MIN_TURNS = 8;

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

test.describe("driving", () => {
  test.beforeEach(async ({ game }) => {
    await game.open();
    await game.driveOut();
    await game.park();
    // driving assist keeps the car in its lane; these tests want the raw controls
    await game.eval(() => {
      __T.save.assist = false;
    });
  });

  test("accelerating, braking to a stop; the brake held keeps it stopped, a fresh press reverses", async ({ game }) => {
    const go = await game.steps(240, { w: true });
    expect(go.fwd, "km/h forward after 4 s on the throttle").toBeGreaterThan(50);
    // one unbroken hold (the page's own frames between calls would count as letting go): it stops in about 2 s
    // and then stays where it stopped (it used to carry on into reverse, up to 40 km/h)
    const held = await game.steps(360, { s: true });
    expect(Math.abs(held.fwd), "km/h after holding the brake for 6 s").toBeLessThan(0.5);
    // let go and press again: now it backs up, no faster than 29 km/h
    await game.steps(10, {});
    const back = await game.steps(240, { s: true });
    expect(back.fwd, "km/h after a fresh press at a standstill").toBeLessThan(-15);
    expect(back.fwd).toBeGreaterThan(-29.5);
    // and the throttle takes it straight back forwards
    const fwd = await game.steps(90, { w: true });
    expect(fwd.fwd, "km/h 1.5 s after pressing W while reversing").toBeGreaterThan(10);
  });

  test("the brake builds up: a quick press slows the car a little, holding it stops it; the same at any frame rate", async ({ game }) => {
    const run = (n, fr) =>
      game.eval(
        ([n, fr]) => {
          const T = __T,
            P = T.P;
          T.resetToRoad(false);
          const f = { x: Math.sin(P.h), z: Math.cos(P.h) };
          P.vx = f.x * 27.8;
          P.vz = f.z * 27.8;
          P.brkT = 0;
          P.brkHold = false;
          T.keys.s = true;
          let t = 0,
            i = 0;
          for (; t < n && P.vx * f.x + P.vz * f.z > 0.5; i++) {
            const dt = fr[i % fr.length];
            T.driveUpdate(dt);
            t += dt;
          }
          T.keys.s = false;
          return { kph: (P.vx * f.x + P.vz * f.z) * 3.6, s: +t.toFixed(3) };
        },
        [n, fr],
      );
    await game.park();
    const tap = await run(0.2, [1 / 60]);
    const holds = [];
    for (const fr of [[1 / 60], [1 / 30], [1 / 60, 1 / 25, 1 / 40]]) {
      await game.park();
      holds.push(await run(10, fr));
    }
    test.info().annotations.push({ type: "braking from 100 km/h", description: JSON.stringify({ tap, holds }) });
    // a 0.2 s press: about 4 km/h off (it took 19 km/h off when the brake bit fully at once)
    expect(100 - tap.kph, "km/h lost to a 0.2 s press").toBeLessThan(8);
    expect(100 - tap.kph).toBeGreaterThan(3);
    // held: stopped in about 2.4 s (Nov 2026: was 1.5 s, which threw speed away into bends), at 60, 30 or uneven fps
    for (const h of holds) {
      expect(h.kph, "km/h left (stopped is under 2)").toBeLessThan(2);
      expect(h.s).toBeGreaterThan(2);
      expect(h.s).toBeLessThan(2.8);
      expect(Math.abs(h.s - holds[0].s)).toBeLessThan(0.12);
    }
  });

  test("pulling away: from braking down to 5 km/h, W reaches 40 km/h promptly in every class", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        out = {};
      for (const id of ["golf", "mustang", "gtr"]) {
        T.attachCar(id);
        T.resetToRoad(false);
        const f = { x: Math.sin(P.h), z: Math.cos(P.h) },
          fwd = () => P.vx * f.x + P.vz * f.z;
        P.vx = f.x * 20;
        P.vz = f.z * 20;
        P.thr = P.brkT = 0;
        P.brkHold = false;
        while (fwd() > 1.4) {
          T.keys.s = true;
          T.driveUpdate(1 / 60);
        }
        T.keys.s = false;
        let t = 0,
          first = null;
        while (fwd() * 3.6 < 40 && t < 5) {
          T.keys.w = true;
          T.driveUpdate(1 / 60);
          t += 1 / 60;
          if (first === null && fwd() > 1.6) first = t;
        }
        T.keys.w = false;
        out[id] = { to40: +t.toFixed(2), moving: first };
      }
      return out;
    });
    test.info().annotations.push({ type: "5 to 40 km/h after braking (s)", description: JSON.stringify(r) });
    for (const id in r) {
      // the throttle bites within a tenth of a second at a crawl, and nothing has to undo a reverse first
      expect(r[id].moving, id + ": s until it picks up").toBeLessThan(0.15);
      expect(r[id].to40, id + ": s to 40 km/h").toBeLessThan(1.6);
    }
    // each car keeps its own pace
    expect(r.gtr.to40).toBeLessThan(r.golf.to40);
  });

  test("holding only W, the corner assist slows for bends gently: never more than 8 m/s² over a second", async ({ game }) => {
    test.setTimeout(300_000);
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        out = {};
      for (const t of T.TRAFFIC) {
        t.e = null;
        t.c.G.visible = false;
        t.wx = t.wz = 1e6;
      }
      T.save.assist = true;
      T.save.auto = false;
      const S = T.save.side === "R" ? 1 : -1;
      for (const id of ["golf", "gtr"]) {
        T.attachCar(id);
        let peak = 0,
          drops = 0,
          runs = 0;
        for (const e of T.EDGES.filter((e) => e.type !== "drive" && e.len > 500))
          for (const dirS of [1, -1]) {
            const lane = T.RT[e.type].lanes[0],
              q = T.edgePos(e, dirS > 0 ? 35 : e.len - 35),
              ux = q.dx * dirS,
              uz = q.dz * dirS;
            P.x = q.x - uz * lane * S;
            P.z = q.z + ux * lane * S;
            P.h = Math.atan2(ux, uz);
            P.vx = P.vz = P.vy = 0;
            P.r = P.steer = P.steerS = P.thr = P.brkT = P.holdT = P.holdDir = 0;
            P.laneT = null;
            P.air = false;
            for (const k in T.keys) T.keys[k] = false;
            const sp = [];
            for (let i = 0; i < 1200; i++) {
              T.keys.w = true;
              T.driveUpdate(1 / 60);
              const nr = T.nearestRoad(P.x, P.z, 20);
              if (!nr || nr.e !== e) break;
              sp.push(Math.hypot(P.vx, P.vz));
            }
            runs++;
            for (let i = 60; i < sp.length; i++) peak = Math.max(peak, sp[i - 60] - sp[i]);
            // 50 km/h or more gone within 4 s
            for (let i = 0; i + 240 < sp.length; i += 30)
              if (sp[i] - Math.min(...sp.slice(i, i + 240)) > 50 / 3.6) {
                drops++;
                i += 210;
              }
          }
        out[id] = { peak: +peak.toFixed(2), drops, runs };
      }
      T.keys.w = false;
      return out;
    });
    test.info().annotations.push({ type: "speed shed for bends with W held", description: JSON.stringify(r) });
    // before (Nov 2026 video): it eased off late and braked at up to 9 m/s²; over these roads it dropped 50 km/h in
    // under 4 s 20 times in the GT-R and 11 in the Golf (now 12 and 5)
    for (const id in r) expect(r[id].peak, id + ": most speed lost in a second, m/s").toBeLessThan(8);
    expect(r.gtr.drops).toBeLessThan(16);
    expect(r.golf.drops).toBeLessThan(9);
  });

  test("with driving assist, town T-junctions from 130 km/h with W held: the turn at 50 km/h or more, even turned late", async ({ game }) => {
    test.setTimeout(300_000);
    const r = await game.eval(measureJunctions);
    test.info().annotations.push({ type: "T-junction turns", description: JSON.stringify(r) });
    expect(r.length, "T-junction turns tried").toBeGreaterThanOrEqual(MIN_TURNS);
    // the assist read a junction as a kink in the road and braked to a crawl well before it, and a steering key held
    // into a junction planned a 16 m arc wherever the turn began (Port Meridien's fixes, ported Dec 2026)
    // Before the port, turned in good time the car slowed to 43 km/h with 3 to 4 s below 60 km/h at every junction; now
    // 52 to 59 km/h at right angles. Junction 0's 107° exit is sharper than a right angle, so it goes round a little
    // slower (48 km/h). Turned late (0.6 of a turning circle) that exit is missed, before the port as after: known, kept
    // visible here rather than tuned away
    const missedBefore = (x) => x.lead < 1 && Math.abs(x.turn) > 100;
    for (const x of r.filter((x) => !missedBefore(x)))
      expect(x.made, `T-junction ${x.n}, ${x.turn}°, turn begun at ${x.lead} of a turning circle`).toBe(true);
    for (const x of r.filter((x) => x.lead === 1)) {
      expect(x.vMin, `T-junction ${x.n}, ${x.turn}°: slowest km/h`).toBeGreaterThanOrEqual(Math.abs(x.turn) > 100 ? 45 : 50);
      expect(x.slow, `T-junction ${x.n}, ${x.turn}°: seconds below 60 km/h`).toBeLessThan(2);
    }
  });

  test("with driving assist and only W held, no junction takes the car below 70 km/h before a way out is chosen", async ({ game }) => {
    const r = await game.eval(measureApproaches);
    test.info().annotations.push({ type: "speed on reaching a junction with W held, km/h", description: JSON.stringify(r) });
    expect(r.filter((x) => x.from === "country").length, "country roads that end at a junction").toBeGreaterThanOrEqual(6);
    // it planned for the sharpest way out from far off: 43 km/h at three of them, 48 to 61 at the rest
    // (Jo Yee's video, 29 Dec 2026)
    for (const x of r) expect(x.kmh, `junction ${x.n} from the ${x.from} road, ways out at ${x.turns.join("° and ")}°`).toBeGreaterThanOrEqual(x.n === 7 ? 60 : 70);
    // (junction 7's own road bends 47° in its last 15 m, so the car does slow there: 66 km/h, was 48)
  });

  // Where a road ends, a steering key near the junction made the assist brake at up to 19 m/s² at once, harder than the
  // brake pedal held down (13), even for a 0.15 s press to stay in the lane; held, the car then crawled to the turn
  // (playtest, 30 Dec 2026). It now brakes as hard as the distance left needs
  test("with driving assist, a short steering press before the end of a road doesn't jolt the car", async ({ game }) => {
    for (const press of [45, 25]) {
      const r = await game.page.evaluate(`(${measureJunctionBraking})(__T, ${press})`);
      test.info().annotations.push({ type: `0.15 s press ${press} m before, m/s²`, description: JSON.stringify(r) });
      expect(r.length, "ways out tried").toBeGreaterThanOrEqual(20);
      expect(median(r.map((x) => x.peak)), `hardest slowing after a press ${press} m before, m/s²`).toBeLessThan(8);
      if (press === 45) for (const x of r) expect(x.peak, `junction ${x.n}, ${x.turn}°, m/s²`).toBeLessThan(9);
    }
  });

  test("with driving assist, steering into a turn never slows the car harder than the brake pedal", async ({ game }) => {
    test.setTimeout(300_000);
    for (const press of [45, 25]) {
      const r = await game.page.evaluate(`(${measureJunctionBraking})(__T, ${press}, true)`);
      test.info().annotations.push({ type: `key held from ${press} m before, m/s²`, description: JSON.stringify(r) });
      expect(r.length, "turns tried").toBeGreaterThanOrEqual(20);
      // 13 m/s² and the car's own drag
      for (const x of r) expect(x.peak, `junction ${x.n}, ${x.turn}°, held from ${press} m, m/s²`).toBeLessThan(15.2);
      if (press < 45) continue;
      expect(median(r.map((x) => x.peak)), "hardest slowing with the key held from 45 m, m/s²").toBeLessThan(10);
      for (const x of r) expect(x.made, `junction ${x.n}, ${x.turn}°, held from ${press} m: turn made`).toBe(true);
    }
  });

  test("with driving assist and only W held, the car slows gently for the end of a road", async ({ game }) => {
    const r = await game.eval(measureJunctionBraking);
    test.info().annotations.push({ type: "slowing for a junction with W held, m/s²", description: JSON.stringify(r) });
    expect(r.length, "roads that end at a junction").toBeGreaterThanOrEqual(10);
    // was 5.7: it planned to slow at 4 m/s², now 3 (a bend just before a junction still counts as a bend)
    expect(median(r.map((x) => x.peak)), "hardest slowing, m/s²").toBeLessThan(5);
  });

  test("with driving assist, country roads into the coast road at 90 and 120 km/h: every way out can be taken", async ({ game }) => {
    test.setTimeout(300_000);
    for (const v of [90, 120]) {
      const r = await game.page.evaluate(`(${measureJunctions})(__T, ${v})`);
      test.info().annotations.push({ type: `country junction turns from ${v} km/h`, description: JSON.stringify(r) });
      expect(r.length).toBeGreaterThanOrEqual(4);
      for (const x of r) expect(x.made, `junction ${x.n}, ${x.turn}°, from ${v} km/h`).toBe(true);
    }
  });

  test("on a GPS route the assist slows in time for a turn that doubles back", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T, P = T.P, ang = (a) => Math.atan2(Math.sin(a), Math.cos(a)), out = [];
      for (const t of T.TRAFFIC) { t.e = null; t.lost = false; t.c.G.visible = false; t.wx = t.wz = 1e6; }
      T.save.assist = true;
      T.save.auto = false;
      T.attachCar("gtr");
      // junction 7: the country road meets the coast road and the route turns back at 137°
      const n = T.NODES[7], a = n.adj.find((x) => x.e.type === "country"), e = a.e, toB = n === e.b, d = toB ? 1 : -1;
      const at = (x) => T.edgePos(e, toB ? e.len - x : x), q = at(200), q0 = at(12), h0 = Math.atan2(q0.dx * d, q0.dz * d);
      const ex = n.adj.filter((b) => b !== a).map((b) => {
        const p = T.edgePos(b.e, b.end === "a" ? 12 : b.e.len - 12);
        return { b, e: b.e, turn: ang(Math.atan2(p.x - n.x, p.z - n.z) - h0) };
      }).sort((x, y) => Math.abs(y.turn) - Math.abs(x.turn))[0];
      const hx = h0 + ex.turn, lane = T.RT[e.type].lanes[0] * (T.save.side === "R" ? 1 : -1);
      const g = Math.min(120, ex.e.len * 0.6), to = T.edgePos(ex.e, ex.b.end === "a" ? g : ex.e.len - g);
      for (const early of [1.1, 1, 0.9, 0.8]) { // when the driver starts to steer
        P.x = q.x - q.dz * d * lane;
        P.z = q.z + q.dx * d * lane;
        P.h = Math.atan2(q.dx * d, q.dz * d);
        P.vx = q.dx * d * 29;
        P.vz = q.dz * d * 29;
        P.vy = P.r = P.steer = P.steerS = P.brkT = P.holdT = P.holdDir = 0;
        P.thr = 1;
        P.laneT = P.turnRoom = P.turnJ = null;
        for (const k in T.keys) T.keys[k] = false;
        T.gps.t = { x: to.x, z: to.z };
        T.gps.route = T.routeBetween(P.x, P.z, to.x, to.z);
        let key = null, done = false, made = false;
        for (let i = 0; i < 720 && !made; i++) {
          const v = Math.hypot(P.vx, P.vz), away = Math.hypot(P.x - n.x, P.z - n.z);
          const fwd = (n.x - P.x) * Math.sin(h0) + (n.z - P.z) * Math.cos(h0);
          if (!key && !done && away < 90 && fwd < early * (5 + 0.7 * v) * Math.tan(Math.abs(ex.turn) / 2))
            key = Math.sin(hx) * -Math.cos(P.h) + Math.cos(hx) * Math.sin(P.h) > 0 ? "d" : "a";
          if (key && Math.abs(ang(P.h - hx)) < 0.2) { T.keys[key] = false; key = null; done = true; }
          T.keys.w = true;
          if (key) T.keys[key] = true;
          T.driveUpdate(1 / 60);
          const nr = T.nearestRoad(P.x, P.z, 12);
          made = done && !!nr && nr.e === ex.e && nr.d < nr.e.half && Math.hypot(P.x - n.x, P.z - n.z) > 30;
        }
        out.push({ early, turn: Math.round(ex.turn * 57.3), made });
      }
      for (const k in T.keys) T.keys[k] = false;
      T.clearGPS();
      return out;
    });
    for (const x of r) expect(x.made, `${x.turn}° turn, steering at ${x.early} of the usual distance`).toBe(true);
  });

  for (const traffic of [false, true]) {
    test(`steering responds within 250 ms before a T-junction ${traffic ? "and clears a stopped car" : "on an empty road"}`, async ({ game }) => {
      const result = await game.eval((traffic) => {
        const T = __T, P = T.P, n = T.NODES[1];
        const e = n.adj.find(a => a.e.type === "country").e;
        const d = e.b === n ? 1 : -1, q = T.edgePos(e, d > 0 ? e.len - 45 : 45);
        const x = q.dx * d, z = q.dz * d, lane = T.RT[e.type].lanes[0];
        T.attachCar("gtr");
        T.save.assist = true;
        T.save.auto = false;
        T.save.side = "R";
        for (const t of T.TRAFFIC) {
          t.e = null;
          t.lost = false;
          t.wx = t.wz = 1e6;
        }
        const h = Math.atan2(x, z);
        Object.assign(P, { x: q.x - z * lane, z: q.z + x * lane, h, vx: 25 * x, vz: 25 * z,
          r: 0, steer: 0, steerS: 0, thr: 1, laneT: null, damage: 0 });
        // Keep the NPC stationary while using its normal collision box.
        const car = T.TRAFFIC[0], cx = P.x + 23 * x, cz = P.z + 23 * z;
        if (traffic) Object.assign(car, { wx: cx, wz: cz, yaw: h, v: 0, hitT: 0 });
        T.keys.a = T.keys.w = true;
        for (let i = 0; i < 15; i++) T.driveUpdate(1 / 60);
        const response = Math.sin(P.h - h);
        const ahead = () => (cx - P.x) * x + (cz - P.z) * z;
        for (let i = 0; traffic && i < 120 && ahead() > -5; i++) {
          if ((P.x - cx) * z - (P.z - cz) * x > 3) T.keys.a = false;
          T.driveUpdate(1 / 60);
        }
        T.keys.a = T.keys.w = false;
        return { response, ahead: ahead(), damage: P.damage, moved: car.v };
      }, traffic);
      expect(result.response).toBeGreaterThan(0.005);
      if (traffic) {
        expect(result.ahead).toBeLessThanOrEqual(-5);
        expect(result.damage).toBe(0);
        expect(result.moved).toBe(0);
      }
    });
  }

  for (const scenario of [
    { id: 5, side: "R", angle: 48, distance: 5.5 },
    { id: 7, side: "L", angle: 137, distance: 23.5 },
  ]) {
    test(`late turn at junction ${scenario.id} from ${scenario.distance} m on the ${scenario.side} side`, async ({ game }) => {
      const result = await game.eval(({ id, side, angle, distance }) => {
        const T = __T, P = T.P, n = T.NODES[id];
        T.attachCar("gtr");
        T.save.side = side;
        T.save.assist = true;
        T.save.auto = false;
        for (const t of T.TRAFFIC) {
          t.e = null;
          t.lost = false;
          t.wx = t.wz = 1e6;
        }
        // Find the approach by its exit angle, independent of the order of the roads.
        for (const a of n.adj) {
          const e = a.e, d = e.b === n ? 1 : -1;
          const at = (s) => T.edgePos(e, d > 0 ? e.len - s : s);
          const h = Math.atan2(at(12).dx * d, at(12).dz * d);
          for (const b of n.adj) {
            if (b === a) continue;
            const exit = T.edgePos(b.e, b.end === "a" ? 12 : b.e.len - 12);
            const target = Math.atan2(exit.x - n.x, exit.z - n.z);
            const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
            if (Math.round(wrap(target - h) * 180 / Math.PI) !== angle) continue;
            const q = at(Math.min(160, e.len - 6)), lane = T.RT[e.type].lanes[0] * (side === "R" ? 1 : -1);
            const ux = q.dx * d, uz = q.dz * d;
            Object.assign(P, {
              x: q.x - uz * lane, z: q.z + ux * lane, h: Math.atan2(ux, uz),
              vx: ux * 106 / 3.6, vz: uz * 106 / 3.6, vy: 0, thr: 1, r: 0,
              steer: 0, steerS: 0, laneT: null, damage: 0, air: false,
            });
            let started = false, done = false, made = false;
            T.keys.w = true;
            for (let i = 0; i < 840 && !made; i++) {
              const forward = (n.x - P.x) * Math.sin(h) + (n.z - P.z) * Math.cos(h);
              if (forward < distance) started = true;
              if (started && Math.abs(wrap(P.h - target)) < 0.2) done = true;
              T.keys.a = started && !done;
              T.driveUpdate(1 / 60);
              const road = T.nearestRoad(P.x, P.z, 12);
              made = done && road?.e === b.e && road.d < b.e.half && Math.hypot(P.x - n.x, P.z - n.z) > 30;
            }
            T.keys.w = T.keys.a = false;
            return { made, damage: P.damage };
          }
        }
        throw new Error("Missing exit at junction " + id);
      }, scenario);
      expect(result).toEqual({ made: true, damage: 0 });
    });
  }

  test("a nudge to change lanes where the main road passes a side road doesn't slow the car", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T, P = T.P, out = [], S = T.save.side === "R" ? 1 : -1;
      for (const t of T.TRAFFIC) { t.e = null; t.lost = false; t.c.G.visible = false; t.wx = t.wz = 1e6; }
      T.save.assist = true;
      T.save.auto = false;
      T.attachCar("gtr");
      for (const id of [2, 4, 6]) { // coast and highway junctions with the main road straight on
        const n = T.NODES[id], a = n.adj.find((x) => x.e.type !== "country" && x.e.len > 200), e = a.e, toB = n === e.b, d = toB ? 1 : -1;
        const lose = (nudge) => {
          const q = T.edgePos(e, toB ? e.len - 60 : 60), lane = T.RT[e.type].lanes[0];
          P.x = q.x - q.dz * d * lane * S;
          P.z = q.z + q.dx * d * lane * S;
          P.h = Math.atan2(q.dx * d, q.dz * d);
          P.vx = q.dx * d * 25;
          P.vz = q.dz * d * 25;
          P.vy = P.r = P.steer = P.steerS = P.brkT = P.holdT = P.holdDir = 0;
          P.thr = 1;
          P.laneT = P.turnRoom = null;
          for (const k in T.keys) T.keys[k] = false;
          let low = 999;
          for (let i = 0; i < 150; i++) {
            T.keys.w = true;
            T.keys.a = nudge && i >= 66 && i < 76; // 0.17 s, about 30 m before the junction
            T.driveUpdate(1 / 60);
            low = Math.min(low, Math.hypot(P.vx, P.vz) * 3.6);
          }
          T.keys.w = T.keys.a = false;
          return Math.round(low);
        };
        out.push({ n: id, straight: lose(false), nudged: lose(true) });
      }
      return out;
    });
    test.info().annotations.push({ type: "slowest km/h past a side road", description: JSON.stringify(r) });
    for (const x of r) expect(x.nudged, `junction ${x.n}`).toBeGreaterThanOrEqual(x.straight - 3);
  });

  test("holding only W through bends at speed, the assist keeps the GT-R in its lane, on either side of the road", async ({
    game,
  }) => {
    test.setTimeout(300_000);
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        bends = [],
        runs = [];
      for (const t of T.TRAFFIC) {
        t.e = null;
        t.c.G.visible = false;
        t.wx = t.wz = 1e6;
      }
      T.save.assist = true;
      T.save.auto = false;
      T.attachCar("gtr");
      for (const side of ["L", "R"]) {
        T.save.side = side;
        const S = side === "R" ? 1 : -1;
        // every long road, both ways, from rest 35 m from one end, 20 s of W only
        for (const e of T.EDGES.filter((e) => e.type !== "drive" && e.len > 500))
          for (const dirS of [1, -1]) {
            const lane = T.RT[e.type].lanes[0],
              q = T.edgePos(e, dirS > 0 ? 35 : e.len - 35),
              ux = q.dx * dirS,
              uz = q.dz * dirS;
            P.x = q.x - uz * lane * S;
            P.z = q.z + ux * lane * S;
            P.h = Math.atan2(ux, uz);
            P.vx = P.vz = P.vy = 0;
            P.r = P.steer = P.steerS = P.thr = P.brkT = P.holdT = P.holdDir = 0;
            P.laneT = null;
            P.air = false;
            for (const k in T.keys) T.keys[k] = false;
            // the lane it starts in is the one to hold, measured across the road (+ = right of the way it drives)
            let worst = 0,
              across = 0;
            for (let i = 0; i < 1200; i++) {
              T.keys.w = true;
              T.driveUpdate(1 / 60);
              const nr = T.nearestRoad(P.x, P.z, 20);
              if (!nr || nr.e !== e) break;
              if (T.junctionAt(P.x, P.z)) continue;
              const dir = Math.sin(P.h) * nr.dx + Math.cos(P.h) * nr.dz >= 0 ? 1 : -1,
                a = nr.side * dir,
                off = a - S * lane;
              worst = Math.max(worst, Math.abs(off));
              // the car's centre over the centre line, into the other side's lane
              if (a * S < 0) across += 1 / 60;
              if (i % 6) continue;
              const k1 = T.edgePos(e, nr.s),
                k2 = T.edgePos(e, nr.s + 12 * dir),
                bend = Math.atan2(k1.dx * k2.dz - k1.dz * k2.dx, k1.dx * k2.dx + k1.dz * k2.dz) * dir;
              // metres off the lane centre towards the outside of the bend
              if (Math.abs(bend) >= 0.03) bends.push(bend > 0 ? off : -off);
            }
            runs.push({
              side,
              edge: T.EDGES.indexOf(e),
              dirS,
              worst: +worst.toFixed(2),
              across: +across.toFixed(2),
            });
          }
      }
      T.keys.w = false;
      bends.sort((a, b) => a - b);
      const at = (f) => +bends[Math.floor(bends.length * f)].toFixed(2);
      return {
        n: bends.length,
        p50: at(0.5),
        p90: at(0.9),
        p99: at(0.99),
        runs,
      };
    });
    const worst = r.runs.reduce((a, b) => (b.worst > a.worst ? b : a));
    test.info().annotations.push({
      type: "metres wide of the lane in bends (GT-R, W only)",
      description: JSON.stringify({
        n: r.n,
        p50: r.p50,
        p90: r.p90,
        p99: r.p99,
        worst,
      }),
    });
    expect(r.runs.length).toBeGreaterThanOrEqual(24);
    expect(r.n).toBeGreaterThan(600);
    // it used to run up to about a metre wide (90% of the time within 0.75 m)
    expect(r.p90).toBeLessThan(0.5);
    expect(r.p99).toBeLessThan(0.8);
    // out of the tightest hairpin it used to power across the centre line (2 m off, for 0.45 s)
    expect(r.runs.filter((x) => x.across > 0)).toEqual([]);
    expect(worst.worst).toBeLessThan(1.1);
  });

  test("steering left and right turn the car opposite ways, and only when it moves", async ({ game }) => {
    const still = await game.steps(60, { a: true });
    const h0 = await game.eval(() => __T.P.h);
    expect(Math.abs(still.h - h0)).toBeLessThan(0.01);
    const turn = async (k) => {
      await game.park();
      await game.eval(() => {
        __T.save.assist = false;
      });
      await game.steps(120, { w: true });
      const a = await game.eval(() => __T.P.h);
      const b = await game.steps(45, { w: true, [k]: true });
      return Math.atan2(Math.sin(b.h - a), Math.cos(b.h - a));
    };
    const left = await turn("a");
    const right = await turn("d");
    expect(Math.abs(left), "heading change steering left").toBeGreaterThan(0.15);
    expect(Math.abs(right), "heading change steering right").toBeGreaterThan(0.15);
    expect(Math.sign(left)).toBe(-Math.sign(right));
  });

  test("the handbrake slows the car faster than lifting off", async ({ game }) => {
    const coast = async (held) => {
      await game.park();
      await game.eval(() => {
        __T.save.assist = false;
      });
      await game.steps(240, { w: true });
      return (await game.steps(60, held)).kph;
    };
    const lift = await coast({});
    const hand = await coast({ " ": true });
    expect(hand, "km/h one second after pulling the handbrake").toBeLessThan(lift - 10);
  });

  // the car's slip angle in degrees (the free-ride DRIFT points start at 12), step by step, on the straightest wide road.
  // GAS is held from step gasFrom, A (the other way) from step steer to step back; steer, hand: how long D and the handbrake are held from the start, in steps of 1/60 s
  const slide = (game, { car, kph, assist, steer, hand = 0, gasFrom = 0, back = 0, steps }) =>
    game.eval(
      ({ car, kph, assist, steer, hand, gasFrom, back, steps }) => {
        const T = __T,
          P = T.P;
        for (const t of T.TRAFFIC) {
          t.e = null;
          t.lost = false;
          t.c.G.visible = false;
          t.wx = t.wz = 1e6;
        }
        let best = null;
        for (const e of T.EDGES) {
          if (e.type === "drive" || e.len < 200) continue;
          const a = T.edgePos(e, e.len / 2 - 60),
            b = T.edgePos(e, e.len / 2 + 60),
            score = e.half - 20 * Math.abs(Math.atan2(a.dx * b.dz - a.dz * b.dx, a.dx * b.dx + a.dz * b.dz));
          if (!best || score > best.score) best = { e, score };
        }
        T.save.assist = assist;
        T.save.auto = false;
        T.attachCar(car);
        const q = T.edgePos(best.e, best.e.len / 2 - 50);
        P.x = q.x;
        P.z = q.z;
        T.resetToRoad(false);
        P.x = q.x;
        P.z = q.z;
        P.h = Math.atan2(q.dx, q.dz);
        P.vx = (q.dx * kph) / 3.6;
        P.vz = (q.dz * kph) / 3.6;
        P.brkT = P.holdT = P.holdDir = P.aBk = 0;
        P.thr = 1;
        P.laneT = P.turnRoom = P.turnJ = null;
        const out = [],
          speeds = (window.__slideKph = []),
          yaws = (window.__slideYaw = []);
        for (let i = 0; i < steps; i++) {
          T.keys.w = i >= gasFrom;
          T.keys.d = i < steer;
          T.keys.a = i >= steer && i < back;
          T.keys[" "] = i < hand;
          T.stepPlayer(1 / 60);
          const f = P.vx * Math.sin(P.h) + P.vz * Math.cos(P.h),
            s = P.vz * Math.sin(P.h) - P.vx * Math.cos(P.h);
          out.push((Math.abs(Math.atan2(s, Math.abs(f))) * 180) / Math.PI);
          speeds.push(Math.hypot(P.vx, P.vz) * 3.6);
          yaws.push((P.r * 180) / Math.PI);
        }
        T.keys.w = T.keys.d = T.keys.a = T.keys[" "] = false;
        // read here: the page's own frames after this call go on, and the tyres take hold again in 0.4 s
        window.__slideEnd = P.slide;
        return out;
      },
      { car, kph, assist, steer, hand, gasFrom, back, steps }
    );

  test("a handbrake slide carries on for a moment after the handbrake is let go, with driving assist on or off", async ({ game }) => {
    for (const assist of [true, false])
      for (const car of ["golf", "challenger", "gtr", "gt3"]) {
        const name = `${car}, assist ${assist ? "on" : "off"}: degrees`;
        const held = await slide(game, { car, kph: 60, assist, steer: 90, hand: 36, steps: 90 });
        expect(held[35], `${name} as the handbrake is let go`).toBeGreaterThan(25);
        expect(held[35 + 24], `${name} 0.4 s later, still steering`).toBeGreaterThan(15);
        const let_go = await slide(game, { car, kph: 60, assist, steer: 36, hand: 36, steps: 90 });
        expect(let_go[35 + 36], `${name} 0.6 s after letting go of the handbrake and the wheel`).toBeLessThan(5);
      }
  });

  // from 80 km/h it was down to 34 within a second (measured over the ground; the speedometer, which leaves out sideways speed, said 26 in Jo Yee's video, 31 Dec 2026)
  test("a handbrake drift keeps most of its speed, and the car doesn't spin", async ({ game }) => {
    for (const assist of [true, false])
      for (const car of ["golf", "challenger", "gtr", "gt3"]) {
        const name = `${car}, assist ${assist ? "on" : "off"}`;
        const angle = await slide(game, { car, kph: 80, assist, steer: 90, hand: 30, gasFrom: 30, steps: 75 });
        const kph = await game.eval(() => window.__slideKph);
        test.info().annotations.push({ type: name, description: JSON.stringify([15, 30, 45, 60, 75].map((i) => [Math.round(angle[i - 1]), Math.round(kph[i - 1])])) });
        expect(kph[59], `${name}: km/h half a second after the handbrake is let go`).toBeGreaterThan(55);
        expect(angle[59], `${name}: still drifting then, degrees`).toBeGreaterThan(12);
        expect(Math.max(...angle), `${name}: widest angle, degrees`).toBeLessThan(60);
      }
  });

  // Jo Yee's videos, 1 Jan 2027: with the handbrake the car ran on to the outside of the bend for the first .7 s, then came round
  // faster and faster, a different amount at every speed, and went on turning after it was let go
  for (const fps of [30, 60, 120])
    test(`a handbrake turn is the same at any speed: the path bends at once, the angle settles, and it ends when let go (${fps} steps a second)`, async ({ game }) => {
      const r = await game.eval((fps) => {
        const T = __T,
          P = T.P,
          e = T.EDGES.filter((e) => e.type === "highway").sort((a, b) => b.len - a.len)[0],
          q = T.edgePos(e, e.len / 2),
          D = 180 / Math.PI;
        for (const t of T.TRAFFIC) {
          t.e = null;
          t.c.G.visible = false;
          t.wx = t.wz = 1e6;
        }
        T.save.assist = T.save.auto = false;
        // D from the start; the handbrake from .3 to 1.3 s; then nothing. On flat asphalt without end: the car is put back each step
        const run = (car, kph, hand) => {
          T.attachCar(car);
          P.x = q.x;
          P.z = q.z;
          T.resetToRoad(false);
          P.h = P.vx = 0;
          P.vz = kph / 3.6;
          P.thr = 1;
          const at = {};
          for (let i = 1; i <= 2 * fps; i++) {
            const t = i / fps;
            T.keys.d = t <= 1.3;
            T.keys[" "] = hand && t > 0.3 && t <= 1.3;
            P.x = q.x;
            P.z = q.z;
            T.stepPlayer(1 / fps);
            const path = -Math.atan2(P.vx, P.vz) * D;
            for (const s of [0.8, 1, 1.1, 1.3, 2]) if (Math.abs(t - s) < 0.5 / fps) at[s] = { path, nose: -P.h * D, slip: -P.h * D - path, kph: Math.hypot(P.vx, P.vz) * 3.6 };
          }
          T.keys.d = T.keys[" "] = false;
          return at;
        };
        const out = [];
        for (const car of ["gtr", "golf"]) for (const kph of [60, 90, 120, 150]) out.push({ car, kph, hand: run(car, kph, true), grip: run(car, kph, false) });
        return out;
      }, fps);
      test.info().annotations.push({
        type: "at 0.8, 1.3 and 2 s: path, nose, slip (degrees), km/h",
        description: r.map((x) => `${x.car} ${x.kph}: ` + [0.8, 1.3, 2].map((s) => Object.values(x.hand[s]).map(Math.round).join("/")).join(" | ")).join("; "),
      });
      for (const x of r) {
        const name = `${x.car}, ${x.kph} km/h`;
        // half a second in, the car is on a tighter line than without the handbrake
        expect(x.hand[0.8].path, `${name}: degrees the path has turned, against ${x.grip[0.8].path.toFixed(1)} without the handbrake`).toBeGreaterThan(x.grip[0.8].path);
        // the slide settles at an angle and stays there
        expect(x.hand[1.3].slip, `${name}: degrees of slide after a second`).toBeGreaterThan(24);
        expect(x.hand[1.3].slip, `${name}: degrees of slide after a second`).toBeLessThan(42);
        expect(Math.abs(x.hand[1.3].slip - x.hand[1.1].slip), `${name}: change in the last 0.2 s`).toBeLessThan(5);
        // let go, the car goes where it points: the nose doesn't swing on
        expect(Math.abs(x.hand[2].nose - x.hand[1.3].nose), `${name}: degrees the nose turns after it is let go`).toBeLessThan(12);
        expect(x.hand[2].slip, `${name}: degrees of slide 0.7 s later`).toBeLessThan(2);
        // it slows the car for the bend, but doesn't stop it
        expect(x.hand[1.3].kph / x.kph, `${name}: share of the speed left after a second`).toBeLessThan(0.86);
        expect(x.hand[1.3].kph / x.kph, `${name}: share of the speed left after a second`).toBeGreaterThan(0.55);
      }
      for (const car of ["gtr", "golf"]) {
        const nose = r.filter((x) => x.car === car).map((x) => x.hand[1.3].nose);
        expect(Math.max(...nose) / Math.min(...nose), `${car}: the same second of handbrake from 60 to 150 km/h turned the nose ${nose.map((n) => n.toFixed(0)).join(", ")} degrees`).toBeLessThan(1.35);
      }
    });

  // steering against a slide used to keep it going: the tail came round 11° the other way at 114° a second
  test("steering against a handbrake slide catches it: the tail swings back a little, not violently", async ({ game }) => {
    for (const car of ["golf", "challenger", "gtr", "gt3"])
      for (const kph of [60, 80]) {
        const angle = await slide(game, { car, kph, assist: false, steer: 42, hand: 42, gasFrom: 42, back: 72, steps: 150 });
        const yaw = await game.eval(() => window.__slideYaw);
        const name = `${car}, ${kph} km/h`,
          straight = angle.findIndex((a, i) => i > 42 && a < 1.5);
        test.info().annotations.push({ type: name, description: JSON.stringify({ straight, swing: Math.max(...angle.slice(straight)), yaw: Math.min(...yaw) }) });
        expect(straight, `${name}: steps until the car points the way it goes`).toBeGreaterThan(42);
        expect(straight, `${name}: steps until the car points the way it goes`).toBeLessThan(42 + 36);
        expect(Math.max(...angle.slice(straight)), `${name}: the tail's swing the other way, degrees`).toBeLessThan(8);
        expect(Math.min(...yaw), `${name}: fastest turn back, degrees a second`).toBeGreaterThan(-95);
        expect(angle[149], `${name}: degrees at the end`).toBeLessThan(1);
      }
  });

  // with driving assist off it did, about 20° after 0.35 s, and slid the car out of ordinary bends (Jo Yee's video, 31 Dec 2026)
  test("without the handbrake, gas and full steering never slide the car, with driving assist on or off", async ({ game }) => {
    for (const car of ["golf", "mustang", "challenger", "gtr", "gt3"])
      for (const assist of [true, false])
        for (const kph of [60, 100]) {
          const max = Math.max(...(await slide(game, { car, kph, assist, steer: 75, steps: 75 })));
          expect(max, `${car}, assist ${assist ? "on" : "off"}, ${kph} km/h: degrees`).toBeLessThan(6);
        }
  });

  // a stick or tilt at just over half way held a slide three times as long as just under: 0.1 degrees of tilt more turned the
  // car 6 degrees further in a second (source audit, 31 Dec 2026)
  for (const fps of [30, 60, 120])
    test(`a little more steering turns a sliding car a little more, at any point of a stick or of tilt (${fps} steps a second)`, async ({ game }) => {
      const r = await game.eval((fps) => {
        const T = __T,
          P = T.P,
          e = T.EDGES.filter((e) => e.type === "highway").sort((a, b) => b.len - a.len)[0],
          q = T.edgePos(e, e.len / 2),
          out = [];
        for (const t of T.TRAFFIC) {
          t.e = null;
          t.c.G.visible = false;
          t.wx = t.wz = 1e6;
        }
        T.save.assist = T.save.auto = false;
        T.attachCar("gtr");
        T.GP.on = true;
        for (const damage of [0, 73])
          for (const way of ["into the slide", "against it"]) {
            const turned = [];
            for (let i = 20; i <= 100; i++) {
              P.x = q.x;
              P.z = q.z;
              T.resetToRoad(false);
              P.h = 0;
              P.vx = 0;
              P.vz = 22.2;
              P.thr = 1;
              P.damage = damage;
              for (let k = 0; k < 1.5 * fps; k++) {
                const hand = k < 0.5 * fps;
                T.keys[" "] = hand;
                T.keys.w = !hand;
                T.GP.steer = way === "against it" ? (hand ? 1 : -i / 100) : i / 100;
                T.stepPlayer(1 / fps);
              }
              turned.push((P.h * 180) / Math.PI);
            }
            const steps = turned.slice(1).map((h, i) => Math.abs(h - turned[i]));
            out.push({ damage, way, most: Math.max(...steps), at: (steps.indexOf(Math.max(...steps)) + 21) / 100, usual: [...steps].sort((a, b) => a - b)[40] });
          }
        T.keys.w = T.keys[" "] = false;
        T.GP.on = false;
        T.GP.steer = P.damage = 0;
        return out;
      }, fps);
      test.info().annotations.push({ type: "degrees turned for 1% more steering", description: JSON.stringify(r) });
      for (const x of r) expect(x.most, `${x.way}, ${x.damage}% damage: most degrees for 1% more steering (at ${x.at}; usually ${x.usual.toFixed(2)})`).toBeLessThan(2.2);
    });

  test("a car put back on the road in the middle of a slide has its grip back", async ({ game }) => {
    await slide(game, { car: "golf", kph: 60, assist: false, steer: 30, hand: 30, steps: 30 });
    expect(await game.eval(() => window.__slideEnd)).toBe(1);
    await game.park();
    expect(await game.eval(() => __T.P.slide)).toBe(0);
  });

  test("every visit to the sea puts the car back on the road after 0.6 s", async ({ game }) => {
    // no traffic: a car standing where the reset puts you down (about 1 visit in 20 on the coast road) shoves the car
    // up to 2 m sideways or sets it moving, which says nothing about where the reset put it. Cars with no road and not
    // lost stay out (updateTraffic respawns only lost ones)
    await game.eval(() => {
      for (const t of __T.TRAFFIC) {
        t.e = null;
        t.c.G.visible = false;
        t.wx = t.wz = 1e6;
        t.lost = false;
      }
    });
    for (let visit = 1; visit <= 2; visit++) {
      const t = await game.eval(() => {
        const T = __T,
          P = T.P;
        P.x = 0;
        P.z = 1070;
        P.vx = P.vz = 0;
        let i = 0;
        for (; i < 600 && T.state === "DRIVE"; i++) T.driveUpdate(1 / 60);
        return { seconds: i / 60, state: T.state };
      });
      expect(t.state, `visit ${visit}`).toBe("FADE");
      expect(t.seconds, `visit ${visit}: seconds in the water`).toBeGreaterThan(0.55);
      expect(t.seconds, `visit ${visit}: seconds in the water`).toBeLessThan(0.75);
      await game.waitState("DRIVE");
      // the car's water flag is refreshed at the start of its next physics step, before anything reads it
      await game.steps(1, {});
      const after = await game.eval(() => {
        const nr = __T.nearestRoad(__T.P.x, __T.P.z, 10);
        return { water: __T.P.water, onRoad: !!nr && nr.d < 3, kph: Math.hypot(__T.P.vx, __T.P.vz) * 3.6 };
      });
      expect(after, `visit ${visit}`).toEqual({ water: false, onRoad: true, kph: expect.any(Number) });
      expect(after.kph).toBeLessThan(1);
    }
  });

  test("R puts the car back on the nearest road, facing along it", async ({ game }) => {
    await game.eval(() => {
      const P = __T.P;
      P.x += 40;
      P.z += 40;
    });
    await game.key("r");
    await game.waitState("FADE");
    await game.waitState("DRIVE");
    const r = await game.eval(() => {
      const T = __T,
        nr = T.nearestRoad(T.P.x, T.P.z, 10);
      return { d: nr ? nr.d : 99, along: nr ? Math.abs(Math.sin(T.P.h) * nr.dx + Math.cos(T.P.h) * nr.dz) : 0 };
    });
    expect(r.d).toBeLessThan(3);
    expect(r.along).toBeGreaterThan(0.9);
  });

  test("after map travel the car is on the road at the destination, stopped", async ({ game }) => {
    // no traffic: a car passing could nudge the stopped car off its spot, which says nothing about where travel put it
    await game.eval(() => {
      for (const t of __T.TRAFFIC) {
        t.e = null;
        t.c.G.visible = false;
        t.wx = t.wz = 1e6;
        t.lost = false;
      }
    });
    await game.eval(() => __T.openMap());
    await game.waitState("MAP");
    const E = await game.eval(() => {
      const T = __T,
        E = T.EVENTS[2];
      T.fastTravel({ act: "event", E });
      return { x: E.x, z: E.z };
    });
    await game.waitState("DRIVE");
    const r = await game.eval(() => {
      const T = __T,
        nr = T.nearestRoad(T.P.x, T.P.z, 10);
      return { x: T.P.x, z: T.P.z, d: nr ? nr.d : 99, kph: Math.hypot(T.P.vx, T.P.vz) * 3.6, air: T.P.air };
    });
    expect(Math.hypot(r.x - E.x, r.z - E.z), "metres from the event").toBeLessThan(80);
    expect(r.d).toBeLessThan(3);
    expect(r.kph).toBeLessThan(1);
    expect(r.air).toBeFalsy();
  });

  test("keys held while a menu is open don't move the car", async ({ game, page }) => {
    const where = () => game.eval(() => [__T.P.x, __T.P.z]);
    for (const [open, close, st] of [
      ["Escape", "Escape", "PAUSE"],
      ["m", "Escape", "MAP"],
    ]) {
      await game.key(open);
      await game.waitState(st);
      const a = await where();
      await page.keyboard.down("w");
      await page.keyboard.down("ArrowLeft");
      await game.frames(20);
      const b = await where();
      await page.keyboard.up("w");
      await page.keyboard.up("ArrowLeft");
      expect(Math.hypot(b[0] - a[0], b[1] - a[1]), `metres moved with ${st} open`).toBeLessThan(0.01);
      await game.key(close);
      await game.waitState("DRIVE");
    }
    // nothing is left held down afterwards
    expect(await game.eval(() => Object.entries(__T.keys).filter(([, v]) => v).map(([k]) => k))).toEqual([]);
  });

  test("a real key press drives the car through the browser's input", async ({ game, page }) => {
    const a = await game.eval(() => [__T.P.x, __T.P.z]);
    await page.keyboard.down("ArrowUp");
    await page.waitForFunction(() => Math.hypot(__T.P.vx, __T.P.vz) * 3.6 > 15, null, { timeout: 60_000, polling: 100 });
    await page.keyboard.up("ArrowUp");
    const b = await game.eval(() => [__T.P.x, __T.P.z]);
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeGreaterThan(1);
  });

  test("with driving assist, a short steering press at 100 km/h ends in the middle of a lane, never on the divider", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        out = [];
      for (const t of T.TRAFFIC) {
        t.e = null;
        t.c.G.visible = false;
        t.wx = 1e6;
        t.wz = 1e6;
      }
      // the straightest long stretch of two-way road with a lane each way
      let road = null,
        best = 9;
      for (const e of T.EDGES) {
        if (e.type === "drive" || e.type === "highway" || e.len < 320) continue;
        const a = T.edgePos(e, 10),
          b = T.edgePos(e, 300),
          t = Math.abs(Math.atan2(a.dx * b.dz - a.dz * b.dx, a.dx * b.dx + a.dz * b.dz));
        if (t < best) {
          best = t;
          road = e;
        }
      }
      const across = () => {
        const nr = T.nearestRoad(P.x, P.z, 20);
        return nr.side * (Math.sin(P.h) * nr.dx + Math.cos(P.h) * nr.dz >= 0 ? 1 : -1);
      };
      T.save.assist = true;
      T.attachCar("gtr");
      // presses of 0.1 s to 0.4 s towards the divider, from the middle of the right-hand lane
      for (const n of [6, 12, 18, 24]) {
        const q = T.edgePos(road, 5);
        P.x = q.x - q.dz * 1.9;
        P.z = q.z + q.dx * 1.9;
        P.h = Math.atan2(q.dx, q.dz);
        P.vx = P.vz = 0;
        P.r = P.steer = P.steerS = P.thr = 0;
        P.laneT = null;
        for (let i = 0; i < 900 && Math.hypot(P.vx, P.vz) * 3.6 < 100; i++) {
          T.keys.w = true;
          T.driveUpdate(1 / 60);
        }
        const start = across(),
          key = start > 0 ? "a" : "d";
        for (let i = 0; i < 240; i++) {
          T.keys.w = Math.hypot(P.vx, P.vz) * 3.6 < 100;
          T.keys[key] = i < n;
          T.driveUpdate(1 / 60);
        }
        T.keys.w = T.keys.a = T.keys.d = false;
        out.push({ ms: Math.round((n * 1000) / 60), start: +start.toFixed(2), end: +across().toFixed(2) });
      }
      return out;
    });
    test.info().annotations.push({ type: "lane after a press (0 = the divider)", description: JSON.stringify(r) });
    for (const x of r) {
      // lane centres on these roads are 1.8 to 1.9 m either side of the centre line; the car settles near one,
      // a little to the outside on a bend, and never on the divider (before this fix a 0.3 s press left it 0.4 m off)
      expect(Math.abs(x.end), `${x.ms} ms press: metres from the divider at the end`).toBeGreaterThan(1.2);
      expect(Math.abs(x.end), `${x.ms} ms press: metres from the divider at the end`).toBeLessThan(3);
    }
  });

  test("speed radars: driving past one counts; being put down on its far side (reset, travel) doesn't", async ({ game }) => {
    const r = await game.eval(() => {
      const T = __T,
        P = T.P,
        R = T.RADARS[0],
        put = (al, v) => {
          P.x = R.x + R.dx * al;
          P.z = R.z + R.dz * al;
          P.h = Math.atan2(R.dx, R.dz);
          P.vx = R.dx * v;
          P.vz = R.dz * v;
          P.r = P.steer = P.steerS = 0;
        };
      for (const t of T.TRAFFIC) {
        t.e = null;
        t.wx = t.wz = 1e6;
      }
      T.save.radar = {};
      // a real drive past at about 90 km/h
      put(-12, 25);
      for (let i = 0; i < 60; i++) {
        T.keys.w = true;
        T.driveUpdate(1 / 60);
      }
      T.keys.w = false;
      const driven = T.save.radar[R.id] || 0;
      // standing 10 m before it, then put down 10 m past it at 108 km/h: no crossing happened
      T.save.radar = {};
      put(-10, 0);
      T.driveUpdate(1 / 60);
      put(10, 30);
      T.driveUpdate(1 / 60);
      return { driven, jumped: T.save.radar[R.id] || 0 };
    });
    expect(r.driven).toBeGreaterThan(60);
    // it used to count as a pass at 108 km/h
    expect(r.jumped).toBe(0);
  });
});
