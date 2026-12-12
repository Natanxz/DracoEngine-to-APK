// Shared helpers for the headless-Chrome tests (smoke-test.mjs, page-test.mjs).
// Talks to Chrome over the DevTools protocol using Node's built-in WebSocket.

import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".wav": "audio/wav", ".gif": "image/gif", ".svg": "image/svg+xml" };

export function staticServer(root) {
  const srv = http.createServer(async (req, res) => {
    try {
      let rel = decodeURIComponent(req.url.split("?")[0]);
      if (rel.endsWith("/")) rel += "index.html";
      const file = path.join(root, path.normalize(rel));
      if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
      const data = await fs.readFile(file);
      res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    } catch { res.writeHead(404); res.end("not found"); }
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv)));
}

async function findChrome(arg) {
  const list = [arg, process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].filter(Boolean);
  for (const p of list) { try { await fs.access(p); return p; } catch { /* next */ } }
  throw new Error("Chrome/Chromium not found (pass --chrome <path> or set CHROME_PATH)");
}

// Chrome on a busy CI runner sometimes needs a long time (or a second try) to come up,
// so retry a few times and report Chrome's own output when it never does.
async function launchChrome(chrome, profileRoot) {
  let lastErr = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    const profile = path.join(profileRoot, "p" + attempt);
    await fs.mkdir(profile, { recursive: true });
    const proc = spawn(chrome, [
      "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", "--disable-extensions", "--mute-audio",
      "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-default-browser-check",
      "--remote-debugging-port=0", "--user-data-dir=" + profile, "--window-size=1280,720", "about:blank",
    ], { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    proc.stderr.on("data", (d) => { stderr = (stderr + d).slice(-1500); });
    let exited = false;
    proc.on("exit", () => { exited = true; });
    const portFile = path.join(profile, "DevToolsActivePort");
    for (let i = 0; i < 160 && !exited; i++) {
      try { return { proc, port: Number((await fs.readFile(portFile, "utf8")).split("\n")[0]) }; } catch { await sleep(150); }
    }
    lastErr = `attempt ${attempt}: ${exited ? "Chrome exited early" : "no debugging port after 24s"}. ${stderr.trim()}`;
    proc.kill("SIGKILL");
  }
  throw new Error("Chrome did not expose a debugging port.\n" + lastErr);
}

export function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const handlers = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); }
    else if (msg.method) handlers.forEach((h) => h(msg.method, msg.params));
  };
  return new Promise((resolve, reject) => {
    ws.onerror = () => reject(new Error("DevTools socket error"));
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise((res, rej) => {
        const i = ++id;
        const timer = setTimeout(() => { pending.delete(i); rej(new Error("DevTools call timed out: " + method)); }, 30000);
        pending.set(i, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } });
        ws.send(JSON.stringify({ id: i, method, params }));
      }),
      on: (h) => handlers.push(h),
      close: () => ws.close(),
    });
  });
}

// Starts Chrome and attaches to its first tab. Returns { c, close } where c.send / c.on speak CDP.
export async function startBrowser(chromeArg) {
  const chrome = await findChrome(chromeArg);
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "draco-chrome-"));
  const { proc, port } = await launchChrome(chrome, profile);
  // (launchChrome keeps one sub-folder per attempt inside `profile`; all of it is removed in close())
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const tab = targets.find((t) => t.type === "page");
  const c = await cdp(tab.webSocketDebuggerUrl);
  return {
    c,
    ev: async (expr) => (await c.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result.value,
    async close() { try { c.close(); } catch { /* already closed */ } proc.kill(); await fs.rm(profile, { recursive: true, force: true }).catch(() => {}); },
  };
}
