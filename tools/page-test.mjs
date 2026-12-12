#!/usr/bin/env node
// Tests the converter page (docs/index.html) in headless Chrome against a fake
// GitHub API that lives inside the page (window.fetch is replaced), so nothing
// touches the real network. Checks, for a successful, a failed and a rejected-token run:
//   - the zip is parsed in the browser and the asset count matches the Node importer,
//   - the exact API calls, in order, with the right zip bytes and workflow inputs,
//   - the messages and download links the page shows.
//
//   node tools/page-test.mjs [--chrome <path>] [--shot <png-prefix>]

import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readZip, rebuildGame, collectUrls } from "./prepare-game.mjs";
import { buildFixture } from "./selftest.mjs";
import { sleep, staticServer, startBrowser } from "./browser.mjs";

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "docs");

// Runs inside the page before any page script. Plays the part of api.github.com.
function fakeGitHub(scenario) {
  return `(() => {
    const scenario = ${JSON.stringify(scenario)};
    localStorage.setItem("draco.converter.v1", JSON.stringify({ repo: "test/repo", branch: "", token: "ghp_test" }));
    window.__DRACO_POLL_MS = 20; window.__DRACO_INSTANT = true;
    const calls = (window.__calls = []);
    let dispatched = false, runGets = 0;
    const reply = (status, body) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const realFetch = window.fetch.bind(window);
    window.fetch = async (url, opts = {}) => {
      if (!String(url).startsWith("https://api.github.com")) return realFetch(url, opts);
      const u = new URL(url), method = (opts.method || "GET").toUpperCase(), p = u.pathname;
      calls.push({ method, path: p, query: u.search, auth: (opts.headers || {}).Authorization || null, body: opts.body ? JSON.parse(opts.body) : null });
      const R = "/repos/test/repo";
      if (scenario === "badtoken") return reply(401, { message: "Bad credentials" });
      if (method === "GET" && p === R) return reply(200, { default_branch: "main", permissions: { push: true } });
      if (method === "GET" && p === R + "/actions/workflows/build.yml") return reply(200, { id: 1 });
      if (method === "GET" && p.startsWith(R + "/contents/")) return reply(404, { message: "Not Found" });
      if (method === "PUT" && p.startsWith(R + "/contents/")) return reply(201, { content: {} });
      if (method === "GET" && p === R + "/actions/workflows/build.yml/runs") {
        const old = { id: 500, run_number: 5, html_url: "https://github.com/test/repo/actions/runs/500" };
        const fresh = { id: 600, run_number: 6, html_url: "https://github.com/test/repo/actions/runs/600" };
        return reply(200, { workflow_runs: dispatched ? [fresh, old] : [old] });
      }
      if (method === "POST" && p === R + "/actions/workflows/build.yml/dispatches") { dispatched = true; return reply(204, null); }
      if (method === "GET" && p === R + "/actions/runs/600") {
        runGets++;
        const done = runGets >= 3;
        return reply(200, { id: 600, run_number: 6, html_url: "https://github.com/test/repo/actions/runs/600", status: done ? "completed" : "in_progress", conclusion: done ? (scenario === "fail" ? "failure" : "success") : null });
      }
      if (method === "GET" && p === R + "/actions/runs/600/jobs") {
        const done = runGets >= 3;
        if (scenario === "fail" && done) return reply(200, { jobs: [{ name: "Import assets", status: "completed", conclusion: "failure", steps: [{ name: "Download every asset into the app", conclusion: "failure" }] }, { name: "Android (APK)", status: "completed", conclusion: "skipped", steps: [] }] });
        return reply(200, { jobs: [
          { name: "Import assets", status: "completed", conclusion: "success", steps: [] },
          { name: "Android (APK)", status: done ? "completed" : "in_progress", conclusion: done ? "success" : null, steps: [] },
          { name: "Windows (EXE)", status: done ? "completed" : "queued", conclusion: done ? "success" : null, steps: [] }] });
      }
      if (method === "GET" && p === R + "/releases/tags/build-6") return reply(200, { html_url: "https://github.com/test/repo/releases/tag/build-6", assets: [
        { name: "self-test-story-1.2.3-android.apk", size: 12582912, browser_download_url: "https://github.com/test/repo/releases/download/build-6/self-test-story-1.2.3-android.apk" },
        { name: "self-test-story-1.2.3-windows-x64.exe", size: 73400320, browser_download_url: "https://github.com/test/repo/releases/download/build-6/self-test-story-1.2.3-windows-x64.exe" }] });
      return reply(500, { message: "fake GitHub has no route for " + method + " " + p });
    };
  })();`;
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
  const shotPrefix = arg("--shot");

  const fx = await buildFixture(null);
  fx.srv.close(); // the page never needs the fixture asset server
  const zipBytes = await fs.readFile(fx.zipPath);
  const expectedUrls = collectUrls(rebuildGame(readZip(zipBytes), "x")).length;

  const web = await staticServer(DOCS);
  const origin = "http://127.0.0.1:" + web.address().port;
  const { c, ev, close } = await startBrowser(arg("--chrome"));
  const problems = [];
  let injected = null;
  try {
    c.on((m, p) => {
      if (m === "Runtime.exceptionThrown") problems.push("exception: " + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    });
    await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("DOM.enable");
    await c.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 1000, deviceScaleFactor: 1, mobile: false });

    const waitFor = async (expr, what, ms = 15000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) { const v = await ev(expr); if (v) return v; await sleep(80); }
      throw new Error("timed out waiting for " + what + "\nsay: " + (await ev("document.getElementById('sayLive').textContent")) + "\nproblems: " + JSON.stringify(problems));
    };
    const load = async (scenario) => {
      if (injected) await c.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: injected });
      injected = (await c.send("Page.addScriptToEvaluateOnNewDocument", { source: fakeGitHub(scenario) })).identifier;
      await c.send("Page.navigate", { url: origin + "/" });
      await waitFor("document.readyState === 'complete' && !!document.getElementById('file')", "the page");
      const doc = await c.send("DOM.getDocument", { depth: 1 });
      const { nodeId } = await c.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#file" });
      await c.send("DOM.setFileInputFiles", { nodeId, files: [fx.zipPath] });
      await waitFor("document.getElementById('gTitle').textContent.length > 0", "the zip to be read");
    };
    const say = () => ev("document.getElementById('sayLive').textContent");

    // ---------------------------------------------------------------- success
    console.log("success run");
    await load("success");
    assert.equal(await ev("document.getElementById('gTitle').textContent"), "Self Test Story");
    assert.match(await ev("document.getElementById('gMeta').textContent"), /Versi 1\.2\.3, 2 scene, 3 dialog/);
    assert.match(await ev("document.getElementById('gHosts').textContent"), new RegExp("^" + expectedUrls + " link "));
    console.log(`  ok  zip read in the browser: "Self Test Story", ${expectedUrls} asset links (same count as the Node importer)`);
    assert.equal(await ev("document.getElementById('build').disabled"), false);
    // [hidden] must really hide things: a CSS display rule can silently override it
    const shown = (id) => ev(`getComputedStyle(document.getElementById('${id}')).display !== 'none'`);
    assert.equal(await shown("drop"), false, "drop zone must be hidden once a game is loaded");
    assert.equal(await shown("game"), true, "game card must be visible once a game is loaded");
    assert.equal(await shown("choices"), false, "choices stay hidden before a build");
    assert.equal(await shown("jobs"), false, "job list stays hidden before a build");
    await ev("document.getElementById('swap').click()");
    assert.equal(await shown("drop"), true, "drop zone comes back after Pilih file lain");
    assert.equal(await shown("game"), false);
    {
      const doc2 = await c.send("DOM.getDocument", { depth: 1 });
      const { nodeId: again } = await c.send("DOM.querySelector", { nodeId: doc2.root.nodeId, selector: "#file" });
      await c.send("DOM.setFileInputFiles", { nodeId: again, files: [fx.zipPath] });
      await waitFor("document.getElementById('gTitle').textContent.length > 0 && !document.getElementById('game').hidden", "the zip to be read again");
    }
    console.log("  ok  drop zone / game card hide and show correctly");

    await ev("document.querySelector('input[name=platforms][value=android]').click()");
    await ev("document.querySelector('input[name=orientation][value=portrait]').click()");
    await ev("document.getElementById('allowMissing').click()");
    await ev("document.getElementById('build').click()");
    await waitFor("document.querySelectorAll('#choices a').length >= 2", "the download choices");

    const calls = await ev("window.__calls");
    const seq = calls.map((x) => x.method + " " + x.path.replace("/repos/test/repo", "").replace(/\/contents\/.*/, "/contents/<file>"));
    const expectedSeq = [
      "GET ", "GET /actions/workflows/build.yml", "GET /contents/<file>", "PUT /contents/<file>",
      "GET /actions/workflows/build.yml/runs", "POST /actions/workflows/build.yml/dispatches",
    ];
    assert.deepEqual(seq.slice(0, 6), expectedSeq, "API call order: " + JSON.stringify(seq));
    assert.ok(seq.includes("GET /actions/runs/600") && seq.includes("GET /actions/runs/600/jobs") && seq.includes("GET /releases/tags/build-6"), "should poll the run, its jobs and the release: " + JSON.stringify(seq));
    assert.ok(calls.every((x) => x.auth === "Bearer ghp_test"), "every request carries the token");
    console.log("  ok  API calls in order: " + seq.slice(0, 6).join(" > ") + " > ...polling... > release");

    const put = calls.find((x) => x.method === "PUT");
    assert.equal(put.path, "/repos/test/repo/contents/games/self-test-story.zip");
    assert.equal(put.body.branch, "main");
    assert.equal(put.body.sha, undefined);
    assert.ok(Buffer.from(put.body.content, "base64").equals(zipBytes), "uploaded bytes must equal the chosen zip");
    console.log(`  ok  uploaded games/self-test-story.zip on main, ${zipBytes.length} bytes identical to the original`);

    const disp = calls.find((x) => x.method === "POST");
    assert.deepEqual(disp.body, { ref: "main", inputs: { zip_path: "games/self-test-story.zip", platforms: "android", orientation: "portrait", allow_missing: "true" } });
    assert.match(disp.body.inputs.zip_path, /^games\/[A-Za-z0-9._-]+\.zip$/, "must satisfy the workflow's path check");
    console.log("  ok  workflow dispatched with the chosen options");

    const links = await ev("[...document.querySelectorAll('#choices a')].map(a => ({ t: a.innerText.replace(/\\s+/g, ' ').trim(), h: a.href }))");
    assert.match(links[0].t, /^Unduh APK untuk Android 12\.0 MB$/);
    assert.equal(links[0].h, "https://github.com/test/repo/releases/download/build-6/self-test-story-1.2.3-android.apk");
    assert.match(links[1].t, /^Unduh EXE untuk Windows 70\.0 MB$/);
    assert.match(await say(), /^Selesai!/);
    console.log("  ok  download choices shown: " + links.map((l) => l.t).join(" | "));
    if (shotPrefix) {
      await fs.writeFile(shotPrefix + "-done.png", Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
      await c.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await sleep(250);
      await fs.writeFile(shotPrefix + "-mobile.png", Buffer.from((await c.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true })).data, "base64"));
      await c.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 1000, deviceScaleFactor: 1, mobile: false });
    }

    // ---------------------------------------------------------------- failed build
    console.log("failed build");
    await load("fail");
    await ev("document.getElementById('build').click()");
    await waitFor("/Build tidak berhasil/.test(document.getElementById('sayLive').textContent)", "the failure message");
    const msg = await say();
    assert.match(msg, /failure/);
    assert.match(msg, /Mengunduh gambar dan suara/);
    assert.match(msg, /link aset yang tidak bisa diunduh/);
    assert.equal(await ev("document.querySelector('#choices a').href"), "https://github.com/test/repo/actions/runs/600");
    console.log("  ok  failure explained, with a link to the run log");

    // ---------------------------------------------------------------- rejected token
    console.log("rejected token");
    await load("badtoken");
    await ev("document.getElementById('build').click()");
    await waitFor("/Token ditolak/.test(document.getElementById('sayLive').textContent)", "the token message");
    assert.equal(await ev("document.getElementById('build').disabled"), false, "button usable again after an error");
    console.log("  ok  bad token reported, button re-enabled");

    // ---------------------------------------------------------------- not a game zip
    console.log("wrong file");
    await load("success");
    await fs.writeFile(path.join(fx.tmp, "notagame.zip"), Buffer.from("PK\x05\x06" + "\0".repeat(18), "latin1"));
    await ev("document.getElementById('swap').click()");
    const doc = await c.send("DOM.getDocument", { depth: 1 });
    const { nodeId } = await c.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#file" });
    await c.send("DOM.setFileInputFiles", { nodeId, files: [path.join(fx.tmp, "notagame.zip")] });
    await waitFor("/_assets\\.json dan _scenes\\.json/.test(document.getElementById('sayLive').textContent)", "the wrong-file message");
    assert.equal(await ev("document.getElementById('build').disabled"), true);
    console.log("  ok  a zip without _assets.json/_scenes.json is refused with instructions");

    assert.deepEqual(problems, [], "page errors: " + problems.join("\n"));
    console.log("\nPAGE TEST PASSED");
  } finally {
    await close();
    web.close();
    await fs.rm(fx.tmp, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((e) => { console.error("\nPAGE TEST FAILED\n" + (e && e.stack ? e.stack : e)); process.exit(1); });
