// HTTP plumbing shared by the Node server (server/index.mjs) and the Vercel functions (api/*.js).

import net from "node:net";
import { isPrivateAddress } from "../../tools/prepare-game.mjs";
import { UserError } from "./validate.mjs";

const METHOD = { config: "GET", status: "GET", build: "POST" };

// The Content-Security-Policy of the converter page. server/index.mjs sends it, and vercel.json must
// carry the same text (tools/server-test.mjs checks that they match).
export const PAGE_CSP = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com", "img-src 'self' data:", "connect-src 'self' https:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join("; ");

export function securityHeaders() {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
}

// The page may be hosted somewhere else (for example GitHub Pages) while this server does the work,
// so the API answers any origin. It uses no cookies or logins, so there is nothing to protect with CORS.
function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

// The visitor's address. Each proxy on the way ADDS the address it received the request from to the END of
// X-Forwarded-For, while anything a visitor writes into the header stays at the START. So the list is read from
// the right, skipping the host's own internal proxies (private addresses, plus `extraHops` public ones that the
// owner declares with TRUST_PROXY_HOPS): the first public address is the real visitor, and no forged entry
// to its left is ever believed. With no usable entry it falls back to the connection's own address.
export function clientIp(req, extraHops = 0) {
  const xff = String(req.headers["x-forwarded-for"] || "").split(",").map((s) => s.trim()).filter(Boolean);
  let skip = extraHops;
  for (let i = xff.length - 1; i >= 0; i--) {
    const ip = xff[i].replace(/^\[|\]$/g, "");
    if (!net.isIP(ip) || isPrivateAddress(ip)) continue;
    if (skip > 0) { skip--; continue; }
    return ip;
  }
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

// Reads the whole upload, or rejects as soon as it is clearly over the limit. After rejecting it keeps
// draining (and discarding) what the visitor is still sending, so the "too large" answer is delivered
// instead of the connection being cut in the middle of their upload.
export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => new UserError("too_large", `That file is larger than the ${(limit / 1048576).toFixed(1).replace(/\.0$/, "")} MB limit.`, 413);
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > limit) { req.resume(); reject(tooLarge()); return; }

    const chunks = [];
    let size = 0;
    let over = false;
    req.on("data", (chunk) => {
      if (over) return;
      size += chunk.length;
      if (size > limit) { over = true; chunks.length = 0; reject(tooLarge()); return; }
      chunks.push(chunk);
    });
    // Only the stream is read, never req.body: on Vercel that property parses the stream by itself and
    // would wait forever on a stream that has already been consumed here.
    req.on("end", () => { if (!over) resolve(Buffer.concat(chunks)); });
    req.on("error", reject);
    req.on("aborted", () => reject(new UserError("aborted", "The upload was interrupted. Please try again.")));
  });
}

export function send(res, { status, body, headers = {} }, head = false) {
  const payload = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": payload.length,
    ...securityHeaders(),
    ...corsHeaders(),
    ...headers,
  });
  res.end(head ? undefined : payload);
}

// Runs one API route ("config", "build" or "status") for either host.
export async function serveApi(service, name, req, res) {
  const fail = (status, code, message, headers) => send(res, { status, body: { ok: false, code, message }, headers: { "Cache-Control": "no-store", ...headers } });
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...corsHeaders(), ...securityHeaders() });
      res.end();
      return;
    }
    const want = METHOD[name];
    const head = req.method === "HEAD" && want === "GET";
    if (req.method !== want && !head) return fail(405, "method_not_allowed", `Use ${want} for this address.`, { Allow: want });

    const url = new URL(req.url || "/", "http://localhost");
    if (name === "config") return send(res, await service.getConfig(), head);
    if (name === "status") return send(res, await service.getStatus({ query: url.searchParams }), head);

    let body;
    try {
      body = await readBody(req, service.config.maxZipBytes);
    } catch (e) {
      if (e instanceof UserError) return fail(e.status, e.code, e.message, { Connection: "close" });
      throw e;
    }
    return send(res, await service.postBuild({ query: url.searchParams, ip: clientIp(req, service.config.trustProxyHops), body }));
  } catch (e) {
    console.error("[api/" + name + "] unexpected error:", e && e.stack ? e.stack : e);
    if (!res.headersSent) fail(500, "server_error", "Something went wrong on our side. Please try again.");
    else res.end();
  }
}
