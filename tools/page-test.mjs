#!/usr/bin/env node
// Tests the converter page (docs/index.html) in headless Chrome against the REAL converter server
// (server/index.mjs). Only api.github.com is replaced, by tools/fake-github.mjs. So the whole chain a
// visitor uses is exercised: page -> /api/* -> GitHub calls -> status polling -> download links.
//
// Also checks that the visitor's browser never sees or sends a token, what the page does when the
// server says no (busy, too many builds, not configured, unreachable), and that it fits a phone screen.
//
//   node tools/page-test.mjs [--chrome <path>] [--shot <png-prefix>]

import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readZip, rebuildGame, collectUrls } from "./prepare-game.mjs";
import { buildFixture, makeZip } from "./selftest.mjs";
import { sleep, startBrowser } from "./browser.mjs";
import { startFakeGitHub, FAKE_TOKEN } from "./fake-github.mjs";
import { loadConfig } from "../server/lib/config.mjs";
import { createService } from "../server/lib/service.mjs";
import { createGitHub } from "../server/lib/github.mjs";
import { createApp } from "../server/index.mjs";

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "docs");

// Runs inside the page before any page script: quick polling, no typing effect, a record of every
// request the page makes and every line the builder says.
const INJECT = (extra = "") => `(() => {
  window.__DRACO_POLL_MS = 20; window.__DRACO_INSTANT = true;
  const requests = (window.__requests = []);
  const realFetch = window.fetch.bind(window);
  window.fetch = (url, opts = {}) => {
    requests.push({ url: String(url), method: (opts.method || "GET").toUpperCase(), headers: opts.headers || {}, size: opts.body ? opts.body.length || opts.body.size || 0 : 0 });
    return realFetch(url, opts);
  };
  window.__said = [];
  document.addEventListener("DOMContentLoaded", () => {
    const live = document.getElementById("sayLive");
    new MutationObserver(() => window.__said.push(live.textContent)).observe(live, { childList: true, characterData: true, subtree: true });
  });
  ${extra}
})();`;

async function main() {
  const args = process.argv.slice(2);
  const arg = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
  const shotPrefix = arg("--shot");

  const fx = await buildFixture(null);
  fx.srv.close(); // the page never needs the fixture asset server
  const zipBytes = await fs.readFile(fx.zipPath);
  const expectedUrls = collectUrls(rebuildGame(readZip(zipBytes), "x")).length;
  const bigZip = path.join(fx.tmp, "big.zip"); // a valid game plus 30 KB that cannot be compressed
  await fs.writeFile(bigZip, makeZip({ ...Object.fromEntries(readZip(zipBytes).map((e) => [e.name, e.read().toString("utf8")])), "padding.bin": crypto.randomBytes(30000).toString("latin1") }));

  const gh = await startFakeGitHub();
  const servers = [];
  const startServer = async (env = {}) => {
    const config = loadConfig({ GITHUB_TOKEN: FAKE_TOKEN, GITHUB_REPO: "test/repo", GITHUB_API_URL: gh.url, ...env });
    const quiet = { error() {}, warn() {}, log() {} };
    const service = createService(config, { statusTtlMs: 0, log: quiet, github: config.enabled ? createGitHub({ ...config, sleep: () => Promise.resolve() }) : null });
    const server = createApp({ service, docsDir: DOCS });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    servers.push(server);
    return "http://127.0.0.1:" + server.address().port;
  };

  const { c, ev, close } = await startBrowser(arg("--chrome"));
  const problems = [];
  let injected = null;
  try {
    c.on((m, p) => {
      if (m === "Runtime.exceptionThrown") problems.push("exception: " + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
      if (m === "Log.entryAdded" && /Content Security Policy/i.test(p.entry.text || "")) problems.push("CSP: " + p.entry.text);
    });
    await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("DOM.enable"); await c.send("Log.enable");
    await c.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 1000, deviceScaleFactor: 1, mobile: false });

    const say = () => ev("document.getElementById('sayLive').textContent");
    const waitFor = async (expr, what, ms = 15000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) { const v = await ev(expr); if (v) return v; await sleep(60); }
      throw new Error("timed out waiting for " + what + "\nsay: " + (await say()) + "\nproblems: " + JSON.stringify(problems));
    };
    const open = async (origin, extra) => {
      if (injected) await c.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: injected });
      injected = (await c.send("Page.addScriptToEvaluateOnNewDocument", { source: INJECT(extra) })).identifier;
      await c.send("Page.navigate", { url: origin + "/" });
      await waitFor("document.readyState === 'complete' && !!document.getElementById('file')", "the page");
    };
    const choose = async (file) => {
      const doc = await c.send("DOM.getDocument", { depth: 1 });
      const { nodeId } = await c.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#file" });
      await c.send("DOM.setFileInputFiles", { nodeId, files: [file] });
    };
    const shown = (id) => ev(`getComputedStyle(document.getElementById('${id}')).display !== 'none'`);
    const click = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
    const ready = () => waitFor("document.getElementById('build').disabled === false", "the Build button to be enabled");

    // ---------------------------------------------------------------- the page itself
    console.log("first look");
    const origin = await startServer();
    gh.reset();
    await open(origin);
    assert.equal(await ev("document.documentElement.lang"), "en");
    assert.equal(await ev("document.title"), "DracoEngine to APK and EXE");
    assert.match(await ev("document.querySelector('h1').textContent"), /^Turn your DracoEngine game into a real app$/);
    assert.equal(await ev("document.getElementById('build').disabled"), true, "nothing to build before a game is chosen");
    await waitFor("document.getElementById('noteDays').textContent === '14'", "the retention days from the server");
    assert.match(await ev("document.getElementById('historyLink').href"), /github\.com\/test\/repo\/releases$/);
    console.log("  ok  English page, title and headline; waits for a game; retention days and release link come from the server");

    // ---------------------------------------------------------------- success
    console.log("success run");
    await choose(fx.zipPath);
    await waitFor("document.getElementById('gTitle').textContent.length > 0", "the zip to be read");
    assert.equal(await ev("document.getElementById('gTitle').textContent"), "Self Test Story");
    assert.match(await ev("document.getElementById('gMeta').textContent"), /^Version 1\.2\.3, 2 scenes, 3 dialogs\.$/);
    assert.match(await ev("document.getElementById('gHosts').textContent"), new RegExp("^" + expectedUrls + " image and sound links will be downloaded into the app from "));
    console.log(`  ok  zip read in the browser: "Self Test Story", ${expectedUrls} asset links (same count as the Node importer)`);
    await ready();
    // [hidden] must really hide things: a CSS display rule can silently override it
    assert.equal(await shown("drop"), false, "drop zone must be hidden once a game is loaded");
    assert.equal(await shown("game"), true, "game card must be visible once a game is loaded");
    assert.equal(await shown("choices"), false, "choices stay hidden before a build");
    assert.equal(await shown("jobs"), false, "job list stays hidden before a build");
    await click("#swap");
    assert.equal(await shown("drop"), true, "drop zone comes back after Choose another file");
    assert.equal(await shown("game"), false);
    await choose(fx.zipPath);
    await waitFor("!document.getElementById('game').hidden && document.getElementById('gTitle').textContent.length > 0", "the zip to be read again");
    console.log("  ok  drop zone / game card hide and show correctly");

    await click("input[name=platforms][value=android]");
    assert.equal(await shown("orientBox"), true);
    await click("input[name=orientation][value=portrait]");
    await click("#allowMissing");
    await ready();
    await click("#build");
    await waitFor("document.querySelectorAll('#choices a').length >= 2", "the download choices");

    const put = gh.state.requests.find((x) => x.method === "PUT");
    const m = put.path.match(/\/contents\/games\/web-self-test-story-([a-f0-9]{10})\.zip$/);
    assert.ok(m, "uploaded as games/web-<name>-<id>.zip: " + put.path);
    assert.equal(put.body.branch, "uploads");
    assert.ok(Buffer.from(put.body.content, "base64").equals(zipBytes), "uploaded bytes must equal the chosen zip");
    const disp = gh.state.requests.find((x) => x.method === "POST" && x.path.endsWith("/dispatches"));
    assert.deepEqual(disp.body.inputs, { zip_path: `games/web-self-test-story-${m[1]}.zip`, zip_ref: "uploads", platforms: "android", orientation: "portrait", allow_missing: "true" });
    assert.equal(disp.body.ref, "main");
    console.log(`  ok  the server committed the ${zipBytes.length}-byte zip, byte for byte, to the uploads branch and started the workflow with the chosen options`);

    const requests = await ev("window.__requests");
    assert.ok(requests.every((r) => new URL(r.url, origin).origin === origin), "the browser only ever talks to this website: " + JSON.stringify(requests.map((r) => r.url)));
    assert.ok(requests.every((r) => !Object.keys(r.headers).some((h) => /authorization/i.test(h))), "no request from the browser carries a token");
    assert.ok(requests.some((r) => r.url.includes("/api/build") && r.method === "POST") && requests.some((r) => r.url.includes("/api/status")));
    assert.equal(await ev("[localStorage.length, sessionStorage.length].join()"), "0,0", "nothing is stored in the browser (no token, no settings)");
    console.log("  ok  the browser only talks to this website, sends no token and stores nothing");

    const said = await ev("window.__said");
    assert.ok(said.some((l) => /^Uploading your game/.test(l)) && said.some((l) => /^Build started/.test(l)), JSON.stringify(said));
    assert.ok(said.some((l) => /Downloading every image and sound|Building the Android APK/.test(l)), "progress lines were shown: " + JSON.stringify(said));
    const links = await ev("[...document.querySelectorAll('#choices a')].map(a => ({ t: a.innerText.replace(/\\s+/g, ' ').trim(), h: a.href }))");
    assert.equal(links.length, 2);
    assert.equal(links[0].t, "Download APK for Android 12 MB");
    assert.equal(links[0].h, "https://github.com/test/repo/releases/download/build-41/self-test-story-1.2.3-android.apk");
    assert.equal(links[1].t, "Open the release page");
    assert.match(await say(), /^Done! Your app is ready\. The files stay available for 14 days, so download them now\.$/);
    assert.equal(await ev("document.getElementById('historyLink').textContent"), "Open this build");
    assert.match(await ev("document.getElementById('historyLink').href"), /\/actions\/runs\/7000$/);
    assert.equal(await ev("document.getElementById('build').disabled"), false, "the button is usable again");
    console.log("  ok  progress shown, then: " + links.map((l) => l.t).join(" | "));

    if (shotPrefix) {
      await fs.writeFile(shotPrefix + "-done.png", Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
      await c.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await sleep(250);
      await fs.writeFile(shotPrefix + "-mobile.png", Buffer.from((await c.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true })).data, "base64"));
      await c.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 1000, deviceScaleFactor: 1, mobile: false });
    }

    // ---------------------------------------------------------------- both platforms
    console.log("both platforms");
    gh.reset();
    await open(origin);
    await choose(fx.zipPath);
    await ready();
    await click("#build");
    await waitFor("document.querySelectorAll('#choices a').length >= 3", "both download choices");
    const both = await ev("[...document.querySelectorAll('#choices a')].map(a => a.innerText.replace(/\\s+/g, ' ').trim())");
    assert.deepEqual(both, ["Download APK for Android 12 MB", "Download EXE for Windows 70 MB", "Open the release page"]);
    console.log("  ok  APK and EXE offered with their sizes");

    // ---------------------------------------------------------------- failed build
    console.log("failed build");
    gh.reset(); gh.state.outcome = "failure";
    await open(origin);
    await choose(fx.zipPath);
    await ready();
    await click("#build");
    await waitFor("/The build didn't finish/.test(document.getElementById('sayLive').textContent)", "the failure message");
    const msg = await say();
    assert.match(msg, /\(failure\)/);
    assert.match(msg, /Downloading images and sounds/);
    assert.match(msg, /an asset link can't be downloaded/);
    assert.match(await ev("document.querySelector('#choices a').href"), /\/actions\/runs\/7000$/);
    assert.equal(await ev("document.querySelector('#choices a').textContent.trim()"), "Open the build log on GitHub");
    assert.equal(await ev("document.getElementById('build').disabled"), false);
    console.log("  ok  failure explained (which stage, why), with a link to the build log, and the button is usable again");

    // ---------------------------------------------------------------- the server says no
    console.log("the server says no");
    gh.reset(); gh.state.activeExtra = 6;
    await open(origin);
    await choose(fx.zipPath);
    await ready();
    await click("#build");
    await waitFor("/Lots of games are being built right now/.test(document.getElementById('sayLive').textContent)", "the busy message");
    assert.equal(await ev("document.getElementById('build').disabled"), false);
    assert.equal(gh.state.files.size, 0);
    console.log("  ok  'busy' is explained, nothing was uploaded, the visitor can try again");

    const limited = await startServer({ BUILDS_PER_HOUR_PER_IP: "1" });
    gh.reset();
    await open(limited);
    await choose(fx.zipPath);
    await ready();
    await click("#build");
    await waitFor("document.querySelectorAll('#choices a').length >= 2", "the first build");
    await click("#build");
    await waitFor("/started several builds recently/.test(document.getElementById('sayLive').textContent)", "the rate-limit message");
    assert.match(await say(), /Please wait about \d+ minute/);
    console.log("  ok  a second build within the hour is refused politely");

    const bare = await startServer({ GITHUB_TOKEN: "", GITHUB_REPO: "" });
    await open(bare);
    await waitFor("/isn't connected to a build server yet/.test(document.getElementById('sayLive').textContent)", "the not-configured message");
    await choose(fx.zipPath);
    await waitFor("document.getElementById('gTitle').textContent.length > 0", "the zip to be read");
    await sleep(150);
    assert.equal(await ev("document.getElementById('build').disabled"), true, "cannot build without a configured server");
    assert.match(await say(), /isn't connected to a build server yet/);
    console.log("  ok  a copy without GitHub settings says so and keeps Build disabled");

    const unreachable = await startServer();
    await open(unreachable, `Object.defineProperty(window, "DRACO_CONFIG", { get: () => ({ apiBase: "https://127.0.0.1:1" }), set: () => {} });`);
    await waitFor("/Couldn't reach the build server/.test(document.getElementById('sayLive').textContent)", "the unreachable message");
    console.log("  ok  an unreachable build server gets a plain explanation");

    const small = await startServer({ MAX_ZIP_BYTES: "10000" });
    await open(small);
    await waitFor("document.getElementById('noteDays').textContent === '14'", "the config");
    await choose(bigZip);
    await waitFor("/This file is \\d+ KB, but the limit here is 10 KB/.test(document.getElementById('sayLive').textContent)", "the too-large message");
    assert.equal(await ev("document.getElementById('build').disabled"), true);
    console.log("  ok  a file over the server's limit is refused before uploading anything");

    // ---------------------------------------------------------------- wrong files
    console.log("wrong files");
    gh.reset();
    await open(origin);
    await waitFor("document.getElementById('noteDays').textContent === '14'", "the config");
    await fs.writeFile(path.join(fx.tmp, "notagame.zip"), Buffer.from("PK\x05\x06" + "\0".repeat(18), "latin1"));
    await choose(path.join(fx.tmp, "notagame.zip"));
    await waitFor("/_assets\\.json and _scenes\\.json/.test(document.getElementById('sayLive').textContent)", "the wrong-file message");
    assert.equal(await ev("document.getElementById('build').disabled"), true);
    await fs.writeFile(path.join(fx.tmp, "plain.zip"), "this is only text");
    await choose(path.join(fx.tmp, "plain.zip"));
    await waitFor("/isn't a valid \\.zip file/.test(document.getElementById('sayLive').textContent)", "the not-a-zip message");
    assert.equal(await ev("document.getElementById('build').disabled"), true);
    console.log("  ok  a zip without the game files, and a file that is no zip at all, are refused with instructions");

    // ---------------------------------------------------------------- phones
    console.log("phone screen");
    await c.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
    await open(origin);
    await choose(fx.zipPath);
    await waitFor("document.getElementById('gTitle').textContent.length > 0", "the zip to be read");
    await sleep(100);
    const overflow = await ev("document.documentElement.scrollWidth - document.documentElement.clientWidth");
    assert.ok(overflow <= 0, "the page scrolls sideways by " + overflow + "px on a 360px phone");
    console.log("  ok  no sideways scrolling on a 360 px wide phone");

    assert.deepEqual(problems, [], "page errors: " + problems.join("\n"));
    console.log("\nPAGE TEST PASSED");
  } finally {
    await close();
    for (const s of servers) { s.closeAllConnections?.(); s.close(); }
    await gh.close();
    await fs.rm(fx.tmp, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((e) => { console.error("\nPAGE TEST FAILED\n" + (e && e.stack ? e.stack : e)); process.exit(1); });
