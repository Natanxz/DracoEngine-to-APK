import { uid, downscaleDataUrl, isImageDataUrl, isGifDataUrl, dataUrlBytes } from "./utils.js";
import { toast } from "./ui.js";
import { memDrafts, memLibrary, setMemDrafts, setMemLibrary, persistLocal, changedDraft, changedLib, removed } from "./cloud.js";
var LS_SESSION = "draco_session_v1";
var LS_SETTINGS = "draco_settings_v1";
var LS_PUB_CACHE = "draco_published_cache";
var lastQuotaToast = 0;
export function isQuotaError(e) {
  if (!e) return false;
  return e.name === "QuotaExceededError" || e.code === 22 || String(e.message || "").toLowerCase().indexOf("quota") >= 0;
}
function notifyQuota() {
  var now = Date.now();
  if (now - lastQuotaToast < 10000) return;
  lastQuotaToast = now;
  try { toast("Device storage full. Delete old games or use smaller images (see Settings - Storage).", true); } catch (e) {}
}
export function safeSetItem(key, str) {
  try {
    localStorage.setItem(key, str);
    return true;
  } catch (e) {
    if (isQuotaError(e)) notifyQuota();
    return false;
  }
}
export function currentUser() {
  try {
    var s = JSON.parse(localStorage.getItem(LS_SESSION) || "null");
    return s && s.username ? s : null;
  } catch (e) { return null; }
}
export function currentUsername() {
  var u = currentUser();
  return u ? u.username : "guest";
}
export function setSession(obj) {
  try {
    if (!obj) localStorage.removeItem(LS_SESSION);
    else {
      var clean = { username: obj.username, token: obj.token };
      localStorage.setItem(LS_SESSION, JSON.stringify(clean));
    }
  } catch (e) {
    if (isQuotaError(e)) notifyQuota();
  }
}
var VALID_THEMES = ["xenon", "draco", "ocean", "crimson", "violet", "amber", "aqua", "sunrise", "cherry"];
export function getSettings() {
  try {
    var s = JSON.parse(localStorage.getItem(LS_SETTINGS) || "{}");
    var theme = typeof s.theme === "string" ? s.theme : "xenon";
    if (VALID_THEMES.indexOf(theme) < 0) theme = "xenon";
    return { nsfwShow: !!s.nsfwShow, viewMode: s.viewMode === "detail" ? "detail" : "grid", theme: theme };
  } catch (e) { return { nsfwShow: false, viewMode: "grid", theme: "xenon" }; }
}
export function setSettings(s) { safeSetItem(LS_SETTINGS, JSON.stringify(s)); }
function draftKey() { return "draco_drafts_" + currentUsername(); }
function libKey() { return "draco_library_" + currentUsername(); }
export function loadDrafts() {
  return memDrafts();
}
export function saveDrafts(d) {
  setMemDrafts(d || {});
  persistLocal();
  return true;
}
export function loadLibrary() {
  return memLibrary();
}
export function saveLibrary(l) {
  setMemLibrary(l || {});
  persistLocal();
  return true;
}
export function blankAssets() {
  return { characters: [], backgrounds: [], utils: { buttons: [], dialogs: [], sounds: [], misc: [] } };
}
export function blankScenes() {
  return { dynamic: [], static: [], settings: { musicId: null, musicIds: [], musicRandom: false, musicLoop: true, bgmFadeMs: 600, titleScreen: false, mainSceneId: null, builtInMC: true, mcName: "", saveSystem: { autoEnabled: true, autoSecs: 10 } } };
}
export function createDraftGame(title) {
  var now = new Date().toISOString();
  var g = {
    id: uid("g"), owner: currentUsername(), title: title || "Untitled Novel",
    desc: "", icon: null, background: null, nsfw: false, tags: [],
    version: "0.0.1", assets: blankAssets(), scenes: blankScenes(),
    gui: [], variables: [],
    published: false, publishedAt: null, updatedAt: now, createdAt: now,
    downloads: 0, likes: 0
  };
  var d = loadDrafts();
  d[g.id] = g;
  saveDrafts(d);
  try { changedDraft(g.id); } catch (e) {}
  return g;
}
export function getDraft(id) { return loadDrafts()[id] || null; }
export function putDraft(g) {
  try { g.updatedAt = new Date().toISOString(); } catch (e) {}
  var d = loadDrafts();
  d[g.id] = g;
  setMemDrafts(d);
  changedDraft(g.id);
  return true;
}
export function deleteDraft(id) {
  var d = loadDrafts();
  delete d[id];
  setMemDrafts(d);
  removed(id);
}
export function ownedGames() {
  var drafts = Object.values(loadDrafts());
  var lib = Object.values(loadLibrary()).map(function (e) { return e.game; });
  var map = {};
  drafts.forEach(function (g) { map[g.id] = g; });
  lib.forEach(function (g) { if (!map[g.id]) map[g.id] = Object.assign({}, g, { installedOnly: true }); });
  return Object.values(map).sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
}
export function gameBytes(g) {
  try { return JSON.stringify(g).length; } catch (e) { return 0; }
}
export function formatBytes(n) {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / (1024 * 1024)).toFixed(2) + " MB";
}
export function localStorageInfo() {
  var keys = [];
  var total = 0;
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      var v = localStorage.getItem(k) || "";
      keys.push({ key: k, bytes: (k.length + v.length) * 2 });
      total += (k.length + v.length) * 2;
    }
  } catch (e) {}
  keys.sort(function (a, b) { return b.bytes - a.bytes; });
  return { total: total, keys: keys };
}
export function draftSizes() {
  var d = loadDrafts();
  return Object.values(d).map(function (g) {
    return { id: g.id, title: g.title || "Untitled", bytes: gameBytes(g) };
  }).sort(function (a, b) { return b.bytes - a.bytes; });
}
export function savePublishedCache(arr) {
  var lite = arr;
  try {
    var s = JSON.stringify(lite);
    if (s.length > 1500000) {
      lite = lite.slice(0, 30).map(function (g) {
        var c = Object.assign({}, g);
        if (c.background && String(c.background).length > 60000) c.background = null;
        if (c.icon && String(c.icon).length > 60000) c.icon = null;
        return c;
      });
      s = JSON.stringify(lite);
    }
    return safeSetItem(LS_PUB_CACHE, s);
  } catch (e) { return false; }
}
export function loadPublishedCache() {
  try { return JSON.parse(localStorage.getItem(LS_PUB_CACHE) || "[]"); } catch (e) { return []; }
}
export function clearPublishedCache() {
  try { localStorage.removeItem(LS_PUB_CACHE); } catch (e) {}
}
function eachImageUrl(game, fn) {
  var jobs = [];
  function maybe(obj, field, maxDim) {
    if (obj && typeof obj[field] === "string" && isImageDataUrl(obj[field]) && !isGifDataUrl(obj[field])) {
      jobs.push({ obj: obj, field: field, maxDim: maxDim });
    }
  }
  maybe(game, "icon", 512);
  maybe(game, "background", 1280);
  (game.assets.backgrounds || []).forEach(function (b) { maybe(b, "dataUrl", 1280); });
  (game.assets.characters || []).forEach(function (c) { (c.items || []).forEach(function (it) { maybe(it, "dataUrl", 1024); }); });
  (game.assets.utils.buttons || []).forEach(function (x) { maybe(x, "dataUrl", 512); });
  (game.assets.utils.dialogs || []).forEach(function (x) { maybe(x, "dataUrl", 1024); });
  return jobs;
}
export async function compressDraftImages(gameId, onProgress) {
  var d = loadDrafts();
  var g = d[gameId];
  if (!g) return { ok: false, error: "not_found" };
  var jobs = eachImageUrl(g, null);
  var done = 0;
  for (var i = 0; i < jobs.length; i++) {
    var j = jobs[i];
    try {
      var nu = await downscaleDataUrl(j.obj[j.field], j.maxDim, 0.8);
      j.obj[j.field] = nu;
    } catch (e) {}
    done++;
    if (onProgress) { try { onProgress(done, jobs.length); } catch (e) {} }
  }
  g.updatedAt = new Date().toISOString();
  d[gameId] = g;
  var ok = saveDrafts(d);
  try { changedDraft(gameId); } catch (e) {}
  var before = 0;
  try { before = dataUrlBytes(JSON.stringify(g)); } catch (e) {}
  return { ok: ok, images: jobs.length, bytes: gameBytes(g) };
}
