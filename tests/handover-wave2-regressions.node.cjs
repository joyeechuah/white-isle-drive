"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// (the owner may still delete their own backup, as in Port Meridien: the game never does, and it is their data)
test("1. firestore.rules validates save non-empty, v int and summary keys", () => {
  const rules = read("firestore.rules");
  assert.match(rules, /save\.size\(\)\s*>\s*0/, "save must be non-empty");
  assert.match(rules, /request\.resource\.data\.v is int/, "v must be validated as int");
  assert.match(rules, /summary\.keys\(\)\.hasOnly\(\['cr',\s*'cars',\s*'lvl',\s*'found',\s*'cups',\s*'mods'\]\)/, "summary keys must be restricted");
});

// (no "pending" while a backup waits its few seconds: pending is the retry state after a failed backup, which the
// garage shows as a warning, NOT BACKED UP, and the 60 s retry loop acts on)

test("3. expired Firebase session clears cached name and email from localStorage", () => {
  const html = read("index.html");
  const line = html.split("\n").find((l) => l.includes('clSet("signedout"'));
  assert.ok(line, "signedout handler found");
  assert.match(line, /CL\.meta\.name="";CL\.meta\.email="";clSaveMeta\(\)/, "expired session must clear cached name/email");
});

test("4. collidePlayer() clamps boosted npc.v to a finite upper bound on rear-end impacts", () => {
  const html = read("index.html");
  const line = html.split("\n").find((l) => l.includes("damageVehicle(npc,closing)"));
  assert.ok(line, "npc collision impulse line found");
  assert.match(line, /clamp\(speed-impulse\*along,0,45\)/, "npc.v must be clamped to [0, 45] m/s");
});

test("5. package.json engines.node matches @playwright/test >=20", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.engines.node, ">=20");
});
