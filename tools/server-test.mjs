#!/usr/bin/env node
// Tests the converter backend (server/) end to end against a fake GitHub (tools/fake-github.mjs):
// the real HTTP server and the real service code run, only api.github.com is replaced.
//
//   node tools/server-test.mjs

import http from "node:http";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../server/lib/config.mjs";
import { createService } from "../server/lib/service.mjs";
import { createGitHub } from "../server/lib/github.mjs";
import { clientIp, PAGE_CSP } from "../server/lib/http.mjs";
import fs from "node:fs";
import { createApp } from "../server/index.mjs";
import { makeZip, fixtureGame } from "./selftest.mjs";
import { startFakeGitHub, FAKE_TOKEN } from "./fake-github.mjs";

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "docs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
const ok = (name) => { passed++; console.log("  ok  " + name); };

const seenBodies = []; // every response body the server produced, checked for the token at the end

async function startApp(gh, env = {}) {
  const config = loadConfig({ GITHUB_TOKEN: FAKE_TOKEN, GITHUB_REPO: "test/repo", GITHUB_API_URL: gh.url, ...env });
  const logs = [];
  const log = { error: (...a) => logs.push(a.join(" ")), warn: (...a) => logs.push(a.join(" ")), log() {} };
  const service = createService(config, { statusTtlMs: 0, log, github: createGitHub({ ...config, sleep: () => Promise.resolve() }) });
  const server = createApp({ service, docsDir: DOCS });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { base: "http://127.0.0.1:" + server.address().port, logs, service, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

async function call(app, method, url, opts = {}) {
  const res = await fetch(app.base + url, { method, ...opts });
  const text = await res.text();
  seenBodies.push(text);
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { res, json, text, status: res.status };
}
const build = (app, query, body, headers = {}) => call(app, "POST", "/api/build" + (query ? "?" + query : ""), { body, headers: { "content-type": "application/octet-stream", ...headers } });

async function untilDone(app, id, runId) {
  const states = [];
  for (let i = 0; i < 30; i++) {
    const r = await call(app, "GET", `/api/status?id=${id}` + (runId ? `&run=${runId}` : ""));
    assert.equal(r.status, 200, r.text);
    states.push(r.json.state);
    if (r.json.state === "succeeded" || r.json.state === "failed") return { last: r.json, states };
    await sleep(5);
  }
  throw new Error("build never finished: " + states.join(","));
}

function rawGet(base, rawPath) {
  return new Promise((resolve, reject) => {
    const u = new URL(base);
    http.get({ host: u.hostname, port: u.port, path: rawPath }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); }).on("error", reject);
  });
}

async function main() {
  const gh = await startFakeGitHub();
  const f = fixtureGame("https://assets.example.com"); // never downloaded: the server only reads the zip
  const goodZip = makeZip({ "Self_Test_Story_assets.json": f.assetsJson, "Self_Test_Story_scenes.json": f.scenesJson });
  let app = null;
  const use = async (env) => { if (app) await app.close(); gh.reset(); app = await startApp(gh, env); return app; };

  try {
    // ------------------------------------------------------------ config
    console.log("config");
    await use();
    let r = await call(app, "GET", "/api/config");
    assert.equal(r.status, 200);
    assert.deepEqual({ ready: r.json.ready, repo: r.json.repo, max: r.json.maxZipBytes, days: r.json.retentionDays }, { ready: true, repo: "test/repo", max: 4_000_000, days: 14 });
    assert.equal(r.res.headers.get("access-control-allow-origin"), "*");
    ok("reports ready, the repo, the upload limit and the retention days");

    const unconfigured = await startApp(gh, { GITHUB_TOKEN: "", GITHUB_REPO: "" });
    r = await call(unconfigured, "GET", "/api/config");
    assert.equal(r.json.ready, false);
    assert.match(r.json.message, /isn't connected/);
    assert.equal(r.json.repo, null);
    r = await build(unconfigured, "", goodZip);
    assert.equal(r.status, 503); assert.equal(r.json.code, "not_configured");
    r = await call(unconfigured, "GET", "/api/status?id=0123456789");
    assert.equal(r.status, 503);
    assert.ok(unconfigured.service.config.problems.length >= 2);
    await unconfigured.close();
    ok("without GITHUB_TOKEN / GITHUB_REPO the page is told so and builds are refused politely");

    await use({ GITHUB_TOKEN: "   ", GITHUB_REPO: "not a repo" });
    assert.equal(app.service.config.enabled, false);
    await use({ BUILDS_PER_HOUR_PER_IP: "lots" });
    assert.ok(app.service.config.problems.some((p) => /BUILDS_PER_HOUR_PER_IP/.test(p)));
    ok("a mistyped setting is reported instead of silently ignored");

    await use();
    gh.state.badToken = true;
    r = await call(app, "GET", "/api/config");
    assert.equal(r.json.ready, false);
    assert.match(r.json.message, /can't reach GitHub/);
    assert.ok(app.logs.some((l) => /401/.test(l) && /token/i.test(l)), "the owner gets a clear log line: " + app.logs.join(" | "));
    ok("an expired or wrong token marks the service not ready and is logged for the owner (not shown as a secret)");

    // ------------------------------------------------------------ a normal build
    console.log("build");
    await use();
    r = await build(app, "platforms=android&orientation=portrait&allowMissing=1", goodZip);
    assert.equal(r.status, 202, r.text);
    assert.match(r.json.id, /^[a-f0-9]{10}$/);
    assert.deepEqual({ run: r.json.runId, title: r.json.title, version: r.json.version, links: r.json.assetLinks }, { run: 7000, title: "Self Test Story", version: "1.2.3", links: 7 });
    const put = gh.state.requests.find((x) => x.method === "PUT");
    assert.match(put.path, new RegExp(`/contents/games/web-self-test-story-${r.json.id}\\.zip$`));
    assert.ok(Buffer.from(put.body.content, "base64").equals(goodZip), "the committed file is the uploaded zip, byte for byte");
    assert.equal(put.body.branch, "uploads", "uploads never touch the main branch (that would redeploy the website)");
    assert.equal(gh.state.requests.filter((x) => x.method === "POST" && x.path.endsWith("/git/refs")).length, 1, "the uploads branch was created");
    const disp = gh.state.requests.find((x) => x.method === "POST" && x.path.endsWith("/dispatches"));
    assert.deepEqual(disp.body.inputs, { zip_path: `games/web-self-test-story-${r.json.id}.zip`, zip_ref: "uploads", platforms: "android", orientation: "portrait", allow_missing: "true" });
    assert.equal(disp.body.ref, "main", "the workflow file itself comes from the main branch");
    assert.match(disp.body.inputs.zip_path, /^games\/[A-Za-z0-9._-]+\.zip$/, "must satisfy the workflow's own path check");
    assert.ok(gh.state.requests.every((x) => x.auth === "Bearer " + FAKE_TOKEN), "every GitHub call carries the server's token");
    ok("puts the zip on the uploads branch as games/web-<name>-<id>.zip and starts the workflow with the chosen options");

    const { last, states } = await untilDone(app, r.json.id, r.json.runId);
    assert.ok(states.includes("running") || states.includes("queued"), "passes through an in-progress state: " + states);
    assert.equal(last.state, "succeeded");
    assert.deepEqual(last.jobs.map((j) => j.key), ["import", "android", "publish"], "skipped jobs (Windows) are not listed");
    assert.equal(last.downloads.length, 1);
    assert.deepEqual({ kind: last.downloads[0].kind, size: last.downloads[0].size }, { kind: "apk", size: 12582912 });
    assert.match(last.downloads[0].url, /^https:\/\/github\.com\/test\/repo\/releases\/download\/build-41\/.+-android\.apk$/);
    assert.equal(last.releaseUrl, "https://github.com/test/repo/releases/tag/build-41");
    ok("status moves queued/running -> succeeded and hands out the APK link (Windows skipped)");

    r = await call(app, "GET", `/api/status?id=ffffffffff&run=7000`);
    assert.equal(r.status, 404);
    ok("a build can only be looked up with its own id (another visitor's run id is refused)");

    r = await build(app, "", goodZip);
    const both = await untilDone(app, r.json.id, r.json.runId);
    assert.deepEqual(both.last.downloads.map((d) => d.kind), ["apk", "exe"]);
    assert.deepEqual(both.last.jobs.map((j) => j.key), ["import", "android", "windows", "publish"]);
    ok("default options build both APK and EXE");

    // ------------------------------------------------------------ older GitHub behaviour
    console.log("GitHub answers without a run id");
    await use();
    gh.state.returnRunId = false;
    r = await build(app, "", goodZip);
    assert.equal(r.status, 202); assert.equal(r.json.runId, null);
    let w = await call(app, "GET", `/api/status?id=${r.json.id}`);
    assert.equal(w.json.state === "waiting" || typeof w.json.runId === "number", true);
    const found = await untilDone(app, r.json.id, null);
    assert.equal(found.last.state, "succeeded");
    assert.equal(found.last.runId, 7000);
    ok("finds the run by its title when dispatch returns 204");

    await use();
    gh.state.rejectReturnFlag = true;
    r = await build(app, "", goodZip);
    assert.equal(r.status, 202, r.text);
    assert.equal(gh.state.requests.filter((x) => x.method === "POST" && x.path.endsWith("/dispatches")).length, 2, "retried once without return_run_details");
    ok("a GitHub that rejects return_run_details is retried without it");

    r = await call(app, "GET", `/api/status?id=aaaaaaaaaa`);
    assert.equal(r.json.state, "waiting");
    ok("an id nobody has built yet reports waiting");

    // ------------------------------------------------------------ failed build
    await use();
    gh.state.outcome = "failure";
    r = await build(app, "", goodZip);
    const bad = await untilDone(app, r.json.id, r.json.runId);
    assert.equal(bad.last.state, "failed");
    assert.deepEqual(bad.last.failure, { job: "import", step: "Download every asset into the app", assets: true });
    assert.equal(bad.last.downloads, undefined);
    ok("a failed build says which stage failed and that it was the asset download");

    // ------------------------------------------------------------ bad input
    console.log("bad input is refused before GitHub is touched");
    await use();
    const writes = () => gh.state.requests.filter((x) => x.method !== "GET").length;
    const cases = [
      ["not a zip", Buffer.from("hello, this is just text, definitely not a zip file"), /isn't a \.zip/],
      ["empty body", Buffer.alloc(0), /empty/],
      ["corrupt zip", Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(40, 7)]), /couldn't be read|Not a valid zip|Corrupt/i],
      ["zip without the game files", makeZip({ "readme.txt": "hi" }), /_assets\.json and _scenes\.json/],
    ];
    for (const [name, body, msg] of cases) {
      r = await build(app, "", body);
      assert.equal(r.status, 400, name + ": " + r.text);
      assert.equal(r.json.ok, false);
      assert.match(r.json.message, msg, name);
    }
    r = await build(app, "platforms=ios", goodZip);
    assert.equal(r.status, 400); assert.equal(r.json.code, "bad_request");
    r = await build(app, "orientation=sideways", goodZip);
    assert.equal(r.status, 400);
    assert.equal(writes(), 0, "nothing was committed or dispatched");
    ok("not-a-zip, empty, corrupt, wrong-contents and unknown options all get a clear 400 and no GitHub writes");

    await use({ MAX_ZIP_BYTES: "10000" });
    r = await build(app, "", Buffer.alloc(30000, 1));
    assert.equal(r.status, 413); assert.equal(r.json.code, "too_large");
    assert.match(r.json.message, /limit/);
    assert.equal(writes(), 0);
    ok("an upload over the size limit gets 413");

    await use({ MAX_ASSET_LINKS: "3" });
    r = await build(app, "", goodZip);
    assert.equal(r.status, 400); assert.equal(r.json.code, "too_many_links");
    ok("a game with too many asset links is refused");

    await use();
    const odd = makeZip({
      "x_assets.json": f.assetsJson.replaceAll("Self Test Story", "日本語の物語 ../../x"),
      "x_scenes.json": f.scenesJson.replaceAll("Self Test Story", "日本語の物語 ../../x"),
    });
    r = await build(app, "", odd);
    assert.equal(r.status, 202, r.text);
    assert.match([...gh.state.files.keys()][0], /^games\/web-[a-z0-9-]+-[a-f0-9]{10}\.zip$/);
    ok("an unusual game title still produces a safe file name");

    // ------------------------------------------------------------ limits
    console.log("limits");
    await use({ BUILDS_PER_HOUR_PER_IP: "2" });
    const ip = (a) => ({ "x-forwarded-for": a });
    assert.equal((await build(app, "", goodZip, ip("93.184.216.34"))).status, 202);
    assert.equal((await build(app, "", goodZip, ip("93.184.216.34"))).status, 202);
    r = await build(app, "", goodZip, ip("93.184.216.34"));
    assert.equal(r.status, 429); assert.equal(r.json.code, "rate_limited");
    assert.ok(Number(r.res.headers.get("retry-after")) > 0);
    assert.ok(app.logs.some((l) => /93\.184\.216\.34/.test(l) && /TRUST_PROXY_HOPS/.test(l)), "the owner is told how to fix a shared proxy address");
    assert.equal((await build(app, "", goodZip, ip("8.8.4.4"))).status, 202, "another visitor is not affected");
    assert.equal((await build(app, "", goodZip, ip("9.9.9.9, 93.184.216.34"))).status, 429, "a forged entry written by the visitor does not dodge the limit");
    assert.equal((await build(app, "", goodZip, ip("9.9.9.9, 93.184.216.34, 10.8.0.3"))).status, 429, "internal proxy hops after the visitor are skipped");
    ok("each visitor gets a limited number of builds per hour, and the limit cannot be dodged with a fake header");

    await use({ BUILDS_PER_HOUR_PER_IP: "0", MAX_BUILDS_PER_HOUR: "3" });
    for (let i = 0; i < 3; i++) assert.equal((await build(app, "", goodZip, ip("1.1." + i + ".1"))).status, 202);
    r = await build(app, "", goodZip, ip("1.1.9.1"));
    assert.equal(r.status, 503); assert.equal(r.json.code, "busy");
    ok("BUILDS_PER_HOUR_PER_IP=0 switches the per-visitor limit off, and the total hourly cap still protects the build service");

    await use({ MAX_ACTIVE_BUILDS: "3" });
    gh.state.activeExtra = 3;
    r = await build(app, "", goodZip);
    assert.equal(r.status, 503); assert.equal(r.json.code, "busy");
    assert.equal(r.res.headers.get("retry-after"), "120");
    assert.equal(writes(), 0, "nothing committed while busy");
    ok("when GitHub already has too many builds running, new ones wait (and nothing is committed)");

    await use();
    gh.state.failDispatch = { status: 500, message: "boom" };
    r = await build(app, "", goodZip);
    assert.equal(r.status, 503); assert.equal(r.json.code, "unavailable");
    assert.equal(gh.state.files.size, 0, "the uploaded zip is removed again when the build cannot start");
    assert.ok(app.logs.some((l) => /500/.test(l)));
    ok("if the build cannot be started the uploaded zip is cleaned up and the visitor gets a calm message");

    console.log("uploads branch");
    await use();
    gh.state.conflictsLeft = 2;
    r = await build(app, "", goodZip);
    assert.equal(r.status, 202, r.text);
    assert.equal(gh.state.files.size, 1);
    ok("two visitors committing at the same moment (409) are retried and both get through");

    gh.state.conflictsLeft = 9;
    r = await build(app, "", goodZip);
    assert.equal(r.status, 503); assert.equal(r.json.code, "unavailable");
    gh.state.conflictsLeft = 0;
    ok("endless conflicts end in a calm 'try again' message, not a hang");

    await use();
    assert.equal((await build(app, "", goodZip)).status, 202);
    gh.dropBranch("uploads");
    r = await build(app, "", goodZip);
    assert.equal(r.status, 202, r.text);
    assert.ok(gh.state.branches.has("uploads") && gh.state.files.size === 1);
    ok("when the nightly cleanup has deleted the uploads branch, the next upload recreates it");

    await use({ UPLOAD_BRANCH: "my-uploads" });
    r = await build(app, "", goodZip);
    assert.equal(r.status, 202);
    assert.deepEqual([...gh.state.files.values()].map((f) => f.branch), ["my-uploads"]);
    ok("UPLOAD_BRANCH chooses another branch name");

    console.log("visitor address");
    const req = (xff, remote = "10.9.9.9") => ({ headers: xff === null ? {} : { "x-forwarded-for": xff }, socket: { remoteAddress: remote } });
    assert.equal(clientIp(req("8.8.8.8")), "8.8.8.8");
    assert.equal(clientIp(req("6.6.6.6, 8.8.8.8")), "8.8.8.8");
    assert.equal(clientIp(req("8.8.8.8, 100.64.1.2, 10.1.1.1")), "8.8.8.8");
    assert.equal(clientIp(req("8.8.8.8, 151.101.1.1"), 1), "8.8.8.8", "TRUST_PROXY_HOPS=1 skips one public proxy (a CDN) in front of the host");
    assert.equal(clientIp(req("8.8.8.8, 151.101.1.1")), "151.101.1.1", "without it, that CDN address would be taken for the visitor");
    assert.equal(clientIp(req("2606:4700:4700::1111")), "2606:4700:4700::1111");
    assert.equal(clientIp(req("[2606:4700:4700::1111]")), "2606:4700:4700::1111");
    assert.equal(clientIp(req("not-an-ip, 8.8.8.8")), "8.8.8.8");
    assert.equal(clientIp(req("10.0.0.1, 192.168.0.4", "8.8.4.4")), "8.8.4.4", "no public entry: the connection's own address");
    assert.equal(clientIp(req(null, "8.8.4.4")), "8.8.4.4");
    ok("the visitor is the first public address from the right of X-Forwarded-For; forged entries to the left are never believed");

    // ------------------------------------------------------------ HTTP details
    console.log("http");
    await use();
    r = await call(app, "OPTIONS", "/api/build", { headers: { origin: "https://someone.github.io", "access-control-request-method": "POST", "access-control-request-headers": "content-type" } });
    assert.equal(r.status, 204);
    assert.equal(r.res.headers.get("access-control-allow-origin"), "*");
    assert.match(r.res.headers.get("access-control-allow-headers"), /Content-Type/i);
    ok("CORS preflight works, so the page can live on another site (GitHub Pages)");

    r = await call(app, "GET", "/api/build");
    assert.equal(r.status, 405); assert.equal(r.res.headers.get("allow"), "POST");
    r = await call(app, "GET", "/api/status?id=zzz");
    assert.equal(r.status, 400);
    r = await call(app, "GET", "/api/status?id=0123456789&run=abc");
    assert.equal(r.status, 400);
    r = await call(app, "GET", "/api/nope");
    assert.equal(r.status, 404);
    ok("wrong method, malformed ids and unknown API routes are answered cleanly");

    r = await call(app, "GET", "/");
    assert.equal(r.status, 200);
    assert.match(r.res.headers.get("content-type"), /text\/html/);
    assert.match(r.res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.equal(r.res.headers.get("x-content-type-options"), "nosniff");
    assert.equal((await call(app, "GET", "/healthz")).text, "ok");
    assert.equal((await call(app, "GET", "/config.js")).status, 200);
    ok("serves the page with security headers, plus /healthz");

    for (const p of ["/../package.json", "/%2e%2e/package.json", "/..%2fpackage.json", "/%00"]) {
      const code = await rawGet(app.base, p);
      assert.ok(code === 403 || code === 404 || code === 400, p + " answered " + code);
    }
    assert.equal((await rawGet(app.base, "/package.json")), 404);
    ok("files outside docs/ cannot be read");

    const vercelCfg = JSON.parse(fs.readFileSync(path.join(DOCS, "..", "vercel.json"), "utf8"));
    const vercelCsp = vercelCfg.headers.flatMap((h) => h.headers).find((h) => h.key === "Content-Security-Policy");
    assert.equal(vercelCsp && vercelCsp.value, PAGE_CSP);
    ok("vercel.json sends the same Content-Security-Policy as the Node server");

    assert.ok(seenBodies.length > 20);
    assert.ok(seenBodies.every((b) => !b.includes(FAKE_TOKEN)), "the GitHub token never appears in any response");
    ok("the GitHub token never appears in any response");

    console.log(`\n${passed} checks passed\nSERVER TEST PASSED`);
  } finally {
    if (app) await app.close();
    await gh.close();
  }
}

main().catch((e) => { console.error("\nSERVER TEST FAILED\n" + (e && e.stack ? e.stack : e)); process.exit(1); });
