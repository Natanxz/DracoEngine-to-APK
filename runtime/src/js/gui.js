import { assetSrc, applyStyleCode, renderGuiHTML, holderActionList } from "./utils.js";
import { resolveAssetUrl } from "./preload.js";
import { coverMap, clampNum } from "./staticTaps.js";

// Shared Custom GUI + variable model (used by devmode editor and player).
// GUI folders live in game.gui: [{ id, groups: [{ gid, elements: [...] }] }].
// Elements: { eid, kind: "box"|"text"|"image", x, y, w, h (all % of stage,
// x/y = top-left corner), styleCode, text, imageId, action, value, varId,
// ifVar, ifOp, ifVal, thenAction, thenValue, thenVar, elseAction, elseValue, elseVar }.
// Variables live in game.variables: [{ id, value }], value is free-typed
// (string, number, boolean or null).

export var NEW_ACTIONS = ["call_gui", "hide_gui", "hide_all_gui", "if", "change_value", "add_value", "remove_value", "change_expression"];
export var GUI_ONLY_OLD_ACTIONS = ["jump_to_scene", "open_options", "open_save_menu", "open_load_menu", "open_saves", "play_sound", "stop_sound"];
// change_expression swaps a staged character's pose without leaving the
// scene. It makes no sense on static scenes (no staged characters), so the
// static tap / static opened / static option editors filter it out (see
// devmode.js STATIC_HIDDEN_ACTIONS) even though it lives in NEW_ACTIONS.
export var STATIC_HIDDEN_ACTIONS = ["change_expression"];
export var IF_OPS = [">=", ">", "==", "<=", "<"];
// Actions allowed where navigation makes no sense (scene opened,
// dialog opened): everything except open_dialog / jump_to_scene /
// open_options, plus no_action. input_name is offered in the editors through
// AMBIENT_PLUS_NAME (see devmode.js): its OK button carries the follow-up
// navigation target, so it works from opened hooks too.
export var AMBIENT_ACTIONS = ["no_action", "open_save_menu", "open_load_menu", "play_sound", "stop_sound", "change_scheme", "change_bg"].concat(NEW_ACTIONS);

export function isNewAction(a) { return NEW_ACTIONS.indexOf(a) >= 0; }
export function actionNeedsGuiId(a) { return a === "call_gui" || a === "hide_gui"; }
export function actionIsIf(a) { return a === "if"; }
export function actionIsVarOp(a) { return a === "change_value" || a === "add_value" || a === "remove_value"; }
export function actionIsExpr(a) { return a === "change_expression"; }

export function findGui(game, id) {
  if (!game || !id) return null;
  var list = game.gui || [];
  for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
  return null;
}

export function guiIdTaken(game, id) {
  return !!findGui(game, id);
}

// Resolve a GUI image element to a URL. Searches characters, backgrounds, misc.
export function guiImageUrl(game, imageId) {
  if (!game || !imageId || !game.assets) return null;
  var chars = game.assets.characters || [];
  for (var i = 0; i < chars.length; i++) {
    var items = (chars[i] && chars[i].items) || [];
    for (var k = 0; k < items.length; k++) {
      if (items[k] && items[k].id === imageId) return assetSrc(items[k]);
    }
  }
  var bgs = game.assets.backgrounds || [];
  for (var b = 0; b < bgs.length; b++) {
    if (bgs[b] && bgs[b].id === imageId) return assetSrc(bgs[b]);
  }
  var misc = ((game.assets.utils || {}).misc) || [];
  for (var m = 0; m < misc.length; m++) {
    if (misc[m] && misc[m].id === imageId) return assetSrc(misc[m]);
  }
  return null;
}

// True when the element has at least one real tap action. Checks both the
// legacy flat `action` field and the newer ordered `actions` array, so every
// kind (box/text/image) stays tappable after the multi-action migration.
export function guiElHasTap(el) {
  if (!el) return false;
  if (el.action && el.action !== "no_action") return true;
  try {
    return holderActionList(el).some(function (e) { return e && e.action && e.action !== "no_action"; });
  } catch (err) { return false; }
}
export function findGuiEl(game, folderId, eid) {
  var f = findGui(game, folderId);
  if (!f) return null;
  var groups = f.groups || [];
  for (var i = 0; i < groups.length; i++) {
    var els = groups[i].elements || [];
    for (var k = 0; k < els.length; k++) {
      if (els[k] && els[k].eid === eid) return { folder: f, group: groups[i], el: els[k] };
    }
  }
  return null;
}

// Build one GUI element node. ctx: {vars (object map or fn), user (string),
// clickable (bool), onTap (fn)}. Positions are set by the caller.
export function buildGuiEl(el, game, ctx) {
  ctx = ctx || {};
  var d = document.createElement("div");
  d.className = "gui-el gui-kind-" + (el.kind || "box");
  if (el.styleCode) { try { applyStyleCode(d, el.styleCode); } catch (e) {} }
  var resolveVar = null;
  if (typeof ctx.vars === "function") resolveVar = ctx.vars;
  else if (ctx.vars && typeof ctx.vars === "object") {
    (function (map) {
      resolveVar = function (id) {
        return Object.prototype.hasOwnProperty.call(map, id) ? map[id] : null;
      };
    })(ctx.vars);
  }
  if ((el.kind || "box") === "text") {
    var html = "";
    try {
      html = renderGuiHTML(el.text, function () { return ctx.user; }, resolveVar);
    } catch (e) { html = ""; }
    d.innerHTML = html;
  } else if (el.kind === "image") {
    var u = guiImageUrl(game, el.imageId);
    if (u) {
      var im = document.createElement("img");
      im.src = resolveAssetUrl(u);
      im.alt = "";
      im.draggable = false;
      d.appendChild(im);
    }
  }
  if (ctx.clickable && guiElHasTap(el)) {
    d.classList.add("gui-clickable");
    d.addEventListener("click", function (e) {
      try { e.stopPropagation(); } catch (err) {}
      try { if (ctx.onTap) ctx.onTap(el); } catch (err2) {}
    });
  } else {
    d.style.pointerEvents = "none";
  }
  return d;
}

// Flat list of {id, label} image options for pickers.
export function allImageOptions(game) {
  var out = [];
  if (!game || !game.assets) return out;
  (game.assets.characters || []).forEach(function (c) {
    ((c && c.items) || []).forEach(function (it) {
      if (it && it.id) out.push({ id: it.id, label: "Character: " + (c.name || c.id) + " / " + it.id });
    });
  });
  (game.assets.backgrounds || []).forEach(function (b) {
    if (b && b.id) out.push({ id: b.id, label: "Background: " + b.id });
  });
  (((game.assets.utils || {}).misc) || []).forEach(function (x) {
    if (x && x.id) out.push({ id: x.id, label: "Misc: " + x.id });
  });
  return out;
}

function toNum(v) {
  if (typeof v === "number" && isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && isFinite(+v)) return +v;
  return null;
}

export function compareVar(op, a, b) {
  var na = toNum(a);
  var nb = toNum(b);
  if (na != null && nb != null) {
    if (op === ">=") return na >= nb;
    if (op === ">") return na > nb;
    if (op === "==") return na === nb;
    if (op === "<=") return na <= nb;
    if (op === "<") return na < nb;
    return false;
  }
  if (op === "==") return String(a == null ? "null" : a) === String(b == null ? "null" : b);
  return false;
}

// Clear fields that do not belong to the current action.
export function clearActionFields(o, keep) {
  if (!o) return;
  var keepGui = keep === "gui";
  var keepIf = keep === "if";
  var keepVar = keep === "var";
  if (!keepGui && !keepIf && !keepVar) {
    delete o.varId;
    delete o.ifVar; delete o.ifOp; delete o.ifVal;
    delete o.thenAction; delete o.thenValue; delete o.thenVar;
    delete o.elseAction; delete o.elseValue; delete o.elseVar;
  } else {
    if (!keepVar) delete o.varId;
    if (!keepIf) {
      delete o.ifVar; delete o.ifOp; delete o.ifVal;
      delete o.thenAction; delete o.thenValue; delete o.thenVar;
      delete o.elseAction; delete o.elseValue; delete o.elseVar;
    }
  }
}

function num(n, dflt, lo, hi) {
  n = parseFloat(n);
  if (!isFinite(n)) n = dflt;
  return Math.max(lo, Math.min(hi, n));
}

// Element rect in stage px. Elements carrying fx/fy/fw/fh (fractions of the
// BACKGROUND IMAGE, like static taps) map through the same cover math the
// browser uses, so they sit on the same art at any viewport. Legacy elements
// without fractions keep exact stage-% behavior until first edited (a drag,
// resize, numeric edit or layer change writes fractions plus legacy stage
// equivalents for the current view, so old clients keep working).
export function guiFractions(el) {
  el = el || {};
  function f(v) { return (v != null && isFinite(+v)) ? +v : null; }
  return { fx: f(el.fx), fy: f(el.fy), fw: f(el.fw), fh: f(el.fh) };
}
export function guiHasFractions(el) {
  var g = guiFractions(el);
  return g.fx != null && g.fy != null && g.fw != null && g.fh != null;
}
export function guiRectPx(el, sw, sh, iw, ih) {
  sw = Math.max(1, Number(sw) || 0);
  sh = Math.max(1, Number(sh) || 0);
  el = el || {};
  if (!guiHasFractions(el)) {
    return {
      x: num(el.x, 30, 0, 100) / 100 * sw,
      y: num(el.y, 30, 0, 100) / 100 * sh,
      w: Math.max(2, num(el.w, 40, 1, 100) / 100 * sw),
      h: Math.max(2, num(el.h, 20, 1, 100) / 100 * sh)
    };
  }
  if (!(iw > 0) || !(ih > 0)) { iw = sw; ih = sh; }
  var map = coverMap(sw, sh, iw, ih);
  var g = guiFractions(el);
  return {
    x: map.ox + clampNum(g.fx, 0, 100) / 100 * map.dw,
    y: map.oy + clampNum(g.fy, 0, 100) / 100 * map.dh,
    w: Math.max(2, Math.max(0, g.fw) / 100 * map.dw),
    h: Math.max(2, Math.max(0, g.fh) / 100 * map.dh)
  };
}
// Stage-px rect (top-left x/y + w/h) -> image fractions. Used when geometry is
// authored/moved on the current screen, so it anchors to the art from then on.
export function pxToGuiFractions(px, py, pw, ph, sw, sh, iw, ih) {
  sw = Math.max(1, Number(sw) || 0);
  sh = Math.max(1, Number(sh) || 0);
  if (!(iw > 0) || !(ih > 0)) { iw = sw; ih = sh; }
  var map = coverMap(sw, sh, iw, ih);
  return {
    fx: (px - map.ox) / map.dw * 100,
    fy: (py - map.oy) / map.dh * 100,
    fw: pw / map.dw * 100,
    fh: ph / map.dh * 100
  };
}
function round1(n) { return Math.round(n * 10) / 10; }
// Write image fractions plus legacy stage-% equivalents for the current view
// (old clients keep rendering the same picture). r = {x,y,w,h} in stage px.
// Also stamps el.rw (reference stage width): text scales from this width, so
// the authoring view renders 1:1 and every other screen scales proportionally.
export function assignGui(el, r, sw, sh, iw, ih) {
  sw = Math.max(1, Number(sw) || 0);
  sh = Math.max(1, Number(sh) || 0);
  var g = pxToGuiFractions(r.x, r.y, r.w, r.h, sw, sh, iw, ih);
  el.fx = round1(clampNum(g.fx, 0, 100));
  el.fy = round1(clampNum(g.fy, 0, 100));
  el.fw = Math.max(0.1, round1(g.fw));
  el.fh = Math.max(0.1, round1(g.fh));
  el.x = Math.round(clampNum(r.x / sw * 100, 0, 100));
  el.y = Math.round(clampNum(r.y / sh * 100, 0, 100));
  el.w = Math.max(1, round1(r.w / sw * 100));
  el.h = Math.max(1, round1(r.h / sh * 100));
  el.rw = Math.round(effectiveStageWidth(sw, sh));
  return guiRectPx(el, sw, sh, iw, ih);
}

// Base font size of a text element in px: explicit font-size in styleCode, or
// null (caller falls back to the computed size).
function guiBaseFontPx(el) {
  var m = String((el && el.styleCode) || "").match(/font-size\s*:\s*([\d.]+)\s*px/i);
  if (m && isFinite(+m[1]) && +m[1] > 0) return +m[1];
  return null;
}
// Scale a text element's font with the stage width. Elements authored before
// this (no el.rw) render pixel-identical until re-saved; afterwards the edit
// view stays 1:1 and every other screen scales proportionally, so fixed px
// sizes look the same fraction of the stage on mobile and desktop.
// Unified 16:9 effective stage width & scale so text, dialog boxes, buttons, and
// Custom UI keep consistent visual proportions across mobile portrait, mobile
// landscape, DevMode preview, and desktop fullscreen.
export function effectiveStageWidth(sw, sh) {
  sw = Math.max(1, Number(sw) || 0);
  sh = Math.max(1, Number(sh) || 0);
  if (sh > 1) return Math.min(sw, sh * (16 / 9));
  return sw;
}
export function stageRefScale(stageEl) {
  // Inside the unified 1280x720 virtual stage canvas, CSS transform handles
  // all viewport scaling uniformly, so logical typography stays 1:1.
  if (stageEl && stageEl.classList && stageEl.classList.contains("vn-stage-canvas")) return 1;
  if (!stageEl) return 1;
  var sw = stageEl.clientWidth || window.innerWidth || 1280;
  var sh = stageEl.clientHeight || window.innerHeight || 720;
  var eff = effectiveStageWidth(sw, sh);
  return Math.max(0.65, Math.min(1.25, eff / 1280));
}
export function applyGuiFontScale(d, el, sw, sh) {
  if (!d || !el || (el.kind || "box") !== "text") return;
  var eff = effectiveStageWidth(sw || 1280, sh || 720);
  if (d._guiBaseFs == null) {
    var base = guiBaseFontPx(el);
    if (!(base > 0)) {
      try { base = parseFloat(getComputedStyle(d).fontSize) || 0; } catch (e) { base = 0; }
    }
    d._guiBaseFs = base > 0 ? base : 18;
  }
  var rw = (el.rw != null && isFinite(+el.rw) && +el.rw > 0) ? +el.rw : 1280;
  var s = Math.max(0.5, Math.min(2.2, eff / rw));
  try { d.style.fontSize = (Math.max(10, Math.round(d._guiBaseFs * s * 10) / 10)) + "px"; } catch (e) {}
}
