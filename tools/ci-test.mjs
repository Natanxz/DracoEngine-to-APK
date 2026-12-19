#!/usr/bin/env node
// Tests the pieces around the converter that GitHub Actions and the hosting services run:
//
//   - tools/ci/*.sh and *.mjs (fetch the zip, remove it again, nightly cleanup, Pages config)
//   - shells/android/sign-apk.sh (with a stand-in Android SDK, the real keytool)
//   - the Vercel functions in api/ (called the way Vercel calls them)
//   - the Dockerfile's file layout (the server is started from a folder holding only what the Dockerfile copies)
//   - that .github/workflows/build.yml and the server agree on job names and inputs
//
//   node tools/ci-test.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startFakeGitHub, FAKE_TOKEN } from "./fake-github.mjs";
import { makeZip, fixtureGame } from "./selftest.mjs";
import { prune, WEB_BUILD_MARKER } from "./ci/prune.mjs";
import { loadConfig } from "../server/lib/config.mjs";
import { createService, JOB_KEYS, PLATFORMS, ORIENTATIONS } from "../server/lib/service.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "draco-ci-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const ok = (name) => { passed++; console.log("  ok  " + name); };
const quietLog = { error() {}, warn() {}, log() {} };

const GIT_ENV = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com", GIT_CONFIG_NOSYSTEM: "1" };
function run(cmd, args, { cwd = ROOT, env = {} } = {}) {
  return spawnSync(cmd, args, { cwd, env: { ...process.env, ...GIT_ENV, ...env }, encoding: "utf8" });
}
// For scripts that call the fake GitHub, which lives in THIS process: spawnSync would block its event loop and deadlock.
function runAsync(cmd, args, { cwd = ROOT, env = {} } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...GIT_ENV, ...env } });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}
function git(cwd, ...args) {
  const r = run("git", args, { cwd });
  if (r.status !== 0) throw new Error("git " + args.join(" ") + " failed: " + r.stderr);
  return r.stdout;
}
const write = (file, text, mode) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, mode ? { mode } : undefined); };

// ---------------------------------------------------------------------------------------------------
function testFetchZip() {
  console.log("tools/ci/fetch-zip.sh (real git repositories)");
  const src = path.join(TMP, "src");
  fs.mkdirSync(src);
  git(src, "init", "-q", "-b", "main");
  write(path.join(src, "README.md"), "hi");
  write(path.join(src, "games", "Own.zip"), "own game on main");
  git(src, "add", "-A"); git(src, "commit", "-q", "-m", "main");
  git(src, "checkout", "-q", "-b", "uploads");
  write(path.join(src, "games", "web-demo-0123456789.zip"), "uploaded by a visitor");
  git(src, "add", "-A"); git(src, "commit", "-q", "-m", "upload");
  git(src, "checkout", "-q", "main");

  const fresh = (name) => {
    const dir = path.join(TMP, name);
    git(TMP, "clone", "-q", "--depth", "1", "--branch", "main", "file://" + src, dir);
    return dir;
  };
  const script = path.join(ROOT, "tools/ci/fetch-zip.sh");
  const go = (dir, env) => run("bash", [script], { cwd: dir, env: { ZIP_PATH: "", ZIP_REF: "", ...env } });

  let dir = fresh("w1");
  let r = go(dir, { ZIP_PATH: "games/web-demo-0123456789.zip", ZIP_REF: "uploads" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.readFileSync(path.join(dir, "games/web-demo-0123456789.zip"), "utf8"), "uploaded by a visitor");
  ok("takes the zip from the upload branch while the checkout is on main (shallow clone)");

  dir = fresh("w2");
  r = go(dir, { ZIP_PATH: "games/Own.zip" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  ok("a zip that is part of the checked-out commit still works (the by-hand route)");

  r = go(fresh("w3"), { ZIP_PATH: "games/Nope.zip" });
  assert.equal(r.status, 1); assert.match(r.stdout, /::error::games\/Nope\.zip does not exist/);
  r = go(fresh("w4"), { ZIP_PATH: "games/web-missing-0123456789.zip", ZIP_REF: "uploads" });
  assert.equal(r.status, 1); assert.match(r.stdout, /not on the branch 'uploads'/);
  r = go(fresh("w5"), { ZIP_PATH: "games/web-demo-0123456789.zip", ZIP_REF: "gone-branch" });
  assert.equal(r.status, 1); assert.match(r.stdout, /Could not fetch the branch 'gone-branch'/);
  ok("a missing zip, a zip missing from the branch and a deleted branch each fail with a clear message");

  dir = fresh("w6");
  for (const bad of ["", "../x.zip", "games/../x.zip", "games/a b.zip", "games/x.txt", "games/sub/x.zip", "/etc/passwd.zip", "games/x.zip;rm -rf", "games/$(id).zip"]) {
    r = go(dir, { ZIP_PATH: bad });
    assert.equal(r.status, 1, JSON.stringify(bad)); assert.match(r.stdout, /zip_path must look like/);
  }
  for (const bad of ["--upload-pack=touch /tmp/pwned", "a..b", "x;y", "-x", "a b", "$(id)"]) {
    r = go(dir, { ZIP_PATH: "games/Own.zip", ZIP_REF: bad });
    assert.equal(r.status, 1, JSON.stringify(bad)); assert.match(r.stdout, /not a valid branch name/);
  }
  ok("unsafe zip paths and branch names are refused before git is touched");
}

// ---------------------------------------------------------------------------------------------------
async function testRemoveUpload(gh) {
  console.log("tools/ci/remove-upload.sh (a stand-in `gh` talking to the fake GitHub)");
  const bin = path.join(TMP, "bin");
  write(path.join(bin, "gh"), `#!/usr/bin/env node
// minimal stand-in for \`gh api\`: api [-X METHOD] <path> [--jq .sha] [-f key=value]...
(async () => {
  const a = process.argv.slice(2);
  if (a.shift() !== "api") { console.error("only 'gh api' is imitated"); process.exit(2); }
  let method = "GET", pathArg = null, jq = null; const fields = {};
  while (a.length) {
    const t = a.shift();
    if (t === "-X") method = a.shift();
    else if (t === "--jq") jq = a.shift();
    else if (t === "-f") { const kv = a.shift(); const i = kv.indexOf("="); fields[kv.slice(0, i)] = kv.slice(i + 1); }
    else pathArg = t;
  }
  if (method === "GET" && Object.keys(fields).length) method = "POST";
  const res = await fetch(process.env.GH_FAKE_API + "/" + pathArg, {
    method, headers: { Authorization: "Bearer " + process.env.GH_TOKEN, "content-type": "application/json" },
    body: Object.keys(fields).length ? JSON.stringify(fields) : undefined,
  });
  const text = await res.text();
  if (!res.ok) { let m = res.statusText; try { m = JSON.parse(text).message; } catch {} console.error("gh: " + m + " (HTTP " + res.status + ")"); process.exit(1); }
  if (jq === ".sha") console.log(JSON.parse(text).sha); else console.log(text);
})();
`, 0o755);
  const script = path.join(ROOT, "tools/ci/remove-upload.sh");
  const ZIP = "games/web-demo-0123456789.zip";
  const go = (env = {}) => runAsync("bash", [script], { env: { PATH: bin + path.delimiter + process.env.PATH, GH_FAKE_API: gh.url, GH_TOKEN: FAKE_TOKEN, REPO: "test/repo", ZIP_PATH: ZIP, ZIP_REF: "uploads", RETRY_SLEEP_UNIT: "0", ...env } });
  const put = () => { gh.state.branches.add("uploads"); gh.state.files.set(ZIP, { sha: "abc123", bytes: Buffer.from("zip"), branch: "uploads" }); };

  gh.reset(); put();
  let r = await go();
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /Removed games\/web-demo-0123456789\.zip from uploads/);
  assert.equal(gh.state.files.size, 0);
  ok("deletes the uploaded zip from the upload branch");

  r = await go();
  assert.equal(r.status, 0); assert.match(r.stdout, /already gone/);
  ok("an already deleted zip is fine");

  gh.reset(); put(); gh.state.conflictsLeft = 2;
  r = await go();
  assert.equal(r.status, 0); assert.match(r.stdout, /Removed/); assert.equal(gh.state.files.size, 0);
  ok("a commit conflict with another build is retried");

  gh.reset(); put(); gh.state.badToken = true;
  r = await go();
  assert.equal(r.status, 0, "never fails the build"); assert.match(r.stdout, /::warning::Could not remove/);
  assert.equal(gh.state.files.size, 1);
  ok("when GitHub keeps refusing it only warns (the nightly cleanup removes the zip)");

  gh.reset(); gh.state.requests.length = 0;
  for (const env of [{ ZIP_PATH: "../x.zip" }, { ZIP_REF: "--bad" }, { ZIP_REF: "" }]) {
    r = await go(env);
    assert.equal(r.status, 0); assert.match(r.stdout, /Nothing to remove/);
  }
  assert.equal(gh.state.requests.length, 0);
  ok("invalid input does nothing and never calls GitHub");
}

// ---------------------------------------------------------------------------------------------------
async function testPrune(gh) {
  console.log("tools/ci/prune.mjs (nightly cleanup)");
  const day = 86400_000;
  const ago = (d) => new Date(Date.now() - d * day).toISOString();
  const env = { GITHUB_API_URL: gh.url, GITHUB_REPOSITORY: "test/repo", GITHUB_TOKEN: FAKE_TOKEN, RETENTION_DAYS: "14" };
  const rel = (id, tag, body, age) => { gh.state.releases.push({ id, tag_name: tag, body, published_at: ago(age) }); gh.state.tags.add(tag); };
  const web = "Made with the converter website.\n\n" + WEB_BUILD_MARKER;

  gh.reset();
  rel(1, "build-1", web, 20);        // expired website build
  rel(2, "build-2", web, 2);         // recent website build
  rel(3, "build-3", "my own build", 30);   // the owner's own build: no marker, never deleted
  rel(4, "v1.0", web, 30);           // not a build-N tag
  rel(5, "build-5", web, 40); gh.state.tags.delete("build-5"); // expired, its tag is already gone
  gh.state.branches.add("uploads");
  gh.state.files.set("games/web-a-0123456789.zip", { sha: "x", bytes: Buffer.alloc(1), branch: "uploads" });
  let res = await prune(env, { log() {} });
  assert.deepEqual(res.releasesDeleted.sort(), ["build-1", "build-5"]);
  assert.deepEqual(gh.state.releases.map((r) => r.tag_name).sort(), ["build-2", "build-3", "v1.0"]);
  assert.ok(gh.state.deleted.includes("tag:build-1"));
  ok("deletes only expired releases made for website visitors (not recent ones, not your own, not other tags)");
  assert.equal(res.branchDeleted, true);
  assert.ok(!gh.state.branches.has("uploads") && gh.state.files.size === 0 && gh.state.branches.has("main"));
  ok("deletes the upload branch (and the zips on it) when no build is running");

  gh.reset(); gh.state.branches.add("uploads"); gh.state.activeExtra = 1;
  res = await prune(env, { log() {} });
  assert.equal(res.branchDeleted, false); assert.match(res.skippedBranch, /still running/);
  assert.ok(gh.state.branches.has("uploads"));
  ok("keeps the upload branch while a build is running");

  gh.reset();
  res = await prune(env, { log() {} });
  assert.equal(res.branchDeleted, false);
  ok("nothing to do is fine (no upload branch, no releases)");

  gh.reset();
  res = await prune({ ...env, UPLOAD_BRANCH: "main" }, { log() {} });
  assert.match(res.skippedBranch, /default branch/); assert.ok(gh.state.branches.has("main"));
  ok("never deletes the default branch, whatever UPLOAD_BRANCH says");

  gh.reset();
  for (let i = 0; i < 205; i++) rel(1000 + i, "build-" + (1000 + i), web, 30);
  rel(5000, "build-5000", web, 1);
  res = await prune(env, { log() {} });
  assert.equal(res.releasesDeleted.length, 205);
  assert.deepEqual(gh.state.releases.map((r) => r.tag_name), ["build-5000"]);
  ok("pages through more than 100 releases without skipping any");

  gh.reset(); gh.state.badToken = true;
  await assert.rejects(prune(env, { log() {} }), /HTTP 401/);
  await assert.rejects(prune({ ...env, RETENTION_DAYS: "0" }, { log() {} }), /RETENTION_DAYS/);
  await assert.rejects(prune({ ...env, GITHUB_TOKEN: "" }, { log() {} }), /GITHUB_TOKEN/);
  ok("a refused token or a bad setting fails loudly, so the nightly run shows red instead of silently doing nothing");
}

// ---------------------------------------------------------------------------------------------------
function testWriteConfig() {
  console.log("tools/ci/write-config.mjs");
  const out = path.join(TMP, "config.js");
  const go = (url) => run("node", [path.join(ROOT, "tools/ci/write-config.mjs"), out], { env: { API_URL: url } });
  let r = go("https://my-converter.up.railway.app/some/path/");
  assert.equal(r.status, 0, r.stderr);
  const sandbox = { window: {} };
  new Function("window", fs.readFileSync(out, "utf8"))(sandbox.window);
  assert.deepEqual(sandbox.window.DRACO_CONFIG, { apiBase: "https://my-converter.up.railway.app" });
  ok("points the page at the server's address (origin only, https)");
  for (const bad of ["", "not a url", "http://insecure.example.com", "javascript:alert(1)"]) {
    r = go(bad);
    assert.equal(r.status, 1, JSON.stringify(bad)); assert.match(r.stdout + r.stderr, /CONVERTER_API_URL/);
  }
  ok("an empty, malformed or non-https address is refused");
  const injected = go("https://x.example.com/\"});alert(1);//");
  assert.equal(injected.status, 0);
  const text = fs.readFileSync(out, "utf8");
  const probe = { window: {} };
  new Function("window", "alert", text)(probe.window, () => { throw new Error("injected code ran"); });
  assert.equal(probe.window.DRACO_CONFIG.apiBase, "https://x.example.com");
  ok("the address is written as data, so it cannot inject code into the page");
}

// ---------------------------------------------------------------------------------------------------
function testSignApk() {
  console.log("shells/android/sign-apk.sh (real keytool, stand-in zipalign/apksigner)");
  if (run("keytool", ["-help"]).error) { console.log("  --  keytool not installed here: skipped"); return; }
  const sdk = path.join(TMP, "sdk"), bt = path.join(sdk, "build-tools", "35.0.0"), proj = path.join(TMP, "proj");
  write(path.join(bt, "zipalign"), '#!/usr/bin/env bash\n# zipalign -p -f 4 IN OUT\ncp "$4" "$5"\n', 0o755);
  write(path.join(bt, "apksigner"), `#!/usr/bin/env bash
# apksigner sign --ks KS --ks-key-alias A --ks-pass env:X --key-pass env:Y --out OUT IN   |   apksigner verify --verbose OUT
if [ "$1" = "verify" ]; then echo "Verifies"; exit 0; fi
KS="$3"; ALIAS="$5"; PASSVAR="\${7#env:}"; OUT="\${11}"; IN="\${12}"
keytool -list -keystore "$KS" -storepass "\${!PASSVAR}" -alias "$ALIAS" >/dev/null 2>&1 || { echo "the keystore cannot be opened with the generated password" >&2; exit 1; }
cp "$IN" "$OUT"
`, 0o755);
  write(path.join(proj, "android/app/build/outputs/apk/release/app-release-unsigned.apk"), "unsigned apk bytes");
  const go = (env) => run("bash", [path.join(ROOT, "shells/android/sign-apk.sh"), path.join(TMP, "game-android.apk")], { cwd: proj, env: { ANDROID_HOME: sdk, ...env } });

  let r = go({});
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /one-off key/); assert.doesNotMatch(r.stdout + r.stderr, /::warning::/);
  assert.equal(fs.readFileSync(path.join(TMP, "game-android.apk"), "utf8"), "unsigned apk bytes");
  ok("signs with a freshly generated key and needs no secret (no warning annotation either)");

  r = go({ ANDROID_KEYSTORE_BASE64: "!!!not base64!!!", ANDROID_KEYSTORE_PASSWORD: "x", ANDROID_KEY_ALIAS: "y" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  ok("leftover keystore secrets in the environment are ignored, so anybody's fork builds the same way");

  r = run("bash", [path.join(ROOT, "shells/android/sign-apk.sh"), path.join(TMP, "x.apk")], { cwd: TMP, env: { ANDROID_HOME: sdk } });
  assert.equal(r.status, 1); assert.match(r.stdout, /No release APK found/);
  ok("a missing Gradle output gives a clear error");
}

// ---------------------------------------------------------------------------------------------------
async function testVercelFunctions(gh) {
  console.log("api/*.js (called like Vercel calls them)");
  gh.reset(); gh.state.stepsToFinish = 0;
  Object.assign(process.env, { GITHUB_TOKEN: FAKE_TOKEN, GITHUB_REPO: "test/repo", GITHUB_API_URL: gh.url });
  const handlers = {};
  for (const n of ["config", "build", "status"]) handlers[n] = (await import(path.join(ROOT, "api", n + ".js"))).default;
  assert.ok(Object.values(handlers).every((h) => typeof h === "function"));

  const server = http.createServer((req, res) => {
    // Vercel parses the body itself the moment req.body is read, which would fight with our own reading: it must stay untouched
    Object.defineProperty(req, "body", { get() { throw new Error("req.body must not be read"); } });
    const m = req.url.match(/^\/api\/(config|build|status)(\?|$)/);
    if (!m) { res.writeHead(404); res.end(); return; }
    handlers[m[1]](req, res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + server.address().port;
  try {
    const f = fixtureGame("https://assets.example.com");
    const zip = makeZip({ "Self_Test_Story_assets.json": f.assetsJson, "Self_Test_Story_scenes.json": f.scenesJson });
    let res = await fetch(base + "/api/config");
    assert.equal((await res.json()).ready, true);
    res = await fetch(base + "/api/build?platforms=android", { method: "POST", headers: { "content-type": "application/octet-stream", "x-forwarded-for": "8.8.8.8" }, body: zip });
    const started = await res.json();
    assert.equal(res.status, 202, JSON.stringify(started));
    res = await fetch(`${base}/api/status?id=${started.id}&run=${started.runId}`);
    const st = await res.json();
    assert.equal(st.state, "succeeded"); assert.equal(st.downloads[0].kind, "apk");
    res = await fetch(base + "/api/build", { method: "OPTIONS" });
    assert.equal(res.status, 204);
    res = await fetch(base + "/api/build");
    assert.equal(res.status, 405);
    res = await fetch(base + "/api/build", { method: "POST", body: Buffer.alloc(5_000_000, 1) });
    assert.equal(res.status, 413);
    ok("config, build and status work end to end through the exported Vercel handlers (req.body never touched)");
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

// ---------------------------------------------------------------------------------------------------
async function testDockerLayout(gh) {
  console.log("Dockerfile layout (the server started from a folder that holds only what the Dockerfile copies)");
  const docker = fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8");
  const ignore = fs.readFileSync(path.join(ROOT, ".dockerignore"), "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
  const app = path.join(TMP, "app");
  fs.mkdirSync(app);
  const copies = [...docker.matchAll(/^COPY\s+(\S+)\s+(\S+)\s*$/gm)];
  assert.ok(copies.length >= 4, "the Dockerfile copies the server, the page and package.json");
  for (const [, src, dest] of copies) {
    assert.ok(!ignore.some((p) => p === src || p === src.split("/")[0] || p === "**/" + src), `.dockerignore must not exclude ${src}`);
    const d = path.join(app, dest);
    fs.mkdirSync(path.dirname(d), { recursive: true });
    fs.cpSync(path.join(ROOT, src), dest.endsWith("/") ? path.join(d, path.basename(src)) : d, { recursive: true });
  }
  const cmd = JSON.parse(docker.match(/^CMD\s+(\[.*\])\s*$/m)[1]);
  assert.equal(cmd[0], "node");

  const port = await new Promise((r) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
  const child = spawn(process.execPath, cmd.slice(1), { cwd: app, env: { PATH: process.env.PATH, PORT: String(port), GITHUB_TOKEN: FAKE_TOKEN, GITHUB_REPO: "test/repo", GITHUB_API_URL: gh.url, NODE_ENV: "production" } });
  let out = "";
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { out += d; });
  try {
    let up = false;
    for (let i = 0; i < 50 && !up; i++) {
      await sleep(100);
      try { up = (await fetch(`http://127.0.0.1:${port}/healthz`)).ok; } catch { /* not listening yet */ }
    }
    assert.ok(up, "the server did not start from the Dockerfile layout:\n" + out);
    const cfg = await (await fetch(`http://127.0.0.1:${port}/api/config`)).json();
    assert.equal(cfg.ready, true);
    const page = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(page.status, 200); assert.match(await page.text(), /DracoEngine/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/config.js`)).status, 200);
    assert.match(out, /Converter listening on http:\/\/0\.0\.0\.0:/);
    ok("starts, serves the page and the API, and reaches GitHub (PORT is honoured, binds 0.0.0.0)");

    child.kill("SIGTERM");
    const code = await new Promise((r) => child.once("exit", (c, s) => r(c ?? s)));
    assert.ok(code === 0 || code === "SIGTERM", "exit: " + code);
    ok("stops cleanly on SIGTERM (a redeploy on Railway sends it)");
  } finally { child.kill("SIGKILL"); }

  // a server without the two settings still starts, and says what is missing
  const port2 = await new Promise((r) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
  const bare = spawn(process.execPath, cmd.slice(1), { cwd: app, env: { PATH: process.env.PATH, PORT: String(port2) } });
  let out2 = "";
  bare.stdout.on("data", (d) => { out2 += d; }); bare.stderr.on("data", (d) => { out2 += d; });
  try {
    for (let i = 0; i < 50 && !/listening/.test(out2); i++) await sleep(100);
    const cfg = await (await fetch(`http://127.0.0.1:${port2}/api/config`)).json();
    assert.equal(cfg.ready, false);
    assert.match(out2, /GITHUB_TOKEN is not set/); assert.match(out2, /GITHUB_REPO is not set/);
    ok("with no GITHUB_TOKEN / GITHUB_REPO the server still starts (health check passes) and the log names what is missing");
  } finally { bare.kill("SIGKILL"); }
}

// ---------------------------------------------------------------------------------------------------
async function testWorkflowConsistency(gh) {
  console.log("workflows <-> server");
  const dir = path.join(ROOT, ".github/workflows");
  const files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  const build = fs.readFileSync(path.join(dir, "build.yml"), "utf8");

  for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), "utf8"), /secrets\./, f + " must not need any repository secret");
  ok("no workflow reads a repository secret");

  assert.match(build, /^run-name:\s*"?Build \$\{\{ inputs\.zip_path \}\}"?\s*$/m, "the server finds its run by a title that ends with the zip name");
  const names = [...build.matchAll(/^ {4}name:\s*(.+?)\s*$/gm)].map((m) => m[1]);
  for (const jobName of Object.keys(JOB_KEYS)) assert.ok(names.includes(jobName), `build.yml has no job named "${jobName}" (the server maps it to the progress list)`);
  ok("run-name and the four job names the server reports progress for exist in build.yml");

  const inputsBlock = build.slice(build.indexOf("    inputs:"), build.indexOf("\npermissions:"));
  const declared = [...inputsBlock.matchAll(/^ {6}(\w+):\s*$/gm)].map((m) => m[1]);
  const options = (name) => { const m = inputsBlock.match(new RegExp(`^ {6}${name}:[\\s\\S]*?options:\\s*\\[([^\\]]+)\\]`, "m")); return m && m[1].split(",").map((x) => x.trim()); };
  assert.deepEqual(options("platforms"), PLATFORMS);
  assert.deepEqual(options("orientation"), ORIENTATIONS);

  gh.reset();
  const svc = createService(loadConfig({ GITHUB_TOKEN: FAKE_TOKEN, GITHUB_REPO: "test/repo", GITHUB_API_URL: gh.url }), { log: quietLog });
  const f = fixtureGame("https://assets.example.com");
  const zip = makeZip({ "a_assets.json": f.assetsJson, "a_scenes.json": f.scenesJson });
  const built = await svc.postBuild({ query: new URLSearchParams("platforms=both"), ip: "8.8.8.8", body: zip });
  assert.equal(built.status, 202);
  const sent = Object.keys(gh.state.requests.find((x) => x.path.endsWith("/dispatches")).body.inputs).sort();
  assert.deepEqual(sent, [...declared].sort(), "the server sends exactly the inputs build.yml declares");
  ok("the inputs the server sends are exactly the inputs build.yml declares, and the choices match");

  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  assert.ok(Object.keys(vercel.git.deploymentEnabled).includes(loadConfig({}).uploadBranch) && vercel.git.deploymentEnabled[loadConfig({}).uploadBranch] === false);
  assert.equal(vercel.outputDirectory, "docs");
  for (const n of ["build", "status", "config"]) assert.ok(fs.existsSync(path.join(ROOT, "api", n + ".js")));
  ok("vercel.json serves docs/, has the three API functions, and does not redeploy for the upload branch");

  const py = run("python3", ["-c", "import yaml, sys, glob\nfor f in sorted(glob.glob('.github/workflows/*.yml')):\n    yaml.safe_load(open(f))\n    print('parsed', f)"]);
  if (py.status === 0) { assert.equal(py.stdout.trim().split("\n").length, files.length); ok("every workflow file is valid YAML"); }
  else console.log("  --  PyYAML not available here: YAML parse check skipped");
}

// ---------------------------------------------------------------------------------------------------
async function main() {
  const gh = await startFakeGitHub();
  try {
    testFetchZip();
    await testRemoveUpload(gh);
    await testPrune(gh);
    testWriteConfig();
    testSignApk();
    await testVercelFunctions(gh);
    await testDockerLayout(gh);
    await testWorkflowConsistency(gh);
    console.log(`\n${passed} checks passed\nCI TEST PASSED`);
  } finally {
    await gh.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
}

main().catch((e) => { console.error("\nCI TEST FAILED\n" + (e && e.stack ? e.stack : e)); try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* ignore */ } process.exit(1); });
