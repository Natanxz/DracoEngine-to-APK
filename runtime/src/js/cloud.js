import { getSocket, rpcCall } from "./net.js";
var mem = { drafts: {}, library: {}, tombstones: {}, ready: false };
var kvFolder = null;
var pushTimers = {};
var lastTooBigToast = 0;
function kv() {
  try {
    if (kvFolder) return kvFolder;
    if (window.root && window.root.kv && window.root.kv.draco) kvFolder = window.root.kv.draco;
    return kvFolder || null;
  } catch (e) { return null; }
}
function sessionUser() {
  try {
    var s = JSON.parse(localStorage.getItem("draco_session_v1") || "null");
    return s && s.username ? s : null;
  } catch (e) { return null; }
}
function userKey() {
  var u = sessionUser();
  return (u && u.username ? u.username : "guest").toLowerCase();
}
function lsGet(k) {
  try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; }
}
function lsSet(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
}
export function memDrafts() { return mem.drafts; }
export function memLibrary() { return mem.library; }
export function setMemDrafts(d) { mem.drafts = d || {}; }
export function setMemLibrary(l) { mem.library = l || {}; }
export async function init() {
  var uk = userKey();
  var k = kv();
  if (k) {
    try {
      var d = await k.get("drafts:" + uk);
      var l = await k.get("library:" + uk);
      var t = await k.get("deleted:" + uk);
      var hasKv = (d !== undefined && d !== null) || (l !== undefined && l !== null);
      if (hasKv) {
        mem.drafts = d || {};
        mem.library = l || {};
        mem.tombstones = t || {};
      } else {
        var ld = lsGet("draco_drafts_" + uk) || {};
        var ll = lsGet("draco_library_" + uk) || {};
        mem.drafts = ld;
        mem.library = ll;
        mem.tombstones = {};
        try { await k.set("drafts:" + uk, ld); } catch (e) {}
        try { await k.set("library:" + uk, ll); } catch (e) {}
        try { await k.set("deleted:" + uk, {}); } catch (e) {}
      }
    } catch (e) {
      mem.drafts = lsGet("draco_drafts_" + uk) || {};
      mem.library = lsGet("draco_library_" + uk) || {};
      mem.tombstones = {};
    }
  } else {
    mem.drafts = lsGet("draco_drafts_" + userKey()) || {};
    mem.library = lsGet("draco_library_" + userKey()) || {};
    mem.tombstones = {};
  }
  mem.ready = true;
}
export async function switchUser() {
  Object.keys(pushTimers).forEach(function (id) { clearTimeout(pushTimers[id]); });
  pushTimers = {};
  if (kvWriteTimer) {
    clearTimeout(kvWriteTimer);
    kvWriteTimer = null;
    try { await flushKv(); } catch (e) {}
  }
  kvFolder = null;
  mem.ready = false;
  await init();
}
async function flushKv() {
  var kk = kv();
  if (!kk) return;
  var uu = userKey();
  try { await kk.set("drafts:" + uu, mem.drafts); } catch (e) {}
  try { await kk.set("library:" + uu, mem.library); } catch (e) {}
  try { await kk.set("deleted:" + uu, mem.tombstones); } catch (e) {}
}
var kvWriteTimer = null;
export function persistLocal() {
  var uk = userKey();
  lsSet("draco_drafts_" + uk, mem.drafts);
  lsSet("draco_library_" + uk, mem.library);
  if (!kv()) return;
  if (kvWriteTimer) clearTimeout(kvWriteTimer);
  kvWriteTimer = setTimeout(function () {
    kvWriteTimer = null;
    var kk = kv();
    if (!kk) return;
    var uu = userKey();
    try {
      var p = kk.set("drafts:" + uu, mem.drafts);
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
    try {
      var q = kk.set("library:" + uu, mem.library);
      if (q && q.catch) q.catch(function () {});
    } catch (e) {}
    try {
      var r = kk.set("deleted:" + uu, mem.tombstones);
      if (r && r.catch) r.catch(function () {});
    } catch (e) {}
  }, 1000);
}
export function changedDraft(id) {
  persistLocal();
  schedulePush(id, "draft");
}
export function changedLib(id) {
  persistLocal();
  schedulePush(id, "lib");
}
export function removed(id) {
  mem.tombstones[id] = Date.now();
  var keys = Object.keys(mem.tombstones);
  if (keys.length > 100) {
    keys.sort(function (a, b) { return mem.tombstones[a] - mem.tombstones[b]; });
    for (var i = 0; i < keys.length - 100; i++) delete mem.tombstones[keys[i]];
  }
  persistLocal();
  scheduleDelete(id);
}
function token() {
  var u = sessionUser();
  return u && u.token ? u.token : null;
}
function everPublished(g) {
  return !!(g && (g.published || g.publishedAt));
}
function schedulePush(id, kind) {
  if (pushTimers[id]) clearTimeout(pushTimers[id]);
  pushTimers[id] = setTimeout(function () {
    delete pushTimers[id];
    pushOne(id, kind);
  }, 8000);
}
async function pushOne(id, kind) {
  var tok = token();
  if (!tok) return;
  if (!getSocket()) { schedulePush(id, kind); return; }
  var g = kind === "lib" ? (mem.library[id] && mem.library[id].game) : mem.drafts[id];
  if (!g) return;
  if (kind !== "lib" && !everPublished(g)) return;
  var size = 0;
  try { size = JSON.stringify(g).length; } catch (e) { return; }
  if (size > 700000) {
    var now = Date.now();
    if (now - lastTooBigToast > 60000) {
      lastTooBigToast = now;
      try {
        var mod = await import("./ui.js");
        mod.toast("A game is too big for cloud sync. Use Move to links to shrink it.", true);
      } catch (e) {}
    }
    return;
  }
  try {
    await rpcCall("pushVault", { token: tok, kind: kind, game: g });
  } catch (e) { if (e && e.message === "offline") schedulePush(id, kind); }
}
export async function flushPending() {
  var tok = token();
  if (!tok || !getSocket()) return;
  var ids = Object.keys(mem.drafts || {});
  for (var i = 0; i < ids.length; i++) { try { await pushOne(ids[i], "draft"); } catch (e) {} }
  var libs = Object.keys(mem.library || {});
  for (var k = 0; k < libs.length; k++) { try { await pushOne(libs[k], "lib"); } catch (e) {} }
  var tomb = Object.keys(mem.tombstones || {});
  for (var t = 0; t < tomb.length; t++) {
    try { await rpcCall("deleteVault", { token: tok, id: tomb[t] }); delete mem.tombstones[tomb[t]]; }
    catch (e) {}
  }
  persistLocal();
}
async function scheduleDelete(id) {
  var tok = token();
  if (!tok || !getSocket()) return;
  try { await rpcCall("deleteVault", { token: tok, id: id }); } catch (e) {}
}
export async function renameUser(oldName, newName) {
  var o = String(oldName || "").toLowerCase();
  var n = String(newName || "").toLowerCase();
  if (!o || !n || o === n) return;
  var k = kv();
  if (k) {
    try {
      var d = await k.get("drafts:" + o);
      var l = await k.get("library:" + o);
      var t = await k.get("deleted:" + o);
      if (d !== undefined && d !== null) { try { await k.set("drafts:" + n, d); } catch (e) {} }
      if (l !== undefined && l !== null) { try { await k.set("library:" + n, l); } catch (e) {} }
      if (t !== undefined && t !== null) { try { await k.set("deleted:" + n, t); } catch (e) {} }
    } catch (e) {}
  }
  var ld = lsGet("draco_drafts_" + o);
  var ll = lsGet("draco_library_" + o);
  if (ld) lsSet("draco_drafts_" + n, ld);
  if (ll) lsSet("draco_library_" + n, ll);
}
export async function adoptCurrentTo(newName) {
  var n = String(newName || "").toLowerCase();
  if (!n) return;
  var k = kv();
  if (k) {
    try { await k.set("drafts:" + n, mem.drafts); } catch (e) {}
    try { await k.set("library:" + n, mem.library); } catch (e) {}
    try { await k.set("deleted:" + n, mem.tombstones); } catch (e) {}
  }
  lsSet("draco_drafts_" + n, mem.drafts);
  lsSet("draco_library_" + n, mem.library);
}
export async function pullOnLogin() {
  var tok = token();
  if (!tok || !getSocket()) return { ok: false, reason: "offline" };
  var data;
  try {
    data = await rpcCall("pullVault", { token: tok });
  } catch (e) { return { ok: false, reason: e.message }; }
  var changed = false;
  var items = (data && data.items) || [];
  var seen = {};
  var fresh = 0;
  items.forEach(function (it) {
    if (!it || !it.game || !it.game.id) return;
    var id = it.game.id;
    seen[id] = true;
    if (mem.tombstones[id]) return;
    if (it.kind === "lib") {
      var cur = mem.library[id];
      var curT = cur && (cur.installedAt || (cur.game && cur.game.updatedAt)) || "";
      var incT = it.updated || (it.game.updatedAt) || "";
      if (!cur || String(incT) > String(curT)) {
        mem.library[id] = { version: it.game.version, game: it.game, installedAt: it.updated || new Date().toISOString() };
        changed = true;
        fresh++;
      }
    } else {
      if (!everPublished(it.game)) {
        var tok3 = token();
        if (tok3 && getSocket()) {
          rpcCall("deleteVault", { token: tok3, id: id }).catch(function () {});
        }
        return;
      }
      var curD = mem.drafts[id];
      var curDT = (curD && curD.updatedAt) || "";
      var incDT = it.updated || it.game.updatedAt || "";
      if (!curD || String(incDT) > String(curDT)) {
        mem.drafts[id] = it.game;
        changed = true;
        fresh++;
      }
    }
  });
  Object.keys(mem.tombstones).forEach(function (id) {
    if (seen[id]) {
      var tok2 = token();
      if (tok2 && getSocket()) {
        rpcCall("deleteVault", { token: tok2, id: id }).catch(function () {});
      }
      delete mem.tombstones[id];
      changed = true;
    }
  });
  if (changed) persistLocal();
  return { ok: true, merged: items.length, fresh: fresh };
}
