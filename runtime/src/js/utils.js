export function uid(prefix) {
  return (prefix || "id") + "_" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}
export function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
export function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
export async function sha256Hex(text) {
  var data = new TextEncoder().encode(text);
  var buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
}
// Password-grade KDF over native WebCrypto (no dependency). Slow by design:
// ~100k SHA-256 iterations, 256-bit output as hex.
export async function pbkdf2Hex(password, salt, iterations) {
  var enc = new TextEncoder();
  var key = await crypto.subtle.importKey("raw", enc.encode(String(password || "")), "PBKDF2", false, ["deriveBits"]);
  var bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: enc.encode(String(salt || "")), iterations: iterations || 100000, hash: "SHA-256" }, key, 256);
  return Array.from(new Uint8Array(bits)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
}
export function fileToDataUrl(file) {
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () { resolve(r.result); };
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}
export function dataUrlBytes(u) {
  if (!u || typeof u !== "string") return 0;
  var i = u.indexOf(",");
  var b64 = i >= 0 ? u.slice(i + 1) : u;
  return Math.floor(b64.length * 0.75);
}
export function isImageDataUrl(u) { return typeof u === "string" && u.indexOf("data:image/") === 0; }
export function isGifDataUrl(u) { return typeof u === "string" && u.indexOf("data:image/gif") === 0; }
export function isVideoDataUrl(u) { return typeof u === "string" && u.indexOf("data:video") === 0; }
export function isHttpUrl(u) { return typeof u === "string" && /^https?:\/\//i.test(u); }
export function assetSrc(a) {
  if (!a) return null;
  if (typeof a === "string") return a || null;
  var u = a.url || a.dataUrl;
  // Defensive: some stored assets carry String OBJECTS (typeof "object")
  // which pass rendering (DOM coerces) but fail every typeof check.
  if (u != null && typeof u !== "string") {
    try { u = String(u); } catch (e) { return null; }
  }
  return u || null;
}
export function parseStyleClass(code) {
  var m = String(code || "").match(/\.([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}
export function resolveSpeakerName(game, dlg, playerName) {
  var st = (game && game.scenes && game.scenes.settings) || {};
  var mode = (dlg && dlg.speakerMode) || "custom";
  if (mode === "user") {
    if (st.builtInMC === false) return playerName || "???";
    return st.mcName || "???";
  }
  if (mode === "char" && dlg && dlg.speakerCharId) {
    var chs = (game.assets && game.assets.characters) || [];
    for (var i = 0; i < chs.length; i++) {
      if (chs[i].id === dlg.speakerCharId) return chs[i].name || chs[i].id;
    }
    return (dlg && dlg.speaker) || "???";
  }
  return (dlg && dlg.speaker) || "???";
}
export function resolveUserName(game, playerName) {
  var st = (game && game.scenes && game.scenes.settings) || {};
  if (st.builtInMC === false) return playerName || "???";
  return st.mcName || "???";
}
export function renderUserText(game, text, playerName, vars) {
  var name = resolveUserName(game, playerName);
  var out = String(text == null ? "" : text).split("{{user}}").join(name);
  return replaceVars(out, vars);
}
export function stringifyVar(v) {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  return String(v);
}
// Free-typed variable value: "null" -> null, "true"/"false" -> boolean,
// numeric text -> number, anything else stays a string.
export function parseVarValue(s) {
  var t = String(s == null ? "" : s);
  var low = t.trim().toLowerCase();
  if (low === "null" || low === "") return null;
  if (low === "true") return true;
  if (low === "false") return false;
  if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t.trim())) return parseFloat(t);
  return t;
}
export function replaceVars(text, vars) {
  var out = String(text == null ? "" : text);
  if (out.indexOf("{{var:") < 0) return out;
  var resolve = null;
  if (typeof vars === "function") resolve = vars;
  else if (vars && typeof vars === "object") resolve = function (id) { return Object.prototype.hasOwnProperty.call(vars, id) ? vars[id] : null; };
  else return out.split(/{{var:[A-Za-z0-9_]+}}/).join("null");
  return out.replace(/{{var:([A-Za-z0-9_]+)}}/g, function (m, id) {
    var v = null;
    try { v = resolve(id); } catch (e) { v = null; }
    return stringifyVar(v);
  });
}
// Rich GUI text -> safe HTML. Supports *bold*, _italic_,
// <color:red / #ff0 / rgb(255,0,0)>..</color> (also `=`, spaces, any case),
// {{user}} and {{var:id}}. resolveUser/resolveVar return plain strings.
// Whitelisted color values only: the match lands inside style="color:...",
// so anything outside hex / named / rgb()/hsl() functional notation is
// rejected (the tag is left as literal text so the author sees it).
function sanitizeColorValue(v) {
  var s = String(v == null ? "" : v).trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  if (/^[a-zA-Z]{1,24}$/.test(s)) return s; // red, lightblue, ...
  if (/^(rgb|rgba|hsl|hsla)\(\s*[\d\s.,\/%]+\s*\)$/i.test(s)) return s;
  return null;
}
function applyRichMarkup(escHtml) {
  var out = String(escHtml == null ? "" : escHtml);
  // Forgiving color tag: <color:red>, <color = #ff0>, <COLOR:...>, spaces
  // allowed, case-insensitive. Invalid values stay literal (visible hint).
  out = out.replace(/&lt;color\s*[:=]\s*([^&]*?)&gt;([\s\S]*?)&lt;\/color\s*&gt;/gi, function (m, val, inner) {
    var c = sanitizeColorValue(val);
    if (!c) return m;
    return '<span style="color:' + c + '">' + inner + "</span>";
  });
  out = out.replace(/\*([^*\n]+)\*/g, "<b>$1</b>");
  out = out.replace(/_([^_\n]+)_/g, "<i>$1</i>");
  out = String(out).replace(/\r\n?/g, "\n").replace(/\n/g, "<br>");
  return out;
}
export function renderGuiHTML(text, resolveUser, resolveVar) {
  var out = esc(text == null ? "" : text);
  try {
    if (out.indexOf("{{user}}") >= 0) {
      var nm = "";
      try { nm = resolveUser ? resolveUser() : "???"; } catch (e) { nm = "???"; }
      out = out.split("{{user}}").join(esc(nm == null || nm === "" ? "???" : nm));
    }
  } catch (e) {}
  out = replaceVars(out, function (id) {
    var v = null;
    try { v = resolveVar ? resolveVar(id) : null; } catch (e) { v = null; }
    // Escape: values land in HTML, and the raw source was already escaped.
    return esc(stringifyVar(v));
  });
  return applyRichMarkup(out);
}
// Already-resolved plain dialog text -> safe HTML (log fallback for old
// saves that only stored plain text). Applies the same *bold* _italic_
// <color> + line-break markup as dialogs.
export function renderRichPlain(plainText) {
  return applyRichMarkup(esc(plainText == null ? "" : plainText));
}
// Visible-character length of rich HTML (tags are zero-width, entities count
// as one). Used to drive the tag-aware dialog typewriter.
export function richVisibleLength(html) {
  var s = String(html == null ? "" : html);
  var n = 0, i = 0, L = s.length;
  while (i < L) {
    var ch = s[i];
    if (ch === "<") {
      var gt = s.indexOf(">", i);
      if (gt < 0) break;
      i = gt + 1;
    } else if (ch === "&") {
      var semi = s.indexOf(";", i);
      if (semi >= 0 && semi - i <= 12) { n++; i = semi + 1; }
      else { n++; i++; }
    } else {
      n++; i++;
    }
  }
  return n;
}
// Prefix of rich HTML holding the first n visible characters. Tags met along
// the way are kept (unclosed ones auto-closed); entities stay whole.
export function richSlice(html, n) {
  var s = String(html == null ? "" : html);
  n = Math.max(0, Math.floor(+n) || 0);
  var out = "", stack = [], i = 0, L = s.length, seen = 0;
  while (i < L) {
    var ch = s[i];
    if (ch === "<") {
      var gt = s.indexOf(">", i);
      if (gt < 0) break;
      var tag = s.slice(i, gt + 1);
      out += tag;
      var m = tag.match(/^<\/?([a-zA-Z][a-zA-Z0-9]*)/);
      if (m) {
        var nm = m[1].toLowerCase();
        var closing = tag.charAt(1) === "/";
        var selfClose = /\/>$/.test(tag) || nm === "br" || nm === "hr" || nm === "img";
        if (!closing && !selfClose) stack.push(nm);
        else if (closing && stack.length && stack[stack.length - 1] === nm) stack.pop();
      }
      i = gt + 1;
    } else if (ch === "&") {
      if (seen >= n) break;
      var semi2 = s.indexOf(";", i);
      if (semi2 >= 0 && semi2 - i <= 12) { out += s.slice(i, semi2 + 1); seen++; i = semi2 + 1; }
      else { out += ch; seen++; i++; }
    } else {
      if (seen >= n) break;
      out += ch; seen++; i++;
    }
  }
  for (var k = stack.length - 1; k >= 0; k--) out += "</" + stack[k] + ">";
  return out;
}
// Make sure old/new games carry the GUI + variables + misc shape.
// Returns true when something was added.
export function ensureGameShape(g) {
  if (!g || typeof g !== "object") return false;
  var changed = false;
  if (!g.scenes || typeof g.scenes !== "object") { g.scenes = { dynamic: [], static: [], settings: {} }; changed = true; }
  if (!Array.isArray(g.scenes.dynamic)) { g.scenes.dynamic = []; changed = true; }
  if (!Array.isArray(g.scenes.static)) { g.scenes.static = []; changed = true; }
  g.scenes.dynamic = g.scenes.dynamic.filter(function (sc) { return sc && typeof sc === "object"; });
  g.scenes.dynamic.forEach(function (sc) {
    if (!sc.kind) { sc.kind = "dynamic"; changed = true; }
    if (!Array.isArray(sc.dialogs)) { sc.dialogs = []; changed = true; }
    if (!Array.isArray(sc.optionsGroups)) { sc.optionsGroups = []; changed = true; }
    sc.optionsGroups.forEach(function (og) { if (og && !Array.isArray(og.options)) { og.options = []; changed = true; } });
    if (!Array.isArray(sc.schemes)) { sc.schemes = []; changed = true; }
    if (!Array.isArray(sc.charSlots)) { sc.charSlots = []; changed = true; }
  });
  g.scenes.static = g.scenes.static.filter(function (sc) { return sc && typeof sc === "object"; });
  g.scenes.static.forEach(function (sc) {
    if (!sc.kind) { sc.kind = "static"; changed = true; }
    if (!Array.isArray(sc.taps)) { sc.taps = []; changed = true; }
  });
  if (!g.assets || typeof g.assets !== "object") { g.assets = { characters: [], backgrounds: [], utils: {} }; changed = true; }
  if (!Array.isArray(g.assets.characters)) { g.assets.characters = []; changed = true; }
  if (!Array.isArray(g.assets.backgrounds)) { g.assets.backgrounds = []; changed = true; }
  var u = g.assets.utils;
  if (!u || typeof u !== "object") { u = {}; g.assets.utils = u; changed = true; }
  ["buttons", "dialogs", "sounds", "misc"].forEach(function (k) {
    if (!Array.isArray(u[k])) { u[k] = []; changed = true; }
  });
  if (!Array.isArray(g.gui)) { g.gui = []; changed = true; }
  if (!Array.isArray(g.variables)) { g.variables = []; changed = true; }
  return changed;
}
export function storedMcName(gameId) {
  try { return localStorage.getItem("draco_mc_" + gameId) || ""; } catch (e) { return ""; }
}
export function findInputNameAction(game) {
  if (!game || !game.scenes) return null;
  function branchInList(list, mkRef) {
    var arr = list || [];
    for (var i = 0; i < arr.length; i++) {
      var e = arr[i];
      if (!e) continue;
      if (e.action === "if" && (e.thenAction === "input_name" || e.elseAction === "input_name")) {
        return mkRef(i, e.thenAction === "input_name" ? "then" : "else");
      }
    }
    return null;
  }
  function has(o) {
    if (!o) return false;
    if (o.action === "input_name") return true;
    return (o.actions || []).some(function (e) { return e && e.action === "input_name"; });
  }
  function hasInList(list) {
    return (list || []).some(function (e) { return e && e.action === "input_name"; });
  }
  var dyn = game.scenes.dynamic || [];
  for (var i = 0; i < dyn.length; i++) {
    var dlgs = dyn[i].dialogs || [];
    for (var k = 0; k < dlgs.length; k++) {
      if (has(dlgs[k])) return { kind: "dialog", sceneId: dyn[i].id, id: dlgs[k].id };
      var brD = branchInList(holderActionList(dlgs[k]), function (idx, side) { return { kind: "branch", in: "dialog", sceneId: dyn[i].id, id: dlgs[k].id, index: idx, side: side }; });
      if (brD) return brD;
      if (hasInList(dlgs[k].openActions)) return { kind: "dialogOpen", sceneId: dyn[i].id, id: dlgs[k].id };
      brD = branchInList(dlgs[k].openActions, function (idx, side) { return { kind: "branch", in: "dialogOpen", sceneId: dyn[i].id, id: dlgs[k].id, index: idx, side: side }; });
      if (brD) return brD;
    }
    var groups = dyn[i].optionsGroups || [];
    for (var gi = 0; gi < groups.length; gi++) {
      var opts = groups[gi].options || [];
      for (var oi = 0; oi < opts.length; oi++) {
        if (has(opts[oi])) return { kind: "option", sceneId: dyn[i].id, groupId: groups[gi].id, index: oi, name: opts[oi].name };
        var brO = branchInList(holderActionList(opts[oi]), function (idx, side) { return { kind: "branch", in: "option", sceneId: dyn[i].id, groupId: groups[gi].id, index: oi, side: side }; });
        if (brO) return brO;
      }
    }
    if (hasInList(dyn[i].openActions)) return { kind: "sceneOpen", sceneId: dyn[i].id };
    var brS = branchInList(dyn[i].openActions, function (idx, side) { return { kind: "branch", in: "sceneOpen", sceneId: dyn[i].id, index: idx, side: side }; });
    if (brS) return brS;
  }
  var stat = game.scenes.static || [];
  for (var s = 0; s < stat.length; s++) {
    var sg = stat[s].optionsGroups || [];
    for (var gj = 0; gj < sg.length; gj++) {
      var so = sg[gj].options || [];
      for (var oj = 0; oj < so.length; oj++) {
        if (has(so[oj])) return { kind: "option", sceneId: stat[s].id, groupId: sg[gj].id, index: oj, name: so[oj].name };
        var brSO = branchInList(holderActionList(so[oj]), function (idx, side) { return { kind: "branch", in: "option", sceneId: stat[s].id, groupId: sg[gj].id, index: oj, side: side }; });
        if (brSO) return brSO;
      }
    }
    var taps = stat[s].taps || [];
    for (var t = 0; t < taps.length; t++) {
      if (has(taps[t])) return { kind: "tap", sceneId: stat[s].id, id: taps[t].id };
      var brT = branchInList(holderActionList(taps[t]), function (idx, side) { return { kind: "branch", in: "tap", sceneId: stat[s].id, id: taps[t].id, index: idx, side: side }; });
      if (brT) return brT;
    }
    if (hasInList(stat[s].openActions)) return { kind: "sceneOpen", sceneId: stat[s].id };
    var brSS = branchInList(stat[s].openActions, function (idx, side) { return { kind: "branch", in: "sceneOpen", sceneId: stat[s].id, index: idx, side: side }; });
    if (brSS) return brSS;
  }
  var folders = game.gui || [];
  for (var f = 0; f < folders.length; f++) {
    var grps = folders[f].groups || [];
    for (var g2 = 0; g2 < grps.length; g2++) {
      var els = grps[g2].elements || [];
      for (var ei = 0; ei < els.length; ei++) {
        if (has(els[ei])) return { kind: "gui", folderId: folders[f].id, gid: grps[g2].gid, eid: els[ei].eid };
        var brG = branchInList(holderActionList(els[ei]), function (idx, side) { return { kind: "branch", in: "gui", folderId: folders[f].id, gid: grps[g2].gid, eid: els[ei].eid, index: idx, side: side }; });
        if (brG) return brG;
      }
    }
  }
  return null;
}
export function describeInputNameRef(ref) {
  if (!ref) return "";
  if (ref.kind === "branch") {
    var where = ref.in === "dialog" ? "dialog " + ref.id + " (" + ref.sceneId + ")"
      : ref.in === "dialogOpen" ? "dialog " + ref.id + " On Opened (" + ref.sceneId + ")"
      : ref.in === "option" ? "option " + (ref.name || ("#" + ((ref.index || 0) + 1))) + " in " + ref.groupId + " (" + ref.sceneId + ")"
      : ref.in === "tap" ? "tap " + ref.id + " (" + ref.sceneId + ")"
      : ref.in === "sceneOpen" ? "scene " + ref.sceneId + " On Opened"
      : "GUI element " + (ref.eid || "?");
    return "if-branch (" + (ref.side || "then") + ") in " + where;
  }
  if (ref.kind === "dialog") return "dialog " + ref.id + " (" + ref.sceneId + ")";
  if (ref.kind === "dialogOpen") return "dialog " + ref.id + " On Opened (" + ref.sceneId + ")";
  if (ref.kind === "tap") return "tap " + ref.id + " (" + ref.sceneId + ")";
  if (ref.kind === "sceneOpen") return "scene " + ref.sceneId + " On Opened";
  if (ref.kind === "gui") return "GUI element " + ref.eid + " (" + ref.folderId + "/" + ref.gid + ")";
  return "option " + (ref.name || ("#" + (ref.index + 1))) + " in " + ref.groupId + " (" + ref.sceneId + ")";
}
// ---- Multiple-action lists ----
// Every action holder (dialog tap, option, static tap, GUI element, dialog
// opened, scene opened) carries an ordered `actions` array. Each entry mirrors
// the old flat fields: {action, value, ifVar, ifOp, ifVal, thenAction,
// thenValue, elseAction, elseValue, varId}. Old games with flat fields are
// normalized on read, so nothing breaks.
var ACTION_ENTRY_KEYS = ["action", "value", "ifVar", "ifOp", "ifVal", "thenAction", "thenValue", "elseAction", "elseValue", "varId", "thenPrompt", "thenOkAction", "thenStyleId", "elsePrompt", "elseOkAction", "elseStyleId"];
export function cloneActionEntry(e) {
  var o = {};
  e = e || {};
  ACTION_ENTRY_KEYS.forEach(function (k) { if (e[k] !== undefined) o[k] = e[k]; });
  if (!o.action) o.action = "no_action";
  return o;
}
export function holderActionList(h) {
  if (!h) return [];
  if (Array.isArray(h.actions)) return h.actions.filter(function (e) { return e && typeof e === "object"; }).map(cloneActionEntry);
  if (h.action == null && h.value == null) return [];
  var e = { action: h.action || "no_action", value: h.value == null ? "" : h.value };
  ["ifVar", "ifOp", "ifVal", "thenAction", "thenValue", "elseAction", "elseValue", "varId"].forEach(function (k) { if (h[k] !== undefined) e[k] = h[k]; });
  return [e];
}
export function actionEntrySummary(e) {
  e = e || {};
  var a = e.action || "no_action";
  if (a === "no_action") return "no_action";
  var v = e.value == null ? "" : String(e.value);
  return v ? a + " -> " + v : a;
}
export function actionListSummary(h) {
  var list = holderActionList(h);
  if (!list.length) return "no_action";
  var s = actionEntrySummary(list[0]);
  if (list.length > 1) s += " (+" + (list.length - 1) + " more)";
  return s;
}
export function holderHasInputName(h) {
  return holderActionList(h).some(function (e) {
    return e.action === "input_name" || (e.action === "if" && (e.thenAction === "input_name" || e.elseAction === "input_name"));
  });
}
// Count input_name uses in an action list, including then/else branches.
export function countInputNameEntries(list) {
  var n = 0;
  (list || []).forEach(function (e) {
    if (!e) return;
    if (e.action === "input_name") n++;
    else if (e.action === "if" && (e.thenAction === "input_name" || e.elseAction === "input_name")) n++;
  });
  return n;
}
export function stripLegacyActionFields(h) {
  if (!h) return;
  ACTION_ENTRY_KEYS.forEach(function (k) { delete h[k]; });
}
// Replace every input_name entry with `def` (keeps position). Branch
// then/else input_names reset to no_action. Returns count.
// Accepts an action holder (with .actions / .action) or a raw entries array.
export function stripInputNameEntries(h, def) {
  if (!h) return 0;
  function stripBranch(e) {
    var m = 0;
    if (e && e.action === "if") {
      if (e.thenAction === "input_name") { e.thenAction = "no_action"; m++; }
      if (e.elseAction === "input_name") { e.elseAction = "no_action"; m++; }
    }
    return m;
  }
  if (Array.isArray(h)) {
    var m = 0;
    h.forEach(function (e) {
      if (e && e.action === "input_name") { e.action = def; m++; }
      m += stripBranch(e);
    });
    return m;
  }
  var n = 0;
  if (Array.isArray(h.actions)) {
    h.actions.forEach(function (e) {
      if (e && e.action === "input_name") { e.action = def; n++; }
      n += stripBranch(e);
    });
  } else if (h.action === "input_name") {
    h.action = def; n++;
  } else if (h.action === "if") {
    n += stripBranch(h);
  }
  if (n && !holderHasInputName(h)) { delete h.inputPrompt; delete h.inputStyleId; delete h.inputOkAction; }
  return n;
}
export function slotPoseId(slot) {
  if (typeof slot === "string") return slot || null;
  if (slot && typeof slot === "object") return slot.id || null;
  return null;
}
export function slotFlip(slot) {
  return !!(slot && typeof slot === "object" && slot.flip);
}
export function inputNameReplacement(o, allowOpenDialog) {
  var act = (o && o.inputOkAction) || (allowOpenDialog ? "open_dialog" : "jump_to_scene");
  if (!allowOpenDialog && act === "open_dialog") act = "jump_to_scene";
  return act;
}
export function forceInputNameToDefault(game) {
  if (!game || !game.scenes) return 0;
  var n = 0;
  function clearPromptFields(h) {
    if (!h || typeof h !== "object" || Array.isArray(h)) return;
    if (!holderHasInputName(h) && !countInputNameEntries(h.openActions || [])) {
      delete h.inputPrompt; delete h.inputStyleId; delete h.inputOkAction;
    }
  }
  (game.scenes.dynamic || []).forEach(function (sc) {
    (sc.dialogs || []).forEach(function (d) {
      n += stripInputNameEntries(d, "open_dialog");
      n += stripInputNameEntries(d.openActions || [], "no_action");
      clearPromptFields(d);
    });
    (sc.optionsGroups || []).forEach(function (grp) { (grp.options || []).forEach(function (o) { n += stripInputNameEntries(o, "open_dialog"); }); });
    (sc.taps || []).forEach(function (t) { n += stripInputNameEntries(t, "jump_to_scene"); });
    n += stripInputNameEntries(sc.openActions || [], "no_action");
    clearPromptFields(sc);
  });
  (game.scenes.static || []).forEach(function (sc) {
    (sc.optionsGroups || []).forEach(function (grp) { (grp.options || []).forEach(function (o) { n += stripInputNameEntries(o, "jump_to_scene"); }); });
    (sc.taps || []).forEach(function (t) { n += stripInputNameEntries(t, "jump_to_scene"); });
    n += stripInputNameEntries(sc.openActions || [], "no_action");
    clearPromptFields(sc);
  });
  (game.gui || []).forEach(function (f) {
    ((f && f.groups) || []).forEach(function (gr) {
      ((gr && gr.elements) || []).forEach(function (el) { n += stripInputNameEntries(el, "no_action"); });
    });
  });
  return n;
}
export function setStoredMcName(gameId, name) {
  try { localStorage.setItem("draco_mc_" + gameId, String(name || "")); } catch (e) {}
}
function applyDeclarations(el, decl) {
  decl = String(decl || "").trim();
  if (!decl) return;
  if (decl.charAt(decl.length - 1) !== ";") decl += ";";
  try { el.style.cssText += (el.style.cssText && !/;\s*$/.test(el.style.cssText) ? ";" : "") + decl; } catch (e) {}
}
// Scan for top-level {...} blocks. String-aware (quotes/escapes skipped) so
// braces inside strings don't count. Returns [{ prelude, inner }].
function topLevelCssBlocks(s) {
  var blocks = [];
  var i = 0, n = s.length;
  while (i < n) {
    var open = s.indexOf("{", i);
    if (open < 0) break;
    var prelude = s.slice(i, open);
    var depth = 0, k = open, quote = null;
    for (; k < n; k++) {
      var ch = s[k];
      if (quote) {
        if (ch === "\\") { k++; continue; }
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    if (depth !== 0) break; // unbalanced tail: ignore the rest
    blocks.push({ prelude: prelude, inner: s.slice(open + 1, k) });
    i = k + 1;
  }
  return blocks;
}
// AI sometimes returns JS-object style with commas ending each line
// ({ background: ..., padding: ..., }) instead of CSS semicolons — browsers
// drop every such declaration, so the preview (and game) shows nothing.
// Commas INSIDE values (rgba(), gradients, font stacks, multi-shadow lists)
// are legal and must stay: only a comma that ends a line right before the
// next `prop:` is a separator. Convert those to semicolons.
function commasToSemicolons(s) {
  return String(s || "")
    .replace(/,(?=[ \t]*\n[ \t]*[A-Za-z-][A-Za-z0-9-]*[ \t]*:)/g, ";")
    .replace(/,[ \t]*$/, "");
}
// Keep only top-level `prop: value;` declarations: strip nested {...} rules
// (hover/media/keyframe steps) plus their selector/at-prelude. Inline styles
// cannot hold nested rules, and a nested block would eat following declarations.
// Also converts JS-object comma separators to semicolons (see above).
function topLevelDeclarations(inner) {
  var out = "";
  var n = inner.length;
  var segStart = 0;
  var depth = 0, quote = null;
  for (var i = 0; i < n; i++) {
    var ch = inner[i];
    if (quote) {
      if (ch === "\\") { i++; continue; }
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "{") {
      if (depth === 0) {
        var seg = inner.slice(segStart, i);
        var semi = seg.lastIndexOf(";");
        out += semi >= 0 ? seg.slice(0, semi + 1) : "";
      }
      depth++;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
      if (depth === 0) segStart = i + 1;
    }
  }
  if (depth === 0) out += inner.slice(segStart);
  return commasToSemicolons(out);
}
function stripCssFences(s) {
  return String(s || "").replace(/```[a-zA-Z]*\s*|```/g, "").trim();
}
// Robust first-usable-CSS extractor shared by every AI style generator.
// AI often adds hover states, @media/@keyframes, or markdown fences: the old
// first-{...} regex grabbed the nested fragment (or a keyframe step) and the
// real style was silently lost. This skips @-rules, unwraps one selector, and
// returns a clean classless block (or "" when nothing usable exists).
export function extractCssBlock(raw) {
  var s = stripCssFences(raw);
  if (!s) return "";
  var blocks = topLevelCssBlocks(s);
  for (var b = 0; b < blocks.length; b++) {
    var pre = blocks[b].prelude.trim();
    if (/^@/.test(pre)) continue;
    var inner = topLevelDeclarations(blocks[b].inner).trim();
    if (inner && /[a-zA-Z-]+\s*:/.test(inner)) return "{\n" + inner + "\n}";
  }
  var bare = topLevelDeclarations(s).trim();
  if (bare && bare.indexOf("{") < 0 && /[a-zA-Z-]+\s*[,;]/.test(bare)) return "{\n" + bare + "\n}";
  return "";
}
export function applyStyleCode(el, code) {
  if (!el || !code) return null;
  var s = stripCssFences(code);
  if (!s) return null;
  var cls = null;
  var decl = "";
  var blocks = topLevelCssBlocks(s);
  for (var b = 0; b < blocks.length; b++) {
    var pre = blocks[b].prelude.trim();
    if (/^@/.test(pre)) continue;
    var m = pre.match(/^\.([A-Za-z0-9_-]+)$/);
    if (m) cls = m[1];
    decl = topLevelDeclarations(blocks[b].inner);
    break;
  }
  if (!decl) {
    var bare = topLevelDeclarations(s);
    if (bare.indexOf("{") < 0 && /[a-zA-Z-]+\s*:/.test(bare)) decl = bare;
    else return cls;
  }
  if (cls) { try { el.classList.add(cls); } catch (e) {} }
  applyDeclarations(el, decl);
  return cls;
}
export function injectAssetStyles(game) {
  if (!game || !game.assets) return;
  var parts = [];
  (game.assets.backgrounds || []).forEach(function (a) { if (a.styleCode) parts.push(a.styleCode); });
  ((game.assets.utils && game.assets.utils.buttons) || []).forEach(function (a) { if (a.styleCode) parts.push(a.styleCode); });
  ((game.assets.utils && game.assets.utils.dialogs) || []).forEach(function (a) { if (a.styleCode) parts.push(a.styleCode); });
  if (!parts.length) return;
  var css = parts.join("\n");
  var el = document.getElementById("dracoAssetStyles");
  if (!el) {
    el = document.createElement("style");
    el.id = "dracoAssetStyles";
    document.head.appendChild(el);
  }
  if (el.textContent !== css) el.textContent = css;
}
export function assetIsVideo(a, src) {  if (a && (a.kind === "video" || a.type === "video")) return true;
  var u = src || assetSrc(a);
  if (!u || typeof u !== "string") return false;
  if (u.indexOf("data:video") === 0) return true;
  return /\.(mp4|webm|ogg|ogv|mov|m4v)(\?|#|$)/i.test(u);
}
function loadImageEl(src) {
  return new Promise(function (resolve, reject) {
    var img = new Image();
    img.onload = function () { resolve(img); };
    img.onerror = reject;
    img.src = src;
  });
}
export async function downscaleDataUrl(dataUrl, maxDim, quality) {
  maxDim = maxDim || 1280;
  quality = quality == null ? 0.82 : quality;
  if (!isImageDataUrl(dataUrl) || isGifDataUrl(dataUrl)) return dataUrl;
  var wasPng = dataUrl.indexOf("data:image/png") === 0;
  var img;
  try {
    if (window.createImageBitmap) {
      var res = await fetch(dataUrl);
      var blob = await res.blob();
      img = await createImageBitmap(blob);
    } else {
      img = await loadImageEl(dataUrl);
    }
  } catch (e) { return dataUrl; }
  var w = img.width || img.naturalWidth;
  var h = img.height || img.naturalHeight;
  if (!w || !h) { if (img.close) img.close(); return dataUrl; }
  var scale = Math.min(1, maxDim / Math.max(w, h));
  if (scale >= 1 && dataUrlBytes(dataUrl) < 400 * 1024) { if (img.close) img.close(); return dataUrl; }
  var nw = Math.max(1, Math.round(w * scale));
  var nh = Math.max(1, Math.round(h * scale));
  var cv = document.createElement("canvas");
  cv.width = nw; cv.height = nh;
  var ctx = cv.getContext("2d");
  try { ctx.drawImage(img, 0, 0, nw, nh); } catch (e) { if (img.close) img.close(); return dataUrl; }
  if (img.close) img.close();
  try {
    if (wasPng) return cv.toDataURL("image/png");
    return cv.toDataURL("image/jpeg", quality);
  } catch (e) { return dataUrl; }
}
export async function processImageFile(file, maxDim, quality) {
  maxDim = maxDim || 1280;
  quality = quality == null ? 0.82 : quality;
  if (!file) return null;
  if (file.type === "image/gif") {
    if (file.size > 6 * 1024 * 1024) throw new Error("GIF too large (max 6 MB)");
    return await fileToDataUrl(file);
  }
  if (file.type && file.type.indexOf("image/") === 0) {
    var raw = await fileToDataUrl(file);
    return await downscaleDataUrl(raw, maxDim, quality);
  }
  return await fileToDataUrl(file);
}
export function calcGameSize(game) {
  try {
    var s = JSON.stringify({ a: game.assets || {}, s: game.scenes || {} }).length;
    if (s < 1024) return s + " B";
    if (s < 1024 * 1024) return (s / 1024).toFixed(1) + " KB";
    return (s / (1024 * 1024)).toFixed(2) + " MB";
  } catch (e) { return "0 B"; }
}
export function calcGameBytes(game) {
  try { return JSON.stringify({ a: game.assets || {}, s: game.scenes || {} }).length; }
  catch (e) { return 0; }
}
export function todayISO() { return new Date().toISOString(); }
export function fmtDate(iso) {
  try { return new Date(iso).toLocaleString(); } catch (e) { return ""; }
}
export function downloadTextFile(name, text, mime) {
  var blob = new Blob([text], { type: mime || "application/json" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
}
export function safeGameName(title) {
  return String(title || "game").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "game";
}
export var TAG_SUGGESTIONS = ["Fantasy", "Romance", "Horror", "Comedy", "Drama", "Sci-Fi", "Mystery", "Adventure", "Slice of Life", "Action", "Thriller", "School"];
export function faviconForUrl(u) {
  try {
    var host = new URL(u).hostname;
    return "https://www.google.com/s2/favicons?domain=" + encodeURIComponent(host) + "&sz=32";
  } catch (e) { return "src/asset/favicon.png"; }
}
