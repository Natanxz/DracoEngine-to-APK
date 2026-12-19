import { assetSrc, assetIsVideo } from "./utils.js";

// In-memory blob cache: every image is fetched ONCE during the loading
// screen and kept as an object URL for the whole play session. Reused
// elements (or rebuilt ones) then paint from memory with zero network and
// zero HTTP revalidation — no reload, no wasted bandwidth.
var blobCache = {};
export function resolveAssetUrl(url) {
  if (url == null) return url;
  // Same String-object defense as assetSrc: coerce before cache lookup so
  // the key always matches what preload stored.
  if (typeof url !== "string") {
    try { url = String(url); } catch (e) { return url; }
  }
  if (!url) return url;
  return blobCache[url] || url;
}
function fetchBlob(url, timeoutMs) {
  return new Promise(function (resolve) {
    var timer = null;
    var ctrl = null;
    try { if (typeof AbortController !== "undefined") ctrl = new AbortController(); } catch (e) { ctrl = null; }
    timer = setTimeout(function () {
      try { if (ctrl) ctrl.abort(); } catch (e) {}
      resolve(null);
    }, timeoutMs || 20000);
    function done(b) { if (timer) { clearTimeout(timer); timer = null; } resolve(b || null); }
    try {
      fetch(url, { mode: "cors", credentials: "omit", signal: ctrl ? ctrl.signal : undefined })
        .then(function (res) {
          if (!res || !res.ok) { done(null); return null; }
          return res.blob();
        })
        .then(function (b) { if (b !== null && b !== undefined) done(b && b.size ? b : null); })
        .catch(function () { done(null); });
    } catch (e) { done(null); }
  });
}

function collectUrls(game) {
  var out = [];
  var seen = {};
  function push(u, kind) {
    if (!u || typeof u !== "string") return;
    if (u.indexOf("src/asset/") === 0) return;
    if (seen[u]) return;
    seen[u] = true;
    out.push({ url: u, kind: kind || guessKind(u) });
  }
  if (!game) return out;
  push(game.icon, "image");
  push(game.background, "image");
  var assets = game.assets || {};
  (assets.backgrounds || []).forEach(function (a) { push(assetSrc(a), a && a.kind === "video" ? "video" : "image"); });
  (assets.characters || []).forEach(function (c) {
    (c.items || []).forEach(function (it) { push(assetSrc(it), "image"); });
  });
  var utils = assets.utils || {};
  (utils.buttons || []).forEach(function (a) { push(assetSrc(a), "image"); });
  (utils.dialogs || []).forEach(function (a) { push(assetSrc(a), "image"); });
  (utils.misc || []).forEach(function (a) { push(assetSrc(a), "image"); });
  (utils.sounds || []).forEach(function (a) { push(assetSrc(a), "audio"); });
  return out;
}

function guessKind(u) {
  if (typeof u !== "string") return "image";
  if (u.indexOf("data:video") === 0) return "video";
  if (u.indexOf("data:audio") === 0) return "audio";
  if (/\.(mp4|webm|ogg|ogv|mov|m4v)(\?|#|$)/i.test(u)) return "video";
  if (/\.(mp3|wav|oga|m4a|aac|flac)(\?|#|$)/i.test(u)) return "audio";
  return "image";
}

function loadImage(url, timeoutMs) {
  return new Promise(function (resolve) {
    var done = false;
    var img = new Image();
    var timer = setTimeout(function () {
      if (!done) { done = true; try { img.src = ""; } catch (e) {} resolve(false); }
    }, timeoutMs || 10000);
    img.onload = function () { if (!done) { done = true; clearTimeout(timer); resolve(true); } };
    img.onerror = function () { if (!done) { done = true; clearTimeout(timer); resolve(false); } };
    try { img.decoding = "async"; } catch (e) {}
    try { img.src = url; } catch (e) { if (!done) { done = true; clearTimeout(timer); resolve(false); } }
  });
}

function loadVideo(url, timeoutMs) {
  return new Promise(function (resolve) {
    var done = false;
    var v = document.createElement("video");
    var timer = setTimeout(function () {
      if (!done) { done = true; try { v.src = ""; v.load(); } catch (e) {} resolve(false); }
    }, timeoutMs || 10000);
    function ok() { if (!done) { done = true; clearTimeout(timer); try { v.src = ""; } catch (e) {} resolve(true); } }
    function bad() { if (!done) { done = true; clearTimeout(timer); resolve(false); } }
    v.preload = "auto";
    v.muted = true;
    try { v.playsInline = true; } catch (e) {}
    v.addEventListener("canplaythrough", ok, { once: true });
    v.addEventListener("loadeddata", ok, { once: true });
    v.addEventListener("error", bad, { once: true });
    try { v.src = url; } catch (e) { bad(); }
  });
}

function loadAudio(url, timeoutMs) {
  return new Promise(function (resolve) {
    var done = false;
    var a = new Audio();
    var timer = setTimeout(function () {
      if (!done) { done = true; try { a.src = ""; } catch (e) {} resolve(false); }
    }, timeoutMs || 8000);
    function ok() { if (!done) { done = true; clearTimeout(timer); resolve(true); } }
    function bad() { if (!done) { done = true; clearTimeout(timer); resolve(false); } }
    a.preload = "auto";
    a.addEventListener("canplaythrough", ok, { once: true });
    a.addEventListener("loadeddata", ok, { once: true });
    a.addEventListener("error", bad, { once: true });
    try { a.src = url; } catch (e) { bad(); }
  });
}

// Best-effort: prefetch the whole body into the HTTP cache so video/audio
// does not buffer on first play. Failure/timeout here is NOT a failure — the
// final verdict still comes from the element probe (loadVideo/loadAudio).
function fetchFull(url, timeoutMs) {
  return new Promise(function (resolve) {
    var timer = null;
    var ctrl = null;
    try { if (typeof AbortController !== "undefined") ctrl = new AbortController(); } catch (e) { ctrl = null; }
    timer = setTimeout(function () {
      try { if (ctrl) ctrl.abort(); } catch (e) {}
      resolve(false);
    }, timeoutMs || 15000);
    function done(ok) { if (timer) { clearTimeout(timer); timer = null; } resolve(!!ok); }
    try {
      fetch(url, { mode: "no-cors", credentials: "omit", cache: "default", signal: ctrl ? ctrl.signal : undefined })
        .then(function (res) {
          if (!res || (!res.ok && res.type !== "opaque")) { done(false); return null; }
          return res.blob();
        })
        .then(function (b) { if (b !== null) done(!!b); })
        .catch(function () { done(false); });
    } catch (e) { done(false); }
  });
}

export function countGameAssets(game) {
  return collectUrls(game).length;
}

export async function preloadGameAssets(game, onProgress) {
  var jobs = collectUrls(game);
  var total = jobs.length;
  var loaded = 0;
  var failed = 0;
  function report(currentUrl) {
    var pct = total ? Math.round((loaded + failed) / total * 100) : 100;
    if (onProgress) {
      try { onProgress({ done: loaded + failed, total: total, pct: pct, loaded: loaded, failed: failed, url: currentUrl || "" }); } catch (e) {}
    }
  }
  if (!total) {
    report("");
    return { total: 0, loaded: 0, failed: 0 };
  }
  report("");
  var CONC = 4;
  var idx = 0;
  async function worker() {
    while (idx < jobs.length) {
      var j = jobs[idx++];
      var ok = false;
      try {
        // Images: fetch the whole file as a blob -> object URL (zero reloads
        // afterwards), then probe-decode so it is ready to paint right away.
        // If the fetch fails, fall back to the plain probe (warms the HTTP cache).
        if (j.kind === "video") { try { await fetchFull(j.url, 15000); } catch (e) {} ok = await loadVideo(j.url, 8000); }
        else if (j.kind === "audio") { try { await fetchFull(j.url, 15000); } catch (e) {} ok = await loadAudio(j.url, 8000); }
        else {
          var blob = null;
          try { blob = await fetchBlob(j.url, 20000); } catch (e) { blob = null; }
          if (blob) {
            var ou = null;
            try { ou = URL.createObjectURL(blob); } catch (e) { ou = null; }
            if (ou) {
              ok = await loadImage(ou, 10000);
              if (ok) blobCache[j.url] = ou;
              else { try { URL.revokeObjectURL(ou); } catch (e) {} }
            } else ok = await loadImage(j.url, 10000);
          } else ok = await loadImage(j.url, 10000);
        }
      } catch (e) { ok = false; }
      if (ok) loaded++;
      else failed++;
      report(j.url);
    }
  }
  var workers = [];
  for (var w = 0; w < Math.min(CONC, jobs.length); w++) workers.push(worker());
  await Promise.all(workers);
  return { total: total, loaded: loaded, failed: failed };
}
