// Asset & integrity verification for the experimental GLB GT coupé prototype.
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");

test("hero-coupe-1.glb matches stats SHA-256, meets size/tri/mesh budgets, and uses plain glTF 2.0", () => {
  const glbPath = path.join(ROOT, "assets", "models", "hero-coupe-1.glb");
  const statsPath = path.join(ROOT, "tools", "blender", "hero-coupe-1.stats.json");
  const loaderPath = path.join(ROOT, "vendor", "GLTFLoader.js");

  const raw = fs.readFileSync(glbPath);
  const stats = JSON.parse(fs.readFileSync(statsPath, "utf8"));
  const sha = crypto.createHash("sha256").update(raw).digest("hex");

  expect(raw.toString("ascii", 0, 4)).toBe("glTF");
  expect(raw.readUInt32LE(4)).toBe(2);
  expect(raw.length).toBe(stats.bytes);
  expect(sha).toBe(stats.sha256);
  expect(stats.bytes).toBeLessThanOrEqual(200000);
  expect(stats.triangles).toBeLessThanOrEqual(5000);
  expect(stats.meshes).toBeLessThanOrEqual(3);

  // Verify JSON chunk declares no Draco/meshopt/WebP extensions blocked by CSP/r128
  const jsonLen = raw.readUInt32LE(12);
  const gltf = JSON.parse(raw.subarray(20, 20 + jsonLen).toString("utf8"));
  expect(gltf.extensionsRequired || []).toEqual([]);
  const used = gltf.extensionsUsed || [];
  expect(used).not.toContain("KHR_draco_mesh_compression");
  expect(used).not.toContain("EXT_meshopt_compression");

  // Verify vendored GLTFLoader.js matches its pinned SHA-512 SRI hash
  const loaderRaw = fs.readFileSync(loaderPath);
  const sri = "sha512-" + crypto.createHash("sha512").update(loaderRaw).digest("base64");
  expect(sri).toBe("sha512-7ceL/jbmqBN0LhulOMl+WpzZrUN0FJMpU74JPAnD34pXpP8ZcFwG07TAAS7t9UzYzqEJR0rFGVcc4ptwceXslA==");
});
