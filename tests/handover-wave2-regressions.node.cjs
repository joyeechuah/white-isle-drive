"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function extractFunction(src, signature) {
  const start = src.indexOf(signature);
  assert.notEqual(start, -1, `Expected to find ${signature}`);
  const open = src.indexOf("{", start);
  let depth = 0;
  let inStr = null;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (ch === "\\") { i++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") { inStr = ch; continue; }
    if (ch === "/" && src[i + 1] === "/") {
      const nl = src.indexOf("\n", i);
      i = nl === -1 ? src.length : nl;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed function body for ${signature}`);
}

test("shadow grid stays aligned to texels on hills for desktop and touch", () => {
  const src = read("index.html"), THREE = require("../vendor/three.min.js"), V = THREE.Vector3;
  const sun = new THREE.DirectionalLight(), focus = new V(), light = new V();
  const c = sun.shadow.camera;
  Object.assign(c, { left: -95, right: 95, bottom: -95, top: 95, near: 1, far: 700 });
  c.updateProjectionMatrix();
  const place = vm.runInNewContext(extractFunction(src, "function placeSun(") + ";placeSun", {
    sun, MOON: light, shadowRight: new V(), shadowUp: new V(),
    renderer: { shadowMap: { enabled: true } }, updateShadowTiles() {}
  });
  for (const n of [1024, 2048]) for (const y of [.25, 1]) {
    sun.shadow.mapSize.set(n, n);
    light.set(-.6, y, .42).normalize();
    let previous;
    for (let i = 0; i < 50; i++) {
      focus.set(-170 + i * .017, 48 + i * .006, 53 - i * .013);
      const saved = focus.clone();
      place(focus);
      assert.ok(focus.equals(saved));
      assert.ok(sun.target.position.distanceTo(focus) < 190 / n);
      assert.ok(sun.position.clone().sub(sun.target.position).normalize().distanceTo(light) < 1e-10);
      sun.updateMatrixWorld();
      sun.shadow.updateMatrices(sun);
      const point = new V(-160, 50, 56).applyMatrix4(sun.shadow.matrix).multiplyScalar(n);
      if (previous) for (const delta of [point.x - previous.x, point.y - previous.y])
        assert.ok(Math.abs(delta - Math.round(delta)) < 1e-7);
      previous = point;
    }
  }
});

test("shadow tiles keep intersecting casters and clear stale ones when the focus changes", () => {
  const src = read("index.html"), V = require("../vendor/three.min.js").Vector3;
  const batch = x => ({ visible: false, userData: { shadowBounds: { x, y: 0, z: 0, hx: 7, hy: 8, hz: 5 } } });
  const edge = batch(101), outside = batch(103), tile = { cx: 80, cz: 0, M: [edge, outside] };
  const update = vm.runInNewContext([
    extractFunction(src, "function shadowOverlap("), extractFunction(src, "function updateShadowTiles("), "updateShadowTiles"
  ].join("\n"), { STL: new Map([[1, tile]]), ST: 160 });
  const move = x => update(new V(x, 0, 0), new V(1, 0, 0), new V(0, 1, 0), 95, 95);
  move(0);
  assert.ok(edge.visible && !outside.visible);
  move(3);
  assert.ok(edge.visible && outside.visible);
  move(-600);
  assert.ok(!edge.visible && !outside.visible);
  move(3);
  assert.ok(edge.visible && outside.visible);
});

test("contact mask follows the axles, fades at all edges and is shared between cars", () => {
  const src = read("index.html"), THREE = require("../vendor/three.min.js");
  const { contactGeometry, shadowMat } = vm.runInNewContext([
    src.match(/const smooth01=[^\n]+/)[0], "let shadowM=null;",
    extractFunction(src, "function contactGeometry("), extractFunction(src, "function shadowMat("),
    "({ contactGeometry, shadowMat })"
  ].join("\n"), { THREE });
  const mat = shadowMat(), { width, height, data } = mat.map.image;
  assert.equal(shadowMat(), mat);
  assert.ok(mat.transparent && !mat.depthWrite);
  const alpha = (u, v) => data[4 * (Math.round(v * (height - 1)) * width + Math.round(u * (width - 1))) + 3];
  for (const t of [0, .2, .5, .8, 1])
    for (const edge of [0, 1]) assert.equal(alpha(t, edge) + alpha(edge, t), 0);
  for (const [track, wb] of [[.72, 1.1], [.96, 1.65]]) {
    const { position, uv } = contactGeometry({ w: 2, wb }, { z0: -2, z1: 2.45 }, track).attributes;
    for (const i of [5, 6, 9, 10]) {
      assert.ok(Math.abs(Math.abs(position.getX(i)) - track) < 1e-6);
      assert.ok(Math.abs(Math.abs(position.getY(i)) - wb) < 1e-6);
      assert.ok(alpha(uv.getX(i), uv.getY(i)) > alpha(.5, .5));
    }
  }
});

test("expired session clears cached name and email from memory and localStorage while preserving progress owner ID", async () => {
  const html = read("index.html");
  const loadMetaFn = extractFunction(html, "function clLoadMeta()");
  const saveMetaFn = extractFunction(html, "function clSaveMeta()");
  const connectFn = extractFunction(html, "function clConnect(interactive)");

  for (const seed of [
    { uid: "u1", name: "Jo", email: "jo@example.com", owner: "u1", ownerName: "Jo", rev: 3 },
    { uid: "u2", name: "Alex", email: "alex@example.com", rev: 2 }, // legacy meta without explicit owner
  ]) {
    let stored = JSON.stringify(seed);
    const states = [];
    const ctx = {
      CLOUD_KEY: "white-isle-drive-cloud",
      tabIdle: false,
      localStorage: {
        getItem: () => stored,
        setItem: (_, v) => { stored = v; },
      },
      clSet: (st, msg) => {
        ctx.CL.st = st;
        ctx.CL.msg = msg || "";
        states.push(st);
      },
      clReadAccount: () => { throw new Error("must not read account on expired session"); },
      clAccountError: (e) => { throw e; },
      CL: null,
    };
    vm.runInNewContext(`${loadMetaFn}\n${saveMetaFn}\n${connectFn}`, ctx);
    const meta = vm.runInNewContext("clLoadMeta()", ctx);
    assert.equal(meta.owner, seed.uid, "owner ID must be preserved or backfilled from uid");
    assert.equal(meta.ownerName, "", "legacy ownerName must be stripped on load");

    ctx.CL = { meta, ad: { loaded: false, init: async () => null }, user: null, st: "guest", msg: "", other: false };
    await vm.runInNewContext("clConnect(false)", ctx);

    assert.equal(ctx.CL.st, "signedout");
    assert.equal(ctx.CL.meta.name, "");
    assert.equal(ctx.CL.meta.email, "");
    assert.equal(ctx.CL.meta.owner, seed.uid, "expired-session cleanup must preserve progress owner ID");
    assert.equal(ctx.CL.meta.uid, seed.uid);

    const persisted = JSON.parse(stored);
    assert.equal(persisted.name, "", "cached name must be cleared in localStorage");
    assert.equal(persisted.email, "", "cached email must be cleared in localStorage");
    assert.equal(persisted.owner, seed.uid, "progress owner ID must remain persisted in localStorage");
    assert.equal(persisted.ownerName, "");
  }
});

for (const raw of ['{"cr":800000', "null", "[]", "42", "{}", '{"owned":"bad","cr":100}']) {
  test(`unreadable account backup remains protected through reconcile and retry sync: ${raw}`, async () => {
    const html = read("index.html");
    const reconcileFn = extractFunction(html, "function clReconcile(doc)");
    const syncFn = extractFunction(html, "function clSync()");

    const save = { cr: 120000, owned: ["golf"] };
    const doc = { rev: 2, save: raw };
    const CL = { user: { uid: "u1" }, meta: { rev: 2, full: "" }, st: "connecting", busy: false, applying: false, signingOut: null, other: false, mustRead: false, timer: 0 };
    let writes = 0;
    let restores = 0;
    let reads = 0;

    const ctx = {
      CL,
      save,
      doc,
      SAVE: { ok: true, gen: 1 },
      tabIdle: false,
      // the game's screen state: clSync holds cloud writes during an instant replay
      state: "DRIVE",
      clearTimeout() {},
      clFresh: () => true,
      clProg: JSON.stringify,
      clCanon: JSON.stringify,
      clHash: (s) => s,
      clPayload: (s) => s,
      clAt: () => 0,
      clOwn() {},
      clSaveMeta() {},
      clPickShow() {},
      clSet: (st) => { CL.st = st; },
      clUpload: () => { writes++; return Promise.resolve(); },
      clApply: () => { restores++; },
      clReadAccount: async () => { reads++; vm.runInNewContext("clReconcile(doc);", ctx); },
      clAccountError: (e) => { throw e; },
    };
    vm.runInNewContext(`${reconcileFn}\n${syncFn}\nclReconcile(doc);`, ctx);
    assert.equal(CL.mustRead, true);
    assert.equal(CL.st, "error");
    assert.equal(writes, 0);
    assert.equal(restores, 0);

    await vm.runInNewContext("clSync();", ctx);
    assert.equal(reads, 1, "clSync must retry reading the account before any upload");
    assert.equal(writes, 0, "unreadable backup must never be overwritten on retry");
    assert.equal(restores, 0);
    assert.equal(CL.mustRead, true);
    assert.equal(CL.st, "error");
  });
}

test("outdoor reflections follow the district and light while reusing the probe", () => {
  const src = read("index.html");
  const three = require("../vendor/three.min.js");
  const targets = [];
  class Probe {
    fromScene(scene) {
      assert.equal(scene.children.length, 2);
      const target = { texture: {}, dispose() { this.disposed = true; } };
      targets.push(target);
      return target;
    }
  }
  let now = 0;
  const colour = () => ({ value: new three.Color() });
  const paint = {}, player = { x: 0, z: 0 };
  const ctx = {
    THREE: { ...three, PMREMGenerator: Probe }, renderer: {}, performance: { now: () => now },
    CAR_ENV: { mats: new Set([paint]) }, STUDIO_ENV: { on: false },
    P: player, ROAD_MATS: [{}], inTown: (x, z) => x === 620 && z === -32,
    night: 0, sky: { material: new three.MeshBasicMaterial() },
    skyU: { top: colour(), hor: colour(), sunCol: colour(), sunVis: { value: 1 },
      sunDir: { value: new three.Vector3(0, 1, 0) }, cloudCov: { value: 0 } },
    hemi: { groundColor: new three.Color() }, scene: { fog: { color: new three.Color() } },
  };
  const update = vm.runInNewContext(
    extractFunction(src, "function carEnvScene(") + "\n" +
    extractFunction(src, "function updateCarEnv(") + "\nupdateCarEnv", ctx);
  update(true);
  const shell = ctx.CAR_ENV.ground.material;
  assert.equal(shell.uniforms.urban.value, 0);
  assert.equal(shell.uniforms.sunDir, ctx.skyU.sunDir);
  assert.match(shell.fragmentShader, /#include <encodings_fragment>/);
  Object.assign(player, { x: 620, z: -32 });
  now = 3999;
  update(false);
  assert.equal(targets.length, 1);
  now = 4000;
  update(false);
  assert.equal(shell.uniforms.urban.value, 1);
  assert.equal(paint.envMap, targets[1].texture);
  assert.equal(targets[0].disposed, true);
  now += 5000;
  update(false);
  assert.equal(targets.length, 2);
  ctx.STUDIO_ENV.on = true;
  const studio = paint.envMap = {};
  ctx.night = 1;
  update(false);
  assert.equal(shell.uniforms.dusk.value, 1);
  assert.equal(targets.length, 3);
  assert.equal(targets[1].disposed, true);
  assert.equal(paint.envMap, studio);
  assert.equal(ctx.ROAD_MATS[0].envMap, targets[2].texture);
});

test("collidePlayer() clamps boosted npc.v to [0, 45] m/s on high-speed impacts", () => {
  const html = read("index.html");
  const collideFn = extractFunction(html, "function collidePlayer()");

  function runCollision(playerVz, npcStartV) {
    const npc = { wx: 0, wz: 3.1, yaw: 0, v: npcStartV, hitT: 0, c: { len: 2.2 } };
    const ctx = {
      P: { x: 0, z: 0, h: 0, vx: 0, vz: playerVz, r: 0, scrape: 0, hitT: 0, lat: 0 },
      TRAFFIC: [npc],
      ev: null,
      shake: 0,
      clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
      obstaclesNear() {},
      damageVehicle() {},
      speedF: () => 0,
      wrapA: (a) => a,
      performance: { now: () => 1000 },
      streakCrash() {},
      playThump() {},
    };
    vm.runInNewContext(`${collideFn}\ncollidePlayer();`, ctx);
    return npc.v;
  }

  // High-speed rear-end hit: without clamp, speed - impulse * (-1) would exceed 70 m/s
  const rearEndV = runCollision(90, 30);
  assert.ok(Number.isFinite(rearEndV));
  assert.equal(rearEndV, 45, `Expected rear-end boosted npc.v to clamp at 45 m/s, got ${rearEndV}`);

  // Head-on hit against slow NPC: speed must not go negative
  const headOnV = runCollision(-80, 5);
  assert.ok(Number.isFinite(headOnV));
  assert.ok(headOnV >= 0 && headOnV <= 45, `Expected npc.v in [0, 45], got ${headOnV}`);
});

test("street lamps share a depth-tested halo batch that switches off by day", () => {
  const THREE = require("../vendor/three.min.js");
  const src = read("index.html");
  const { buildLampHalos, setLampGlow } = vm.runInNewContext(
    extractFunction(src, "function buildLampHalos(") + "\n" +
    extractFunction(src, "function setLampGlow(") + "\n({buildLampHalos,setLampGlow})", { THREE });
  const lamps = [{ x: 1, y: 6, z: -3 }, { x: 8, y: 7, z: 11 }];
  const halo = buildLampHalos(lamps);
  assert.equal(halo.geometry.index.count, 12);
  assert.equal(halo.geometry.attributes.position.count, 8);
  assert.equal(halo.geometry.attributes.position.getX(4), 8);
  assert.equal(halo.material.depthTest, true);
  assert.equal(halo.material.depthWrite, false);
  assert.equal(halo.material.blending, THREE.AdditiveBlending);
  const bulb = new THREE.MeshBasicMaterial();
  setLampGlow(bulb, halo, 0.5);
  const dusk = halo.material.uniforms.strength.value;
  assert.ok(dusk > 0);
  setLampGlow(bulb, halo, 1);
  assert.ok(halo.visible && halo.material.uniforms.strength.value > dusk);
  assert.ok(bulb.color.r > 1 && bulb.color.r > bulb.color.b);
  setLampGlow(bulb, halo, 0);
  assert.equal(halo.visible, false);
  assert.equal(halo.material.uniforms.strength.value, 0);
});

test("braking stands out at night and releasing restores the running lights", () => {
  const THREE = require("../vendor/three.min.js");
  const src = read("index.html");
  const setLights = vm.runInNewContext("(" + extractFunction(src, "function setRearLights(") + ")");
  const tail = new THREE.MeshBasicMaterial();
  setLights(tail, 0, false);
  const day = tail.color.r;
  setLights(tail, 1, false);
  const running = tail.color.clone();
  assert.ok(running.r > day);
  setLights(tail, 1, true);
  assert.ok(tail.color.r > 3 * running.r && tail.color.g < 0.1);
  setLights(tail, 1, false);
  assert.ok(tail.color.equals(running));
  const replay = extractFunction(src, "function replayApplyAt(");
  assert.match(replay, /setRearLights\(pc\.tailM,lampFactor,brake>\.3\)/);
});

test("the emissive map leaves closed shutters dark", () => {
  const src = read("index.html");
  for (const seed of [7, 63, 458.23]) {
    const closed = new Set(), panes = new Set();
    const ctx = {
      scale() {}, createLinearGradient: () => ({ addColorStop() {} }),
      beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {},
      fillRect(x, y, w, h) {
        if (w === 13 && h === 34) closed.add(x + "," + y);
        if (w === 22 && h === 30) panes.add((x - 2) + "," + (y - 2));
      },
    };
    const draw = vm.runInNewContext("(" + extractFunction(src, "function windowTex(") + ")", {
      FACADE_SEED: seed, THREE: require("../vendor/three.min.js"),
      renderer: { capabilities: { getMaxAnisotropy: () => 1 } },
      document: { createElement: () => ({ getContext: () => ctx }) },
    });
    draw(false);
    draw(true);
    assert.ok(closed.size && panes.size);
    for (const pane of panes) assert.ok(!closed.has(pane), pane);
  }
});

// the game's own rule for how far the picture has had to step down
const pictureScale = () => read("index.html").match(/const resLow=.*\n/)[0];

function seaFixture() {
  const THREE = require("../vendor/three.min.js");
  const src = read("index.html");
  const camera = new THREE.PerspectiveCamera(58, 1.7, .2, 4400);
  camera.position.set(1010, 4, 20);
  camera.lookAt(1100, 2, 25);
  camera.rotateZ(.25);
  const ctx = {
    THREE, V3: THREE.Vector3, camera, sky: { position: camera.position.clone() },
    water: { visible: true }, scene: {}, state: "DRIVE", save: { gfx: 0 },
    isTouch: false, prNow: 1, PR_MAX: 1, RES: { low: 1 }, coastR: () => 1050, smooth: () => 0,
    performance: { now: () => 100 }, renderer: {
      shadowMap: { enabled: true }, toneMapping: THREE.ACESFilmicToneMapping,
      clippingPlanes: [], target: null, getRenderTarget() { return this.target; },
      setRenderTarget(t) { this.target = t; }, render() {},
    },
  };
  const code = src.slice(src.indexOf("const SEA_LAYER="), src.indexOf("function seaReflectionShader("));
  return Object.assign(ctx, vm.runInNewContext(pictureScale() + code +
    "\n({seaMirror,updateSeaMirror,seaTerrain,SEA_LAYER})", ctx));
}

test("sea camera reflects a rolled view and clips the submerged half of the hull", () => {
  const { camera, seaMirror: r, updateSeaMirror, THREE, SEA_LAYER } = seaFixture();
  updateSeaMirror();
  assert.equal(r.eye.layers.mask, 1 << SEA_LAYER);
  assert.equal(r.eye.position.y, -camera.position.y);
  assert.equal(camera.position.y, 4);
  assert.ok(r.clip[0].distanceToPoint(new THREE.Vector3(0, -1, 0)) < 0);
  assert.ok(r.clip[0].distanceToPoint(new THREE.Vector3(0, 1, 0)) > 0);
  camera.updateMatrixWorld();
  const point = new THREE.Vector3(1030, 0, 23);
  const real = point.clone().project(camera), mirrored = point.clone().applyMatrix4(r.vp.value);
  assert.ok(Math.abs(mirrored.x + real.x * .82) < 1e-6);
  assert.ok(Math.abs(mirrored.y - real.y * .82) < 1e-6);
});

test("sea captures respect quality, reuse the target, and release it on Smooth", () => {
  const c = seaFixture();
  let draws = 0, disposed = false;
  c.renderer.render = () => draws++;
  c.isTouch = true;
  c.updateSeaMirror();
  assert.equal(c.seaMirror.target, null);
  c.save.gfx = 1;
  c.camera.position.x = 0;
  c.updateSeaMirror();
  assert.equal(draws, 0);
  c.camera.position.x = 1010;
  c.updateSeaMirror();
  const rt = c.seaMirror.target;
  assert.equal(rt.width, 256);
  rt.addEventListener("dispose", () => { disposed = true; });
  c.updateSeaMirror();
  assert.equal(draws, 1);
  c.camera.position.x += 30;
  c.updateSeaMirror();
  assert.equal(draws, 2);
  assert.equal(c.seaMirror.target, rt);
  c.save.gfx = 2;
  c.updateSeaMirror();
  assert.ok(disposed);
  assert.equal(c.seaMirror.map.value, null);
  assert.equal(c.seaMirror.weight.value, 0);
});

test("a failed sea pass restores the previous target, sky, lighting and clipping", () => {
  const c = seaFixture(), renderer = c.renderer, planes = renderer.clippingPlanes;
  const prior = renderer.target = {};
  renderer.render = () => { throw new Error("capture interrupted"); };
  assert.throws(c.updateSeaMirror, /capture interrupted/);
  assert.equal(renderer.target, prior);
  assert.equal(renderer.clippingPlanes, planes);
  assert.equal(renderer.toneMapping, c.THREE.ACESFilmicToneMapping);
  assert.equal(renderer.shadowMap.enabled, true);
  assert.ok(c.sky.position.equals(c.camera.position));
});

test("the reflection grid covers the final partial tile without changing the terrain", () => {
  const c = seaFixture();
  for (const n of [190, 256]) {
    const g = new c.THREE.PlaneGeometry(2800, 2800, n, n);
    g.setAttribute("color", g.attributes.normal);
    const mesh = c.seaTerrain(g, n);
    assert.equal(mesh.geometry.attributes.position, g.attributes.position);
    assert.equal(mesh.layers.test(c.camera.layers), false);
    assert.equal(g.index.count, 6 * n * n);
    assert.equal(mesh.geometry.index.count, 6 * Math.ceil(n / 4) ** 2);
    assert.equal(Math.max(...mesh.geometry.index.array), g.attributes.position.count - 1);
  }
});

function blurFixture(touch = false) {
  const src = read("index.html");
  const THREE = require("../vendor/three.min.js");
  const button = { setAttribute() {} };
  const preference = { matches: false };
  const settings = new Map();
  const ctx = {
    THREE, V3: THREE.Vector3, SAVE_KEY: "game", isTouch: touch,
    localStorage: { getItem: k => settings.get(k), setItem: (k, v) => settings.set(k, v) },
    matchMedia: () => preference, $: () => button, save: { gfx: 0 }, prNow: 1, PR_MAX: 1, RES: { low: 1 },
    FOOT: { on: false }, BOAT: { on: false }, state: "DRIVE", lookingBehind: false,
    camMode: 0, pc: { G: new THREE.Group(), under: { c: [[-1,2],[1,2],[1,-2],[-1,-2]] } },
    P: { vx: 0, vz: -55 }, speedF: () => 55, clamp: (x,a,b) => Math.min(b,Math.max(a,x)),
    camera: new THREE.PerspectiveCamera(60, 16/9, .25, 4000),
    renderer: {
      domElement: { width: 1280, height: 720 }, info: { autoReset: true }, autoClear: true,
      copies: 0, copyFramebufferToTexture() { this.copies++; }, render() {},
    },
  };
  ctx.camera.position.set(0, 3, 8);
  ctx.camera.updateMatrixWorld();
  const code = src.slice(src.indexOf("const blurPreference="), src.indexOf("function syncPause("));
  const api = vm.runInNewContext(pictureScale() + code +
    "\n({drawSpeedBlur,speedBlurStrength,syncBlurButton,pass:()=>blurPass})", ctx);
  return Object.assign(ctx, api, { button, preference, settings });
}

test("speed blur ramps up smoothly, keeps the projected car sharp and reuses the frame", () => {
  const c = blurFixture();
  assert.equal(c.speedBlurStrength(-35), 0);
  assert.equal(c.speedBlurStrength(22), 0);
  assert.equal(c.speedBlurStrength(40), .5);
  assert.equal(c.speedBlurStrength(80), 1);
  c.drawSpeedBlur();
  const u = c.pass().uniforms, frame = u.frameMap.value;
  assert.ok(u.guard.value.x < .5 && u.guard.value.z > .5);
  assert.equal(u.focus.value.x, .5);
  c.P.vx = 10;
  c.drawSpeedBlur();
  assert.ok(u.focus.value.x > .5);
  assert.equal(u.frameMap.value, frame);
  let released = false;
  frame.addEventListener("dispose", () => { released = true; });
  c.renderer.domElement.width = 920;
  c.drawSpeedBlur();
  assert.ok(released);
  assert.equal(u.frameMap.value.image.width, 920);
  c.renderer.render = () => { throw new Error("interrupted"); };
  assert.throws(c.drawSpeedBlur, /interrupted/);
  assert.ok(c.renderer.autoClear && c.renderer.info.autoReset);
});

test("no screen capture outside fast forward driving or when the frame budget drops", () => {
  const c = blurFixture();
  for (const state of ["PAUSE","PHOTO","REPLAY","GARAGE","MAP"]) {
    c.state = state;
    c.drawSpeedBlur();
  }
  c.state = "DRIVE";
  c.camMode = 3;
  c.drawSpeedBlur();
  c.camMode = 0;
  c.lookingBehind = true;
  c.drawSpeedBlur();
  c.lookingBehind = false;
  c.prNow = .75;
  c.drawSpeedBlur();
  c.prNow = 1;
  c.speedF = () => 12;
  c.drawSpeedBlur();
  assert.equal(c.renderer.copies, 0);
  assert.equal(c.pass(), null);
});

test("touch requires opt-in and reduced motion or Smooth overrides the saved choice", () => {
  const c = blurFixture(true);
  c.drawSpeedBlur();
  assert.equal(c.renderer.copies, 0);
  c.button.onclick();
  assert.equal(c.settings.get("game:speed-blur"), "on");
  c.drawSpeedBlur();
  assert.equal(c.renderer.copies, 1);
  c.preference.matches = true;
  c.syncBlurButton();
  assert.ok(c.button.disabled);
  c.drawSpeedBlur();
  assert.equal(c.pass(), null);
  c.preference.matches = false;
  c.save.gfx = 2;
  c.drawSpeedBlur();
  assert.equal(c.renderer.copies, 1);
  c.save.gfx = 1;
  c.syncBlurButton();
  assert.equal(c.button.disabled, false);
  c.drawSpeedBlur();
  assert.equal(c.renderer.copies, 2);
});

test("package.json and package-lock.json agree on engines.node >=20", () => {
  const pkg = JSON.parse(read("package.json"));
  const lock = JSON.parse(read("package-lock.json"));
  assert.equal(pkg.engines.node, ">=20");
  assert.equal(lock.packages[""].engines.node, pkg.engines.node);
});

// the detailed models (?models=glb) carry their pictures inside the file, and the loader hands each to the browser as a
// temporary address that it takes back only when the picture loads
test("a model whose pictures can't be read leaves none of their temporary addresses behind", async () => {
  const three = require("../vendor/three.min.js"), file = fs.readFileSync(path.join(ROOT, "assets/models/hero-coupe-1.glb"));
  const live = new Set();
  let made = 0;
  const urls = {
    createObjectURL() { const u = "blob:test/" + made++; live.add(u); return u; },
    revokeObjectURL(u) { live.delete(u); },
  };
  class Unreadable extends three.TextureLoader {
    load(url, ok, progress, fail) { setImmediate(() => fail(new Error("unreadable picture"))); return new three.Texture(); }
  }
  const ctx = vm.createContext({ THREE: { ...three, TextureLoader: Unreadable }, self: { URL: urls }, URL: urls, Blob, TextDecoder });
  vm.runInContext(read("vendor/GLTFLoader.js"), ctx);
  const loader = vm.runInContext(extractFunction(read("index.html"), "function modelReader(L)") + ";modelReader(THREE.GLTFLoader)", ctx);
  await assert.rejects(new Promise((ok, no) => loader.parse(Uint8Array.from(file).buffer, "", ok, no)), /unreadable picture/);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(made > 0, "the model has pictures inside it");
  assert.deepEqual([...live], []);
});

test("paint uses a masked coat and resets finish properties on the same car", () => {
  const src = read("index.html"), THREE = require("../vendor/three.min.js");
  const { paintMat, applyFinish } = vm.runInNewContext([
    src.slice(src.indexOf("const FINISH="), src.indexOf("function applyFinish(")),
    extractFunction(src, "function paintMat("), extractFunction(src, "function applyFinish("),
    "({ paintMat, applyFinish })"
  ].join("\n"), { THREE, envMat: m => m });
  const maps = { col: new THREE.Texture(), rm: new THREE.Texture() };
  const m = paintMat(null, true, 0xffaa00, maps);
  assert.equal(m.clearcoatMap, maps.rm);
  applyFinish(m, 0);
  const metallic = m.clearcoatRoughness;
  applyFinish(m, 1);
  assert.ok(m.clearcoatRoughness < metallic);
  applyFinish(m, 3);
  assert.ok(m.sheen && m.sheen.isColor);
  applyFinish(m, 2);
  assert.equal(m.sheen, null);
  assert.equal(m.clearcoat, 0);
  applyFinish(m, 0);
  assert.equal(m.clearcoatRoughness, metallic);
  const lite = paintMat(null, false, 0xffaa00, maps);
  applyFinish(lite, 3);
  assert.equal(lite.clearcoatMap, undefined);
  assert.equal(lite.roughnessMap, maps.rm);
  assert.equal(lite.metalnessMap, maps.rm);
});

test("changing a rim colour updates the stationary and spinning wheels together", () => {
  const src = read("index.html");
  const change = vm.runInNewContext(extractFunction(src, "function modsInPlace(") + ";modsInPlace",
    { MOD_REBUILD: [], CAR_GLB: { models: {} } });
  const Mt = { rims: [{}, {}], spinning: [{}, {}] };
  const rimMeshes = [{}, {}], wheels = Array.from({ length: 4 }, () => ({ userData: { blur: {} } }));
  const car = { mods: { rimC: 0 }, refs: { Mt, rimMeshes }, glass: {}, wheels };
  for (const rimC of [1, 0]) {
    assert.equal(change(car, { rimC }), true);
    for (const mesh of rimMeshes) assert.equal(mesh.material, Mt.rims[rimC]);
    for (const w of wheels) assert.equal(w.userData.blur.material, Mt.spinning[rimC]);
  }
});

test("grass leaves taper to tips inside the alpha cutout at both extremes of the seed", () => {
  const src = read("index.html"), THREE = require("../vendor/three.min.js");
  for (const seed of [0, .999]) {
    const curves = [];
    const pen = {
      createLinearGradient: () => ({ addColorStop() {} }),
      beginPath() {}, moveTo() {}, ellipse() {}, fill() {}, stroke() {},
      quadraticCurveTo: (...args) => curves.push(args)
    };
    const canvas = { getContext: () => pen };
    const tex = vm.runInNewContext(extractFunction(src, "function grassTex(") + ";grassTex()",
      { THREE, document: { createElement: () => canvas }, rnd: () => seed, TAU: Math.PI * 2 });
    assert.equal(tex.image, canvas);
    assert.ok(curves.length > 0);
    for (let i = 0; i < curves.length; i += 2) {
      const [, , x, y] = curves[i];
      assert.ok(x > 0 && x < canvas.width && y > 0 && y < canvas.height);
      assert.equal(curves[i + 1][3], canvas.height);
    }
  }
});
