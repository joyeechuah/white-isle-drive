"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PROJECT_ID = "demo-white-isle-drive-rules";
const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;

if (!EMULATOR_HOST || !/^(127\.0\.0\.1|localhost):\d+$/.test(EMULATOR_HOST)) {
  throw new Error(
    `Refusing to run Firestore rules tests without a local FIRESTORE_EMULATOR_HOST (got ${JSON.stringify(EMULATOR_HOST)}). ` +
      "Run via local Firebase Firestore emulator only."
  );
}

const BASE = `http://${EMULATOR_HOST}`;
const DOC_BASE = `${BASE}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const COMMIT_URL = `${DOC_BASE}:commit`;

function makeMockJwt(uid, provider = "google.com") {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      iss: `https://securetoken.google.com/${PROJECT_ID}`,
      aud: PROJECT_ID,
      auth_time: now,
      user_id: uid,
      sub: uid,
      iat: now,
      exp: now + 3600,
      firebase: { identities: {}, sign_in_provider: provider },
    })
  ).toString("base64url");
  return `${header}.${payload}.`;
}

function authHeader(who) {
  if (!who) return {};
  if (who === "owner") return { Authorization: "Bearer owner" };
  return { Authorization: `Bearer ${makeMockJwt(who.uid, who.provider)}` };
}

async function loadRules() {
  const source = fs.readFileSync(path.join(ROOT, "firestore.rules"), "utf8");
  const res = await fetch(`${BASE}/emulator/v1/projects/${PROJECT_ID}:securityRules`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rules: { files: [{ name: "firestore.rules", content: source }] } }),
  });
  const text = await res.text();
  assert.equal(res.status, 200, `Failed to load firestore.rules into emulator: ${res.status} ${text}`);
}

async function clearFirestore() {
  const res = await fetch(`${BASE}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {
    method: "DELETE",
  });
  assert.equal(res.status, 200, `Failed to clear emulator database: ${res.status}`);
}

function toValue(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v && v._ts) return { timestampValue: v._ts };
  if (v && typeof v === "object") {
    const fields = {};
    for (const [k, val] of Object.entries(v)) fields[k] = toValue(val);
    return { mapValue: { fields } };
  }
  throw new Error(`Unsupported Firestore value: ${typeof v}`);
}

function makeDocFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) fields[k] = toValue(v);
  return fields;
}

async function getDoc(docPath, who) {
  return fetch(`${DOC_BASE}/${docPath}`, { headers: authHeader(who) });
}

async function deleteDoc(docPath, who) {
  return fetch(`${DOC_BASE}/${docPath}`, { method: "DELETE", headers: authHeader(who) });
}

async function writeDoc(docPath, data, who, { serverAt = true } = {}) {
  const name = `projects/${PROJECT_ID}/databases/(default)/documents/${docPath}`;
  const write = {
    update: { name, fields: makeDocFields(data) },
  };
  if (serverAt) {
    write.updateTransforms = [{ fieldPath: "at", setToServerValue: "REQUEST_TIME" }];
  }
  return fetch(COMMIT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader(who) },
    body: JSON.stringify({ writes: [write] }),
  });
}

function validPayload(rev, overrides = {}) {
  return {
    save: JSON.stringify({ v: 3, cr: 120000, owned: ["golf"], xp: 0 }),
    v: 3,
    summary: { cr: 120000, cars: 1, lvl: 1, found: 0, cups: 0, mods: 0 },
    rev,
    ...overrides,
  };
}

const u1 = { uid: "u1", provider: "google.com" };
const u2 = { uid: "u2", provider: "google.com" };

test.before(async () => {
  await loadRules();
});

test.beforeEach(async () => {
  await clearFirestore();
});

test("owner can create, read, update with sequential rev, and delete their own backup", async () => {
  assert.equal((await writeDoc("saves/u1", validPayload(1), u1)).status, 200);
  const read1 = await getDoc("saves/u1", u1);
  assert.equal(read1.status, 200);
  const body1 = await read1.json();
  assert.equal(body1.fields.rev.integerValue, "1");

  assert.equal((await writeDoc("saves/u1", validPayload(2, { summary: { cr: 150000, cars: 2, lvl: 3, found: 4, cups: 1, mods: 1 } }), u1)).status, 200);
  assert.equal((await deleteDoc("saves/u1", u1)).status, 200);
  assert.equal((await getDoc("saves/u1", u1)).status, 404);
});

test("cross-account and signed-out clients are denied read, write, and delete", async () => {
  assert.equal((await writeDoc("saves/u1", validPayload(1), "owner")).status, 200);

  for (const actor of [null, u2]) {
    assert.equal((await getDoc("saves/u1", actor)).status, 403, `read must be denied for ${JSON.stringify(actor)}`);
    assert.equal((await writeDoc("saves/u1", validPayload(2), actor)).status, 403, `update must be denied for ${JSON.stringify(actor)}`);
    assert.equal((await deleteDoc("saves/u1", actor)).status, 403, `delete must be denied for ${JSON.stringify(actor)}`);
  }
  assert.equal((await writeDoc("saves/u2", validPayload(1), null)).status, 403);
  assert.equal((await writeDoc("other/doc", validPayload(1), u1)).status, 403);
});

test("revision handling and schema validation reject stale rev, skipped rev, forged timestamp, empty save, and extra keys", async () => {
  // Create must start at rev 1
  assert.equal((await writeDoc("saves/u1", validPayload(2), u1)).status, 403);
  // Empty save rejected
  assert.equal((await writeDoc("saves/u1", validPayload(1, { save: "" }), u1)).status, 403);
  // Forged client timestamp rejected
  assert.equal((await writeDoc("saves/u1", validPayload(1, { at: { _ts: "2026-01-01T00:00:00.000Z" } }), u1, { serverAt: false })).status, 403);
  // Invalid v rejected
  assert.equal((await writeDoc("saves/u1", validPayload(1, { v: 0 }), u1)).status, 403);
  assert.equal((await writeDoc("saves/u1", validPayload(1, { v: 101 }), u1)).status, 403);
  assert.equal((await writeDoc("saves/u1", validPayload(1, { v: "3" }), u1)).status, 403);
  // Extra top-level field or extra summary key rejected
  assert.equal((await writeDoc("saves/u1", validPayload(1, { extra: true }), u1)).status, 403);
  assert.equal((await writeDoc("saves/u1", validPayload(1, { summary: { cr: 1, cars: 1, lvl: 1, found: 0, cups: 0, mods: 0, hack: 1 } }), u1)).status, 403);

  // Valid create at rev 1
  assert.equal((await writeDoc("saves/u1", validPayload(1), u1)).status, 200);
  // Stale rev 1 and skipped rev 3 rejected
  assert.equal((await writeDoc("saves/u1", validPayload(1), u1)).status, 403);
  assert.equal((await writeDoc("saves/u1", validPayload(3), u1)).status, 403);
  // Sequential rev 2 accepted
  assert.equal((await writeDoc("saves/u1", validPayload(2), u1)).status, 200);
});

test("existing pre-wave2 backups remain readable, updatable, and deletable by their owner only", async () => {
  assert.equal(
    (
      await writeDoc(
        "saves/u1",
        {
          save: JSON.stringify({ v: 2, cr: 60000, owned: ["golf"] }),
          v: 2,
          summary: { cr: 60000, cars: 1, lvl: 1, found: 0, cups: 0, mods: 0 },
          rev: 4,
          at: { _ts: "2026-11-01T00:00:00.000Z" },
        },
        "owner",
        { serverAt: false }
      )
    ).status,
    200
  );

  // Owner can read existing backup
  assert.equal((await getDoc("saves/u1", u1)).status, 200);
  // Cross-account and signed-out denied
  assert.equal((await getDoc("saves/u1", u2)).status, 403);
  assert.equal((await getDoc("saves/u1", null)).status, 403);
  assert.equal((await deleteDoc("saves/u1", u2)).status, 403);
  // Owner can update existing backup at rev 5
  assert.equal((await writeDoc("saves/u1", validPayload(5), u1)).status, 200);
  // Owner can delete existing backup
  assert.equal((await deleteDoc("saves/u1", u1)).status, 200);
});
