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
    isTouch: false, prNow: 1, PR_MAX: 1, coastR: () => 1050, smooth: () => 0,
    performance: { now: () => 100 }, renderer: {
      shadowMap: { enabled: true }, toneMapping: THREE.ACESFilmicToneMapping,
      clippingPlanes: [], target: null, getRenderTarget() { return this.target; },
      setRenderTarget(t) { this.target = t; }, render() {},
    },
  };
  const code = src.slice(src.indexOf("const SEA_LAYER="), src.indexOf("function seaReflectionShader("));
  return Object.assign(ctx, vm.runInNewContext(code +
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
