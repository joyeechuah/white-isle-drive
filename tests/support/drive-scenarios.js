// With driving assist and only W held, every T-junction in town met head on from 130 km/h. Port Meridien's scenario
// (tests/support/drive-scenarios.js there), ported with its bend-assist fixes in Dec 2026. It also runs in
// page.evaluate, so it must be self-contained.
function measureJunctions(T = globalThis.__T, countrySpeed = 0) {
  const approach = countrySpeed ? 275 : 130;
  const P = T.P,
    out = [],
    ang = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  for (const t of T.TRAFFIC || []) {
    t.e = null;
    t.lost = false; // else spawnTraffic brings it back mid-test
    t.c.G.visible = false;
    t.wx = t.wz = 1e6;
  }
  T.save.assist = true;
  T.save.auto = false;
  T.attachCar("gtr");
  const S = T.save.side === "R" ? 1 : -1;
  // every T-junction in town met head on: a straight street of 130 m or more into it, roads both ways out
  for (const n of T.NODES) {
    if (n.adj.length !== 3 || (countrySpeed && ![1, 2].includes(n.id))) continue;
    for (const a of n.adj) {
      const e = a.e;
      if (e.type !== (countrySpeed ? "country" : "town") || e.len < approach + 10) continue;
      const toB = n === e.b,
        dirS = toB ? 1 : -1,
        sAt = (d) => (toB ? e.len - d : d),
        h = (d) => {
          const q = T.edgePos(e, sAt(d));
          return Math.atan2(q.dx * dirS, q.dz * dirS);
        };
      let straight = true;
      for (let d = 10; d <= 130; d += 10) if (Math.abs(ang(h(d) - h(10))) > 0.15) straight = false;
      const h0 = h(10),
        exits = n.adj
          .filter((b) => b !== a)
          .map((b) => {
            const q2 = T.edgePos(b.e, b.end === "a" ? 12 : b.e.len - 12);
            return { e: b.e, turn: ang(Math.atan2(q2.x - n.x, q2.z - n.z) - h0) };
          });
      if (!countrySpeed && (!straight || exits.some((x) => Math.abs(x.turn) < 1.2))) continue;
      // the turn begun about a turning circle out, and late, at the zebra crossing
      for (const ex of exits)
        for (const lead of (countrySpeed ? [1] : [1, 0.6])) {
          const lane = T.RT[e.type].lanes[0],
            q = T.edgePos(e, sAt(approach)),
            ux = q.dx * dirS,
            uz = q.dz * dirS,
            hx = h0 + ex.turn;
          P.x = q.x - uz * lane * S;
          P.z = q.z + ux * lane * S;
          P.h = Math.atan2(ux, uz);
          P.vx = ux * (countrySpeed / 3.6 || 36);
          P.vz = uz * (countrySpeed / 3.6 || 36);
          P.vy = 0;
          P.r = P.steer = P.steerS = P.brkT = P.holdT = P.holdDir = 0;
          P.thr = 1;
          P.laneT = P.turnRoom = null;
          P.air = false;
          for (const k in T.keys) T.keys[k] = false;
          let key = null,
            done = false,
            vMin = 999,
            slow = 0,
            entered = false,
            made = false;
          for (let i = 0; i < (countrySpeed ? 1500 : 900) && !made; i++) {
            const v = Math.hypot(P.vx, P.vz),
              fwd = (n.x - P.x) * Math.sin(h0) + (n.z - P.z) * Math.cos(h0);
            if (!key && !done && fwd < lead * (5 + 0.7 * v) * (countrySpeed ? Math.tan(Math.abs(ex.turn) / 2) : 1))
              key = Math.sin(hx) * -Math.cos(P.h) + Math.cos(hx) * Math.sin(P.h) > 0 ? "d" : "a";
            if (key && Math.abs(ang(P.h - hx)) < 0.2) {
              T.keys[key] = false;
              key = null;
              done = true;
            }
            T.keys.w = true;
            if (key) T.keys[key] = true;
            T.driveUpdate(1 / 60);
            const kmh = Math.hypot(P.vx, P.vz) * 3.6;
            if (fwd < 60) vMin = Math.min(vMin, kmh);
            if (kmh < 60) slow += 1 / 60;
            const nr = T.nearestRoad(P.x, P.z, 12);
            if (Math.hypot(P.x-n.x,P.z-n.z) <= n.r + 4) entered = true;
            made = (!countrySpeed || entered) && !!nr && nr.e === ex.e && Math.hypot(P.x - n.x, P.z - n.z) > 30;
          }
          out.push({ n: T.NODES.indexOf(n), turn: Math.round((ex.turn * 180) / Math.PI), lead, made, vMin: Math.round(vMin), slow: +slow.toFixed(1) });
        }
    }
  }
  for (const k in T.keys) T.keys[k] = false;
  return out;
}

// With driving assist and only W held (no steering), every road that ends at a junction met from 106 km/h: how fast the
// car still is when it gets there. Self-contained too, for page.evaluate
function measureApproaches(T = globalThis.__T) {
  const P = T.P,
    out = [],
    ang = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  for (const t of T.TRAFFIC) {
    t.e = null;
    t.lost = false;
    t.c.G.visible = false;
    t.wx = t.wz = 1e6;
  }
  T.save.assist = true;
  T.save.auto = false;
  T.attachCar("gtr");
  const S = T.save.side === "R" ? 1 : -1;
  for (const n of T.NODES) {
    if (n.adj.length < 3) continue;
    for (const a of n.adj) {
      const e = a.e,
        toB = n === e.b,
        dirS = toB ? 1 : -1,
        run = Math.min(200, e.len - 10),
        at = (d) => T.edgePos(e, toB ? e.len - d : d);
      if (e.type === "drive" || run < 60) continue;
      const q = at(run),
        q0 = at(12),
        h0 = Math.atan2(q0.dx * dirS, q0.dz * dirS),
        turns = n.adj.filter((b) => b !== a).map((b) => {
          const p = T.edgePos(b.e, b.end === "a" ? 12 : b.e.len - 12);
          return Math.round((ang(Math.atan2(p.x - n.x, p.z - n.z) - h0) * 180) / Math.PI);
        });
      // the road goes on across the junction: nothing to slow for
      if (turns.some((t) => Math.abs(t) < 45)) continue;
      const ux = q.dx * dirS,
        uz = q.dz * dirS,
        lane = T.RT[e.type].lanes[0];
      P.x = q.x - uz * lane * S;
      P.z = q.z + ux * lane * S;
      P.h = Math.atan2(ux, uz);
      P.vx = ux * 29.4;
      P.vz = uz * 29.4;
      P.vy = P.r = P.steer = P.steerS = P.brkT = P.holdT = P.holdDir = 0;
      P.thr = 1;
      P.laneT = P.turnRoom = null;
      P.air = false;
      for (const k in T.keys) T.keys[k] = false;
      let kmh = null;
      for (let i = 0; i < 1800 && kmh === null; i++) {
        T.keys.w = true;
        T.driveUpdate(1 / 60);
        if (Math.hypot(P.x - n.x, P.z - n.z) < n.r + 2) kmh = Math.round(Math.hypot(P.vx, P.vz) * 3.6);
      }
      out.push({ n: T.NODES.indexOf(n), from: e.type, turns, kmh });
    }
  }
  for (const k in T.keys) T.keys[k] = false;
  return out;
}

// With driving assist and W held, every road that ends at a junction, met at the speed the car reaches on it: how hard the
// car slows (m/s², over a tenth of a second) and whether the turn is made. press: how far before the junction, in metres,
// a steering key goes down (0 = never), for each way out. hold: until the car points down the new road, or only 0.15 s
function measureJunctionBraking(T = globalThis.__T, press = 0, hold = false, car = "gtr") {
  const P = T.P,
    out = [],
    ang = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  for (const t of T.TRAFFIC) {
    t.e = null;
    t.lost = false;
    t.c.G.visible = false;
    t.wx = t.wz = 1e6;
  }
  T.save.assist = true;
  T.save.auto = false;
  T.attachCar(car);
  const S = T.save.side === "R" ? 1 : -1;
  for (const n of T.NODES) {
    if (n.adj.length < 3) continue;
    for (const a of n.adj) {
      const e = a.e,
        toB = n === e.b,
        dirS = toB ? 1 : -1,
        at = (d) => T.edgePos(e, toB ? e.len - d : d);
      if (e.type === "drive" || e.len < 90) continue;
      const q = at(Math.min(e.len - 14, 450)),
        q0 = at(14),
        h0 = Math.atan2(q0.dx * dirS, q0.dz * dirS),
        exits = n.adj.filter((b) => b !== a && b.e.type !== "drive").map((b) => {
          const p = T.edgePos(b.e, b.end === "a" ? 12 : b.e.len - 12);
          return { e: b.e, turn: ang(Math.atan2(p.x - n.x, p.z - n.z) - h0) };
        });
      // the road goes on across the junction: nothing to turn for
      if (!exits.length || exits.some((x) => Math.abs(x.turn) < 0.7)) continue;
      for (const ex of press ? exits : [{ e: null, turn: 0 }]) {
        const ux = q.dx * dirS,
          uz = q.dz * dirS,
          lane = T.RT[e.type].lanes[0],
          key = ex.turn < 0 ? "d" : "a",
          v = [];
        P.x = q.x - uz * lane * S;
        P.z = q.z + ux * lane * S;
        P.h = Math.atan2(ux, uz);
        P.vx = (ux * 60) / 3.6;
        P.vz = (uz * 60) / 3.6;
        P.vy = P.r = P.steer = P.steerS = P.brkT = P.holdT = P.holdDir = P.damage = 0;
        P.thr = 1;
        P.laneT = P.turnRoom = P.turnJ = null;
        P.air = false;
        for (const k in T.keys) T.keys[k] = false;
        let peak = 0,
          since = -1,
          turned = false,
          near = 1e9,
          made = false;
        for (let i = 0; i < 2400; i++) {
          const away = Math.hypot(P.x - n.x, P.z - n.z);
          near = Math.min(near, away);
          if (press && since < 0 && away < press) since = i;
          if (since >= 0 && Math.abs(ang(P.h - h0 - ex.turn)) < 0.25) turned = true;
          T.keys.w = true;
          T.keys[key] = since >= 0 && !turned && (hold || i - since < 9);
          T.driveUpdate(1 / 60);
          v.push(P.vx * Math.sin(P.h) + P.vz * Math.cos(P.h));
          // a crash slows the car too, but that isn't the assist
          if (P.damage) break;
          if (i >= 6 && !turned && (press ? since >= 0 : away < 160)) peak = Math.max(peak, (v[i - 6] - v[i]) * 10);
          if (hold) {
            const nr = T.nearestRoad(P.x, P.z, 12);
            made = turned && !!nr && nr.e === ex.e && away > 25;
            if (made || (since >= 0 && i - since > 420)) break;
          } else if (away > near + 12) break;
        }
        out.push({ n: T.NODES.indexOf(n), from: e.type, turn: Math.round((ex.turn * 180) / Math.PI), peak: +peak.toFixed(1), made });
      }
    }
  }
  for (const k in T.keys) T.keys[k] = false;
  P.damage = 0;
  return out;
}

module.exports = { measureJunctions, measureApproaches, measureJunctionBraking };
