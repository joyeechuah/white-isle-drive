#!/usr/bin/env node
// Hardware WebGL benchmark comparing Procedural GT vs Experimental Blender GLB GT (?models=glb).
// Usage: node tools/blender/measure-vehicle.cjs [port]
const { chromium } = require("@playwright/test");
const { spawn } = require("child_process");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const PORT = Number(process.argv[2]) || 4199;

async function waitForServer(url, ms = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Server failed to start at " + url);
}

async function runMode(browser, query) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const requests = [];
  page.on("request", (req) => {
    if (/GLTFLoader|\.glb/i.test(req.url())) requests.push(req.url());
  });
  await page.addInitScript(() => { window.__autostart = true; });
  await page.goto(`http://127.0.0.1:${PORT}/index.html${query}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.getElementById("gui") && !document.getElementById("gui").classList.contains("hide"), { timeout: 60000 });
  if (query.includes("models=glb")) {
    await page.waitForFunction(() => {
      const m = window.__MODELS && window.__MODELS.files.get("assets/models/hero-coupe-1.glb");
      return m && m.state === "ready";
    }, { timeout: 20000 });
  }
  // Open dealership and pick a GT car (index of first gt shape) to measure in-showroom rendering cleanly
  await page.waitForTimeout(800);
  const metrics = await page.evaluate(async () => {
    const gl = document.getElementById("c").getContext("webgl2") || document.getElementById("c").getContext("webgl");
    const dbg = gl && gl.getExtension("WEBGL_debug_renderer_info");
    const rendererStr = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "unknown";
    const times = [];
    let last = performance.now();
    await new Promise((res) => {
      let n = 0;
      const tick = (now) => {
        if (n > 5) times.push(now - last);
        last = now;
        if (++n >= 75) res();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    times.sort((a, b) => a - b);
    const avg = times.reduce((s, v) => s + v, 0) / times.length;
    const p95 = times[Math.floor(times.length * 0.95)];
    const glbInfo = window.__MODELS && window.__MODELS.files.get("assets/models/hero-coupe-1.glb");
    return {
      gpu: rendererStr,
      framesMeasured: times.length,
      avgFrameMs: +avg.toFixed(2),
      p95FrameMs: +p95.toFixed(2),
      avgFps: +(1000 / avg).toFixed(1),
      glbLoadMs: glbInfo ? glbInfo.ms : 0,
      glbState: glbInfo ? glbInfo.state : "off",
      glError: gl ? gl.getError() : -1,
    };
  });
  await ctx.close();
  return { query, extraRequests: requests.length, ...metrics };
}

(async () => {
  const srv = spawn(process.execPath, [path.join(ROOT, "tests", "support", "server.js")], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: "ignore",
  });
  try {
    await waitForServer(`http://127.0.0.1:${PORT}/index.html`);
    const browser = await chromium.launch({
      headless: true,
      args: ["--use-gl=angle", "--use-angle=d3d11", "--ignore-gpu-blocklist"],
    });
    const procedural = await runMode(browser, "");
    const glb = await runMode(browser, "?models=glb");
    await browser.close();
    console.log(JSON.stringify({ procedural, glb }, null, 2));
  } finally {
    srv.kill();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
