// Line endings: the tests must run the same on a Windows checkout (CRLF) as on Linux and macOS (LF).
// Git on Windows is usually set to core.autocrlf=true, which used to check index.html out with CRLF line endings.
// instrument.js looked for its edits with "\n" only, found none, and nearly every test that opens the game failed
// on Windows while CI, on Linux, passed. No browser is needed here.
const { test, expect } = require("@playwright/test");
const { execFileSync } = require("child_process");
const { createHash } = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { instrumentedPage, ROOT } = require("./support/instrument");

const lf = (s) => s.replace(/\r\n/g, "\n");
const crlf = (s) => lf(s).replace(/\n/g, "\r\n");
const GAME = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

test.describe("instrument.js with either line ending", () => {
  for (const [name, toEol] of [["LF", lf], ["CRLF", crlf]]) {
    test(`index.html with ${name} line endings gets every test hook`, () => {
      const html = instrumentedPage(toEol(GAME));
      expect(html).toContain("\nboot();\nwindow.__T={");
      expect(html).toContain("if(window.__NORENDER){renderer.__draw=renderer.render;renderer.render=function(){}}\n})();");
      expect(html).toContain(",dt=Math.min(window.__DTMAX||.05,raw)");
      expect(html).toContain("function playThump(v){window.__AUD=(window.__AUD||0)+1;");
    });

    test(`index.html with ${name} line endings still stops the tests when an edit's code is gone`, () => {
      const gone = toEol(GAME).replace(/\r?\nboot\(\);\r?\n\}\)\(\);/, "\nboot2();\n})();");
      expect(() => instrumentedPage(gone)).toThrow(/the "test hooks after boot\(\)" edit expects .* found 0/);
    });
  }

  test("the CRLF and LF copies of index.html are instrumented to the same page", () => {
    expect(instrumentedPage(crlf(GAME))).toBe(instrumentedPage(lf(GAME)));
  });
});

// .gitattributes, checked the way Windows git behaves: a scratch repository given only the project's .gitattributes,
// committed and checked out with core.autocrlf=true for those commands alone (no git settings are changed)
test.describe(".gitattributes", () => {
  const WIN = ["-c", "core.autocrlf=true", "-c", "core.safecrlf=false", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false"];
  // an asset whose bytes happen to be all printable, with both LF and CRLF in them: git's own guess takes it for
  // text, so without a binary rule core.autocrlf rewrites its line endings and the file is corrupted
  const BIN = Buffer.from("ID3\nglTF\r\nRIFF\nwOF2\r\n", "latin1");
  const TEXT = ["index.html", "404.html", "tests/a.spec.js", "README.md", "package.json", "fonts/fonts.css", ".github/workflows/test.yml", "fonts/OFL.txt", "vendor/three.LICENSE"];
  const BINARY = ["audio/cruise.mp3", "fonts/barlow.woff2", "fonts/barlow.woff", "docs/screenshot.jpg", "docs/a.jpeg", "docs/a.png", "docs/a.webp", "docs/a.gif", "favicon.ico", "audio/a.ogg", "audio/a.wav", "fonts/a.ttf", "fonts/a.otf", "models/car.glb", "docs/a.pdf", "a.zip"];
  // the real three.js r128 file: verified here against the cdnjs SHA-512 hash (not on the <script> tag, because
  // browsers refuse a local script with an integrity attribute when index.html is opened from disk via file://)
  const THREE = "vendor/three.min.js";
  const THREE_SRI = "sha512-dLxUelApnYxpLt6K2iomGngnHO83iUvZytA3YjDUCjT0HDOHKXnVYdf3hU4JjM8uEhxf9nD1/ey98U3t2vZ0qQ==";
  let dir;

  test.beforeAll(() => {
    try {
      execFileSync("git", ["--version"], { stdio: "ignore" });
    } catch {
      test.skip(true, "git is not installed");
    }
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "wid-eol-"));
    const git = (...a) => execFileSync("git", [...WIN, ...a], { cwd: dir, stdio: "pipe" });
    git("init", "-q");
    const attrs = path.join(ROOT, ".gitattributes");
    if (fs.existsSync(attrs)) fs.copyFileSync(attrs, path.join(dir, ".gitattributes"));
    const write = (f, data) => (fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }), fs.writeFileSync(path.join(dir, f), data));
    for (const f of TEXT) write(f, "one\ntwo\nthree\n");
    for (const f of BINARY) write(f, BIN);
    write(THREE, fs.readFileSync(path.join(ROOT, THREE)));
    git("add", "-A");
    git("commit", "-q", "-m", "files");
    // a fresh checkout of every file, as a clone on Windows gets
    for (const f of [...TEXT, ...BINARY, THREE]) fs.rmSync(path.join(dir, f));
    git("checkout", "--", ".");
  });

  test.afterAll(() => dir && fs.rmSync(dir, { recursive: true, force: true }));

  test("text files check out with LF line endings even with core.autocrlf=true", () => {
    for (const f of TEXT) expect(fs.readFileSync(path.join(dir, f), "latin1"), f).toBe("one\ntwo\nthree\n");
  });

  test("binary assets go in and come out byte for byte, even when they look like text", () => {
    for (const f of BINARY) expect(fs.readFileSync(path.join(dir, f)).equals(BIN), f).toBe(true);
  });

  test("vendor/three.min.js matches its expected SHA-512 hash, on disk and in a fresh checkout with core.autocrlf=true", () => {
    const tag = GAME.match(/<script[^>]*src="vendor\/three\.min\.js"[^>]*>/);
    expect(tag, "index.html loads vendor/three.min.js").not.toBeNull();
    expect(tag[0], "local vendor/three.min.js tag must omit integrity so opening index.html from disk works").not.toMatch(/\bintegrity\s*=/i);
    const sri = (root) => "sha512-" + createHash("sha512").update(fs.readFileSync(path.join(root, THREE))).digest("base64");
    expect(sri(dir), "a fresh checkout").toBe(THREE_SRI);
    expect(sri(ROOT), "this checkout: if only this one differs, the file was checked out before .gitattributes; delete it and run git checkout -- " + THREE).toBe(THREE_SRI);
  });
});
