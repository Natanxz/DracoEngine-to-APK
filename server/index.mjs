#!/usr/bin/env node
// The converter website as one small Node server: it serves the page in docs/ and the /api routes.
// Runs on Railway, in the Dockerfile, or anywhere with Node 22:
//
//   GITHUB_TOKEN=... GITHUB_REPO=owner/name node server/index.mjs
//
// No npm packages are needed.

import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getService } from "./lib/runtime.mjs";
import { serveApi, securityHeaders, PAGE_CSP } from "./lib/http.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DOCS = path.resolve(HERE, "..", "docs");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".webp": "image/webp",
};

async function serveStatic(docsDir, req, res) {
  const plain = (status, text) => { res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", ...securityHeaders() }); res.end(req.method === "HEAD" ? undefined : text); };
  if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "Method not allowed");
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return plain(400, "Bad request"); }
  if (rel.includes("\0")) return plain(400, "Bad request");
  let file = path.join(docsDir, path.normalize(rel));
  if (file !== docsDir && !file.startsWith(docsDir + path.sep)) return plain(403, "Forbidden");
  try {
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, "index.html");
    const data = await fs.readFile(file);
    const ext = path.extname(file).toLowerCase();
    const isHtml = ext === ".html";
    res.writeHead(200, {
      "Content-Type": TYPES[ext] || "application/octet-stream",
      "Content-Length": data.length,
      "Cache-Control": isHtml || ext === ".js" ? "no-cache" : "public, max-age=3600",
      ...securityHeaders(),
      ...(isHtml ? { "Content-Security-Policy": PAGE_CSP, "X-Frame-Options": "DENY" } : {}),
    });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch {
    plain(404, "Not found");
  }
}

export function createApp({ service = getService(), docsDir = DEFAULT_DOCS } = {}) {
  return http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url || "/", "http://x").pathname;
      if (pathname === "/healthz") { res.writeHead(200, { "Content-Type": "text/plain" }); res.end("ok"); return; }
      const m = pathname.match(/^\/api\/(config|build|status)\/?$/);
      if (m) return await serveApi(service, m[1], req, res);
      if (pathname.startsWith("/api/")) { res.writeHead(404, { "Content-Type": "application/json" }); res.end('{"ok":false,"code":"not_found","message":"Unknown address."}'); return; }
      await serveStatic(docsDir, req, res);
    } catch (e) {
      console.error("[server] unexpected error:", e && e.stack ? e.stack : e);
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("Server error");
    }
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const service = getService();
  const { port, host, enabled, repo } = service.config;
  const server = createApp({ service });
  server.keepAliveTimeout = 65_000; // longer than the idle timeout of common reverse proxies
  server.headersTimeout = 30_000;   // a visitor must send the headers quickly...
  server.requestTimeout = 120_000;  // ...and the whole upload (4 MB at most) within two minutes
  server.listen(port, host, () => {
    console.log(`Converter listening on http://${host}:${port}` + (enabled ? ` (builds run in ${repo})` : " (build service disabled, see the warning above)"));
  });
  const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
