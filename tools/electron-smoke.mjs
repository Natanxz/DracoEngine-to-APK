#!/usr/bin/env node
// Runs the Windows shell (shells/electron/main.js) for real and checks that the
// game actually comes up. Needs a display (xvfb-run on Linux CI).
//
//   xvfb-run -a node tools/electron-smoke.mjs <electron-binary> <app dir or app.asar> [screenshot.png]
//
// The app is expected to contain the bundle of the selftest fixture game (www/).
// Passing an app.asar exercises the same layout electron-builder produces.

import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { cdp, sleep } from "./browser.mjs";

const [electronBin, appPath, shot] = process.argv.slice(2);
if (!electronBin || !appPath) { console.error("Usage: node tools/electron-smoke.mjs <electron-binary> <app dir|app.asar> [screenshot.png]"); process.exit(1); }

const port = 9300 + (process.pid % 500);
// Electron's helper processes can keep inherited pipes open after the app has quit, which would keep this
// script alive forever. So the app's output goes straight to our own stdout/stderr (it shows up in the CI
// log), and the script ends with an explicit process.exit and a hard time limit.
const proc = spawn(electronBin, [appPath, "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--remote-debugging-port=" + port], { stdio: ["ignore", "inherit", "inherit"] });
const output = "(see the app output above)";
let exitCode = null;
proc.on("exit", (code) => { exitCode = code ?? -1; });
const HARD_LIMIT = setTimeout(() => {
  console.error("\nELECTRON SMOKE TEST FAILED (" + appPath + ")\nHard time limit (150 s) reached.");
  try { proc.kill("SIGKILL"); } catch { /* gone */ }
  process.exit(1);
}, 150000);

const problems = [];
let c = null;
try {
  console.log("starting " + appPath);

  // the game window must open on the private app:// origin
  let tab = null;
  for (let i = 0; i < 200 && !tab && exitCode === null; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      tab = list.find((t) => t.type === "page" && t.url.startsWith("app://game/")) || null;
    } catch { /* not up yet */ }
    if (!tab) await sleep(200);
  }
  assert.ok(tab, "no app://game/ window appeared" + (exitCode !== null ? ` (app exited with code ${exitCode})` : "") + "\n" + output);
  c = await cdp(tab.webSocketDebuggerUrl);
  const urlById = new Map();
  c.on((m, p) => {
    if (m === "Runtime.exceptionThrown") problems.push("exception: " + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    if (m === "Runtime.consoleAPICalled" && p.type === "error") problems.push("console.error: " + p.args.map((a) => a.value ?? a.description).join(" "));
    if (m === "Network.requestWillBeSent") urlById.set(p.requestId, p.request.url);
    if (m === "Network.loadingFailed" && !p.canceled) problems.push("request failed: " + (p.errorText || "") + " " + (urlById.get(p.requestId) || p.requestId));
    if (m === "Network.responseReceived" && p.response.status >= 400) problems.push("HTTP " + p.response.status + " " + p.response.url);
  });
  await c.send("Runtime.enable"); await c.send("Network.enable"); await c.send("Page.enable");
  const ev = async (expr) => (await c.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result.value;
  const waitFor = async (expr, what, ms = 30000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const v = await ev(expr); if (v) return v; await sleep(250); }
    throw new Error(`timed out waiting for ${what}\nproblems: ${JSON.stringify(problems)}\napp output: ${output}`);
  };

  // 1. the player boots and the story shows up (module scripts + fetch("game.json") over app://)
  await c.send("Page.reload");
  await waitFor("!!document.querySelector('#plStage .player-dialog')", "the first dialog box");
  await waitFor("/Hello from the packaged game/.test((document.querySelector('#plStage .player-dialog')||{}).innerText||'')", "the first line of the story");
  console.log("  ok  player booted from " + (await ev("location.origin")) + " and shows the first dialog");

  // 2. the preload bridge is there
  assert.equal(await ev("typeof window.dracoNative === 'object' && typeof window.dracoNative.quit"), "function");
  console.log("  ok  preload bridge (dracoNative.quit) is available");

  // 3. game data and assets are served, and nothing leaves the bundle
  const game = await ev("fetch('game.json').then(r => r.status + ' ' + r.headers.get('content-type'))");
  assert.match(game, /^200 /, "game.json: " + game);
  const wavRel = await ev("fetch('game.json').then(r => r.json()).then(g => g.assets.utils.sounds[0].url)");
  assert.match(wavRel, /^assets\/[0-9a-f]{20}\.wav$/);
  const range = await ev(`fetch(${JSON.stringify(wavRel)}, { headers: { Range: 'bytes=0-99' } }).then(r => r.status + ' ' + r.headers.get('content-type'))`);
  assert.match(range, /^(200|206) /, "audio asset: " + range);
  const external = await ev("performance.getEntriesByType('resource').map(r => r.name).filter(n => !n.startsWith('app://') && !n.startsWith('data:') && !n.startsWith('blob:'))");
  assert.deepEqual(external.filter((u) => !/\/page$/.test(u)), [], "requests leaving the bundle");
  console.log(`  ok  game.json (${game}), audio asset (${range}) served; no outside requests`);

  // 4. audio really loads through the protocol (needs byte-range support). A missing sound device must not fail this.
  const audio = await ev(`new Promise(r => { const a = new Audio(${JSON.stringify(wavRel)}); a.oncanplaythrough = () => r('ok'); a.onloadeddata = () => r('ok'); a.onerror = () => r('error ' + (a.error && a.error.code)); setTimeout(() => r('timeout'), 8000); a.load(); })`);
  assert.notEqual(String(audio).startsWith("error"), true, "audio element could not load the sound: " + audio);
  console.log("  ok  audio element: " + audio);

  // 5. the story advances when the player taps (input reaches the page)
  for (let i = 0; i < 30; i++) {
    if (await ev("/Pick a path/.test((document.querySelector('#plStage .player-dialog')||{}).innerText||'')")) break;
    await ev("(document.querySelector('#plStage .player-dialog')||{click(){}}).click()");
    await sleep(300);
  }
  assert.ok(await ev("/Pick a path/.test((document.querySelector('#plStage .player-dialog')||{}).innerText||'')"), "story did not advance to the second dialog");
  console.log("  ok  story advances on tap");

  if (shot) { await fs.writeFile(shot, Buffer.from((await c.send("Page.captureScreenshot", { format: "png" })).data, "base64")); console.log("  screenshot: " + shot); }

  assert.deepEqual(problems.filter((p) => !/\/page\b/.test(p)), [], "problems in the window:\n" + problems.join("\n"));

  // 6. the Exit button's bridge really closes the app
  await ev("window.dracoNative.quit()");
  for (let i = 0; i < 50 && exitCode === null; i++) await sleep(200);
  assert.notEqual(exitCode, null, "dracoNative.quit() did not close the app");
  console.log("  ok  dracoNative.quit() closed the app");
  console.log("\nELECTRON SMOKE TEST PASSED (" + appPath + ")");
} catch (e) {
  console.error("\nELECTRON SMOKE TEST FAILED (" + appPath + ")\n" + (e && e.stack ? e.stack : e));
  process.exitCode = 1;
} finally {
  try { c && c.close(); } catch { /* ignore */ }
  if (exitCode === null) proc.kill("SIGKILL");
  clearTimeout(HARD_LIMIT);
  process.exit(process.exitCode || 0);
}
