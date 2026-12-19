#!/usr/bin/env node
// prepare-game.mjs
//
// Turns a DracoEngine game export (<name>.zip holding <name>_assets.json and
// <name>_scenes.json) into a self-contained offline web bundle ("www") that the
// Android (Capacitor) and Windows (Electron) shells wrap.
//
// What it does:
//   1. reads the zip (built-in zlib only, no npm packages),
//   2. rebuilds the game object exactly like the editor's "Import .zip",
//   3. finds every remote asset URL (plain values and url(...) inside style
//      code), downloads each one once, and rewrites it to assets/<hash>.<ext>,
//   4. copies the stock DracoEngine player (runtime/) and writes game.json,
//   5. writes build-report.json and (in CI) GitHub Actions step outputs.
//
// Usage:
//   node tools/prepare-game.mjs <game.zip> --out <dir> [options]
//
// Options:
//   --allow-missing     keep going when some assets cannot be downloaded
//                       (default: exit 2 after writing the report)
//   --concurrency <n>   parallel downloads (default 6)
//   --timeout <sec>     per-attempt timeout (default 60)
//   --retries <n>       attempts per URL for transient errors (default 3)
//   --max-mb <n>        refuse single files larger than this (default 300)
//   --max-total-mb <n>  stop importing once the bundle holds this much (default 1536)
//   --max-urls <n>      refuse games that link to more remote files than this (default 5000)
//   --allow-private-hosts
//                       also download from localhost / private network addresses.
//                       Off by default: public builds must never reach the build machine's
//                       own network. Only the local test suites switch it on.
//   --runtime <dir>     player runtime to copy (default <repo>/runtime)
//   --force             delete --out first if it already exists

import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 DracoEngine-to-APK";

// Keys whose string values are human text, never asset references.
const TEXT_KEYS = new Set(["text", "desc", "description", "name", "title", "speaker", "question", "label", "note", "notes", "bio"]);

// ---------------------------------------------------------------- zip reading

// maxEntryBytes caps how large one entry may be once unpacked (guards against zip bombs).
export function readZip(buf, { maxEntryBytes = 200 * 1024 * 1024 } = {}) {
  let eocd = -1;
  const floor = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= floor; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a valid zip file (no end-of-directory record)");
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) throw new Error("Corrupt zip directory");
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const size = buf.readUInt32LE(off + 24);
    const nlen = buf.readUInt16LE(off + 28);
    const elen = buf.readUInt16LE(off + 30);
    const clen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.toString("utf8", off + 46, off + 46 + nlen);
    off += 46 + nlen + elen + clen;
    out.push({
      name,
      dir: name.endsWith("/"),
      size, // unpacked size as declared by the zip
      read() {
        const tooBig = () => new Error(`Zip entry ${name} is larger than ${Math.round(maxEntryBytes / 1048576)} MB once unpacked`);
        if (size > maxEntryBytes) throw tooBig();
        if (buf.readUInt32LE(lho) !== 0x04034b50) throw new Error("Corrupt zip entry: " + name);
        const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
        const raw = buf.subarray(start, start + csize);
        if (method === 0) return Buffer.from(raw);
        if (method === 8) {
          try { return zlib.inflateRawSync(raw, { maxOutputLength: maxEntryBytes }); }
          catch (e) { throw e && e.code === "ERR_BUFFER_TOO_LARGE" ? tooBig() : e; }
        }
        throw new Error("Unsupported zip compression method " + method + " in " + name);
      },
    });
  }
  return out;
}

// ---------------------------------------------------------------- game rebuild

// Mirrors develop.js "Import .zip" so the packaged game equals what the
// editor would load from the same file.
export function rebuildGame(entries, fallbackName) {
  const jsons = entries.filter((e) => !e.dir && /\.json$/i.test(e.name) && !/(^|\/)(__MACOSX|\.)/.test(e.name));
  let assetsObj = null;
  let scenesObj = null;
  for (const e of jsons) {
    let obj = null;
    try { obj = JSON.parse(e.read().toString("utf8")); } catch { continue; }
    if (obj && obj.assets && !assetsObj) assetsObj = obj;
    if (obj && obj.scenes && !scenesObj) scenesObj = obj;
  }
  if (!assetsObj || !scenesObj) throw new Error("The zip must hold the game's _assets.json and _scenes.json (export it with Download .zip in the editor).");
  const sc = scenesObj.scenes || {};
  if (!Array.isArray(sc.dynamic)) sc.dynamic = [];
  if (!Array.isArray(sc.static)) sc.static = [];
  if (!sc.settings || typeof sc.settings !== "object") sc.settings = {};
  const meta = scenesObj.meta || assetsObj.meta || {};
  const title = String(meta.title || fallbackName || "Imported Novel").trim() || "Imported Novel";
  return {
    id: String(scenesObj.game || assetsObj.game || "game"),
    title,
    desc: typeof meta.desc === "string" ? meta.desc : "",
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    nsfw: !!meta.nsfw,
    icon: meta.icon || null,
    background: meta.background || null,
    version: String(assetsObj.version || scenesObj.version || "0.0.1"),
    assets: assetsObj.assets || { characters: [], backgrounds: [], utils: {} },
    scenes: sc,
    gui: Array.isArray(scenesObj.gui) ? scenesObj.gui : [],
    variables: Array.isArray(scenesObj.variables) ? scenesObj.variables : [],
  };
}

// ---------------------------------------------------------------- URL discovery

const WHOLE_URL = /^https?:\/\/\S+$/i;
const CSS_URL = /url\(\s*(['"]?)\s*(https?:\/\/[^'")\s]+)\s*\1\s*\)/gi;

function eachString(node, fn, key) {
  if (typeof node === "string") return fn(node, key);
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      const r = eachString(node[i], fn, key);
      if (r !== undefined) node[i] = r;
    }
    return undefined;
  }
  if (node && typeof node === "object") {
    for (const k of Object.keys(node)) {
      const r = eachString(node[k], fn, k);
      if (r !== undefined) node[k] = r;
    }
  }
  return undefined;
}

export function collectUrls(game) {
  const urls = new Set();
  eachString(game, (s, key) => {
    if (key && TEXT_KEYS.has(key)) return undefined;
    const t = s.trim();
    if (WHOLE_URL.test(t)) urls.add(t);
    for (const m of s.matchAll(CSS_URL)) urls.add(m[2]);
    return undefined;
  });
  return [...urls];
}

export function rewriteUrls(game, map) {
  let replaced = 0;
  eachString(game, (s, key) => {
    if (key && TEXT_KEYS.has(key)) return undefined;
    const t = s.trim();
    if (WHOLE_URL.test(t) && map.has(t)) { replaced++; return map.get(t); }
    if (!s.includes("url(")) return undefined;
    const next = s.replace(CSS_URL, (all, q, u) => {
      if (!map.has(u)) return all;
      replaced++;
      return "url(" + (q || "") + map.get(u) + (q || "") + ")";
    });
    return next === s ? undefined : next;
  });
  return replaced;
}

// ---------------------------------------------------------------- file typing

const MIME_EXT = {
  "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/webp": "webp",
  "image/avif": "avif", "image/svg+xml": "svg", "image/bmp": "bmp", "image/x-icon": "ico", "image/vnd.microsoft.icon": "ico",
  "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/ogg": "ogg", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav",
  "audio/mp4": "m4a", "audio/aac": "aac", "audio/webm": "weba", "audio/flac": "flac", "audio/x-m4a": "m4a",
  "video/mp4": "mp4", "video/webm": "webm", "video/ogg": "ogv", "video/quicktime": "mov",
  "font/woff2": "woff2", "font/woff": "woff", "font/ttf": "ttf", "font/otf": "otf",
};
const KNOWN_EXT = new Set(Object.values(MIME_EXT));

export function sniff(buf) {
  const h = buf.subarray(0, 16);
  const hex = h.toString("hex");
  const ascii = (a, b) => buf.toString("latin1", a, b);
  if (hex.startsWith("89504e47")) return "png";
  if (hex.startsWith("ffd8ff")) return "jpg";
  if (ascii(0, 4) === "GIF8") return "gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "wav";
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand === "avif" || brand === "avis") return "avif";
    if (brand.startsWith("M4A") || brand === "M4B ") return "m4a";
    return "mp4";
  }
  if (hex.startsWith("1a45dfa3")) return "webm";
  if (ascii(0, 4) === "OggS") return "ogg";
  if (ascii(0, 4) === "fLaC") return "flac";
  if (ascii(0, 3) === "ID3" || (h[0] === 0xff && (h[1] & 0xe0) === 0xe0)) return "mp3";
  if (ascii(0, 2) === "BM") return "bmp";
  if (hex.startsWith("00000100")) return "ico";
  const head = buf.toString("utf8", 0, 1024).trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "svg";
  return null;
}

function classify(buf, contentType, url) {
  const byBytes = sniff(buf);
  if (byBytes) return byBytes;
  const mime = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (MIME_EXT[mime]) return MIME_EXT[mime];
  if (mime.startsWith("text/") || mime.includes("html") || mime.includes("json")) return null;
  try {
    const m = new URL(url).pathname.match(/\.([A-Za-z0-9]{2,5})$/);
    if (m && KNOWN_EXT.has(m[1].toLowerCase())) return m[1].toLowerCase();
  } catch { /* ignore */ }
  return null;
}

// ---------------------------------------------------------------- downloading

class PermanentError extends Error {}

// Public builds import links chosen by strangers. A link must never be able to reach the
// build machine's own network (localhost, cloud metadata at 169.254.169.254, private ranges).
const V4_BLOCKED = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

function v4ToInt(ip) {
  const p = ip.split(".").map(Number);
  return (((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0);
}

function v4Blocked(n) {
  return V4_BLOCKED.some(([base, bits]) => {
    const mask = (~0 << (32 - bits)) >>> 0;
    return ((n & mask) >>> 0) === ((v4ToInt(base) & mask) >>> 0);
  });
}

function v6Groups(ip) {
  let s = ip.toLowerCase();
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  const tail4 = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/); // e.g. ::ffff:1.2.3.4
  if (tail4) {
    const v = v4ToInt(tail4[2]);
    s = tail4[1] + ((v >>> 16) & 0xffff).toString(16) + ":" + (v & 0xffff).toString(16);
  }
  const [head, rest] = s.split("::");
  const h = head ? head.split(":") : [];
  const groups = rest === undefined ? h : [...h, ...Array(8 - h.length - (rest ? rest.split(":").length : 0)).fill("0"), ...(rest ? rest.split(":") : [])];
  return groups.map((g) => parseInt(g || "0", 16));
}

// true for anything that is not an ordinary public internet address (or is not an IP at all)
export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) return v4Blocked(v4ToInt(ip));
  if (!net.isIPv6(ip)) return true;
  const g = v6Groups(ip);
  const embedded = (hi, lo) => v4Blocked((((g[hi] << 16) | g[lo]) >>> 0));
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return embedded(6, 7); // ::ffff:a.b.c.d, ::a.b.c.d, ::, ::1
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return embedded(6, 7); // NAT64
  if (g[0] === 0x2002) return embedded(1, 2); // 6to4
  if (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0xdb8)) return true; // Teredo, documentation
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // link local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

async function assertPublicHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, "");
  let addrs;
  if (net.isIP(host)) addrs = [host];
  else {
    // If this machine cannot resolve the name itself (no DNS, or all traffic goes through a proxy that
    // resolves it), there is nothing to check here: fetch uses the same resolver and fails on its own.
    try { addrs = (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address); }
    catch { return; }
  }
  if (!addrs.length || addrs.some(isPrivateAddress)) throw new PermanentError("blocked: " + host + " is not a public internet address");
}

const MAX_REDIRECTS = 8;

async function fetchOnce(url, timeoutMs, maxBytes, allowPrivate) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // Redirects are followed by hand so that every hop is checked, not just the first link.
    let res = null;
    let current = url;
    for (let hop = 0; ; hop++) {
      if (hop > MAX_REDIRECTS) throw new PermanentError("too many redirects");
      let u;
      try { u = new URL(current); } catch { throw new PermanentError("not a valid link"); }
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new PermanentError("blocked: only http and https links are imported");
      if (!allowPrivate) await assertPublicHost(u.hostname);
      res = await fetch(u, { signal: ctrl.signal, redirect: "manual", headers: { "user-agent": UA, accept: "*/*" } });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!next) break;
      current = new URL(next, u).href;
      await res.body?.cancel().catch(() => {});
    }
    if (!res.ok) {
      const msg = "HTTP " + res.status;
      if (res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500) throw new Error(msg);
      throw new PermanentError(msg);
    }
    const declared = Number(res.headers.get("content-length")) || 0;
    if (declared > maxBytes) throw new PermanentError("file is larger than " + Math.round(maxBytes / 1048576) + " MB");
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new PermanentError("file is larger than " + Math.round(maxBytes / 1048576) + " MB");
    if (!buf.length) throw new PermanentError("empty response");
    return { buf, type: res.headers.get("content-type") || "" };
  } catch (e) {
    if (e && e.name === "AbortError") throw new Error("timed out after " + Math.round(timeoutMs / 1000) + "s");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function download(url, { timeoutMs, retries, maxBytes, allowPrivate }) {
  let last = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fetchOnce(url, timeoutMs, maxBytes, allowPrivate);
    } catch (e) {
      last = e;
      if (e instanceof PermanentError) break;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 600 * attempt * attempt));
    }
  }
  const cause = last && last.cause && last.cause.code ? " (" + last.cause.code + ")" : "";
  throw new Error(((last && last.message) || "download failed") + cause);
}

async function pool(items, limit, worker) {
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const i = next++;
      await worker(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) || 1 }, run));
}

// ---------------------------------------------------------------- helpers

export function slugify(title) {
  const s = String(title || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return s || "game";
}

const JAVA_WORDS = new Set((
  "abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally " +
  "float for goto if implements import instanceof int interface long native new package private protected public return short " +
  "static strictfp super switch synchronized this throw throws transient try void volatile while true false null"
).split(" "));

// Android package name: every segment must be a valid Java identifier and not a keyword.
export function androidAppId(slug) {
  let seg = slug.replace(/[^a-z0-9]/g, "");
  if (!seg || /^[0-9]/.test(seg)) seg = "g" + seg;
  if (JAVA_WORDS.has(seg)) seg += "game";
  return "com.dracoengine." + seg;
}

// electron-builder / npm need a plain semver for the version.
export function semverOf(v) {
  const m = String(v || "").match(/^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  return m ? `${m[1]}.${m[2] || 0}.${m[3] || 0}` : "0.0.1";
}

function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const escHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function dirIsEmpty(dir) {
  try { return (await fs.readdir(dir)).length === 0; } catch { return true; }
}

// ---------------------------------------------------------------- main routine

export async function prepareGame(opts) {
  const o = {
    concurrency: 6, timeoutSec: 60, retries: 3, maxMb: 300, maxTotalMb: 1536, maxUrls: 5000, allowMissing: false, force: false,
    allowPrivateHosts: false, runtime: path.join(REPO, "runtime"), log: (m) => console.log(m), ...opts,
  };
  if (!o.zip || !o.out) throw new Error("prepareGame needs { zip, out }");
  const log = o.log;

  const zipBuf = await fs.readFile(o.zip);
  const entries = readZip(zipBuf);
  const baseName = path.basename(o.zip).replace(/\.zip$/i, "").replace(/[_-]+/g, " ").trim();
  const game = rebuildGame(entries, baseName);
  const slug = slugify(game.title);
  log(`Game: "${game.title}" v${game.version} (${game.scenes.dynamic.length} dynamic + ${game.scenes.static.length} static scenes)`);

  // Output folder: copy the stock player first.
  if (o.force) await fs.rm(o.out, { recursive: true, force: true });
  if (!(await dirIsEmpty(o.out))) throw new Error(`Output folder ${o.out} is not empty (use --force to replace it)`);
  await fs.mkdir(o.out, { recursive: true });
  await fs.cp(o.runtime, o.out, { recursive: true });
  const assetsDir = path.join(o.out, "assets");
  await fs.mkdir(assetsDir, { recursive: true });

  // Download every remote asset.
  const urls = collectUrls(game);
  log(`Found ${urls.length} remote URL(s) to import`);
  if (urls.length > o.maxUrls) throw new Error(`The game links to ${urls.length} remote files; the limit is ${o.maxUrls}.`);
  const map = new Map();          // remote url -> local relative path
  const byHash = new Map();       // content hash -> local relative path
  const files = [];               // report rows
  const failed = [];
  const skipped = [];
  let bytes = 0;
  let done = 0;
  await pool(urls, o.concurrency, async (url) => {
    try {
      const { buf, type } = await download(url, { timeoutMs: o.timeoutSec * 1000, retries: o.retries, maxBytes: o.maxMb * 1048576, allowPrivate: o.allowPrivateHosts });
      const ext = classify(buf, type, url);
      if (!ext) { skipped.push({ url, reason: "not an image/audio/video file (" + (type || "unknown type") + ")" }); return; }
      const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 20);
      let rel = byHash.get(hash);
      if (!rel) {
        if (bytes + buf.length > o.maxTotalMb * 1048576) {
          failed.push({ url, reason: "the app would be larger than the " + o.maxTotalMb + " MB limit" });
          return;
        }
        rel = "assets/" + hash + "." + ext;
        byHash.set(hash, rel);
        await fs.writeFile(path.join(o.out, rel), buf);
        bytes += buf.length;
      }
      map.set(url, rel);
      files.push({ url, file: rel, bytes: buf.length, type: ext });
    } catch (e) {
      failed.push({ url, reason: e.message || String(e) });
    } finally {
      done++;
      if (done % 10 === 0 || done === urls.length) log(`  ${done}/${urls.length} processed`);
    }
  });

  const replaced = rewriteUrls(game, map);
  log(`Imported ${map.size} URL(s) into ${byHash.size} file(s), ${(bytes / 1048576).toFixed(1)} MB; rewrote ${replaced} reference(s)`);
  for (const s of skipped) log(`  kept as link: ${s.url} - ${s.reason}`);
  for (const f of failed) log(`  FAILED: ${f.url} - ${f.reason}`);

  // Icons: native shells need a real PNG (Windows needs >= 256 px).
  let nativeIcon = { source: "fallback", width: 0, height: 0 };
  const iconRel = typeof game.icon === "string" && game.icon.startsWith("assets/") ? game.icon : null;
  let pageIcon = "native-icon.png";
  if (iconRel) {
    const ib = await fs.readFile(path.join(o.out, iconRel));
    const size = pngSize(ib);
    pageIcon = iconRel;
    if (size && size.width >= 256 && size.height >= 256) {
      await fs.writeFile(path.join(o.out, "native-icon.png"), ib);
      nativeIcon = { source: "game", ...size };
    }
  }
  if (nativeIcon.source === "fallback") {
    const fb = await fs.readFile(path.join(o.out, "src", "asset", "favicon.png"));
    await fs.writeFile(path.join(o.out, "native-icon.png"), fb);
    nativeIcon = { source: "fallback", ...(pngSize(fb) || { width: 0, height: 0 }) };
    // The game has an icon we cannot use as is (JPG, WebP, tiny PNG...): the shells convert it with sharp
    // (tools/make-icon.mjs) and replace this fallback; if that fails the default icon stays.
    if (iconRel) nativeIcon.convertFrom = iconRel;
    else pageIcon = "native-icon.png";
  }

  // index.html placeholders + game.json
  const indexPath = path.join(o.out, "index.html");
  let html = await fs.readFile(indexPath, "utf8");
  html = html.split("__GAME_TITLE__").join(escHtml(game.title)).split('"icon.png"').join('"' + pageIcon + '"');
  await fs.writeFile(indexPath, html);
  await fs.writeFile(path.join(o.out, "game.json"), JSON.stringify(game));

  const report = {
    title: game.title, id: game.id, version: game.version, semver: semverOf(game.version), slug, appId: androidAppId(slug),
    counts: { remoteUrls: urls.length, imported: map.size, files: byHash.size, failed: failed.length, keptAsLink: skipped.length, rewritten: replaced },
    bytes, nativeIcon, failed, keptAsLink: skipped, files,
  };
  await fs.writeFile(path.join(o.out, "build-report.json"), JSON.stringify(report, null, 2));

  if (process.env.GITHUB_OUTPUT) {
    const lines = [
      `slug=${slug}`, `title=${game.title.replace(/[\r\n]+/g, " ")}`, `version=${semverOf(game.version)}`,
      `app_id=${report.appId}`, `icon_source=${nativeIcon.source}`, `failed=${failed.length}`, `imported=${map.size}`,
    ];
    await fs.appendFile(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n");
  }

  report.ok = failed.length === 0 || o.allowMissing;
  return report;
}

// ---------------------------------------------------------------- CLI

function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--allow-missing") a.allowMissing = true;
    else if (t === "--force") a.force = true;
    else if (t === "--out") a.out = argv[++i];
    else if (t === "--runtime") a.runtime = argv[++i];
    else if (t === "--concurrency") a.concurrency = Number(argv[++i]);
    else if (t === "--timeout") a.timeoutSec = Number(argv[++i]);
    else if (t === "--retries") a.retries = Number(argv[++i]);
    else if (t === "--max-mb") a.maxMb = Number(argv[++i]);
    else if (t === "--max-total-mb") a.maxTotalMb = Number(argv[++i]);
    else if (t === "--max-urls") a.maxUrls = Number(argv[++i]);
    else if (t === "--allow-private-hosts") a.allowPrivateHosts = true;
    else if (t === "-h" || t === "--help") a.help = true;
    else a._.push(t);
  }
  return a;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args._[0] || !args.out) {
    console.log("Usage: node tools/prepare-game.mjs <game.zip> --out <dir> [--allow-missing] [--concurrency n] [--timeout sec] [--retries n] [--max-mb n] [--max-total-mb n] [--max-urls n] [--allow-private-hosts] [--runtime dir] [--force]");
    process.exit(args.help ? 0 : 1);
  }
  const clean = Object.fromEntries(Object.entries({ ...args, zip: args._[0] }).filter(([k, v]) => k !== "_" && v !== undefined));
  prepareGame(clean).then((r) => {
    if (!r.ok) {
      console.error(`\n${r.counts.failed} asset(s) could not be downloaded, so the game would be missing art or sound. See ${path.join(args.out, "build-report.json")}.\nFix the links, or re-run with --allow-missing to build anyway.`);
      process.exit(2);
    }
    console.log("Done: " + path.resolve(args.out));
  }).catch((e) => { console.error("Error: " + (e && e.message ? e.message : e)); process.exit(1); });
}
