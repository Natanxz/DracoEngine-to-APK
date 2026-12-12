// Full Visual Novel Game Systems Engine (DracoEngine Xenon v4.0):
//   1. Interactive World Map (3 render modes: fullscreen, popup, custom; styled pins + icons + fonts; extra clickable images/buttons/boxes; direct drag-on-stage in Studio)
//   2. Visual Title Screen Designer (direct drag/style on stage in Studio)
//   3. Global Event Triggers (manual, on_scene_enter, on_var_change, on_time_change)
//   4. Inventory & Usable Items
//   5. Character Relationships & Affinity Tiers
//   6. Editable Time & Calendar HUD (custom position, format, font, CSS)
//   7. Quests, Codex / Phone Notes & Persistent Global Achievements
// 100% optional per game. Zero emojis; crisp SVG icons only.

import { esc, assetSrc, applyStyleCode, parseVarValue } from "./utils.js";
import { compareVar, IF_OPS, allImageOptions } from "./gui.js";
import { resolveAssetUrl } from "./preload.js";
import { showPopup, closePopup, toast } from "./ui.js";
import { attachVisualPicker } from "./assetpicker.js";
import { attachCssHelper } from "./csshelper.js";

export var MAP_PIN_ICONS = [
  { id: "pin", label: "Map Pin", svg: '<path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 010-5 2.5 2.5 0 010 5z" fill="currentColor"/>' },
  { id: "star", label: "Star", svg: '<path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01z" fill="currentColor"/>' },
  { id: "house", label: "Building / Home", svg: '<path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z" fill="currentColor"/>' },
  { id: "flag", label: "Flag / Outpost", svg: '<path d="M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6z" fill="currentColor"/>' },
  { id: "compass", label: "Compass / Guild", svg: '<path d="M12 2a10 10 0 100 20 10 10 0 000-20zm2.2 12.2L6.5 17.5l3.3-7.7 7.7-3.3-3.3 7.7z" fill="currentColor"/>' },
  { id: "heart", label: "Heart / Date Spot", svg: '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54z" fill="currentColor"/>' },
  { id: "danger", label: "Danger / Boss", svg: '<path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z" fill="currentColor"/>' },
  { id: "none", label: "Text Only (No Icon)", svg: "" }
];

export function mapPinIconSvg(id) {
  for (var i = 0; i < MAP_PIN_ICONS.length; i++) {
    if (MAP_PIN_ICONS[i].id === id) return MAP_PIN_ICONS[i].svg;
  }
  return MAP_PIN_ICONS[0].svg;
}

export function defaultSystems() {
  return {
    worldMap: {
      title: "World Map",
      bgId: null,
      renderMode: "fullscreen", // fullscreen | popup | custom
      customRect: { x: 10, y: 10, w: 80, h: 80 },
      boxStyle: "",
      locations: [],
      extras: []
    },
    titleDesigner: {
      layout: "left", // left | center | right | custom
      x: 5, y: 12, w: 34,
      iconX: 6, iconY: 10, iconSize: 76,
      titleX: 6, titleY: 24, titleSize: 36,
      menuX: 6, menuY: 38, menuW: 32,
      bgId: null,
      showIcon: true,
      showTitle: true,
      titleColor: "",
      fontFamily: "",
      panelStyle: "",
      btnStyle: "",
      images: [],
      elements: [],
      buttons: [
        { id: "btn_start", label: "Start New Game", action: "start", value: "", primary: true },
        { id: "btn_cont", label: "Continue", action: "continue", value: "", primary: false },
        { id: "btn_load", label: "Load", action: "load", value: "", primary: false },
        { id: "btn_gal", label: "Gallery", action: "gallery", value: "", primary: false },
        { id: "btn_prefs", label: "Preferences", action: "settings", value: "", primary: false },
        { id: "btn_exit", label: "Exit", action: "exit", value: "", primary: false }
      ]
    },
    customMenu: {
      titleText: "Story Menu",
      renderMode: "fullscreen",
      x: 18, y: 14, w: 64, h: 72, rot: 0, bgId: null,
      panelStyle: "", btnStyle: "",
      elements: [],
      buttons: [
        { id: "m_map", label: "World Map", action: "open_map", value: "", primary: true },
        { id: "m_inv", label: "Inventory", action: "open_inventory", value: "", primary: false },
        { id: "m_q", label: "Quests", action: "open_quests", value: "", primary: false },
        { id: "m_ach", label: "Achievements", action: "open_achievements", value: "", primary: false },
        { id: "m_save", label: "Save", action: "open_save_menu", value: "", primary: false },
        { id: "m_load", label: "Load", action: "open_load_menu", value: "", primary: false }
      ]
    },
    inventoryStyle: {
      titleText: "INVENTORY",
      renderMode: "fullscreen",
      x: 8, y: 8, w: 84, h: 84, rot: 0, bgId: null, panelStyle: "",
      grid: { x: 14, y: 18, w: 50, h: 70, rot: 0, cols: 6, totalSlots: 24, squareSlots: true, gap: 8, showNames: false, showQty: true, styleCode: "", slotStyle: "", selectedSlotStyle: "" },
      previewBox: { enabled: true, x: 68, y: 18, w: 24, h: 38, rot: 0, styleCode: "" },
      infoBox: { enabled: true, x: 68, y: 59, w: 24, h: 29, rot: 0, placeholderText: "Select an item to inspect its details.", styleCode: "" },
      closeBtn: { enabled: true, x: 86, y: 3, w: 11, h: 7, rot: 0, label: "Close", styleCode: "" },
      elements: [
        { id: "inv_hdr", kind: "text", text: "INVENTORY", imageId: "", action: "none", value: "", x: 6, y: 3, w: 32, h: 9, rot: 0, fontSize: 24, styleCode: "{ letter-spacing: 0.08em; text-align: left; justify-content: flex-start; }" }
      ]
    },
    questStyle: {
      titleText: "QUEST LOG",
      renderMode: "fullscreen",
      x: 8, y: 8, w: 84, h: 84, rot: 0, bgId: null, panelStyle: "",
      grid: { x: 8, y: 18, w: 46, h: 72, rot: 0, cols: 1, totalSlots: 8, squareSlots: false, gap: 8, showNames: true, showQty: false, styleCode: "", slotStyle: "", selectedSlotStyle: "" },
      previewBox: { enabled: false, x: 58, y: 18, w: 34, h: 28, rot: 0, styleCode: "" },
      infoBox: { enabled: true, x: 58, y: 18, w: 34, h: 72, rot: 0, placeholderText: "Select a quest to inspect objectives & rewards.", styleCode: "" },
      closeBtn: { enabled: true, x: 86, y: 3, w: 11, h: 7, rot: 0, label: "Close", styleCode: "" },
      elements: [
        { id: "q_hdr", kind: "text", text: "QUEST LOG", imageId: "", action: "none", value: "", x: 6, y: 3, w: 32, h: 9, rot: 0, fontSize: 24, styleCode: "{ letter-spacing: 0.08em; justify-content: flex-start; }" }
      ]
    },
    achStyle: {
      titleText: "ACHIEVEMENTS",
      renderMode: "fullscreen",
      x: 8, y: 8, w: 84, h: 84, rot: 0, bgId: null, panelStyle: "",
      grid: { x: 8, y: 18, w: 54, h: 70, rot: 0, cols: 5, totalSlots: 15, squareSlots: true, gap: 8, showNames: false, showQty: false, styleCode: "", slotStyle: "", selectedSlotStyle: "" },
      previewBox: { enabled: true, x: 66, y: 18, w: 26, h: 36, rot: 0, styleCode: "" },
      infoBox: { enabled: true, x: 66, y: 58, w: 26, h: 30, rot: 0, placeholderText: "Select a trophy to inspect its unlock details.", styleCode: "" },
      closeBtn: { enabled: true, x: 86, y: 3, w: 11, h: 7, rot: 0, label: "Close", styleCode: "" },
      elements: [
        { id: "a_hdr", kind: "text", text: "ACHIEVEMENTS", imageId: "", action: "none", value: "", x: 6, y: 3, w: 36, h: 9, rot: 0, fontSize: 24, styleCode: "{ letter-spacing: 0.08em; justify-content: flex-start; }" }
      ]
    },
    codexStyle: {
      titleText: "CODEX & PHONE",
      renderMode: "fullscreen",
      x: 8, y: 8, w: 84, h: 84, rot: 0, bgId: null, panelStyle: "",
      grid: { x: 6, y: 18, w: 38, h: 72, rot: 0, cols: 1, totalSlots: 8, squareSlots: false, gap: 8, showNames: true, showQty: false, styleCode: "", slotStyle: "", selectedSlotStyle: "" },
      previewBox: { enabled: false, x: 48, y: 18, w: 46, h: 28, rot: 0, styleCode: "" },
      infoBox: { enabled: true, x: 48, y: 18, w: 46, h: 72, rot: 0, placeholderText: "Select a codex note or message to read.", styleCode: "" },
      closeBtn: { enabled: true, x: 86, y: 3, w: 11, h: 7, rot: 0, label: "Close", styleCode: "" },
      elements: [
        { id: "c_hdr", kind: "text", text: "CODEX & NOTES", imageId: "", action: "none", value: "", x: 6, y: 3, w: 38, h: 9, rot: 0, fontSize: 24, styleCode: "{ letter-spacing: 0.08em; justify-content: flex-start; }" }
      ]
    },
    galleryStyle: {
      titleText: "CG GALLERY",
      renderMode: "fullscreen",
      x: 8, y: 8, w: 84, h: 84, rot: 0, bgId: null, panelStyle: "",
      grid: { x: 6, y: 18, w: 50, h: 72, rot: 0, cols: 3, totalSlots: 12, squareSlots: true, gap: 10, showNames: true, showQty: false, styleCode: "", slotStyle: "", selectedSlotStyle: "" },
      previewBox: { enabled: true, x: 59, y: 18, w: 35, h: 42, rot: 0, styleCode: "" },
      infoBox: { enabled: true, x: 59, y: 63, w: 35, h: 27, rot: 0, placeholderText: "Select a CG or Ending to inspect.", styleCode: "" },
      closeBtn: { enabled: true, x: 86, y: 3, w: 11, h: 7, rot: 0, label: "Close", styleCode: "" },
      elements: [
        { id: "g_hdr", kind: "text", text: "CG GALLERY & ENDINGS", imageId: "", action: "none", value: "", x: 6, y: 3, w: 46, h: 9, rot: 0, fontSize: 24, styleCode: "{ letter-spacing: 0.08em; justify-content: flex-start; }" }
      ]
    },
    events: [],
    items: [],
    quests: [],
    codex: [],
    achievements: [],
    calendar: {
      enabled: false,
      startDay: 1,
      periods: ["Morning", "Afternoon", "Evening", "Night"],
      position: "top-left", // top-left | top-right | bottom-left | bottom-right | custom
      x: 2, y: 2,
      format: "Day {{day}} · {{time}}",
      fontSize: 13,
      hudStyle: ""
    }
  };
}

export function ensureSystemsShape(game) {
  if (!game) return defaultSystems();
  if (!game.systems || typeof game.systems !== "object") game.systems = defaultSystems();
  var s = game.systems;
  var def = defaultSystems();
  if (!s.worldMap || typeof s.worldMap !== "object") s.worldMap = def.worldMap;
  if (!s.worldMap.renderMode) s.worldMap.renderMode = "fullscreen";
  if (!s.worldMap.customRect || typeof s.worldMap.customRect !== "object") s.worldMap.customRect = { x: 10, y: 10, w: 80, h: 80 };
  if (!Array.isArray(s.worldMap.locations)) s.worldMap.locations = [];
  if (!Array.isArray(s.worldMap.extras)) s.worldMap.extras = [];
  if (!s.titleDesigner || typeof s.titleDesigner !== "object") s.titleDesigner = def.titleDesigner;
  if (!Array.isArray(s.titleDesigner.buttons)) s.titleDesigner.buttons = def.titleDesigner.buttons.slice();
  if (!Array.isArray(s.titleDesigner.images)) s.titleDesigner.images = [];
  if (!Array.isArray(s.titleDesigner.elements)) s.titleDesigner.elements = [];
  if (!s.customMenu || typeof s.customMenu !== "object") s.customMenu = def.customMenu;
  if (!Array.isArray(s.customMenu.buttons)) s.customMenu.buttons = def.customMenu.buttons.slice();
  if (!Array.isArray(s.customMenu.elements)) s.customMenu.elements = [];
  function normPanelCfg(cur, d) {
    if (!cur || typeof cur !== "object") return JSON.parse(JSON.stringify(d));
    if (!cur.renderMode) cur.renderMode = d.renderMode;
    if (!cur.grid || typeof cur.grid !== "object") {
      cur.grid = JSON.parse(JSON.stringify(d.grid));
      if (cur.cols) cur.grid.cols = cur.cols;
      if (cur.slotStyle) cur.grid.slotStyle = cur.slotStyle;
      if (cur.itemStyle) cur.grid.slotStyle = cur.itemStyle;
      if (cur.cardStyle) cur.grid.slotStyle = cur.cardStyle;
    }
    if (!cur.previewBox || typeof cur.previewBox !== "object") cur.previewBox = JSON.parse(JSON.stringify(d.previewBox));
    if (!cur.infoBox || typeof cur.infoBox !== "object") cur.infoBox = JSON.parse(JSON.stringify(d.infoBox));
    if (!cur.closeBtn || typeof cur.closeBtn !== "object") cur.closeBtn = JSON.parse(JSON.stringify(d.closeBtn));
    if (!Array.isArray(cur.elements)) cur.elements = JSON.parse(JSON.stringify(d.elements || []));
    return cur;
  }
  s.inventoryStyle = normPanelCfg(s.inventoryStyle, def.inventoryStyle);
  s.questStyle = normPanelCfg(s.questStyle, def.questStyle);
  s.achStyle = normPanelCfg(s.achStyle, def.achStyle);
  s.codexStyle = normPanelCfg(s.codexStyle, def.codexStyle);
  s.galleryStyle = normPanelCfg(s.galleryStyle, def.galleryStyle);
  if (s.titleDesigner.iconX == null) s.titleDesigner.iconX = 6;
  if (s.titleDesigner.iconY == null) s.titleDesigner.iconY = 10;
  if (s.titleDesigner.iconSize == null) s.titleDesigner.iconSize = 76;
  if (s.titleDesigner.titleX == null) s.titleDesigner.titleX = 6;
  if (s.titleDesigner.titleY == null) s.titleDesigner.titleY = 24;
  if (s.titleDesigner.menuX == null) s.titleDesigner.menuX = s.titleDesigner.x != null ? s.titleDesigner.x : 6;
  if (s.titleDesigner.menuY == null) s.titleDesigner.menuY = 38;
  if (s.titleDesigner.menuW == null) s.titleDesigner.menuW = s.titleDesigner.w != null ? s.titleDesigner.w : 32;
  if (!Array.isArray(s.events)) s.events = [];
  if (!Array.isArray(s.items)) s.items = [];
  if (!Array.isArray(s.quests)) s.quests = [];
  if (!Array.isArray(s.codex)) s.codex = [];
  if (!Array.isArray(s.achievements)) s.achievements = [];
  if (!s.calendar || typeof s.calendar !== "object") s.calendar = def.calendar;
  if (!Array.isArray(s.calendar.periods) || !s.calendar.periods.length) s.calendar.periods = ["Morning", "Afternoon", "Evening", "Night"];
  if (!s.calendar.format) s.calendar.format = "Day {{day}} · {{time}}";
  if (!s.calendar.position) s.calendar.position = "top-left";
  return s;
}

export function initSystemsSession(game) {
  var sys = ensureSystemsShape(game);
  var unlockedLocs = {};
  sys.worldMap.locations.forEach(function (loc) {
    if (loc && loc.id && loc.unlocked !== false) unlockedLocs[loc.id] = true;
  });
  var charLocs = {};
  sys.worldMap.locations.forEach(function (loc) {
    if (loc && loc.id && loc.defaultCharId) charLocs[loc.defaultCharId] = loc.id;
  });
  return {
    callStack: [],
    unlockedLocs: unlockedLocs,
    charLocs: charLocs,
    inventory: {},
    affinity: {},
    day: Math.max(1, parseInt(sys.calendar.startDay, 10) || 1),
    timeIdx: 0,
    quests: (function () { var qm = {}; (sys.quests || []).forEach(function (q) { if (q && q.id && q.startActive) qm[q.id] = { status: "active", note: q.desc || "" }; }); return qm; })(),
    codexUnlocked: {},
    firedEvents: {}
  };
}

export function currentPeriodName(game, sysState) {
  var sys = ensureSystemsShape(game);
  var periods = sys.calendar.periods || ["Morning", "Afternoon", "Evening", "Night"];
  var idx = ((sysState && sysState.timeIdx) || 0) % periods.length;
  if (idx < 0) idx = 0;
  return periods[idx] || "Morning";
}

export function affinityTier(score) {
  var n = Number(score) || 0;
  if (n >= 80) return "Devoted";
  if (n >= 50) return "Close";
  if (n >= 25) return "Friend";
  if (n >= 10) return "Warm";
  if (n <= -20) return "Hostile";
  if (n < 0) return "Cold";
  return "Acquaintance";
}

export function achKey(gameId) { return "draco_ach_" + gameId; }
export function loadAchievements(gameId) {
  try {
    var raw = localStorage.getItem(achKey(gameId));
    if (raw) {
      var o = JSON.parse(raw);
      if (o && typeof o === "object") return o;
    }
  } catch (e) {}
  return {};
}
export function recordAchievement(gameId, achId) {
  if (!gameId || !achId) return false;
  var map = loadAchievements(gameId);
  var isNew = !map[achId];
  map[achId] = map[achId] || Date.now();
  try { localStorage.setItem(achKey(gameId), JSON.stringify(map)); } catch (e) {}
  return isNew;
}

export function expandSystemTokens(text, game, sysState) {
  if (!text || !sysState) return text;
  var out = String(text);
  out = out.replace(/\{\{\s*day\s*\}\}/gi, String(sysState.day || 1));
  out = out.replace(/\{\{\s*time\s*\}\}/gi, currentPeriodName(game, sysState));
  out = out.replace(/\{\{\s*aff\s*:\s*([A-Za-z0-9_-]+)\s*\}\}/gi, function (_, cid) {
    return String((sysState.affinity && sysState.affinity[cid]) || 0);
  });
  out = out.replace(/\{\{\s*item_qty\s*:\s*([A-Za-z0-9_-]+)\s*\}\}/gi, function (_, iid) {
    return String((sysState.inventory && sysState.inventory[iid]) || 0);
  });
  out = out.replace(/\{\{\s*has_item\s*:\s*([A-Za-z0-9_-]+)\s*\}\}/gi, function (_, iid) {
    return ((sysState.inventory && sysState.inventory[iid]) || 0) > 0 ? "true" : "false";
  });
  out = out.replace(/\{\{\s*quest\s*:\s*([A-Za-z0-9_-]+)\s*\}\}/gi, function (_, qid) {
    var q = sysState.quests && sysState.quests[qid];
    return q ? (q.status === "completed" ? "Completed" : (q.note || "Active")) : "Not Started";
  });
  return out;
}

export function gameHasSystems(game) {
  var sys = ensureSystemsShape(game);
  return !!(
    sys.worldMap.locations.length ||
    sys.items.length ||
    sys.quests.length ||
    sys.codex.length ||
    sys.achievements.length ||
    sys.calendar.enabled
  );
}

export function evaluateGlobalTriggers(triggerType, ctx, game, session, execActionFn) {
  if (!game || !session || !session.sys) return false;
  var sys = ensureSystemsShape(game);
  var events = sys.events || [];
  if (!events.length) return false;
  var triggered = false;
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (!ev || !ev.id) continue;
    if (ev.trigger !== triggerType) continue;
    if (ev.once && session.sys.firedEvents[ev.id]) continue;
    if (triggerType === "manual" && ctx && ctx.eventId !== ev.id) continue;
    if (triggerType === "on_scene_enter" && ev.filter && ctx && ctx.sceneId !== ev.filter) continue;
    if (triggerType === "on_var_change" && ev.filter && ctx && ctx.varId !== ev.filter) continue;
    if (triggerType === "on_time_change" && ev.filter) {
      var curStamp = "Day " + session.sys.day + " " + currentPeriodName(game, session.sys);
      if (curStamp.toLowerCase().indexOf(String(ev.filter).toLowerCase()) < 0) continue;
    }
    if (ev.condVar) {
      var curVal = session.vars ? session.vars[ev.condVar] : undefined;
      if (!compareVar(ev.condOp || "==", curVal, ev.condVal)) continue;
    }
    session.sys.firedEvents[ev.id] = true;
    triggered = true;
    if (ev.action && execActionFn) {
      try { execActionFn({ action: ev.action, value: ev.value || "", varId: ev.actionVarId || "" }); } catch (e) {}
    }
  }
  return triggered;
}

export function showCinematicBanner(stage, title, subtitle, kind) {
  if (!stage || !title) return;
  stage.querySelectorAll(".pl-sys-banner").forEach(function (e) { e.remove(); });
  var el = document.createElement("div");
  el.className = "pl-sys-banner" + (kind === "ach" ? " pl-sys-banner-ach" : "");
  var icoSvg = kind === "ach"
    ? '<svg viewBox="0 0 24 24" class="pl-banner-ico"><path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94A5.01 5.01 0 0011 15.9V19H7v2h10v-2h-4v-3.1a5.01 5.01 0 003.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z" fill="currentColor"/></svg>'
    : '<svg viewBox="0 0 24 24" class="pl-banner-ico"><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 16.8l-6.2 4.5 2.4-7.4L2 9.4h7.6z" fill="currentColor"/></svg>';
  el.innerHTML =
    icoSvg +
    '<div class="pl-banner-body">' +
    (subtitle ? '<div class="pl-banner-sub">' + esc(subtitle) + '</div>' : '') +
    '<div class="pl-banner-title">' + esc(title) + '</div>' +
    '</div>';
  stage.appendChild(el);
  setTimeout(function () {
    el.classList.add("pl-sys-banner-out");
    setTimeout(function () { try { el.remove(); } catch (e) {} }, 380);
  }, 3200);
}

function lookupAnyImageUrl(game, assetId) {
  if (!assetId || !game || !game.assets) return null;
  var bg = (game.assets.backgrounds || []).find(function (x) { return x.id === assetId; });
  if (bg && assetSrc(bg)) return resolveAssetUrl(assetSrc(bg));
  var m = ((game.assets.utils && game.assets.utils.misc) || []).find(function (x) { return x.id === assetId; });
  if (m && assetSrc(m)) return resolveAssetUrl(assetSrc(m));
  for (var i = 0; i < (game.assets.characters || []).length; i++) {
    var it = (game.assets.characters[i].items || []).find(function (x) { return x.id === assetId; });
    if (it && assetSrc(it)) return resolveAssetUrl(assetSrc(it));
  }
  return null;
}

// Build a single Map Location Pin DOM element (shared by Player and Studio visual editor)
export function buildMapPinEl(loc, game, session, isPreview) {
  var unlocked = isPreview ? (loc.unlocked !== false) : !!(session && session.sys && session.sys.unlockedLocs[loc.id]);
  if (!isPreview && loc.condVar && session) {
    unlocked = unlocked && compareVar(loc.condOp || "==", session.vars ? session.vars[loc.condVar] : undefined, loc.condVal);
  }
  var pin = document.createElement("button");
  pin.type = "button";
  pin.className = "pl-map-pin" + (unlocked ? "" : " pl-map-pin-locked");
  pin.style.left = Math.max(4, Math.min(96, Number(loc.x != null ? loc.x : 50))) + "%";
  pin.style.top = Math.max(5, Math.min(95, Number(loc.y != null ? loc.y : 50))) + "%";
  var pScale = Math.max(0.45, Math.min(2.8, Number(loc.pinScale || 1)));
  var pRot = Number(loc.rot || 0);
  if (pScale !== 1 || pRot !== 0) pin.style.transform = "translate(-50%, -50%) scale(" + pScale + ") rotate(" + pRot + "deg)";
  if (loc.fontSize) pin.style.fontSize = loc.fontSize + "px";
  if (loc.fontFamily) pin.style.fontFamily = loc.fontFamily;
  if (loc.color) pin.style.color = loc.color;
  if (loc.pinStyle) { try { applyStyleCode(pin, loc.pinStyle); } catch (e) {} }

  var charsHere = [];
  if (session && session.sys && session.sys.charLocs) {
    for (var cid in session.sys.charLocs) {
      if (session.sys.charLocs[cid] === loc.id) {
        var ch = (game.assets && game.assets.characters || []).find(function (c) { return c.id === cid; });
        if (ch) charsHere.push(ch.name || ch.id);
      }
    }
  }

  var icoHtml = "";
  if (!unlocked && !isPreview) {
    icoHtml = '<svg viewBox="0 0 24 24"><path d="M18 8h-1V6a5 5 0 00-10 0v2H6a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V10a2 2 0 00-2-2zm-9-2a3 3 0 016 0v2H9V6z" fill="currentColor"/></svg>';
  } else if (loc.iconImageId) {
    var iUrl = lookupAnyImageUrl(game, loc.iconImageId);
    if (iUrl) icoHtml = '<img class="pl-map-pin-img" src="' + esc(iUrl) + '" alt="" draggable="false">';
  } else if (loc.icon !== "none") {
    var svgPath = mapPinIconSvg(loc.icon || "pin");
    if (svgPath) icoHtml = '<svg viewBox="0 0 24 24">' + svgPath + '</svg>';
  }

  pin.innerHTML = icoHtml + '<span class="pl-map-pin-lbl">' + esc(loc.name || loc.id) + '</span>' +
    (charsHere.length ? '<span class="pl-map-pin-char">' + esc(charsHere.join(", ")) + '</span>' : '');
  return { el: pin, unlocked: unlocked };
}

// Build an Extra Map Detail element (image, button, box, text)
export function buildMapExtraEl(ex, game, onAction) {
  var el = document.createElement(ex.kind === "button" ? "button" : "div");
  if (ex.kind === "button") el.type = "button";
  el.className = "pl-map-extra pl-map-extra-" + (ex.kind || "box");
  el.style.left = (ex.x != null ? ex.x : 10) + "%";
  el.style.top = (ex.y != null ? ex.y : 10) + "%";
  el.style.width = (ex.w != null ? ex.w : 18) + "%";
  el.style.height = (ex.h != null ? ex.h : 12) + "%";
  if (ex.kind === "image" && ex.imageId) {
    var u = lookupAnyImageUrl(game, ex.imageId);
    if (u) el.innerHTML = '<img src="' + esc(u) + '" alt="" draggable="false" style="width:100%;height:100%;object-fit:contain;pointer-events:none">';
  } else if (ex.kind === "text" || ex.kind === "button") {
    el.textContent = ex.text || ex.id || "";
  }
  if (ex.rot) el.style.transform = "rotate(" + ex.rot + "deg)";
  if (ex.styleCode) { try { applyStyleCode(el, ex.styleCode); } catch (e) {} }
  if (onAction && ex.action && ex.action !== "none") {
    el.style.cursor = "pointer";
    el.addEventListener("click", function (ev) {
      ev.stopPropagation();
      onAction(ex);
    });
  }
  return el;
}

// Player World Map Overlay supporting fullscreen, popup, and custom modes!
export function openWorldMapOverlay(stage, game, session, onJumpScene, onExecAction) {
  if (!stage || !game || !session) return;
  stage.querySelectorAll(".pl-sys-overlay").forEach(function (e) { e.remove(); });
  var sys = ensureSystemsShape(game);
  var wm = sys.worldMap;
  var mode = wm.renderMode || "fullscreen";
  var targetHost = (mode === "fullscreen" || mode === "custom")
    ? (stage.querySelector(".vn-stage-canvas") || stage)
    : stage;

  var ov = document.createElement("div");
  ov.className = "pl-sys-overlay pl-map-mode-" + mode + (mode === "popup" ? " player-save-overlay" : "");
  ov.addEventListener("click", function (e) {
    e.stopPropagation();
    if (mode === "popup" && e.target === ov) ov.remove();
  });

  var board = document.createElement("div");
  board.className = "pl-map-board pl-map-board-" + mode;
  var bgUrl = lookupAnyImageUrl(game, wm.bgId);
  if (bgUrl) {
    board.style.backgroundImage = "url('" + bgUrl.replace(/'/g, "") + "')";
    board.style.backgroundSize = "cover";
    board.style.backgroundPosition = "center";
  }
  if (mode === "custom") {
    var cr = wm.customRect || { x: 10, y: 10, w: 80, h: 80 };
    board.style.left = cr.x + "%";
    board.style.top = cr.y + "%";
    board.style.width = cr.w + "%";
    board.style.height = cr.h + "%";
  }
  if (wm.boxStyle) { try { applyStyleCode(board, wm.boxStyle); } catch (e) {} }

  // Header bar inside map (title, Day/Time, Close)
  var hdr = document.createElement("div");
  hdr.className = "pl-map-top";
  var timeBadge = sys.calendar.enabled
    ? '<span class="dm-badge dm-badge-ok">Day ' + (session.sys.day || 1) + ' · ' + esc(currentPeriodName(game, session.sys)) + '</span>'
    : '';
  hdr.innerHTML = '<div class="row" style="gap:8px"><b>' + esc(wm.title || "World Map") + '</b>' + timeBadge + '</div><button class="btn btn-small" id="plMapClose">Close</button>';
  hdr.querySelector("#plMapClose").addEventListener("click", function () { ov.remove(); });
  board.appendChild(hdr);

  var infoBar = document.createElement("div");
  infoBar.className = "pl-map-desc-bar";
  infoBar.textContent = "Select a location to travel.";
  board.appendChild(infoBar);

  // Extra custom details (images, buttons, boxes, text)
  (wm.extras || []).forEach(function (ex) {
    var exEl = buildMapExtraEl(ex, game, function (item) {
      if (item.action === "jump_to_scene" && item.value && onJumpScene) {
        ov.remove();
        onJumpScene(item.value);
      } else if (item.action && onExecAction) {
        if (item.closeOnClick) ov.remove();
        onExecAction({ action: item.action, value: item.value || "" });
      }
    });
    board.appendChild(exEl);
  });

  // Location pins
  (wm.locations || []).forEach(function (loc) {
    var built = buildMapPinEl(loc, game, session, false);
    built.el.addEventListener("mouseenter", function () {
      infoBar.textContent = (loc.name || loc.id) + (loc.desc ? " — " + loc.desc : "") + (built.unlocked ? "" : " [Locked]");
    });
    built.el.addEventListener("click", function (ev) {
      ev.stopPropagation();
      if (!built.unlocked) {
        toast(loc.lockHint || "This location is currently locked.", true);
        return;
      }
      if (!loc.sceneId) {
        toast("No destination scene linked to " + (loc.name || loc.id), true);
        return;
      }
      ov.remove();
      if (onJumpScene) onJumpScene(loc.sceneId);
    });
    board.appendChild(built.el);
  });

  if (mode === "popup") {
    var card = document.createElement("div");
    card.className = "save-card pl-map-card";
    card.appendChild(board);
    ov.appendChild(card);
  } else {
    ov.appendChild(board);
  }
  targetHost.appendChild(ov);
}


// Crisp SVG fallback icons for items / quests / achievements (zero emojis)
export function defaultPanelIconSvg(kind) {
  if (kind === "quests") {
    return '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>';
  }
  if (kind === "codex") {
    return '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';
  }
  if (kind === "gallery") {
    return '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
  }
  if (kind === "achievements") {
    return '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4a2 2 0 0 1 0-4h2"/><path d="M18 9h2a2 2 0 0 0 0-4h-2"/><path d="M6 5h12v6a6 6 0 0 1-12 0V5z"/><path d="M12 17v4"/><path d="M8 21h8"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>';
}

function renderCustomPanelOverlay(stage, game, mode, cfg, entries, opts) {
  if (!stage || !game) return;
  var host = stage.querySelector(".vn-stage-canvas") || stage;
  host.querySelectorAll(".pl-sys-overlay").forEach(function (e) { e.remove(); });
  stage.querySelectorAll(".pl-sys-overlay").forEach(function (e) { e.remove(); });

  var rMode = cfg.renderMode || "fullscreen";
  var ov = document.createElement("div");
  ov.className = "pl-sys-overlay";
  ov.style.cssText = "position:absolute;inset:0;z-index:34;background:" + (rMode === "fullscreen" ? "#050606" : "rgba(0,0,0,0.58)");
  ov.addEventListener("click", function (e) { e.stopPropagation(); if (rMode !== "fullscreen" && e.target === ov) ov.remove(); });

  var board = document.createElement("div");
  board.className = "pl-free-panel pl-free-panel-" + mode;
  board.style.position = "absolute";
  board.style.overflow = "hidden";
  if (rMode === "fullscreen") {
    board.style.inset = "0";
    board.style.background = "var(--bg-elev, #0d100f)";
  } else if (rMode === "popup") {
    board.style.cssText = "position:absolute;left:8%;top:8%;width:84%;height:84%;border-radius:16px;border:1px solid var(--primary);background:rgba(10,12,11,0.95);overflow:hidden";
  } else {
    board.style.cssText = "position:absolute;left:" + (cfg.x != null ? cfg.x : 8) + "%;top:" + (cfg.y != null ? cfg.y : 8) + "%;width:" + (cfg.w != null ? cfg.w : 84) + "%;height:" + (cfg.h != null ? cfg.h : 84) + "%;border-radius:14px;border:1px solid var(--primary);background:rgba(10,12,11,0.95);overflow:hidden";
    if (cfg.rot) board.style.transform = "rotate(" + cfg.rot + "deg)";
  }
  var bgUrl = cfg.bgId ? findAnyImageUrl(game, cfg.bgId) : null;
  if (bgUrl) {
    board.style.backgroundImage = "url('" + bgUrl.replace(/'/g, "") + "')";
    board.style.backgroundSize = "cover";
    board.style.backgroundPosition = "center";
  }
  if (cfg.panelStyle) { try { applyStyleCode(board, cfg.panelStyle); } catch (e) {} }

  var activeCategory = "";
  var selectedIdx = entries.length ? 0 : -1;

  // Containers
  var gCfg = cfg.grid || {};
  var gridWrap = document.createElement("div");
  gridWrap.className = "pl-panel-grid";
  gridWrap.style.cssText = "position:absolute;left:" + (gCfg.x != null ? gCfg.x : 12) + "%;top:" + (gCfg.y != null ? gCfg.y : 18) + "%;width:" + (gCfg.w != null ? gCfg.w : 52) + "%;height:" + (gCfg.h != null ? gCfg.h : 70) + "%;overflow-y:auto;padding:4px;box-sizing:border-box";
  if (gCfg.rot) gridWrap.style.transform = "rotate(" + gCfg.rot + "deg)";
  if (gCfg.styleCode) { try { applyStyleCode(gridWrap, gCfg.styleCode); } catch (e) {} }

  var pCfg = cfg.previewBox || {};
  var previewEl = null;
  if (pCfg.enabled) {
    previewEl = document.createElement("div");
    previewEl.className = "pl-panel-preview";
    previewEl.style.cssText = "position:absolute;left:" + (pCfg.x != null ? pCfg.x : 68) + "%;top:" + (pCfg.y != null ? pCfg.y : 18) + "%;width:" + (pCfg.w != null ? pCfg.w : 24) + "%;height:" + (pCfg.h != null ? pCfg.h : 38) + "%;display:flex;align-items:center;justify-content:center;border-radius:12px;border:1px solid var(--line-soft);background:rgba(255,255,255,0.06);overflow:hidden;box-sizing:border-box;padding:10px";
    if (pCfg.rot) previewEl.style.transform = "rotate(" + pCfg.rot + "deg)";
    if (pCfg.styleCode) { try { applyStyleCode(previewEl, pCfg.styleCode); } catch (e) {} }
  }

  var iCfg = cfg.infoBox || {};
  var infoEl = null;
  if (iCfg.enabled) {
    infoEl = document.createElement("div");
    infoEl.className = "pl-panel-info";
    infoEl.style.cssText = "position:absolute;left:" + (iCfg.x != null ? iCfg.x : 68) + "%;top:" + (iCfg.y != null ? iCfg.y : 59) + "%;width:" + (iCfg.w != null ? iCfg.w : 24) + "%;height:" + (iCfg.h != null ? iCfg.h : 29) + "%;display:flex;flex-direction:column;gap:4px;border-radius:12px;border:1px solid var(--line-soft);background:rgba(12,14,13,0.88);padding:10px 12px;overflow-y:auto;box-sizing:border-box";
    if (iCfg.rot) infoEl.style.transform = "rotate(" + iCfg.rot + "deg)";
    if (iCfg.styleCode) { try { applyStyleCode(infoEl, iCfg.styleCode); } catch (e) {} }
  }

  function filteredEntries() {
    if (!activeCategory) return entries;
    var q = activeCategory.toLowerCase();
    return entries.filter(function (en) { return String(en.category || "").toLowerCase() === q; });
  }

  function renderDetails(entry) {
    if (previewEl) {
      previewEl.innerHTML = "";
      if (entry) {
        var imgUrl = entry.iconImageId ? findAnyImageUrl(game, entry.iconImageId) : null;
        if (imgUrl && !entry.hiddenIcon) {
          previewEl.innerHTML = '<img src="' + esc(imgUrl) + '" alt="" style="max-width:100%;max-height:100%;object-fit:contain;pointer-events:none">';
        } else {
          previewEl.innerHTML = '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:var(--primary-bright);opacity:' + (entry.locked ? '0.35' : '0.9') + '">' + defaultPanelIconSvg(mode) + '</div>';
        }
      } else {
        previewEl.innerHTML = '<div class="muted" style="font-size:12px;opacity:0.55">Empty</div>';
      }
    }
    if (infoEl) {
      infoEl.innerHTML = "";
      if (!entry) {
        infoEl.innerHTML = '<div class="muted" style="font-size:12px;margin:auto;text-align:center">' + esc(iCfg.placeholderText || "Select an entry to inspect details.") + '</div>';
      } else {
        var html = '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px"><b style="font-size:14px">' + esc(entry.title) + '</b>' +
          (entry.badge ? '<span class="dm-badge' + (entry.badgeOk ? ' dm-badge-ok' : '') + '">' + esc(entry.badge) + '</span>' : '') + '</div>';
        if (entry.category) html += '<div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:0.06em">' + esc(entry.category) + '</div>';
        if (entry.desc) html += '<div style="font-size:12px;line-height:1.45;margin-top:4px;white-space:pre-wrap">' + esc(entry.desc) + '</div>';
        if (entry.details) html += '<div class="muted" style="font-size:11px;line-height:1.4;margin-top:4px;padding-top:4px;border-top:1px solid var(--line-soft);white-space:pre-wrap">' + esc(entry.details) + '</div>';
        infoEl.innerHTML = html;
        if (entry.onUse) {
          var ub = document.createElement("button");
          ub.type = "button";
          ub.className = "btn btn-small btn-primary";
          ub.style.marginTop = "auto";
          ub.textContent = entry.useLabel || "Use";
          ub.addEventListener("click", function () { ov.remove(); entry.onUse(); });
          infoEl.appendChild(ub);
        }
      }
    }
  }

  function renderGrid() {
    var list = filteredEntries();
    if (selectedIdx >= list.length) selectedIdx = list.length ? 0 : -1;
    var cols = Math.max(1, Math.min(10, Number(gCfg.cols || (mode === "quests" ? 1 : 6))));
    var gap = Math.max(2, Math.min(24, Number(gCfg.gap != null ? gCfg.gap : 8)));
    var total = Math.max(list.length, Number(gCfg.totalSlots || (gCfg.squareSlots ? cols * 4 : list.length)));
    var isSq = gCfg.squareSlots !== false && mode !== "quests" ? true : !!gCfg.squareSlots;
    gridWrap.innerHTML = "";
    var inner = document.createElement("div");
    inner.style.cssText = "display:grid;grid-template-columns:repeat(" + cols + ",minmax(0,1fr));gap:" + gap + "px;align-content:start";
    for (var i = 0; i < total; i++) {
      (function (slotIdx) {
        var entry = list[slotIdx] || null;
        var slot = document.createElement("div");
        slot.className = "pl-inv-slot" + (slotIdx === selectedIdx && entry ? " is-selected" : "") + (!entry ? " is-empty" : "");
        if (isSq) {
          slot.style.cssText = "position:relative;aspect-ratio:1/1;border-radius:10px;border:1px solid var(--line-soft);background:rgba(255,255,255,0.06);display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;padding:6px;box-sizing:border-box;cursor:" + (entry ? "pointer" : "default");
        } else {
          slot.style.cssText = "position:relative;border-radius:10px;border:1px solid var(--line-soft);background:rgba(255,255,255,0.06);display:flex;align-items:center;gap:10px;padding:10px 12px;box-sizing:border-box;cursor:" + (entry ? "pointer" : "default");
        }
        if (gCfg.slotStyle) { try { applyStyleCode(slot, gCfg.slotStyle); } catch (e) {} }
        if (slotIdx === selectedIdx && entry) {
          slot.style.outline = "2px solid var(--primary-bright)";
          if (gCfg.selectedSlotStyle) { try { applyStyleCode(slot, gCfg.selectedSlotStyle); } catch (e) {} }
        }
        if (entry) {
          var imgUrl = entry.iconImageId && !entry.hiddenIcon ? findAnyImageUrl(game, entry.iconImageId) : null;
          if (isSq) {
            if (imgUrl) {
              slot.innerHTML = '<img src="' + esc(imgUrl) + '" alt="" style="width:82%;height:82%;object-fit:contain;pointer-events:none">';
            } else {
              slot.innerHTML = '<div style="width:70%;height:70%;display:flex;align-items:center;justify-content:center;color:var(--primary-bright);opacity:' + (entry.locked ? '0.35' : '0.9') + '">' + defaultPanelIconSvg(mode) + '</div>';
            }
            if (gCfg.showQty && entry.qty != null && entry.qty > 1) {
              slot.innerHTML += '<span style="position:absolute;right:4px;bottom:3px;font-size:10px;font-weight:800;padding:1px 4px;border-radius:5px;background:rgba(0,0,0,0.75);color:#fff">x' + entry.qty + '</span>';
            }
            if (gCfg.showNames) {
              slot.innerHTML += '<div style="position:absolute;left:2px;right:2px;bottom:2px;font-size:9px;font-weight:700;text-align:center;background:rgba(0,0,0,0.68);border-radius:4px;padding:1px 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(entry.title) + '</div>';
            }
          } else {
            var icoHtml = imgUrl
              ? '<img src="' + esc(imgUrl) + '" alt="" style="width:36px;height:36px;object-fit:contain;border-radius:6px;flex:0 0 auto">'
              : '<div style="width:32px;height:32px;display:flex;align-items:center;justify-content:center;color:var(--primary-bright);flex:0 0 auto">' + defaultPanelIconSvg(mode) + '</div>';
            slot.innerHTML = icoHtml + '<div class="grow" style="min-width:0"><div style="display:flex;align-items:center;gap:6px"><b style="font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(entry.title) + '</b>' + (entry.badge ? '<span class="dm-badge' + (entry.badgeOk ? ' dm-badge-ok' : '') + '">' + esc(entry.badge) + '</span>' : '') + '</div>' + (entry.desc ? '<div class="muted" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(entry.desc) + '</div>' : '') + '</div>';
          }
          slot.addEventListener("click", function () {
            selectedIdx = slotIdx;
            renderGrid();
          });
        }
        inner.appendChild(slot);
      })(i);
    }
    gridWrap.appendChild(inner);
    renderDetails(selectedIdx >= 0 ? list[selectedIdx] : null);
  }

  // Mount free-form custom elements (stickers, boxes, headers, category filter buttons, etc.)
  (cfg.elements || []).forEach(function (el) {
    var d = document.createElement(el.kind === "button" ? "button" : "div");
    if (el.kind === "button") { d.type = "button"; d.className = "btn"; }
    d.style.cssText = "position:absolute;left:" + (el.x != null ? el.x : 5) + "%;top:" + (el.y != null ? el.y : 5) + "%;width:" + (el.w != null ? el.w : 18) + "%;height:" + (el.h != null ? el.h : 8) + "%;display:flex;align-items:center;justify-content:center;box-sizing:border-box";
    if (el.rot) d.style.transform = "rotate(" + el.rot + "deg)";
    if (el.kind === "image") {
      var u = findAnyImageUrl(game, el.imageId);
      if (u) d.innerHTML = '<img src="' + esc(u) + '" alt="" style="width:100%;height:100%;object-fit:contain;pointer-events:none">';
    } else if (el.kind === "text") {
      d.style.fontWeight = "800";
      d.style.fontSize = (el.fontSize || 20) + "px";
      d.textContent = el.text || "";
    } else if (el.kind === "box") {
      d.style.background = "rgba(18,22,20,0.7)";
      d.style.border = "1px solid var(--line-soft)";
      d.style.borderRadius = "12px";
    } else if (el.kind === "button") {
      var bu = el.imageId ? findAnyImageUrl(game, el.imageId) : null;
      if (bu) {
        d.innerHTML = '<img src="' + esc(bu) + '" alt="" style="max-width:78%;max-height:78%;object-fit:contain;pointer-events:none">' + (el.text ? '<span style="margin-left:6px">' + esc(el.text) + '</span>' : '');
      } else {
        d.textContent = el.text || "Button";
      }
      d.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var act = el.action || "none";
        if (act === "close") { ov.remove(); return; }
        if (act === "filter_category") { activeCategory = el.value || ""; selectedIdx = 0; renderGrid(); return; }
        if (act === "open_inventory" && opts && opts.onOpenInv) { ov.remove(); opts.onOpenInv(); return; }
        if (act === "open_quests" && opts && opts.onOpenQuests) { ov.remove(); opts.onOpenQuests(); return; }
        if (act === "open_achievements" && opts && opts.onOpenAch) { ov.remove(); opts.onOpenAch(); return; }
        if (act === "jump_to_scene" && el.value && opts && opts.onJumpScene) { ov.remove(); opts.onJumpScene(el.value); return; }
      });
    }
    if (el.styleCode) { try { applyStyleCode(d, el.styleCode); } catch (e) {} }
    board.appendChild(d);
  });

  board.appendChild(gridWrap);
  if (previewEl) board.appendChild(previewEl);
  if (infoEl) board.appendChild(infoEl);

  var cb = cfg.closeBtn || {};
  if (cb.enabled !== false) {
    var cBtn = document.createElement("button");
    cBtn.type = "button";
    cBtn.className = "btn btn-small";
    cBtn.style.cssText = "position:absolute;left:" + (cb.x != null ? cb.x : 86) + "%;top:" + (cb.y != null ? cb.y : 3) + "%;width:" + (cb.w != null ? cb.w : 11) + "%;height:" + (cb.h != null ? cb.h : 7) + "%;z-index:5";
    if (cb.rot) cBtn.style.transform = "rotate(" + cb.rot + "deg)";
    cBtn.textContent = cb.label || "Close";
    if (cb.styleCode) { try { applyStyleCode(cBtn, cb.styleCode); } catch (e) {} }
    cBtn.addEventListener("click", function () { ov.remove(); });
    board.appendChild(cBtn);
  }

  renderGrid();
  ov.appendChild(board);
  host.appendChild(ov);
}

export function openInventoryOverlay(stage, game, session, onUseTarget) {
  if (!stage || !game || !session) return;
  var sys = ensureSystemsShape(game);
  var inv = session.sys.inventory || {};
  var owned = [];
  Object.keys(inv).forEach(function (id) {
    if (inv[id] > 0) {
      var def = sys.items.find(function (x) { return x.id === id; }) || { id: id, name: id, desc: "" };
      owned.push({
        title: def.name || def.id,
        category: def.category || "",
        iconImageId: def.iconImageId || "",
        desc: def.desc || "",
        details: def.details || "",
        qty: inv[id],
        badge: "x" + inv[id],
        onUse: def.useSceneId ? function () { if (onUseTarget) onUseTarget(def.useSceneId); } : null
      });
    }
  });
  renderCustomPanelOverlay(stage, game, "inventory", sys.inventoryStyle, owned, {
    onJumpScene: onUseTarget,
    onOpenQuests: function () { openQuestsOverlay(stage, game, session); },
    onOpenAch: function () { openAchievementsOverlay(stage, game); }
  });
}

export function openRelationshipsOverlay(stage, game, session) {
  if (!stage || !game || !session) return;
  stage.querySelectorAll(".pl-sys-overlay").forEach(function (e) { e.remove(); });
  var chars = (game.assets && game.assets.characters) || [];
  var aff = session.sys.affinity || {};
  var ov = document.createElement("div");
  ov.className = "player-save-overlay pl-sys-overlay";
  ov.addEventListener("click", function (e) { e.stopPropagation(); if (e.target === ov) ov.remove(); });
  var card = document.createElement("div");
  card.className = "save-card";
  card.innerHTML = '<div class="save-head"><b>Relationships</b><button class="pl-foot-btn" id="plRelClose">Close</button></div><div class="pl-sys-list" id="plRelList"></div>';
  var list = card.querySelector("#plRelList");
  if (!chars.length) {
    list.innerHTML = '<div class="muted" style="padding:14px;text-align:center">No characters defined yet.</div>';
  } else {
    chars.forEach(function (ch) {
      var score = Number(aff[ch.id] || 0);
      var pct = Math.max(0, Math.min(100, score));
      var locId = session.sys.charLocs && session.sys.charLocs[ch.id];
      var row = document.createElement("div");
      row.className = "save-row";
      row.innerHTML =
        '<div class="grow">' +
        '<div class="row" style="justify-content:space-between"><b' + (ch.color ? ' style="color:' + esc(ch.color) + '"' : '') + '>' + esc(ch.name || ch.id) + '</b><span class="muted" style="font-size:12px">' + esc(affinityTier(score)) + ' (' + score + ')</span></div>' +
        '<div class="pl-aff-bar"><div class="pl-aff-fill" style="width:' + pct + '%"></div></div>' +
        (locId ? '<div class="muted" style="font-size:11px;margin-top:3px">Location: ' + esc(locId) + '</div>' : '') +
        '</div>';
      list.appendChild(row);
    });
  }
  card.querySelector("#plRelClose").addEventListener("click", function () { ov.remove(); });
  ov.appendChild(card);
  stage.appendChild(ov);
}

export function openQuestsOverlay(stage, game, session) {
  if (!stage || !game || !session) return;
  var sys = ensureSystemsShape(game);
  var qState = session.sys.quests || {};
  var list = Object.keys(qState).map(function (qid) {
    var st = qState[qid];
    var def = sys.quests.find(function (x) { return x.id === qid; }) || { id: qid, title: qid, desc: "" };
    return {
      title: def.title || def.id,
      category: def.category || "",
      iconImageId: def.iconImageId || "",
      desc: st.note || def.desc || "",
      details: def.reward ? ("Reward: " + def.reward) : "",
      badge: st.status === "completed" ? "Completed" : "Active",
      badgeOk: st.status === "completed"
    };
  });
  renderCustomPanelOverlay(stage, game, "quests", sys.questStyle, list, {
    onOpenInv: function () { openInventoryOverlay(stage, game, session, null); },
    onOpenAch: function () { openAchievementsOverlay(stage, game); }
  });
}

export function openCodexOverlay(stage, game, session) {
  if (!stage || !game || !session) return;
  var sys = ensureSystemsShape(game);
  var unlocked = session.sys.codexUnlocked || {};
  var entries = (sys.codex || []).filter(function (c) { return c.unlockedByDefault || unlocked[c.id]; }).map(function (c) {
    return {
      title: c.title || c.id,
      category: c.category || "Lore",
      iconImageId: c.iconImageId || "",
      desc: c.body || "",
      details: "",
      badge: c.category || ""
    };
  });
  renderCustomPanelOverlay(stage, game, "codex", sys.codexStyle, entries, {
    onOpenInv: function () { openInventoryOverlay(stage, game, session, null); },
    onOpenQuests: function () { openQuestsOverlay(stage, game, session); },
    onOpenAch: function () { openAchievementsOverlay(stage, game); }
  });
}

export function openGalleryCustomOverlay(stage, game, unlocks) {
  if (!stage || !game) return;
  var sys = ensureSystemsShape(game);
  unlocks = unlocks || { cgs: {}, endings: {} };
  var allScenes = ((game.scenes && game.scenes.dynamic) || []).concat((game.scenes && game.scenes.static) || []);
  var cgs = allScenes.filter(function (sc) { return !!sc.cgUnlock; });
  var endings = allScenes.filter(function (sc) { return !!(sc.endingTitle && String(sc.endingTitle).trim()); });
  var entries = [];
  cgs.forEach(function (sc) {
    var ok = !!(unlocks.cgs && unlocks.cgs[sc.id]);
    entries.push({
      title: ok ? (sc.cgTitle || sc.id) : "Locked CG",
      category: "CG",
      iconImageId: ok ? (sc.backgroundId || "") : "",
      hiddenIcon: !ok,
      locked: !ok,
      desc: ok ? ("Unlocked illustration from scene: " + (sc.cgTitle || sc.id)) : "Play through the story to unlock this CG.",
      details: "",
      badge: ok ? "CG" : "Locked",
      badgeOk: ok
    });
  });
  endings.forEach(function (sc) {
    var ok = !!(unlocks.endings && unlocks.endings[sc.id]);
    entries.push({
      title: ok ? sc.endingTitle : "Locked Ending",
      category: "Endings",
      iconImageId: ok ? (sc.backgroundId || "") : "",
      hiddenIcon: !ok,
      locked: !ok,
      desc: ok ? ("Reached ending: " + sc.endingTitle) : "Discover this story route to unlock the ending badge.",
      details: "",
      badge: ok ? "Reached" : "Locked",
      badgeOk: ok
    });
  });
  renderCustomPanelOverlay(stage, game, "gallery", sys.galleryStyle, entries, {});
}

export function openAchievementsOverlay(stage, game) {
  if (!stage || !game) return;
  var sys = ensureSystemsShape(game);
  var unlocked = loadAchievements(game.id);
  var list = (sys.achievements || []).map(function (a) {
    var ok = !!unlocked[a.id];
    var show = ok || !a.secret;
    return {
      title: show ? (a.title || a.id) : "Secret Achievement",
      category: a.tier || "",
      iconImageId: show ? (a.iconImageId || "") : "",
      hiddenIcon: !show,
      locked: !ok,
      desc: show ? (a.desc || "") : "Keep playing to discover this trophy.",
      details: "",
      badge: ok ? "Unlocked" : "Locked",
      badgeOk: ok
    };
  });
  renderCustomPanelOverlay(stage, game, "achievements", sys.achStyle, list, {});
}

export function openSystemsHubOverlay(stage, game, session, cbs) {
  if (!stage || !game || !session) return;
  stage.querySelectorAll(".pl-sys-overlay").forEach(function (e) { e.remove(); });
  var sys = ensureSystemsShape(game);
  var ov = document.createElement("div");
  ov.className = "player-save-overlay pl-sys-overlay";
  ov.addEventListener("click", function (e) { e.stopPropagation(); if (e.target === ov) ov.remove(); });
  var card = document.createElement("div");
  card.className = "save-card";
  var timeLine = sys.calendar.enabled ? '<div class="muted" style="margin-bottom:10px">Day <b>' + (session.sys.day || 1) + '</b> · <b>' + esc(currentPeriodName(game, session.sys)) + '</b></div>' : '';
  card.innerHTML = '<div class="save-head"><b>Story Menu</b><button class="pl-foot-btn" id="plHubClose">Close</button></div>' + timeLine + '<div class="pl-hub-grid" id="plHubGrid"></div>';
  var grid = card.querySelector("#plHubGrid");
  function addBtn(label, sub, fn) {
    var b = document.createElement("button");
    b.className = "btn pl-hub-btn";
    b.innerHTML = '<span><b>' + esc(label) + '</b><div class="muted" style="font-size:11px">' + esc(sub) + '</div></span>';
    b.addEventListener("click", function () { ov.remove(); fn(); });
    grid.appendChild(b);
  }
  if (sys.worldMap.locations.length) addBtn("World Map", sys.worldMap.locations.length + " locations (M)", function () { openWorldMapOverlay(stage, game, session, cbs.onJumpScene, cbs.onExecAction); });
  if (sys.items.length || Object.keys(session.sys.inventory || {}).length) addBtn("Inventory", "Items & Gear (I)", function () { openInventoryOverlay(stage, game, session, cbs.onJumpScene); });
  if ((game.assets && game.assets.characters || []).length) addBtn("Relationships", "Character Affinity", function () { openRelationshipsOverlay(stage, game, session); });
  if (sys.quests.length || Object.keys(session.sys.quests || {}).length) addBtn("Quest Log", "Objectives (Q)", function () { openQuestsOverlay(stage, game, session); });
  if (sys.codex.length) addBtn("Codex & Notes", "Lore & Messages (C)", function () { openCodexOverlay(stage, game, session); });
  if (sys.achievements.length) addBtn("Achievements", "Trophies", function () { openAchievementsOverlay(stage, game); });
  card.querySelector("#plHubClose").addEventListener("click", function () { ov.remove(); });
  ov.appendChild(card);
  stage.appendChild(ov);
}

// ---- Studio Systems Tab Builder (with Visual Stage Edit toggles for Map & Title Screen!) ----

export function renderSystemsTab(body, getGame, saveAndRefresh, dropdownFn, sceneIdsFn, stageEditCtrl) {
  var g = getGame();
  if (!g) return;
  var sys = ensureSystemsShape(g);
  var editMode = stageEditCtrl ? stageEditCtrl.getMode() : "scene";
  var bgs = (g.assets && g.assets.backgrounds) || [];

  // 1. Visual World Map Designer
  var wm = sys.worldMap;
  var wmDd = dropdownFn("World Map (" + wm.locations.length + " pins · " + (wm.renderMode || "fullscreen") + ")", false, "sysMap");
  wmDd.body.innerHTML =
    '<div class="row" style="margin-bottom:8px;gap:6px">' +
    '<button type="button" class="btn btn-small ' + (editMode === "map" ? "btn-primary" : "") + ' grow" id="sysEditMapStage">' + (editMode === "map" ? "Editing Map on Stage (Tap to Exit)" : "Preview &amp; Drag Map on Stage") + '</button>' +
    '</div>' +
    '<div class="dm-grid2">' +
    '<div class="field" style="margin:0"><label>Map Title</label><input class="input" id="sysMapTitle" value="' + esc(wm.title || "World Map") + '"></div>' +
    '<div class="field" style="margin:0"><label>Render Mode</label><select class="select" id="sysMapMode">' +
    '<option value="fullscreen"' + (wm.renderMode === "fullscreen" ? " selected" : "") + '>Full Screen (16:9)</option>' +
    '<option value="popup"' + (wm.renderMode === "popup" ? " selected" : "") + '>Pop-up Card</option>' +
    '<option value="custom"' + (wm.renderMode === "custom" ? " selected" : "") + '>Custom (Drag/Resize/Style)</option>' +
    '</select></div></div>' +
    '<div class="field" style="margin-top:8px"><label>Map Background</label><select class="select" id="sysMapBg"><option value="">Xenon Dark Grid</option>' +
    bgs.map(function (b) { return '<option value="' + esc(b.id) + '"' + (wm.bgId === b.id ? " selected" : "") + '>' + esc(b.id) + '</option>'; }).join("") +
    '</select></div>' +
    (wm.renderMode === "custom" ? (
      '<div class="dm-grid2" style="margin-top:6px">' +
      '<div class="field" style="margin:0"><label>X% / Y%</label><div class="row" style="gap:4px"><input type="number" class="input" id="sysMapX" value="' + esc(wm.customRect.x) + '"><input type="number" class="input" id="sysMapY" value="' + esc(wm.customRect.y) + '"></div></div>' +
      '<div class="field" style="margin:0"><label>W% / H%</label><div class="row" style="gap:4px"><input type="number" class="input" id="sysMapW" value="' + esc(wm.customRect.w) + '"><input type="number" class="input" id="sysMapH" value="' + esc(wm.customRect.h) + '"></div></div>' +
      '</div>'
    ) : '') +
    '<div class="field" style="margin-top:6px"><label>Map Container CSS (optional)</label><input class="input" id="sysMapCss" value="' + esc(wm.boxStyle || "") + '" placeholder="e.g. { border: 2px solid #fff; border-radius: 16px; }"></div>' +
    '<div class="row" style="gap:6px;margin-top:8px">' +
    '<button class="btn btn-small btn-primary grow" id="sysAddLoc">+ Add Location Pin</button>' +
    '<button class="btn btn-small grow" id="sysAddMapEx">+ Add Map Detail</button>' +
    '</div>' +
    '<div id="sysLocList" style="margin-top:8px"></div>' +
    '<div id="sysMapExList" style="margin-top:6px"></div>';

  wmDd.body.querySelector("#sysEditMapStage").addEventListener("click", function () {
    if (stageEditCtrl) stageEditCtrl.setMode(editMode === "map" ? "scene" : "map");
  });
  wmDd.body.querySelector("#sysMapTitle").addEventListener("change", function (e) {
    var gg = getGame(); ensureSystemsShape(gg).worldMap.title = e.target.value.trim() || "World Map"; saveAndRefresh(gg);
  });
  wmDd.body.querySelector("#sysMapMode").addEventListener("change", function (e) {
    var gg = getGame(); ensureSystemsShape(gg).worldMap.renderMode = e.target.value; saveAndRefresh(gg);
  });
  attachVisualPicker(wmDd.body.querySelector("#sysMapBg"), getGame, { kind: "background", title: "Choose Map Background" });
  wmDd.body.querySelector("#sysMapBg").addEventListener("change", function (e) {
    var gg = getGame(); ensureSystemsShape(gg).worldMap.bgId = e.target.value || null; saveAndRefresh(gg);
  });
  attachCssHelper(wmDd.body.querySelector("#sysMapCss"));
  wmDd.body.querySelector("#sysMapCss").addEventListener("change", function (e) {
    var gg = getGame(); ensureSystemsShape(gg).worldMap.boxStyle = e.target.value; saveAndRefresh(gg);
  });
  ["X", "Y", "W", "H"].forEach(function (k) {
    var el = wmDd.body.querySelector("#sysMap" + k);
    if (el) el.addEventListener("change", function () {
      var gg = getGame();
      ensureSystemsShape(gg).worldMap.customRect[k.toLowerCase()] = Number(el.value) || 10;
      saveAndRefresh(gg);
    });
  });
  wmDd.body.querySelector("#sysAddLoc").addEventListener("click", function () {
    openLocationEditor(getGame, null, saveAndRefresh, sceneIdsFn);
  });
  wmDd.body.querySelector("#sysAddMapEx").addEventListener("click", function () {
    openMapExtraEditor(getGame, null, saveAndRefresh, sceneIdsFn);
  });
  var locList = wmDd.body.querySelector("#sysLocList");
  wm.locations.forEach(function (loc, idx) {
    var r = document.createElement("div");
    r.className = "scene-row";
    r.innerHTML =
      '<div class="grow"><b>' + esc(loc.name || loc.id) + '</b> <span class="dm-badge">' + esc(loc.id) + '</span>' +
      '<div class="muted">(' + Math.round(loc.x || 50) + '%, ' + Math.round(loc.y || 50) + '%) -> ' + esc(loc.sceneId || "unlinked") + (loc.unlocked === false ? " · Locked" : "") + '</div></div>' +
      '<div class="row" style="gap:4px"><button class="btn btn-small">Edit</button><button class="btn btn-small btn-danger">Del</button></div>';
    var btns = r.querySelectorAll("button");
    btns[0].addEventListener("click", function () { openLocationEditor(getGame, idx, saveAndRefresh, sceneIdsFn); });
    btns[1].addEventListener("click", function () {
      var gg = getGame(); ensureSystemsShape(gg).worldMap.locations.splice(idx, 1); saveAndRefresh(gg);
    });
    locList.appendChild(r);
  });
  var exList = wmDd.body.querySelector("#sysMapExList");
  (wm.extras || []).forEach(function (ex, idx) {
    var r = document.createElement("div");
    r.className = "scene-row";
    r.innerHTML =
      '<div class="grow"><b>' + esc(ex.id) + '</b> <span class="dm-badge">' + esc(ex.kind) + '</span>' +
      '<div class="muted">(' + Math.round(ex.x || 10) + '%, ' + Math.round(ex.y || 10) + '%)' + (ex.action && ex.action !== "none" ? " · " + esc(ex.action) : "") + '</div></div>' +
      '<div class="row" style="gap:4px"><button class="btn btn-small">Edit</button><button class="btn btn-small btn-danger">Del</button></div>';
    var btns = r.querySelectorAll("button");
    btns[0].addEventListener("click", function () { openMapExtraEditor(getGame, idx, saveAndRefresh, sceneIdsFn); });
    btns[1].addEventListener("click", function () {
      var gg = getGame(); ensureSystemsShape(gg).worldMap.extras.splice(idx, 1); saveAndRefresh(gg);
    });
    exList.appendChild(r);
  });
  body.appendChild(wmDd.root);

  // 2. Visual Title Screen Designer
  var td = sys.titleDesigner;
  var titleOn = !!(g.scenes && g.scenes.settings && g.scenes.settings.titleScreen);
  var tdDd = dropdownFn("Title Screen Designer" + (titleOn ? " (On)" : " (Optional)"), false, "sysTitle");
  tdDd.body.innerHTML =
    '<div class="row" style="margin-bottom:8px;gap:8px">' +
    '<div class="toggle" id="sysTdOn" data-on="' + String(titleOn) + '"><div class="toggle-dot"></div></div>' +
    '<span class="muted grow">Show Title Menu on game start</span>' +
    '<button type="button" class="btn btn-small ' + (editMode === "title" ? "btn-primary" : "") + '" id="sysEditTitleStage">' + (editMode === "title" ? "Exit Preview" : "Edit on Stage") + '</button>' +
    '</div>' +
    '<div class="dm-grid2">' +
    '<div class="field" style="margin:0"><label>Panel Placement</label><select class="select" id="sysTdLayout">' +
    '<option value="left"' + (td.layout === "left" ? " selected" : "") + '>Left</option>' +
    '<option value="center"' + (td.layout === "center" ? " selected" : "") + '>Center</option>' +
    '<option value="right"' + (td.layout === "right" ? " selected" : "") + '>Right</option>' +
    '<option value="custom"' + (td.layout === "custom" ? " selected" : "") + '>Custom (Drag on Stage)</option>' +
    '</select></div>' +
    '<div class="field" style="margin:0"><label>Background Override</label><select class="select" id="sysTdBg"><option value="">Game Cover Art</option>' +
    bgs.map(function (b) { return '<option value="' + esc(b.id) + '"' + (td.bgId === b.id ? " selected" : "") + '>' + esc(b.id) + '</option>'; }).join("") +
    '</select></div></div>' +
    '<div class="dm-grid2" style="margin-top:6px">' +
    '<div class="field" style="margin:0"><label>Title Font Size (px)</label><input type="number" min="16" max="72" class="input" id="sysTdSize" value="' + esc(td.titleSize || 30) + '"></div>' +
    '<div class="field" style="margin:0"><label>Title Color</label><input type="color" id="sysTdColor" value="' + esc(td.titleColor || "#ffffff") + '"></div>' +
    '</div>' +
    '<div class="field" style="margin-top:6px"><label>Font Family (optional)</label><input class="input" id="sysTdFont" value="' + esc(td.fontFamily || "") + '" placeholder="e.g. Georgia, serif"></div>' +
    '<div class="field" style="margin-top:6px"><label>Panel Custom CSS</label><input class="input" id="sysTdPanelCss" value="' + esc(td.panelStyle || "") + '" placeholder="e.g. { background: rgba(0,0,0,0.6); border-radius: 20px; }"></div>' +
    '<div class="field" style="margin-top:6px"><label>Buttons Custom CSS</label><input class="input" id="sysTdBtnCss" value="' + esc(td.btnStyle || "") + '" placeholder="e.g. { border-radius: 999px; letter-spacing: 1px; }"></div>' +
    '<div class="row" style="margin-top:6px;gap:12px;flex-wrap:wrap">' +
    '<label style="margin:0;text-transform:none;font-size:12px"><input type="checkbox" id="sysTdIcon"' + (td.showIcon !== false ? " checked" : "") + '> Show Icon</label>' +
    '<label style="margin:0;text-transform:none;font-size:12px"><input type="checkbox" id="sysTdShowTitle"' + (td.showTitle !== false ? " checked" : "") + '> Show Title</label>' +
    '</div>' +
    '<div style="border-top:1px solid var(--line-soft);margin-top:10px;padding-top:8px">' +
    '<div class="row" style="justify-content:space-between;margin-bottom:6px;gap:6px"><b style="font-size:12px">Title Buttons (' + (td.buttons || []).length + ') &amp; Images (' + (td.images || []).length + ')</b><div class="row" style="gap:4px"><button type="button" class="btn btn-small" id="sysTdAddImg">+ Add Image</button><button type="button" class="btn btn-small btn-primary" id="sysTdAddBtn">+ Add Button</button></div></div>' +
    '<div id="sysTdImgList"></div>' +
    '<div id="sysTdBtnList"></div></div>';

  tdDd.body.querySelector("#sysTdOn").addEventListener("click", function () {
    var gg = getGame();
    if (!gg.scenes.settings) gg.scenes.settings = {};
    gg.scenes.settings.titleScreen = !gg.scenes.settings.titleScreen;
    saveAndRefresh(gg);
  });
  tdDd.body.querySelector("#sysEditTitleStage").addEventListener("click", function () {
    if (stageEditCtrl) stageEditCtrl.setMode(editMode === "title" ? "scene" : "title");
  });
  tdDd.body.querySelector("#sysTdLayout").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).titleDesigner.layout = e.target.value; saveAndRefresh(gg); });
  tdDd.body.querySelector("#sysTdBg").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).titleDesigner.bgId = e.target.value || null; saveAndRefresh(gg); });
  tdDd.body.querySelector("#sysTdSize").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).titleDesigner.titleSize = Number(e.target.value) || 30; saveAndRefresh(gg); });
  tdDd.body.querySelector("#sysTdColor").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).titleDesigner.titleColor = e.target.value; saveAndRefresh(gg); });
  tdDd.body.querySelector("#sysTdFont").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).titleDesigner.fontFamily = e.target.value.trim(); saveAndRefresh(gg); });
  attachCssHelper(tdDd.body.querySelector("#sysTdPanelCss"));
  attachCssHelper(tdDd.body.querySelector("#sysTdBtnCss"));
  tdDd.body.querySelector("#sysTdPanelCss").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).titleDesigner.panelStyle = e.target.value; saveAndRefresh(gg); });
  tdDd.body.querySelector("#sysTdBtnCss").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).titleDesigner.btnStyle = e.target.value; saveAndRefresh(gg); });
  tdDd.body.querySelector("#sysTdIcon").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).titleDesigner.showIcon = !!e.target.checked; saveAndRefresh(gg); });
  tdDd.body.querySelector("#sysTdShowTitle").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).titleDesigner.showTitle = !!e.target.checked; saveAndRefresh(gg); });
  attachVisualPicker(tdDd.body.querySelector("#sysTdBg"), getGame, { kind: "background", title: "Choose Title Background" });
  tdDd.body.querySelector("#sysTdAddImg").addEventListener("click", function () {
    import("./assetpicker.js").then(function (mod) {
      mod.openAssetPickerPopup(getGame(), {
        kind: "image", title: "Add Image to Title Screen", allowEmpty: false,
        onPick: function (imgId) {
          if (!imgId) return;
          var gg = getGame();
          ensureSystemsShape(gg).titleDesigner.images.push({ id: "timg_" + Date.now().toString(36).slice(-4), imageId: imgId, x: 52, y: 16, w: 30, h: 58, rot: 0, styleCode: "" });
          saveAndRefresh(gg);
        }
      });
    });
  });
  var tdImgList = tdDd.body.querySelector("#sysTdImgList");
  (td.images || []).forEach(function (im, idx) {
    var ir = document.createElement("div");
    ir.className = "scene-row";
    ir.innerHTML = '<div class="grow"><b>Image: ' + esc(im.imageId) + '</b> <span class="muted">(' + Math.round(im.x || 50) + '%, ' + Math.round(im.y || 15) + '%)</span></div><button class="btn btn-small btn-danger">Del</button>';
    ir.querySelector("button").addEventListener("click", function () {
      var gg = getGame(); ensureSystemsShape(gg).titleDesigner.images.splice(idx, 1); saveAndRefresh(gg);
    });
    tdImgList.appendChild(ir);
  });
  tdDd.body.querySelector("#sysTdAddBtn").addEventListener("click", function () { openTitleBtnEditor(getGame, null, saveAndRefresh, sceneIdsFn); });
  var tdBtnList = tdDd.body.querySelector("#sysTdBtnList");
  (td.buttons || []).forEach(function (tb, idx) {
    var r = document.createElement("div");
    r.className = "scene-row";
    r.innerHTML =
      '<div class="grow"><b>' + esc(tb.label || "Button") + '</b> <span class="dm-badge">' + esc(tb.action || "start") + '</span></div>' +
      '<div class="row" style="gap:4px">' +
      '<button class="btn btn-small" data-mv="-1"' + (idx === 0 ? " disabled" : "") + '>Up</button>' +
      '<button class="btn btn-small" data-mv="1"' + (idx === td.buttons.length - 1 ? " disabled" : "") + '>Dn</button>' +
      '<button class="btn btn-small" data-ed="1">Edit</button>' +
      '<button class="btn btn-small btn-danger" data-dl="1">Del</button></div>';
    r.querySelectorAll("[data-mv]").forEach(function (mb) {
      mb.addEventListener("click", function () {
        var dir = parseInt(mb.getAttribute("data-mv"), 10);
        var gg = getGame(); var arr = ensureSystemsShape(gg).titleDesigner.buttons;
        var ni = idx + dir;
        if (ni >= 0 && ni < arr.length) { var tmp = arr[ni]; arr[ni] = arr[idx]; arr[idx] = tmp; saveAndRefresh(gg); }
      });
    });
    r.querySelector("[data-ed]").addEventListener("click", function () { openTitleBtnEditor(getGame, idx, saveAndRefresh, sceneIdsFn); });
    r.querySelector("[data-dl]").addEventListener("click", function () {
      var gg = getGame(); ensureSystemsShape(gg).titleDesigner.buttons.splice(idx, 1); saveAndRefresh(gg);
    });
    tdBtnList.appendChild(r);
  });
  body.appendChild(tdDd.root);

  // 3. Global Event Triggers
  var evDd = dropdownFn("Global Event Triggers (" + sys.events.length + ")", false, "sysEvents");
  evDd.body.innerHTML =
    '<div class="muted" style="margin-bottom:6px">Auto-run actions on scene enter, variable change, time change, or manually via trigger_event.</div>' +
    '<button class="btn btn-small btn-primary" id="sysAddEv" style="width:100%">+ New Event Trigger</button><div id="sysEvList" style="margin-top:8px"></div>';
  evDd.body.querySelector("#sysAddEv").addEventListener("click", function () { openEventEditor(getGame, null, saveAndRefresh); });
  var evList = evDd.body.querySelector("#sysEvList");
  sys.events.forEach(function (ev, idx) {
    var r = document.createElement("div");
    r.className = "scene-row";
    r.innerHTML =
      '<div class="grow"><b>' + esc(ev.id) + '</b> <span class="dm-badge">' + esc(ev.trigger) + '</span>' + (ev.once ? ' <span class="dm-badge dm-badge-ok">Once</span>' : '') +
      '<div class="muted">' + (ev.condVar ? 'If ' + esc(ev.condVar) + ' ' + esc(ev.condOp) + ' ' + esc(ev.condVal) + ' -> ' : '') + esc(ev.action || "none") + ': ' + esc(ev.value || "") + '</div></div>' +
      '<div class="row" style="gap:4px"><button class="btn btn-small">Edit</button><button class="btn btn-small btn-danger">Del</button></div>';
    var btns = r.querySelectorAll("button");
    btns[0].addEventListener("click", function () { openEventEditor(getGame, idx, saveAndRefresh); });
    btns[1].addEventListener("click", function () { var gg = getGame(); ensureSystemsShape(gg).events.splice(idx, 1); saveAndRefresh(gg); });
    evList.appendChild(r);
  });
  body.appendChild(evDd.root);

  // 4. Time & Calendar HUD (Editable Position, Format, Font, CSS!)
  var cal = sys.calendar;
  var calDd = dropdownFn("Time & Calendar HUD" + (cal.enabled ? " (On)" : " (Optional)"), false, "sysCal");
  calDd.body.innerHTML =
    '<div class="row" style="margin-bottom:8px"><div class="toggle" id="sysCalOn" data-on="' + String(!!cal.enabled) + '"><div class="toggle-dot"></div></div><span class="muted">Show Day &amp; Time HUD badge in Player</span></div>' +
    '<div class="dm-grid2">' +
    '<div class="field" style="margin:0"><label>Start Day</label><input type="number" min="1" max="999" class="input" id="sysCalDay" value="' + esc(cal.startDay || 1) + '"></div>' +
    '<div class="field" style="margin:0"><label>HUD Position</label><select class="select" id="sysCalPos">' +
    '<option value="top-left"' + (cal.position === "top-left" ? " selected" : "") + '>Top Left</option>' +
    '<option value="top-right"' + (cal.position === "top-right" ? " selected" : "") + '>Top Right</option>' +
    '<option value="bottom-left"' + (cal.position === "bottom-left" ? " selected" : "") + '>Bottom Left</option>' +
    '<option value="bottom-right"' + (cal.position === "bottom-right" ? " selected" : "") + '>Bottom Right</option>' +
    '<option value="custom"' + (cal.position === "custom" ? " selected" : "") + '>Custom X%/Y%</option>' +
    '</select></div></div>' +
    (cal.position === "custom" ? '<div class="dm-grid2" style="margin-top:6px"><div class="field" style="margin:0"><label>X (%)</label><input type="number" class="input" id="sysCalX" value="' + esc(cal.x || 2) + '"></div><div class="field" style="margin:0"><label>Y (%)</label><input type="number" class="input" id="sysCalY" value="' + esc(cal.y || 2) + '"></div></div>' : '') +
    '<div class="dm-grid2" style="margin-top:6px">' +
    '<div class="field" style="margin:0"><label>Display Format</label><input class="input" id="sysCalFmt" value="' + esc(cal.format || "Day {{day}} · {{time}}") + '"></div>' +
    '<div class="field" style="margin:0"><label>Font Size (px)</label><input type="number" min="10" max="36" class="input" id="sysCalFs" value="' + esc(cal.fontSize || 13) + '"></div>' +
    '</div>' +
    '<div class="field" style="margin-top:6px"><label>Periods (comma-separated)</label><input class="input" id="sysCalPer" value="' + esc((cal.periods || []).join(", ")) + '"></div>' +
    '<div class="field" style="margin-top:6px"><label>HUD Custom CSS (optional)</label><input class="input" id="sysCalCss" value="' + esc(cal.hudStyle || "") + '" placeholder="e.g. { background: #111; border-radius: 6px; color: #ff0; }"></div>';
  calDd.body.querySelector("#sysCalOn").addEventListener("click", function () { var gg = getGame(); var c = ensureSystemsShape(gg).calendar; c.enabled = !c.enabled; saveAndRefresh(gg); });
  calDd.body.querySelector("#sysCalDay").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).calendar.startDay = Math.max(1, parseInt(e.target.value, 10) || 1); saveAndRefresh(gg); });
  calDd.body.querySelector("#sysCalPos").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).calendar.position = e.target.value; saveAndRefresh(gg); });
  var cx = calDd.body.querySelector("#sysCalX"); if (cx) cx.addEventListener("change", function () { var gg = getGame(); ensureSystemsShape(gg).calendar.x = Number(cx.value) || 2; saveAndRefresh(gg); });
  var cy = calDd.body.querySelector("#sysCalY"); if (cy) cy.addEventListener("change", function () { var gg = getGame(); ensureSystemsShape(gg).calendar.y = Number(cy.value) || 2; saveAndRefresh(gg); });
  calDd.body.querySelector("#sysCalFmt").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).calendar.format = e.target.value || "Day {{day}} · {{time}}"; saveAndRefresh(gg); });
  calDd.body.querySelector("#sysCalFs").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).calendar.fontSize = Number(e.target.value) || 13; saveAndRefresh(gg); });
  calDd.body.querySelector("#sysCalPer").addEventListener("change", function (e) {
    var gg = getGame();
    var arr = e.target.value.split(",").map(function (x) { return x.trim(); }).filter(Boolean);
    ensureSystemsShape(gg).calendar.periods = arr.length ? arr : ["Morning", "Afternoon", "Evening", "Night"];
    saveAndRefresh(gg);
  });
  attachCssHelper(calDd.body.querySelector("#sysCalCss"));
  calDd.body.querySelector("#sysCalCss").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).calendar.hudStyle = e.target.value; saveAndRefresh(gg); });
  body.appendChild(calDd.root);

  // Custom Menu Designer (open_menu — Item 18 & 19)
  var cm = sys.customMenu;
  var cmDd = dropdownFn("Custom Menu (open_menu · " + (cm.buttons || []).length + " btns)", false, "sysMenu");
  cmDd.body.innerHTML =
    '<div class="row" style="gap:6px;margin-bottom:8px">' +
    '<button type="button" class="btn btn-small ' + (editMode === "menu" ? "btn-primary" : "") + ' grow" id="sysEditMenuStage">' + (editMode === "menu" ? "Exit Menu Preview" : "Edit Menu Live on Stage") + '</button></div>' +
    '<div class="dm-grid2">' +
    '<div class="field" style="margin:0"><label>Menu Title</label><input class="input" id="sysCmTitle" value="' + esc(cm.titleText || "Story Menu") + '"></div>' +
    '<div class="field" style="margin:0"><label>Render Mode</label><select class="select" id="sysCmMode">' +
    '<option value="popup"' + (cm.renderMode === "popup" ? " selected" : "") + '>Pop-up</option>' +
    '<option value="fullscreen"' + (cm.renderMode === "fullscreen" ? " selected" : "") + '>Full Screen</option>' +
    '<option value="custom"' + (cm.renderMode === "custom" ? " selected" : "") + '>Custom (Drag/Resize)</option>' +
    '</select></div></div>' +
    '<div class="field" style="margin-top:6px"><label>Menu Background</label><select class="select" id="sysCmBg"><option value="">Dark Backdrop</option>' +
    bgs.map(function (b) { return '<option value="' + esc(b.id) + '"' + (cm.bgId === b.id ? " selected" : "") + '>' + esc(b.id) + '</option>'; }).join("") +
    '</select></div>' +
    '<div class="field" style="margin-top:6px"><label>Container CSS</label><input class="input" id="sysCmCss" value="' + esc(cm.panelStyle || "") + '" placeholder="Use Visual Builder below or type CSS"></div>' +
    '<div class="field" style="margin-top:6px"><label>Default Button CSS</label><input class="input" id="sysCmBtnCss" value="' + esc(cm.btnStyle || "") + '" placeholder="Use Visual Builder below or type CSS"></div>' +
    '<div class="sys-stack-btns" style="margin-top:8px">' +
    '<button type="button" class="btn btn-small btn-primary" id="sysCmAddBtn">+ Add Menu Button</button>' +
    '<button type="button" class="btn btn-small" id="sysCmAddEl">+ Add Element (Box / Text / Image)</button>' +
    '</div>' +
    '<div id="sysCmList" style="margin-top:8px"></div>';
  attachVisualPicker(cmDd.body.querySelector("#sysCmBg"), getGame, { kind: "background", title: "Choose Custom Menu Background" });
  attachCssHelper(cmDd.body.querySelector("#sysCmCss"));
  attachCssHelper(cmDd.body.querySelector("#sysCmBtnCss"));
  cmDd.body.querySelector("#sysCmBg").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).customMenu.bgId = e.target.value || null; saveAndRefresh(gg); });
  cmDd.body.querySelector("#sysCmAddBtn").addEventListener("click", function () { openFreeBtnEditor(getGame, "menu", null, saveAndRefresh, sceneIdsFn); });
  cmDd.body.querySelector("#sysCmAddEl").addEventListener("click", function () { openFreeElEditor(getGame, "menu", null, saveAndRefresh); });
  var cmList = cmDd.body.querySelector("#sysCmList");
  (cm.buttons || []).forEach(function (mb, idx) {
    var r = document.createElement("div"); r.className = "scene-row";
    r.innerHTML = '<div class="grow"><b>Btn: ' + esc(mb.label || "Button") + '</b> <span class="dm-badge">' + esc(mb.action || "open_map") + '</span></div><div class="row" style="gap:4px"><button class="btn btn-small" data-e="1">Edit</button><button class="btn btn-small btn-danger" data-d="1">Del</button></div>';
    r.querySelector("[data-e]").addEventListener("click", function () { openFreeBtnEditor(getGame, "menu", idx, saveAndRefresh, sceneIdsFn); });
    r.querySelector("[data-d]").addEventListener("click", function () { var gg = getGame(); ensureSystemsShape(gg).customMenu.buttons.splice(idx, 1); saveAndRefresh(gg); });
    cmList.appendChild(r);
  });
  (cm.elements || []).forEach(function (el, idx) {
    var r = document.createElement("div"); r.className = "scene-row";
    r.innerHTML = '<div class="grow"><b>' + esc(el.kind || "box") + ': ' + esc(el.text || el.imageId || el.id) + '</b></div><div class="row" style="gap:4px"><button class="btn btn-small" data-e="1">Edit</button><button class="btn btn-small btn-danger" data-d="1">Del</button></div>';
    r.querySelector("[data-e]").addEventListener("click", function () { openFreeElEditor(getGame, "menu", idx, saveAndRefresh); });
    r.querySelector("[data-d]").addEventListener("click", function () { var gg = getGame(); ensureSystemsShape(gg).customMenu.elements.splice(idx, 1); saveAndRefresh(gg); });
    cmList.appendChild(r);
  });
  cmDd.body.querySelector("#sysEditMenuStage").addEventListener("click", function () { if (stageEditCtrl) stageEditCtrl.setMode(editMode === "menu" ? "scene" : "menu"); });
  cmDd.body.querySelector("#sysCmTitle").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).customMenu.titleText = e.target.value; saveAndRefresh(gg); });
  cmDd.body.querySelector("#sysCmMode").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).customMenu.renderMode = e.target.value; saveAndRefresh(gg); });
  cmDd.body.querySelector("#sysCmCss").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).customMenu.panelStyle = e.target.value; saveAndRefresh(gg); });
  cmDd.body.querySelector("#sysCmBtnCss").addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg).customMenu.btnStyle = e.target.value; saveAndRefresh(gg); });
  body.appendChild(cmDd.root);

  // Live 16:9 Free-Form Canvas Designers for Inventory, Quests & Achievements (v7.0)
  [
    ["inventory", "Inventory Canvas Designer", "inventoryStyle", "sysInvDesigner"],
    ["quests", "Quest Log Canvas Designer", "questStyle", "sysQDesigner"],
    ["achievements", "Achievements Canvas Designer", "achStyle", "sysAchDesigner"],
    ["codex", "Codex / Lore / Phone Canvas Designer", "codexStyle", "sysCodexDesigner"],
    ["gallery", "CG Gallery & Endings Canvas Designer", "galleryStyle", "sysGalDesigner"]
  ].forEach(function (spec) {
    var pMode = spec[0], pTitle = spec[1], prop = spec[2], ddId = spec[3];
    var cfg = sys[prop];
    var dd = dropdownFn(pTitle, false, ddId);
    dd.body.innerHTML =
      '<div class="sys-stack-btns" style="margin-bottom:8px">' +
      '<button type="button" class="btn btn-small ' + (editMode === pMode ? "btn-primary" : "") + '" data-stage="1">' + (editMode === pMode ? "Exit Live Stage Editor" : "Live Edit " + pTitle.split(" ")[0] + " on Stage") + '</button>' +
      '</div>' +
      '<div class="dm-grid2" style="margin-bottom:8px">' +
      '<button type="button" class="btn btn-small" data-add="image">+ Add Image/Sticker</button>' +
      '<button type="button" class="btn btn-small" data-add="text">+ Add Text Header</button>' +
      '<button type="button" class="btn btn-small" data-add="box">+ Add Deco Box</button>' +
      '<button type="button" class="btn btn-small" data-add="button">+ Add Action Button</button>' +
      '</div>' +
      '<div class="dm-grid2">' +
      '<div class="field" style="margin:0"><label>Render Mode</label><select class="select" data-f="renderMode">' +
      '<option value="fullscreen"' + (cfg.renderMode === "fullscreen" ? " selected" : "") + '>Full Screen (16:9)</option>' +
      '<option value="popup"' + (cfg.renderMode === "popup" ? " selected" : "") + '>Pop-up Window</option>' +
      '<option value="custom"' + (cfg.renderMode === "custom" ? " selected" : "") + '>Custom Frame</option>' +
      '</select></div>' +
      '<div class="field" style="margin:0"><label>Background Image</label><select class="select" data-f="bgId"><option value="">None</option>' +
      allImageOptions(g).map(function (im) { return '<option value="' + esc(im.id) + '"' + (cfg.bgId === im.id ? " selected" : "") + '>' + esc(im.label) + '</option>'; }).join("") +
      '</select></div></div>' +
      '<div class="dm-grid2" style="margin-top:6px">' +
      '<div class="field" style="margin:0"><label>Grid Columns</label><input type="number" min="1" max="10" class="input" data-g="cols" value="' + esc(cfg.grid.cols || 6) + '"></div>' +
      '<div class="field" style="margin:0"><label>Total Slots</label><input type="number" min="1" max="60" class="input" data-g="totalSlots" value="' + esc(cfg.grid.totalSlots || 24) + '"></div>' +
      '</div>' +
      '<div class="dm-grid2" style="margin-top:6px">' +
      '<label style="font-size:12px"><input type="checkbox" data-gc="squareSlots"' + (cfg.grid.squareSlots ? " checked" : "") + '> 1:1 Square Slots</label>' +
      '<label style="font-size:12px"><input type="checkbox" data-gc="showNames"' + (cfg.grid.showNames ? " checked" : "") + '> Show Names in Slots</label>' +
      '<label style="font-size:12px"><input type="checkbox" data-pb="enabled"' + (cfg.previewBox.enabled ? " checked" : "") + '> Show Preview Box</label>' +
      '<label style="font-size:12px"><input type="checkbox" data-ib="enabled"' + (cfg.infoBox.enabled ? " checked" : "") + '> Show Info/Desc Box</label>' +
      '</div>' +
      '<div class="field" style="margin-top:6px"><label>Canvas / Panel CSS</label><input class="input" data-f="panelStyle" value="' + esc(cfg.panelStyle || "") + '" placeholder="e.g. { background: #f8b4c8; }"></div>' +
      '<div class="field" style="margin-top:6px"><label>Slot / Card CSS</label><input class="input" data-g="slotStyle" value="' + esc(cfg.grid.slotStyle || "") + '" placeholder="e.g. { background: rgba(0,0,0,0.3); border-radius: 10px; }"></div>' +
      '<div class="field" style="margin-top:6px"><label>Preview Box CSS</label><input class="input" data-pb="styleCode" value="' + esc(cfg.previewBox.styleCode || "") + '"></div>' +
      '<div class="field" style="margin-top:6px"><label>Info / Description Box CSS</label><input class="input" data-ib="styleCode" value="' + esc(cfg.infoBox.styleCode || "") + '"></div>' +
      '<div class="sys-sub-list" data-elist="1" style="margin-top:8px"></div>';

    attachVisualPicker(dd.body.querySelector('[data-f="bgId"]'), g, { kind: "image", title: "Choose " + pTitle + " Background" });
    attachCssHelper(dd.body.querySelector('[data-f="panelStyle"]'));
    attachCssHelper(dd.body.querySelector('[data-g="slotStyle"]'));
    attachCssHelper(dd.body.querySelector('[data-pb="styleCode"]'));
    attachCssHelper(dd.body.querySelector('[data-ib="styleCode"]'));

    dd.body.querySelector('[data-stage]').addEventListener("click", function () {
      if (stageEditCtrl) stageEditCtrl.setMode(editMode === pMode ? "scene" : pMode);
    });
    dd.body.querySelectorAll('[data-add]').forEach(function (btn) {
      btn.addEventListener("click", function () {
        openPanelElEditor(getGame, prop, null, btn.getAttribute("data-add"), saveAndRefresh, sceneIdsFn);
      });
    });
    dd.body.querySelector('[data-f="renderMode"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].renderMode = e.target.value; saveAndRefresh(gg); });
    dd.body.querySelector('[data-f="bgId"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].bgId = e.target.value || null; saveAndRefresh(gg); });
    dd.body.querySelector('[data-f="panelStyle"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].panelStyle = e.target.value; saveAndRefresh(gg); });
    dd.body.querySelector('[data-g="cols"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].grid.cols = Math.max(1, Math.min(10, Number(e.target.value) || 6)); saveAndRefresh(gg); });
    dd.body.querySelector('[data-g="totalSlots"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].grid.totalSlots = Math.max(1, Math.min(60, Number(e.target.value) || 24)); saveAndRefresh(gg); });
    dd.body.querySelector('[data-g="slotStyle"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].grid.slotStyle = e.target.value; saveAndRefresh(gg); });
    dd.body.querySelector('[data-gc="squareSlots"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].grid.squareSlots = !!e.target.checked; saveAndRefresh(gg); });
    dd.body.querySelector('[data-gc="showNames"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].grid.showNames = !!e.target.checked; saveAndRefresh(gg); });
    dd.body.querySelector('[data-pb="enabled"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].previewBox.enabled = !!e.target.checked; saveAndRefresh(gg); });
    dd.body.querySelector('[data-pb="styleCode"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].previewBox.styleCode = e.target.value; saveAndRefresh(gg); });
    dd.body.querySelector('[data-ib="enabled"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].infoBox.enabled = !!e.target.checked; saveAndRefresh(gg); });
    dd.body.querySelector('[data-ib="styleCode"]').addEventListener("change", function (e) { var gg = getGame(); ensureSystemsShape(gg)[prop].infoBox.styleCode = e.target.value; saveAndRefresh(gg); });

    var elList = dd.body.querySelector('[data-elist]');
    (cfg.elements || []).forEach(function (el, idx) {
      var r = document.createElement("div"); r.className = "scene-row";
      r.innerHTML = '<div class="grow"><b>' + esc(el.kind || "box") + ': ' + esc(el.text || el.imageId || el.id) + '</b>' + (el.action && el.action !== "none" ? ' <span class="dm-badge">' + esc(el.action) + '</span>' : '') + '</div><div class="row" style="gap:4px"><button class="btn btn-small" data-e="1">Edit</button><button class="btn btn-small btn-danger" data-d="1">Del</button></div>';
      r.querySelector("[data-e]").addEventListener("click", function () { openPanelElEditor(getGame, prop, idx, el.kind, saveAndRefresh, sceneIdsFn); });
      r.querySelector("[data-d]").addEventListener("click", function () { var gg = getGame(); ensureSystemsShape(gg)[prop].elements.splice(idx, 1); saveAndRefresh(gg); });
      elList.appendChild(r);
    });
    body.appendChild(dd.root);
  });

  // 5-8. Inventory, Quests, Achievements, Codex (compact collapsible cards)
  [["items", "Inventory Items", "sysItems"], ["quests", "Quests", "sysQuests"], ["achievements", "Achievements", "sysAch"], ["codex", "Codex & Lore", "sysCodex"]].forEach(function (cfg) {
    var key = cfg[0], title = cfg[1], ddKey = cfg[2];
    var arr = sys[key] || [];
    var dd = dropdownFn(title + " (" + arr.length + ")", false, ddKey);
    dd.body.innerHTML = '<button class="btn btn-small btn-primary" data-add="' + key + '" style="width:100%">+ Add ' + esc(title.replace(/s$/, "")) + '</button><div class="sys-sub-list" style="margin-top:8px"></div>';
    dd.body.querySelector('[data-add]').addEventListener("click", function () { openSimpleItemEditor(getGame, key, null, saveAndRefresh); });
    var lEl = dd.body.querySelector(".sys-sub-list");
    arr.forEach(function (item, idx) {
      var r = document.createElement("div");
      r.className = "scene-row";
      r.innerHTML = '<div class="grow"><b>' + esc(item.name || item.title || item.id) + '</b> <span class="dm-badge">' + esc(item.id) + '</span><div class="muted">' + esc(item.desc || item.category || "") + '</div></div><div class="row" style="gap:4px"><button class="btn btn-small">Edit</button><button class="btn btn-small btn-danger">Del</button></div>';
      var bs = r.querySelectorAll("button");
      bs[0].addEventListener("click", function () { openSimpleItemEditor(getGame, key, idx, saveAndRefresh); });
      bs[1].addEventListener("click", function () { var gg = getGame(); ensureSystemsShape(gg)[key].splice(idx, 1); saveAndRefresh(gg); });
      lEl.appendChild(r);
    });
    body.appendChild(dd.root);
  });
}

function openLocationEditor(getGame, idx, saveAndRefresh, sceneIdsFn) {
  var g = getGame();
  var sys = ensureSystemsShape(g);
  var loc = idx != null ? sys.worldMap.locations[idx] : { id: "loc_" + (sys.worldMap.locations.length + 1), name: "Town Square", desc: "", x: 50, y: 50, sceneId: "", unlocked: true, lockHint: "", icon: "pin", iconImageId: "", fontSize: 12, fontFamily: "", color: "", pinStyle: "" };
  var scIds = sceneIdsFn ? sceneIdsFn() : [];
  var imgOpts = allImageOptions(g);
  var b = document.createElement("div");
  b.innerHTML =
    '<div class="dm-grid2">' +
    '<div class="field"><label>Location ID</label><input class="input" id="leId" value="' + esc(loc.id) + '"></div>' +
    '<div class="field"><label>Display Name</label><input class="input" id="leName" value="' + esc(loc.name || "") + '"></div>' +
    '</div>' +
    '<div class="field"><label>Description (hover hint)</label><input class="input" id="leDesc" value="' + esc(loc.desc || "") + '"></div>' +
    '<div class="dm-grid2">' +
    '<div class="field"><label>Map X (%)</label><input type="number" min="4" max="96" class="input" id="leX" value="' + esc(loc.x != null ? loc.x : 50) + '"></div>' +
    '<div class="field"><label>Map Y (%)</label><input type="number" min="5" max="95" class="input" id="leY" value="' + esc(loc.y != null ? loc.y : 50) + '"></div>' +
    '</div>' +
    '<div class="field"><label>Destination Scene</label><select class="select" id="leScene"><option value="">-- Select Scene --</option>' +
    scIds.map(function (sid) { return '<option value="' + esc(sid) + '"' + (loc.sceneId === sid ? " selected" : "") + '>' + esc(sid) + '</option>'; }).join("") +
    '</select></div>' +
    '<div class="dm-grid2">' +
    '<div class="field"><label>SVG Icon</label><select class="select" id="leIcon">' +
    MAP_PIN_ICONS.map(function (ic) { return '<option value="' + esc(ic.id) + '"' + ((loc.icon || "pin") === ic.id ? " selected" : "") + '>' + esc(ic.label) + '</option>'; }).join("") +
    '</select></div>' +
    '<div class="field"><label>Custom Image Icon (optional)</label><select class="select" id="leIconImg"><option value="">Use SVG Icon</option>' +
    imgOpts.map(function (im) { return '<option value="' + esc(im.id) + '"' + (loc.iconImageId === im.id ? " selected" : "") + '>' + esc(im.label) + '</option>'; }).join("") +
    '</select></div></div>' +
    '<div class="dm-grid2">' +
    '<div class="field"><label>Font Size (px)</label><input type="number" min="9" max="32" class="input" id="leFs" value="' + esc(loc.fontSize || 12) + '"></div>' +
    '<div class="field"><label>Text Color</label><input type="color" id="leCol" value="' + esc(loc.color || "#ffffff") + '"></div>' +
    '</div>' +
    '<div class="field"><label>Font Family (optional)</label><input class="input" id="leFont" value="' + esc(loc.fontFamily || "") + '" placeholder="e.g. Georgia, serif"></div>' +
    '<div class="field"><label>Custom Pin CSS (optional)</label><input class="input" id="leCss" value="' + esc(loc.pinStyle || "") + '" placeholder="e.g. { background: #1a1208; border-color: gold; border-radius: 4px; }"></div>' +
    '<div class="field"><label><input type="checkbox" id="leUnl"' + (loc.unlocked !== false ? " checked" : "") + '> Unlocked by default</label></div>' +
    '<div class="field"><label>Lock Message (if locked)</label><input class="input" id="leLock" value="' + esc(loc.lockHint || "") + '" placeholder="e.g. Gate is locked until Night"></div>';
  attachVisualPicker(b.querySelector("#leIconImg"), g, { kind: "image", title: "Pick Pin Icon Image" });
  attachCssHelper(b.querySelector("#leCss"));
  showPopup({
    title: idx != null ? "Edit Map Location" : "Add Map Location",
    body: b,
    actions: [{
      label: "Save", kind: "primary", onClick: function () {
        var gg = getGame();
        var s2 = ensureSystemsShape(gg);
        var obj = {
          id: b.querySelector("#leId").value.trim().replace(/[^A-Za-z0-9_-]/g, "") || ("loc_" + Date.now()),
          name: b.querySelector("#leName").value.trim() || "Location",
          desc: b.querySelector("#leDesc").value.trim(),
          x: Math.max(4, Math.min(96, Number(b.querySelector("#leX").value) || 50)),
          y: Math.max(5, Math.min(95, Number(b.querySelector("#leY").value) || 50)),
          sceneId: b.querySelector("#leScene").value || "",
          icon: b.querySelector("#leIcon").value || "pin",
          iconImageId: b.querySelector("#leIconImg").value || "",
          fontSize: Number(b.querySelector("#leFs").value) || 12,
          color: b.querySelector("#leCol").value || "",
          fontFamily: b.querySelector("#leFont").value.trim(),
          pinStyle: b.querySelector("#leCss").value.trim(),
          unlocked: !!b.querySelector("#leUnl").checked,
          lockHint: b.querySelector("#leLock").value.trim()
        };
        if (idx != null) s2.worldMap.locations[idx] = obj;
        else s2.worldMap.locations.push(obj);
        closePopup();
        saveAndRefresh(gg);
      }
    }]
  });
}

function openMapExtraEditor(getGame, idx, saveAndRefresh, sceneIdsFn) {
  var g = getGame();
  var sys = ensureSystemsShape(g);
  var ex = idx != null ? sys.worldMap.extras[idx] : { id: "detail_" + (sys.worldMap.extras.length + 1), kind: "button", x: 12, y: 18, w: 16, h: 10, text: "Travel Log", imageId: "", styleCode: "", action: "none", value: "", closeOnClick: false };
  var imgOpts = allImageOptions(g);
  var b = document.createElement("div");
  b.innerHTML =
    '<div class="dm-grid2">' +
    '<div class="field"><label>Detail ID</label><input class="input" id="meId" value="' + esc(ex.id) + '"></div>' +
    '<div class="field"><label>Element Type</label><select class="select" id="meKind">' +
    '<option value="button"' + (ex.kind === "button" ? " selected" : "") + '>Button</option>' +
    '<option value="image"' + (ex.kind === "image" ? " selected" : "") + '>Image (clickable)</option>' +
    '<option value="box"' + (ex.kind === "box" ? " selected" : "") + '>Decorative Box</option>' +
    '<option value="text"' + (ex.kind === "text" ? " selected" : "") + '>Text Label</option>' +
    '</select></div></div>' +
    '<div class="field"><label>Text / Label</label><input class="input" id="meText" value="' + esc(ex.text || "") + '"></div>' +
    '<div class="field"><label>Image Asset (for Image type)</label><select class="select" id="meImg"><option value="">None</option>' +
    imgOpts.map(function (im) { return '<option value="' + esc(im.id) + '"' + (ex.imageId === im.id ? " selected" : "") + '>' + esc(im.label) + '</option>'; }).join("") +
    '</select></div>' +
    '<div class="dm-grid2">' +
    '<div class="field"><label>X% / Y%</label><div class="row" style="gap:4px"><input type="number" class="input" id="meX" value="' + esc(ex.x) + '"><input type="number" class="input" id="meY" value="' + esc(ex.y) + '"></div></div>' +
    '<div class="field"><label>W% / H%</label><div class="row" style="gap:4px"><input type="number" class="input" id="meW" value="' + esc(ex.w) + '"><input type="number" class="input" id="meH" value="' + esc(ex.h) + '"></div></div>' +
    '</div>' +
    '<div class="dm-grid2">' +
    '<div class="field"><label>Click Action</label><select class="select" id="meAct">' +
    ["none", "jump_to_scene", "open_inventory", "open_quests", "open_relationships", "open_codex", "trigger_event", "show_banner", "run_js"].map(function (a) {
      return '<option value="' + a + '"' + ((ex.action || "none") === a ? " selected" : "") + '>' + a + '</option>';
    }).join("") +
    '</select></div>' +
    '<div class="field"><label>Action Value</label><input class="input" id="meVal" value="' + esc(ex.value || "") + '"></div></div>' +
    '<div class="field"><label>Custom CSS Style</label><input class="input" id="meCss" value="' + esc(ex.styleCode || "") + '" placeholder="e.g. { background: #111; border: 1px solid #fff; border-radius: 10px; }"></div>';
  attachVisualPicker(b.querySelector("#meImg"), g, { kind: "image", title: "Pick Map Detail Image" });
  attachCssHelper(b.querySelector("#meCss"));
  showPopup({
    title: idx != null ? "Edit Map Detail" : "Add Map Detail",
    body: b,
    actions: [{
      label: "Save", kind: "primary", onClick: function () {
        var gg = getGame();
        var s2 = ensureSystemsShape(gg);
        var obj = {
          id: b.querySelector("#meId").value.trim().replace(/[^A-Za-z0-9_-]/g, "") || ("detail_" + Date.now()),
          kind: b.querySelector("#meKind").value,
          text: b.querySelector("#meText").value,
          imageId: b.querySelector("#meImg").value || "",
          x: Number(b.querySelector("#meX").value) || 10,
          y: Number(b.querySelector("#meY").value) || 10,
          w: Math.max(4, Number(b.querySelector("#meW").value) || 16),
          h: Math.max(4, Number(b.querySelector("#meH").value) || 10),
          action: b.querySelector("#meAct").value,
          value: b.querySelector("#meVal").value.trim(),
          styleCode: b.querySelector("#meCss").value.trim()
        };
        if (idx != null) s2.worldMap.extras[idx] = obj;
        else s2.worldMap.extras.push(obj);
        closePopup();
        saveAndRefresh(gg);
      }
    }]
  });
}

function openEventEditor(getGame, idx, saveAndRefresh) {
  var g = getGame();
  var sys = ensureSystemsShape(g);
  var ev = idx != null ? sys.events[idx] : { id: "ev_" + (sys.events.length + 1), trigger: "on_var_change", filter: "", condVar: "", condOp: ">=", condVal: "", once: true, action: "jump_to_scene", value: "" };
  var b = document.createElement("div");
  b.innerHTML =
    '<div class="dm-grid2">' +
    '<div class="field"><label>Event ID</label><input class="input" id="eeId" value="' + esc(ev.id) + '"></div>' +
    '<div class="field"><label>Trigger Type</label><select class="select" id="eeTrig">' +
    '<option value="manual"' + (ev.trigger === "manual" ? " selected" : "") + '>Manual (trigger_event)</option>' +
    '<option value="on_scene_enter"' + (ev.trigger === "on_scene_enter" ? " selected" : "") + '>On Scene Enter</option>' +
    '<option value="on_var_change"' + (ev.trigger === "on_var_change" ? " selected" : "") + '>On Variable Change</option>' +
    '<option value="on_time_change"' + (ev.trigger === "on_time_change" ? " selected" : "") + '>On Time / Day Change</option>' +
    '</select></div></div>' +
    '<div class="field"><label>Trigger Filter (optional Scene ID / Var ID / Day Period)</label><input class="input" id="eeFilt" value="' + esc(ev.filter || "") + '" placeholder="e.g. hp or scene_forest or Day 2 Night"></div>' +
    '<div class="field"><label>Condition (optional)</label><div class="dm-grid2">' +
    '<input class="input" id="eeCV" placeholder="Variable ID" value="' + esc(ev.condVar || "") + '">' +
    '<div class="row" style="gap:6px"><select class="select" id="eeCO" style="width:74px">' + IF_OPS.map(function (o) { return '<option value="' + esc(o) + '"' + ((ev.condOp || ">=") === o ? " selected" : "") + '>' + esc(o) + '</option>'; }).join("") + '</select><input class="input grow" id="eeCVl" placeholder="Value" value="' + esc(ev.condVal != null ? String(ev.condVal) : "") + '"></div></div></div>' +
    '<div class="dm-grid2">' +
    '<div class="field"><label>Action to Run</label><select class="select" id="eeAct">' +
    ["jump_to_scene", "call_scene", "open_map", "unlock_location", "unlock_achievement", "set_quest", "complete_quest", "unlock_codex", "give_item", "add_affinity", "show_banner", "play_bgm", "stage_fx", "call_gui", "run_js"].map(function (a) {
      return '<option value="' + a + '"' + (ev.action === a ? " selected" : "") + '>' + a + '</option>';
    }).join("") +
    '</select></div>' +
    '<div class="field"><label>Action Value</label><input class="input" id="eeVal" value="' + esc(ev.value || "") + '" placeholder="e.g. scene_gameover"></div></div>' +
    '<div class="field"><label><input type="checkbox" id="eeOnce"' + (ev.once !== false ? " checked" : "") + '> Fire once per playthrough</label></div>';
  showPopup({
    title: idx != null ? "Edit Global Event Trigger" : "New Global Event Trigger",
    body: b,
    actions: [{
      label: "Save", kind: "primary", onClick: function () {
        var gg = getGame();
        var s2 = ensureSystemsShape(gg);
        var obj = {
          id: b.querySelector("#eeId").value.trim().replace(/[^A-Za-z0-9_-]/g, "") || ("ev_" + Date.now()),
          trigger: b.querySelector("#eeTrig").value,
          filter: b.querySelector("#eeFilt").value.trim(),
          condVar: b.querySelector("#eeCV").value.trim(),
          condOp: b.querySelector("#eeCO").value,
          condVal: parseVarValue(b.querySelector("#eeCVl").value),
          action: b.querySelector("#eeAct").value,
          value: b.querySelector("#eeVal").value.trim(),
          once: !!b.querySelector("#eeOnce").checked
        };
        if (idx != null) s2.events[idx] = obj;
        else s2.events.push(obj);
        closePopup();
        saveAndRefresh(gg);
      }
    }]
  });
}

function openSimpleItemEditor(getGame, bucket, idx, saveAndRefresh) {
  var g = getGame();
  var sys = ensureSystemsShape(g);
  var isItem = bucket === "items";
  var isCodex = bucket === "codex";
  var isAch = bucket === "achievements";
  var isQuest = bucket === "quests";
  var cur = idx != null ? sys[bucket][idx] : { id: bucket.slice(0, 3) + "_" + (sys[bucket].length + 1), name: "", title: "", category: "", tier: "", iconImageId: "", desc: "", details: "", reward: "", body: "", useSceneId: "", secret: false };
  var imgOpts = allImageOptions(g);
  var b = document.createElement("div");
  b.innerHTML =
    '<div class="dm-grid2">' +
    '<div class="field"><label>ID</label><input class="input" id="seId" value="' + esc(cur.id) + '"></div>' +
    '<div class="field"><label>' + (isItem ? "Item Name" : "Title") + '</label><input class="input" id="seTitle" value="' + esc(isItem ? (cur.name || "") : (cur.title || "")) + '"></div>' +
    '</div>' +
    (!isCodex ? '<div class="dm-grid2">' +
      '<div class="field"><label>' + (isAch ? "Tier / Group (optional)" : "Category / Tab (optional)") + '</label><input class="input" id="seCat" value="' + esc(isAch ? (cur.tier || "") : (cur.category || "")) + '" placeholder="' + (isItem ? "e.g. Personal, Ingredients" : (isAch ? "e.g. Gold, Story" : "e.g. Main, Side")) + '"></div>' +
      '<div class="field"><label>Icon Image (optional)</label><select class="select" id="seIcon"><option value="">Default Icon</option>' +
      imgOpts.map(function (im) { return '<option value="' + esc(im.id) + '"' + (cur.iconImageId === im.id ? " selected" : "") + '>' + esc(im.label) + '</option>'; }).join("") +
      '</select></div></div>' : '<div class="dm-grid2"><div class="field"><label>Category</label><input class="input" id="seCat" value="' + esc(cur.category || "Lore") + '"></div><div class="field"><label>Image / Icon (optional)</label><select class="select" id="seIcon"><option value="">None</option>' + imgOpts.map(function (im) { return '<option value="' + esc(im.id) + '"' + (cur.iconImageId === im.id ? " selected" : "") + '>' + esc(im.label) + '</option>'; }).join("") + '</select></div></div>') +
    '<div class="field"><label>' + (isCodex ? "Entry Content" : "Description") + '</label><textarea class="textarea" id="seDesc">' + esc(isCodex ? (cur.body || "") : (cur.desc || "")) + '</textarea></div>' +
    (isItem ? '<div class="field"><label>Custom Details / Stats / Lore (optional)</label><textarea class="textarea" id="seDet" placeholder="e.g. Rarity: Rare\nEffect: Restores 50 Energy">' + esc(cur.details || "") + '</textarea></div>' : '') +
    (isItem ? '<div class="field"><label>Use Target Scene ID (optional)</label><input class="input" id="seUse" value="' + esc(cur.useSceneId || "") + '" placeholder="Scene ID triggered when player clicks Use"></div>' : '') +
    (isQuest ? '<div class="field"><label>Reward / Extra Details (optional)</label><input class="input" id="seRew" value="' + esc(cur.reward || "") + '" placeholder="e.g. 100 Gold + Cafe Key"></div><div class="field"><label><input type="checkbox" id="seStartAct"' + (cur.startActive ? " checked" : "") + '> Give to player immediately at game start (visible right away)</label></div>' : '') +
    (isAch ? '<div class="field"><label><input type="checkbox" id="seSec"' + (cur.secret ? " checked" : "") + '> Hide title/icon/description until unlocked (Secret)</label></div>' : '');

  if (b.querySelector("#seIcon")) {
    attachVisualPicker(b.querySelector("#seIcon"), g, { kind: "image", title: "Choose Icon Image" });
  }
  showPopup({
    title: (idx != null ? "Edit " : "Add ") + bucket.charAt(0).toUpperCase() + bucket.slice(1),
    body: b,
    actions: [{
      label: "Save", kind: "primary", onClick: function () {
        var gg = getGame();
        var s2 = ensureSystemsShape(gg);
        var id = b.querySelector("#seId").value.trim().replace(/[^A-Za-z0-9_-]/g, "") || ("id_" + Date.now());
        var title = b.querySelector("#seTitle").value.trim() || id;
        var desc = b.querySelector("#seDesc").value.trim();
        var cat = (b.querySelector("#seCat") && b.querySelector("#seCat").value.trim()) || "";
        var ico = (b.querySelector("#seIcon") && b.querySelector("#seIcon").value) || "";
        var obj = isItem
          ? { id: id, name: title, category: cat, iconImageId: ico, desc: desc, details: (b.querySelector("#seDet") && b.querySelector("#seDet").value.trim()) || "", useSceneId: (b.querySelector("#seUse") && b.querySelector("#seUse").value.trim()) || "" }
          : isCodex
            ? { id: id, title: title, category: cat || "Lore", iconImageId: ico, body: desc }
            : isAch
              ? { id: id, title: title, tier: cat, iconImageId: ico, desc: desc, secret: !!(b.querySelector("#seSec") && b.querySelector("#seSec").checked) }
              : { id: id, title: title, category: cat, iconImageId: ico, desc: desc, reward: (b.querySelector("#seRew") && b.querySelector("#seRew").value.trim()) || "", startActive: !!(b.querySelector("#seStartAct") && b.querySelector("#seStartAct").checked) };
        if (idx != null) s2[bucket][idx] = obj;
        else s2[bucket].push(obj);
        closePopup();
        saveAndRefresh(gg);
      }
    }]
  });
}

function openPanelElEditor(getGame, prop, idx, defaultKind, saveAndRefresh, sceneIdsFn) {
  var g = getGame();
  var cfg = ensureSystemsShape(g)[prop];
  var cur = idx != null ? cfg.elements[idx] : {
    id: "pel_" + Date.now().toString(36).slice(-4),
    kind: defaultKind || "image",
    text: defaultKind === "text" ? "HEADER" : (defaultKind === "button" ? "Tab" : ""),
    imageId: "", action: defaultKind === "button" ? "filter_category" : "none", value: "",
    x: 4, y: 18, w: defaultKind === "button" ? 10 : 18, h: defaultKind === "button" ? 10 : 14,
    rot: 0, fontSize: 20, styleCode: ""
  };
  var imgOpts = allImageOptions(g);
  var b = document.createElement("div");
  b.innerHTML =
    '<div class="dm-grid2">' +
    '<div class="field"><label>Element Type</label><select class="select" id="peKind">' +
    '<option value="image"' + (cur.kind === "image" ? " selected" : "") + '>Image / Sticker</option>' +
    '<option value="text"' + (cur.kind === "text" ? " selected" : "") + '>Text Header / Label</option>' +
    '<option value="box"' + (cur.kind === "box" ? " selected" : "") + '>Decorative Box / Bar</option>' +
    '<option value="button"' + (cur.kind === "button" ? " selected" : "") + '>Action / Category Button</option>' +
    '</select></div>' +
    '<div class="field"><label>Font Size (px)</label><input type="number" min="10" max="72" class="input" id="peFs" value="' + esc(cur.fontSize || 20) + '"></div>' +
    '</div>' +
    '<div class="field"><label>Text / Button Label</label><input class="input" id="peTxt" value="' + esc(cur.text || "") + '"></div>' +
    '<div class="field"><label>Image / Icon Asset (optional)</label><select class="select" id="peImg"><option value="">None</option>' +
    imgOpts.map(function (im) { return '<option value="' + esc(im.id) + '"' + (cur.imageId === im.id ? " selected" : "") + '>' + esc(im.label) + '</option>'; }).join("") +
    '</select></div>' +
    '<div class="dm-grid2">' +
    '<div class="field"><label>Button Action</label><select class="select" id="peAct">' +
    [["none", "None (Decorative)"], ["filter_category", "Filter Category Tab"], ["open_inventory", "Switch to Inventory"], ["open_quests", "Switch to Quests"], ["open_achievements", "Switch to Achievements"], ["jump_to_scene", "Jump to Scene"], ["close", "Close Panel"]].map(function (p) {
      return '<option value="' + p[0] + '"' + ((cur.action || "none") === p[0] ? " selected" : "") + '>' + p[1] + '</option>';
    }).join("") +
    '</select></div>' +
    '<div class="field"><label>Action Value (Category or Scene ID)</label><input class="input" id="peVal" value="' + esc(cur.value || "") + '" placeholder="Leave empty for All"></div>' +
    '</div>' +
    '<div class="field"><label>Custom CSS Style</label><input class="input" id="peCss" value="' + esc(cur.styleCode || "") + '"></div>';
  attachVisualPicker(b.querySelector("#peImg"), g, { kind: "image", title: "Choose Element Image" });
  attachCssHelper(b.querySelector("#peCss"));
  showPopup({
    title: idx != null ? "Edit Canvas Element" : "Add Canvas Element",
    body: b,
    actions: [{
      label: "Save", kind: "primary", onClick: function () {
        var gg = getGame();
        var c2 = ensureSystemsShape(gg)[prop];
        var obj = Object.assign({}, cur, {
          kind: b.querySelector("#peKind").value,
          fontSize: Number(b.querySelector("#peFs").value) || 20,
          text: b.querySelector("#peTxt").value,
          imageId: b.querySelector("#peImg").value || "",
          action: b.querySelector("#peAct").value,
          value: b.querySelector("#peVal").value.trim(),
          styleCode: b.querySelector("#peCss").value.trim()
        });
        if (idx != null) c2.elements[idx] = obj;
        else c2.elements.push(obj);
        closePopup(); saveAndRefresh(gg);
      }
    }]
  });
}

function openTitleBtnEditor(getGame, idx, saveAndRefresh, sceneIdsFn) {
  var g = getGame();
  var td = ensureSystemsShape(g).titleDesigner;
  var cur = idx != null ? td.buttons[idx] : { id: "btn_" + Date.now(), label: "New Button", action: "jump_to_scene", value: "", primary: false };
  var scIds = sceneIdsFn ? sceneIdsFn() : [];
  var b = document.createElement("div");
  b.innerHTML =
    '<div class="field"><label>Button Label</label><input class="input" id="tbeLbl" value="' + esc(cur.label || "") + '" placeholder="e.g. Start Story, Credits, Map"></div>' +
    '<div class="field"><label>Action</label><select class="select" id="tbeAct">' +
    [
      ["start", "Start New Game"],
      ["continue", "Continue Latest Save (auto-hides if none)"],
      ["load", "Open Load Menu"],
      ["gallery", "Open CG Gallery & Endings"],
      ["settings", "Open Preferences"],
      ["open_map", "Open World Map"],
      ["jump_to_scene", "Jump to Specific Scene"],
      ["run_js", "Run Custom JavaScript"],
      ["exit", "Exit Game"]
    ].map(function (pair) {
      return '<option value="' + pair[0] + '"' + (cur.action === pair[0] ? " selected" : "") + '>' + pair[1] + '</option>';
    }).join("") +
    '</select></div>' +
    '<div class="field"><label>Action Value (Scene ID or JS code, optional)</label><input class="input" id="tbeVal" value="' + esc(cur.value || "") + '" placeholder="e.g. ' + esc(scIds[0] || "scene_credits") + '"></div>' +
    '<div class="field"><label><input type="checkbox" id="tbePri"' + (cur.primary ? " checked" : "") + '> Highlight as Primary Button</label></div>';
  showPopup({
    title: idx != null ? "Edit Title Button" : "Add Title Button",
    body: b,
    actions: [{
      label: "Save", kind: "primary", onClick: function () {
        var gg = getGame();
        var t2 = ensureSystemsShape(gg).titleDesigner;
        var obj = {
          id: cur.id || ("btn_" + Date.now()),
          label: b.querySelector("#tbeLbl").value.trim() || "Button",
          action: b.querySelector("#tbeAct").value || "start",
          value: b.querySelector("#tbeVal").value.trim(),
          primary: !!b.querySelector("#tbePri").checked
        };
        if (idx != null) t2.buttons[idx] = obj;
        else t2.buttons.push(obj);
        closePopup();
        saveAndRefresh(gg);
      }
    }]
  });
}


export function openCustomMenuOverlay(stage, game, session, cbs) {
  if (!stage || !game || !session) return;
  var cm = ensureSystemsShape(game).customMenu;
  var mode = cm.renderMode || "fullscreen";
  var host = stage.querySelector(".vn-stage-canvas") || stage;
  host.querySelectorAll(".pl-sys-overlay").forEach(function (e) { e.remove(); });
  stage.querySelectorAll(".pl-sys-overlay").forEach(function (e) { e.remove(); });

  var ov = document.createElement("div");
  ov.className = "pl-sys-overlay";
  ov.style.cssText = "position:absolute;inset:0;z-index:34;background:" + (mode === "fullscreen" ? "#050606" : "rgba(0,0,0,0.52)");
  ov.addEventListener("click", function (e) { e.stopPropagation(); if (mode !== "fullscreen" && e.target === ov) ov.remove(); });

  var board = document.createElement("div");
  board.style.position = "absolute";
  board.style.overflow = "hidden";
  if (mode === "fullscreen") {
    board.style.inset = "0";
  } else if (mode === "popup") {
    board.style.cssText = "position:absolute;left:12%;top:10%;width:76%;height:78%;border-radius:16px;border:1px solid var(--primary);background:rgba(10,12,11,0.92)";
  } else {
    board.style.cssText = "position:absolute;left:" + (cm.x || 14) + "%;top:" + (cm.y || 12) + "%;width:" + (cm.w || 72) + "%;height:" + (cm.h || 74) + "%;border-radius:14px;border:1px solid var(--primary);background:rgba(10,12,11,0.92)";
  }
  var bgUrl = cm.bgId ? lookupAnyImageUrl(game, cm.bgId) : null;
  if (bgUrl) {
    board.style.backgroundImage = "url('" + bgUrl.replace(/'/g, "") + "')";
    board.style.backgroundSize = "cover"; board.style.backgroundPosition = "center";
  }
  if (cm.panelStyle) { try { applyStyleCode(board, cm.panelStyle); } catch (e) {} }

  // Close button top-right
  var cls = document.createElement("button");
  cls.type = "button"; cls.className = "btn btn-small";
  cls.textContent = "Close";
  cls.style.cssText = "position:absolute;top:14px;right:16px;z-index:12";
  cls.addEventListener("click", function () { ov.remove(); });
  board.appendChild(cls);

  // Render free-form elements (box, text, image)
  (cm.elements || []).forEach(function (el) {
    var d = document.createElement("div");
    d.style.cssText = "position:absolute;left:" + (el.x || 10) + "%;top:" + (el.y || 10) + "%;width:" + (el.w || 24) + "%;height:" + (el.h || 12) + "%;display:flex;align-items:center;justify-content:center;";
    if (el.rot) d.style.transform = "rotate(" + el.rot + "deg)";
    if (el.kind === "image" && el.imageId) {
      var u = lookupAnyImageUrl(game, el.imageId);
      if (u) d.innerHTML = '<img src="' + esc(u) + '" alt="" style="width:100%;height:100%;object-fit:contain">';
    } else if (el.kind === "text") {
      d.style.fontWeight = "800"; d.style.fontSize = (el.fontSize || 20) + "px";
      d.textContent = el.text || "";
    }
    if (el.styleCode) { try { applyStyleCode(d, el.styleCode); } catch (e) {} }
    board.appendChild(d);
  });

  // Render independent free-form buttons
  (cm.buttons || []).forEach(function (tb, idx) {
    var bt = document.createElement("button");
    bt.type = "button";
    bt.className = "btn" + (tb.primary ? " btn-primary" : "");
    bt.textContent = tb.label || "Button";
    var bx = tb.x != null ? tb.x : 8;
    var by = tb.y != null ? tb.y : Math.min(82, 16 + idx * 10);
    var bw = tb.w != null ? tb.w : 26;
    var bh = tb.h != null ? tb.h : 8;
    bt.style.cssText = "position:absolute;left:" + bx + "%;top:" + by + "%;width:" + bw + "%;height:" + bh + "%;";
    if (tb.rot) bt.style.transform = "rotate(" + tb.rot + "deg)";
    if (cm.btnStyle) { try { applyStyleCode(bt, cm.btnStyle); } catch (e) {} }
    if (tb.styleCode) { try { applyStyleCode(bt, tb.styleCode); } catch (e) {} }
    bt.addEventListener("click", function () {
      ov.remove();
      if (cbs && cbs.onExecAction) cbs.onExecAction({ action: tb.action, value: tb.value || "" });
    });
    board.appendChild(bt);
  });

  ov.appendChild(board);
  host.appendChild(ov);
}

function openFreeBtnEditor(getGame, targetMode, idx, saveAndRefresh, sceneIdsFn) {
  var g = getGame();
  var cfg = targetMode === "menu" ? ensureSystemsShape(g).customMenu : ensureSystemsShape(g).titleDesigner;
  var cur = idx != null ? cfg.buttons[idx] : { id: "btn_" + Date.now(), label: "Menu Button", action: "open_map", value: "", primary: false, x: 8, y: 20, w: 24, h: 8, rot: 0, styleCode: "" };
  var b = document.createElement("div");
  b.innerHTML =
    '<div class="field"><label>Button Label</label><input class="input" id="fbLbl" value="' + esc(cur.label || "") + '"></div>' +
    '<div class="field"><label>Action</label><select class="select" id="fbAct">' +
    [["open_map", "Open World Map"], ["open_inventory", "Open Inventory"], ["open_quests", "Open Quests"], ["open_relationships", "Open Relationships"], ["open_codex", "Open Codex"], ["open_achievements", "Open Achievements"], ["open_save_menu", "Save"], ["open_load_menu", "Load"], ["jump_to_scene", "Jump to Scene"], ["run_js", "Run Custom JS"]].map(function (p) {
      return '<option value="' + p[0] + '"' + (cur.action === p[0] ? " selected" : "") + '>' + p[1] + '</option>';
    }).join("") +
    '</select></div>' +
    '<div class="field"><label>Action Value (optional)</label><input class="input" id="fbVal" value="' + esc(cur.value || "") + '"></div>' +
    '<div class="field"><label>Custom Button CSS (optional)</label><input class="input" id="fbCss" value="' + esc(cur.styleCode || "") + '"></div>' +
    '<div class="field"><label><input type="checkbox" id="fbPri"' + (cur.primary ? " checked" : "") + '> Highlight Primary</label></div>';
  attachCssHelper(b.querySelector("#fbCss"));
  showPopup({
    title: idx != null ? "Edit Menu Button" : "Add Menu Button",
    body: b,
    actions: [{
      label: "Save", kind: "primary", onClick: function () {
        var gg = getGame();
        var c2 = targetMode === "menu" ? ensureSystemsShape(gg).customMenu : ensureSystemsShape(gg).titleDesigner;
        var obj = Object.assign({}, cur, {
          label: b.querySelector("#fbLbl").value.trim() || "Button",
          action: b.querySelector("#fbAct").value,
          value: b.querySelector("#fbVal").value.trim(),
          styleCode: b.querySelector("#fbCss").value.trim(),
          primary: !!b.querySelector("#fbPri").checked
        });
        if (idx != null) c2.buttons[idx] = obj; else c2.buttons.push(obj);
        closePopup(); saveAndRefresh(gg);
      }
    }]
  });
}

function openFreeElEditor(getGame, targetMode, idx, saveAndRefresh) {
  var g = getGame();
  var cfg = targetMode === "menu" ? ensureSystemsShape(g).customMenu : ensureSystemsShape(g).titleDesigner;
  var cur = idx != null ? cfg.elements[idx] : { id: "el_" + Date.now().toString(36).slice(-4), kind: "text", text: "Header Text", imageId: "", x: 10, y: 10, w: 28, h: 12, rot: 0, fontSize: 22, styleCode: "" };
  var imgOpts = allImageOptions(g);
  var b = document.createElement("div");
  b.innerHTML =
    '<div class="field"><label>Element Type</label><select class="select" id="feKind">' +
    '<option value="text"' + (cur.kind === "text" ? " selected" : "") + '>Text Label</option>' +
    '<option value="image"' + (cur.kind === "image" ? " selected" : "") + '>Image</option>' +
    '<option value="box"' + (cur.kind === "box" ? " selected" : "") + '>Decorative Box</option>' +
    '</select></div>' +
    '<div class="field"><label>Text (for Text type)</label><input class="input" id="feTxt" value="' + esc(cur.text || "") + '"></div>' +
    '<div class="field"><label>Image (for Image type)</label><select class="select" id="feImg"><option value="">None</option>' +
    imgOpts.map(function (im) { return '<option value="' + esc(im.id) + '"' + (cur.imageId === im.id ? " selected" : "") + '>' + esc(im.label) + '</option>'; }).join("") +
    '</select></div>' +
    '<div class="field"><label>Custom CSS (optional)</label><input class="input" id="feCss" value="' + esc(cur.styleCode || "") + '"></div>';
  attachVisualPicker(b.querySelector("#feImg"), g, { kind: "image", title: "Choose Element Image" });
  attachCssHelper(b.querySelector("#feCss"));
  showPopup({
    title: idx != null ? "Edit Menu Element" : "Add Menu Element",
    body: b,
    actions: [{
      label: "Save", kind: "primary", onClick: function () {
        var gg = getGame();
        var c2 = targetMode === "menu" ? ensureSystemsShape(gg).customMenu : ensureSystemsShape(gg).titleDesigner;
        var obj = Object.assign({}, cur, {
          kind: b.querySelector("#feKind").value,
          text: b.querySelector("#feTxt").value,
          imageId: b.querySelector("#feImg").value || "",
          styleCode: b.querySelector("#feCss").value.trim()
        });
        if (idx != null) c2.elements[idx] = obj; else c2.elements.push(obj);
        closePopup(); saveAndRefresh(gg);
      }
    }]
  });
}
