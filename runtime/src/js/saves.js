import { formatBytes } from "./store.js";

export var SAVE_SLOTS = ["1", "2", "3", "4", "5", "6"];
export var DEFAULT_INPUT_PROMPT = "What's your name?";

function clampSecs(n) {
  n = parseInt(n);
  if (!(n >= 5) || !(n > 0)) n = 10;
  if (n > 300) n = 300;
  return n;
}
export function savesKey(gameId) { return "draco_saves_" + gameId; }
export function saveCfgKey(gameId) { return "draco_savecfg_" + gameId; }
export function unlocksKey(gameId) { return "draco_unlocks_" + gameId; }
export function textSpeedKey(gameId) { return "draco_txtspeed_" + gameId; }

export function defaultSaveCfg(game) {
  var s = game && game.scenes && game.scenes.settings && game.scenes.settings.saveSystem;
  if (!s || typeof s !== "object") return { autoEnabled: true, autoSecs: 10 };
  return { autoEnabled: s.autoEnabled !== false, autoSecs: clampSecs(s.autoSecs) };
}
export function loadSaveCfg(game) {
  try {
    var raw = localStorage.getItem(saveCfgKey(game.id));
    if (raw) {
      var c = JSON.parse(raw);
      return { autoEnabled: c.autoEnabled !== false, autoSecs: clampSecs(c.autoSecs) };
    }
  } catch (e) {}
  return defaultSaveCfg(game);
}
export function writeSaveCfg(gameId, cfg) {
  try {
    localStorage.setItem(saveCfgKey(gameId), JSON.stringify({ autoEnabled: !!cfg.autoEnabled, autoSecs: clampSecs(cfg.autoSecs) }));
    return true;
  } catch (e) { return false; }
}
export function loadSaveBox(gameId) {
  var box = { slots: {}, auto: null, quick: null };
  try {
    var raw = localStorage.getItem(savesKey(gameId));
    if (!raw) return box;
    var p = JSON.parse(raw);
    if (p && typeof p === "object") {
      if (p.slots && typeof p.slots === "object") box.slots = p.slots;
      if (p.auto && typeof p.auto === "object") box.auto = p.auto;
      if (p.quick && typeof p.quick === "object") box.quick = p.quick;
    }
  } catch (e) {}
  return box;
}
export function writeSaveBox(gameId, box) {
  try {
    localStorage.setItem(savesKey(gameId), JSON.stringify({
      slots: box.slots || {},
      auto: box.auto || null,
      quick: box.quick || null
    }));
    return true;
  } catch (e) { return false; }
}
export function snapshotSave(game, session) {
  var hist = [];
  try {
    hist = (session.history || []).slice(-120).map(function (h) {
      return { speaker: String(h.speaker || ""), color: String(h.color || ""), text: String(h.text || ""), html: String(h.html || "") };
    });
  } catch (e) { hist = []; }
  return {
    v: 1, gameId: game.id, title: game.title || "Untitled", ver: game.version || "0.0.1",
    savedAt: Date.now(), sceneId: session.sceneId, dlgIdx: session.dlgIdx || 0,
    optGroup: session.optGroup || null, mcName: session.mcName || "",
    vars: (session.vars && typeof session.vars === "object") ? JSON.parse(JSON.stringify(session.vars)) : {},
    guis: Array.isArray(session.guis) ? session.guis.slice(0, 50) : [],
    schemes: (session.schemes && typeof session.schemes === "object") ? JSON.parse(JSON.stringify(session.schemes)) : {},
    bgs: (session.bgs && typeof session.bgs === "object") ? JSON.parse(JSON.stringify(session.bgs)) : {},
    expr: (session.expr && typeof session.expr === "object") ? JSON.parse(JSON.stringify(session.expr)) : {},
    nvlLog: Array.isArray(session.nvlLog) ? session.nvlLog.slice(-24) : [],
    activeBgmId: session.activeBgmId || null,
    sys: (session.sys && typeof session.sys === "object") ? JSON.parse(JSON.stringify(session.sys)) : null,
    history: hist, histKey: session._lastHistKey || null
  };
}
export function saveSize(save) {
  try { return JSON.stringify(save).length; } catch (e) { return 0; }
}
export function saveSizeText(save) { return formatBytes(saveSize(save)); }
export function saveTimeText(save) {
  try { return new Date(save.savedAt).toLocaleString(); } catch (e) { return ""; }
}
export function savePosText(game, save) {
  if (!save) return "";
  try {
    if (Array.isArray(save.history) && save.history.length) {
      var last = save.history[save.history.length - 1];
      var txt = String((last && last.text) || "").replace(/\s+/g, " ").trim();
      var spk = String((last && last.speaker) || "").trim();
      if (txt) {
        var clip = txt.length > 56 ? txt.slice(0, 55) + "..." : txt;
        return spk ? (spk + ": " + clip) : clip;
      }
    }
    var sc = (game && game.scenes)
      ? (game.scenes.dynamic || []).concat(game.scenes.static || []).find(function (x) { return x.id === save.sceneId; })
      : null;
    if (sc && sc.endingTitle) return sc.endingTitle;
    if (sc && sc.cgTitle) return sc.cgTitle;
    if (save.sys && save.sys.day) return "Day " + save.sys.day;
  } catch (e) {}
  return "Saved Story";
}

// Persistent CG Gallery & Ending Tracker per game
export function loadUnlocks(gameId) {
  var out = { cgs: {}, endings: {} };
  try {
    var raw = localStorage.getItem(unlocksKey(gameId));
    if (!raw) return out;
    var p = JSON.parse(raw);
    if (p && typeof p === "object") {
      if (p.cgs && typeof p.cgs === "object") out.cgs = p.cgs;
      if (p.endings && typeof p.endings === "object") out.endings = p.endings;
    }
  } catch (e) {}
  return out;
}
export function writeUnlocks(gameId, data) {
  try {
    localStorage.setItem(unlocksKey(gameId), JSON.stringify({
      cgs: (data && data.cgs) || {},
      endings: (data && data.endings) || {}
    }));
    return true;
  } catch (e) { return false; }
}
export function recordCgUnlock(gameId, sceneId, title, bgId) {
  if (!gameId || !sceneId) return false;
  var u = loadUnlocks(gameId);
  var isNew = !u.cgs[sceneId];
  u.cgs[sceneId] = { sceneId: sceneId, title: title || sceneId, bgId: bgId || null, unlockedAt: (u.cgs[sceneId] && u.cgs[sceneId].unlockedAt) || Date.now() };
  writeUnlocks(gameId, u);
  return isNew;
}
export function recordEndingUnlock(gameId, sceneId, title) {
  if (!gameId || !sceneId || !title) return false;
  var u = loadUnlocks(gameId);
  var isNew = !u.endings[sceneId];
  u.endings[sceneId] = { sceneId: sceneId, title: title, unlockedAt: (u.endings[sceneId] && u.endings[sceneId].unlockedAt) || Date.now() };
  writeUnlocks(gameId, u);
  return isNew;
}

// Text speed multiplier: 0 = instant, 0.5 = slow, 1 = normal, 1.8 = fast
export function loadTextSpeed(game) {
  try {
    var raw = localStorage.getItem(textSpeedKey(game.id));
    if (raw != null && raw !== "") {
      var n = parseFloat(raw);
      if (isFinite(n) && n >= 0 && n <= 3) return n;
    }
  } catch (e) {}
  return 1;
}
export function writeTextSpeed(gameId, val) {
  try {
    var n = parseFloat(val);
    if (!isFinite(n) || n < 0) n = 1;
    if (n > 3) n = 3;
    localStorage.setItem(textSpeedKey(gameId), String(n));
    return true;
  } catch (e) { return false; }
}

export var FONT_MIN = 70;
export var FONT_MAX = 500;
export var FONT_SLIDER_MAX = 160;
export var FONT_DEFAULT = 100;
export function fontKey(gameId) { return "draco_font_" + gameId; }
export function loadFontScale(game) {
  try {
    var raw = localStorage.getItem(fontKey(game.id));
    var n = parseInt(raw);
    if (!isFinite(n)) return 100;
    if (n < FONT_MIN) n = FONT_MIN;
    if (n > FONT_MAX) n = FONT_MAX;
    return n;
  } catch (e) { return 100; }
}
export function writeFontScale(gameId, pct) {
  try {
    var n = parseInt(pct);
    if (!isFinite(n)) n = 100;
    if (n < FONT_MIN) n = FONT_MIN;
    if (n > FONT_MAX) n = FONT_MAX;
    localStorage.setItem(fontKey(gameId), String(n));
    return true;
  } catch (e) { return false; }
}

// Ren'Py-style persistent read/seen line & visited choice memory per game
export function seenKey(gameId) { return "draco_seen_" + gameId; }
export function loadSeenData(gameId) {
  var out = { lines: {}, choices: {} };
  try {
    var raw = localStorage.getItem(seenKey(gameId));
    if (!raw) return out;
    var p = JSON.parse(raw);
    if (p && typeof p === "object") {
      if (p.lines && typeof p.lines === "object") out.lines = p.lines;
      if (p.choices && typeof p.choices === "object") out.choices = p.choices;
    }
  } catch (e) {}
  return out;
}
function writeSeenData(gameId, data) {
  try {
    var lines = data.lines || {};
    var choices = data.choices || {};
    var lKeys = Object.keys(lines);
    if (lKeys.length > 2500) {
      lKeys.slice(0, lKeys.length - 2000).forEach(function (k) { delete lines[k]; });
    }
    var cKeys = Object.keys(choices);
    if (cKeys.length > 800) {
      cKeys.slice(0, cKeys.length - 600).forEach(function (k) { delete choices[k]; });
    }
    localStorage.setItem(seenKey(gameId), JSON.stringify({ lines: lines, choices: choices }));
  } catch (e) {}
}
export function markLineSeen(gameId, sceneId, dlgIdx) {
  if (!gameId || !sceneId) return;
  var d = loadSeenData(gameId);
  var key = sceneId + ":" + (dlgIdx || 0);
  if (d.lines[key]) return;
  d.lines[key] = 1;
  writeSeenData(gameId, d);
}
export function isLineSeen(gameId, sceneId, dlgIdx) {
  if (!gameId || !sceneId) return false;
  var d = loadSeenData(gameId);
  return !!d.lines[sceneId + ":" + (dlgIdx || 0)];
}
export function markChoiceSeen(gameId, groupId, optName) {
  if (!gameId || !groupId) return;
  var d = loadSeenData(gameId);
  var key = groupId + "::" + String(optName || "").slice(0, 80);
  if (d.choices[key]) return;
  d.choices[key] = 1;
  writeSeenData(gameId, d);
}
export function isChoiceSeen(gameId, groupId, optName) {
  if (!gameId || !groupId) return false;
  var d = loadSeenData(gameId);
  return !!d.choices[groupId + "::" + String(optName || "").slice(0, 80)];
}
export function latestSaveOf(gameId) {
  var box = loadSaveBox(gameId);
  var best = null;
  function consider(sv) {
    if (!sv || !sv.savedAt) return;
    if (!best || sv.savedAt > best.savedAt) best = sv;
  }
  SAVE_SLOTS.forEach(function (s) { consider(box.slots[s]); });
  consider(box.auto);
  consider(box.quick);
  return best;
}
