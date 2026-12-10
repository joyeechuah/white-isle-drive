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

module.exports = { measureJunctions };
