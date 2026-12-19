#!/usr/bin/env node
// Browser smoke test: builds the fixture game with prepare-game.mjs, shuts the
// fixture asset server down, then plays the bundle in headless Chrome and checks
//   - the stock DracoEngine player boots and runs the story,
//   - every request stays on the local bundle (proves it is truly offline),
//   - no script errors / failed requests.
//
//   node tools/smoke-test.mjs [--chrome <path>] [--shot <png>]

import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { prepareGame } from "./prepare-game.mjs";
import { buildFixture } from "./selftest.mjs";
import { sleep, staticServer, startBrowser } from "./browser.mjs";

async function main() {
  const args = process.argv.slice(2);
  const arg = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
  const shot = arg("--shot");

  // 1. build the bundle from the fixture zip, then stop the asset server
  const fx = await buildFixture(null);
  const report = await prepareGame({ zip: fx.zipPath, out: fx.out, log: () => {}, retries: 3, allowPrivateHosts: true });
  assert.equal(report.counts.failed, 0, "fixture import must succeed");
  fx.srv.close();
  console.log(`bundle built: ${report.counts.files} asset files, remote asset server is now OFF`);

  // 2. serve the bundle and open it in Chrome
  const web = await staticServer(fx.out);
  const origin = "http://127.0.0.1:" + web.address().port;
  const { c, ev, close } = await startBrowser(arg("--chrome"));
  const problems = [];
  const requests = [];
  const urlById = new Map();
  try {
    c.on((method, p) => {
      if (method === "Runtime.exceptionThrown") problems.push("exception: " + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
      if (method === "Runtime.consoleAPICalled" && p.type === "error") problems.push("console.error: " + p.args.map((a) => a.value ?? a.description).join(" "));
      if (method === "Network.requestWillBeSent") { requests.push(p.request.url); urlById.set(p.requestId, p.request.url); }
      if (method === "Network.loadingFailed" && !p.canceled) problems.push("request failed: " + (p.errorText || "") + " " + (urlById.get(p.requestId) || p.requestId));
      if (method === "Network.responseReceived" && p.response.status >= 400) problems.push("HTTP " + p.response.status + " " + p.response.url);
    });
    await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("Network.enable");
    await c.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    const waitFor = async (expr, what, ms = 25000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) { const v = await ev(expr); if (v) return v; await sleep(250); }
      throw new Error("timed out waiting for " + what + "\nproblems so far: " + JSON.stringify(problems));
    };
    const dialogText = "(document.querySelector('#plStage .player-dialog')||{}).innerText||''";

    await c.send("Page.navigate", { url: origin + "/" });
    await waitFor("!!document.querySelector('#plStage .player-dialog')", "the first dialog box");
    // dialog text is revealed by a typewriter, so wait for the whole line
    await waitFor("/Hello from the packaged game/.test(" + dialogText + ")", "the full first line (typewriter)");
    const first = await ev(dialogText);
    console.log("dialog 1: " + JSON.stringify(first.replace(/\s+/g, " ").trim().slice(0, 90)));
    assert.match(first, /Aria/);

    // A tap first completes the typewriter, the next one advances - so tap until the goal shows up.
    const tapUntil = async (goalExpr, what) => {
      const t0 = Date.now();
      while (Date.now() - t0 < 20000) {
        if (await ev(goalExpr)) return;
        await ev("(document.querySelector('#plStage .player-dialog')||{click(){}}).click()");
        await sleep(350);
      }
      throw new Error("timed out waiting for " + what + "\nproblems so far: " + JSON.stringify(problems));
    };
    // the story must actually run: advance, pick the option, land in scene 2
    await tapUntil("/Pick a path/.test(" + dialogText + ")", "dialog 2");
    const hasLeft = "[...document.querySelectorAll('#plStage button')].some(b=>/^\\s*Left\\s*$/.test(b.innerText))";
    await tapUntil(hasLeft, "the Left option button");
    await ev("[...document.querySelectorAll('#plStage button')].find(b=>/^\\s*Left\\s*$/.test(b.innerText)).click()");
    await waitFor("/You went left/.test(" + dialogText + ")", "scene 2 dialog");
    console.log("story flow ok: dialog -> dialog -> option -> next scene");

    await sleep(800);
    if (shot) {
      const img = await c.send("Page.captureScreenshot", { format: "png" });
      await fs.writeFile(shot, Buffer.from(img.data, "base64"));
      console.log("screenshot: " + shot);
    }

    // URLs the importer deliberately kept as links (e.g. an HTML page) may still be requested; anything else must be local.
    const keptAsLink = new Set(report.keptAsLink.map((k) => k.url));
    const external = requests.filter((u) => !u.startsWith(origin) && !u.startsWith("data:") && !u.startsWith("blob:") && !u.startsWith("about:") && !keptAsLink.has(u));
    for (let i = problems.length - 1; i >= 0; i--) if ([...keptAsLink].some((u) => problems[i].includes(u))) problems.splice(i, 1);
    const localAssets = requests.filter((u) => u.startsWith(origin + "/assets/"));
    assert.deepEqual(external, [], "requests leaving the bundle: " + external.join(", "));
    assert.ok(localAssets.length >= 3, "expected the player to load local assets, saw " + localAssets.length);
    assert.deepEqual(problems.filter((p) => !/favicon/.test(p)), [], "browser problems:\n" + problems.join("\n"));
    console.log(`offline check ok: ${requests.length} requests, all local (${localAssets.length} from assets/)`);
    console.log("\nSMOKE TEST PASSED");
  } finally {
    await close();
    web.close();
    await fs.rm(fx.tmp, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((e) => { console.error("\nSMOKE TEST FAILED\n" + (e && e.stack ? e.stack : e)); process.exit(1); });
