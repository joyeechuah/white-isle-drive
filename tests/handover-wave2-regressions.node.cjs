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

function blurFixture(touch = false) {
  const src = read("index.html");
  const THREE = require("../vendor/three.min.js");
  const button = { setAttribute() {} };
  const preference = { matches: false };
  const settings = new Map();
  const ctx = {
    THREE, V3: THREE.Vector3, SAVE_KEY: "game", isTouch: touch,
    localStorage: { getItem: k => settings.get(k), setItem: (k, v) => settings.set(k, v) },
    matchMedia: () => preference, $: () => button, save: { gfx: 0 }, prNow: 1, PR_MAX: 1,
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
  const api = vm.runInNewContext(code +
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
