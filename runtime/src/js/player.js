import { esc, assetSrc, assetIsVideo, applyStyleCode, injectAssetStyles, resolveSpeakerName, resolveUserName, renderUserText, renderGuiHTML, renderRichPlain, richVisibleLength, richSlice, replaceVars, slotPoseId, slotFlip, storedMcName, setStoredMcName, stringifyVar, parseVarValue, ensureGameShape, holderActionList } from "./utils.js";
import { findGui, buildGuiEl, compareVar, guiRectPx, findGuiEl, applyGuiFontScale, stageRefScale } from "./gui.js";
import { toast } from "./ui.js";
import { SAVE_SLOTS, DEFAULT_INPUT_PROMPT, loadSaveBox, writeSaveBox, loadSaveCfg, writeSaveCfg, loadFontScale, writeFontScale, loadTextSpeed, writeTextSpeed, loadUnlocks, recordCgUnlock, recordEndingUnlock, snapshotSave, saveSizeText, saveTimeText, savePosText, markLineSeen, isLineSeen, markChoiceSeen, isChoiceSeen, latestSaveOf } from "./saves.js";
import { preloadGameAssets, countGameAssets, resolveAssetUrl } from "./preload.js";
import { tapToPx, dimsFromEl, onDimsReady } from "./staticTaps.js";
import { mountAtmosphere, stopAtmosphere } from "./atmosphere.js";
import { ensureStageCanvas, fitStageCanvas, STAGE_W, STAGE_H } from "./stage.js";
import { runRichTypewriter, renderRichDialogueFull } from "./textengine.js";
import { playVoiceBlip } from "./voiceblip.js";
import { createDracoRuntimeApi } from "./plugins.js";
import { applyAdvancedDialogStyle } from "./dialogadv.js";
import { ensureSystemsShape, initSystemsSession, expandSystemTokens, currentPeriodName, evaluateGlobalTriggers, recordAchievement, showCinematicBanner, gameHasSystems, openWorldMapOverlay, openInventoryOverlay, openRelationshipsOverlay, openQuestsOverlay, openCodexOverlay, openAchievementsOverlay, openGalleryCustomOverlay, openSystemsHubOverlay, openCustomMenuOverlay } from "./systems.js";
var session = null;
var autoTimer = null;
var vnAutoPlayTimer = null;
var vnSkipTimer = null;
var vnChoiceTimer = null;
var vnCtrlHold = false;
var dracoRuntime = null;
var lastRenderedSceneId = null;

function loadAudioVol(gameId) {
  try {
    var raw = localStorage.getItem("draco_vol_" + gameId);
    if (raw) {
      var o = JSON.parse(raw);
      return {
        bgm: Math.max(0, Math.min(1, Number(o.bgm != null ? o.bgm : 0.8))),
        sfx: Math.max(0, Math.min(1, Number(o.sfx != null ? o.sfx : 0.9))),
        blip: Math.max(0, Math.min(1, Number(o.blip != null ? o.blip : 0.45))),
        autoSec: Math.max(1, Math.min(10, Number(o.autoSec || 3))),
        skipUnseen: !!o.skipUnseen
      };
    }
  } catch (e) {}
  return { bgm: 0.8, sfx: 0.9, blip: 0.45, autoSec: 3, skipUnseen: false };
}
function saveAudioVol(gameId, v) {
  try { localStorage.setItem("draco_vol_" + gameId, JSON.stringify(v)); } catch (e) {}
}
function applyAudioVolumes() {
  if (!session) return;
  var v = session.vol || { bgm: 0.8, sfx: 0.9 };
  if (musicEl) { try { musicEl.volume = v.bgm; } catch (e) {} }
  if (sfxEl) { try { sfxEl.volume = v.sfx; } catch (e) {} }
}
function clearPlaybackTimers() {
  if (vnAutoPlayTimer) { clearTimeout(vnAutoPlayTimer); vnAutoPlayTimer = null; }
  if (vnSkipTimer) { clearTimeout(vnSkipTimer); vnSkipTimer = null; }
  if (vnChoiceTimer) { clearTimeout(vnChoiceTimer); vnChoiceTimer = null; }
}
function stopAutoAndSkip() {
  clearPlaybackTimers();
  if (session) { session.autoPlay = false; session.skipping = false; }
  document.querySelectorAll(".pl-foot-btn[data-active='true']").forEach(function (b) { b.setAttribute("data-active", "false"); });
}
function plCanvas(stage) {
  return ensureStageCanvas(stage || document.getElementById("plStage"));
}
function pushRollback() {
  if (!session || !session.game) return;
  if (!Array.isArray(session.rollback)) session.rollback = [];
  var snap = snapshotSave(session.game, session);
  var last = session.rollback[session.rollback.length - 1];
  // Same position AND same visible state (vars, GUI, schemes, bgs,
  // expressions, name): nothing to undo separately, skip the duplicate.
  if (last && last.sceneId === snap.sceneId && last.dlgIdx === snap.dlgIdx && last.optGroup === snap.optGroup) {
    try {
      var ka = JSON.stringify([last.vars, last.guis, last.schemes, last.bgs, last.expr, last.mcName]);
      var kb = JSON.stringify([snap.vars, snap.guis, snap.schemes, snap.bgs, snap.expr, snap.mcName]);
      if (ka === kb) return;
    } catch (e) { return; }
  }
  session.rollback.push(snap);
  if (session.rollback.length > 40) session.rollback.shift();
}
function doRollback() {
  if (!session || !Array.isArray(session.rollback) || !session.rollback.length) {
    toast("Nothing to roll back");
    return;
  }
  stopAutoAndSkip();
  var prev = session.rollback.pop();
  applySave(prev, true);
}
function doQuickSave() {
  if (!session || !session.game) return;
  var box = loadSaveBox(session.game.id);
  box.quick = snapshotSave(session.game, session);
  writeSaveBox(session.game.id, box);
  toast("Quick saved");
}
function doQuickLoad() {
  if (!session || !session.game) return;
  var box = loadSaveBox(session.game.id);
  if (!box.quick) { toast("No quick save yet", true); return; }
  stopAutoAndSkip();
  applySave(box.quick);
  toast("Quick save loaded");
}
function gameHasGallery(game) {
  if (!game || !game.scenes) return false;
  var all = (game.scenes.dynamic || []).concat(game.scenes.static || []);
  return all.some(function (sc) { return !!(sc && (sc.cgUnlock || sc.endingTitle)); });
}
function openGalleryOverlay() {
  var stage = document.getElementById("plStage");
  if (!stage || !session) return;
  openGalleryCustomOverlay(stage, session.game, loadUnlocks(session.game.id));
}

function triggerStageFx(canvas, fx, noClear) {
  if (!canvas || !fx) return;
  var cls = "pl-fx-" + fx.replace(/[^a-z0-9_-]/gi, "");
  if (!noClear) {
    canvas.classList.remove("pl-fx-shake", "pl-fx-flash", "pl-fx-red_flash", "pl-fx-bounce", "pl-fx-dim", "pl-fx-slide_left", "pl-fx-slide_right", "pl-fx-zoom_in", "pl-fx-pulse");
    void canvas.offsetWidth;
  }
  canvas.classList.add(cls);
  if (fx === "flash" || fx === "red_flash") {
    var fl = document.createElement("div");
    fl.className = "pl-flash-overlay" + (fx === "red_flash" ? " pl-flash-red" : "");
    canvas.appendChild(fl);
    setTimeout(function () { try { fl.remove(); } catch (e) {} }, 450);
  }
  if (fx !== "dim" && fx !== "zoom_in") {
    setTimeout(function () { try { canvas.classList.remove(cls); } catch (e) {} }, 600);
  }
}
// One dialog line may carry several fx (d.fxList from stacked [fx: ...]
// script lines): clear once, then stack them so they play together.
function triggerStageFxList(canvas, list) {
  if (!canvas || !list || !list.length) return;
  canvas.classList.remove("pl-fx-shake", "pl-fx-flash", "pl-fx-red_flash", "pl-fx-bounce", "pl-fx-dim", "pl-fx-slide_left", "pl-fx-slide_right", "pl-fx-zoom_in", "pl-fx-pulse");
  void canvas.offsetWidth;
  list.forEach(function (fx) { triggerStageFx(canvas, fx, true); });
}
function triggerSceneTransition(stage, tr) {
  if (!stage || !tr || tr === "none") return;
  var ov = document.createElement("div");
  ov.className = "pl-trans-overlay pl-trans-" + tr;
  stage.appendChild(ov);
  setTimeout(function () { try { ov.remove(); } catch (e) {} }, 520);
}
function lookupAsset(game, id) {
  if (!id) return null;
  var bg = (game.assets.backgrounds || []).find(function (x) { return x.id === id; });
  if (bg) return bg;
  for (var i = 0; i < (game.assets.characters || []).length; i++) {
    var it = game.assets.characters[i].items.find(function (x) { return x.id === id; });
    if (it) return it;
  }
  var d = (game.assets.utils.dialogs || []).find(function (x) { return x.id === id; });
  if (d) return d;
  var b = (game.assets.utils.buttons || []).find(function (x) { return x.id === id; });
  if (b) return b;
  var m = (game.assets.utils.misc || []).find(function (x) { return x.id === id; });
  if (m) return m;
  return null;
}
function lookup(game, id) {
  return assetSrc(lookupAsset(game, id));
}
function findScene(game, id) {
  return game.scenes.dynamic.find(function (x) { return x.id === id; }) || game.scenes.static.find(function (x) { return x.id === id; }) || null;
}
function startScene(game) {
  var st = (game.scenes && game.scenes.settings) || {};
  if (st.mainSceneId && findScene(game, st.mainSceneId)) return findScene(game, st.mainSceneId);
  return game.scenes.dynamic[0] || game.scenes.static[0];
}
function findDialog(game, dialogId) {
  for (var i = 0; i < game.scenes.dynamic.length; i++) {
    var idx = game.scenes.dynamic[i].dialogs.findIndex(function (d) { return d.id === dialogId; });
    if (idx >= 0) return { scene: game.scenes.dynamic[i], index: idx };
  }
  return null;
}
function findOptions(game, groupId) {
  var all = [];
  game.scenes.dynamic.forEach(function (s) { (s.optionsGroups || []).forEach(function (g) { all.push(g); }); });
  game.scenes.static.forEach(function (s) { (s.optionsGroups || []).forEach(function (g) { all.push(g); }); });
  return all.find(function (g) { return g.id === groupId; }) || null;
}
function mcName() {
  return (session && session.mcName) || "";
}
// ---------- Custom GUI + variables runtime ----------
function initSessionVars(game) {
  var out = {};
  ((game && game.variables) || []).forEach(function (v) {
    if (v && v.id) out[v.id] = v.value;
  });
  return out;
}
function getVar(id) {
  if (session && session.vars && Object.prototype.hasOwnProperty.call(session.vars, id)) return session.vars[id];
  var g = session && session.game;
  var list = (g && g.variables) || [];
  for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i].value;
  return null;
}
var sysTriggerDepth = 0;
function execTriggerAction(actObj) {
  if (!session || !actObj || sysTriggerDepth > 4) return;
  sysTriggerDepth++;
  try {
    if (!handleSharedAction(actObj, null, true)) {
      if (actObj.action === "jump_to_scene" && actObj.value && findScene(session.game, actObj.value)) {
        session.sceneId = actObj.value;
        session.dlgIdx = 0;
        session.optGroup = null;
        renderScene();
      }
    }
  } finally {
    sysTriggerDepth--;
  }
}
function setVar(id, v) {
  if (!session) return;
  if (!session.vars) session.vars = {};
  session.vars[id] = v;
  if (sysTriggerDepth === 0) {
    evaluateGlobalTriggers("on_var_change", { varId: id }, session.game, session, execTriggerAction);
  }
}
var guiBranchDepth = 0;
// Handles call_gui / hide_gui / hide_all_gui / if / change_value / add_value /
// remove_value. Returns true when the action was one of these. render=false
// (opened hooks running mid-renderScene) applies state without rebuilding:
// the outer renderScene draws once with the final state.
function handleSharedAction(o, holder, render) {
  if (!o || !session) return false;
  var a = o.action || "no_action";
  if (a === "call_gui") {
    var f = findGui(session.game, o.value);
    if (f) {
      if (!session.guis) session.guis = [];
      if (session.guis.indexOf(f.id) < 0) session.guis.push(f.id);
      if (render !== false) renderScene();
    } else {
      try { console.warn("[player] call_gui target not found: " + o.value); } catch (e) {}
    }
    return true;
  }
  if (a === "hide_gui") {
    session.guis = (session.guis || []).filter(function (x) { return x !== o.value; });
    if (render !== false) renderScene();
    return true;
  }
  if (a === "hide_all_gui") {
    session.guis = [];
    if (render !== false) renderScene();
    return true;
  }
  // ---- Xenon v3.0 Full VN Systems & Flow Actions ----
  var stageEl = document.getElementById("plStage");
  if (!session.sys) session.sys = initSystemsSession(session.game);
  if (a === "call_scene") {
    if (o.value && findScene(session.game, o.value)) {
      session.sys.callStack.push({ sceneId: session.sceneId, dlgIdx: session.dlgIdx + 1 });
      session.sceneId = o.value;
      session.dlgIdx = 0;
      session.optGroup = null;
      if (render !== false) renderScene();
    }
    return true;
  }
  if (a === "return_scene") {
    var ret = session.sys.callStack && session.sys.callStack.pop();
    if (ret && findScene(session.game, ret.sceneId)) {
      var retSc = findScene(session.game, ret.sceneId);
      session.sceneId = ret.sceneId;
      session.dlgIdx = Math.max(0, Math.min(ret.dlgIdx || 0, Math.max(0, (retSc.dialogs || []).length - 1)));
      session.optGroup = null;
      if (render !== false) renderScene();
    }
    return true;
  }
  if (a === "random_jump") {
    var ids = String(o.value || "").split(",").map(function (x) { return x.trim(); }).filter(function (id) { return !!findScene(session.game, id); });
    if (ids.length) {
      session.sceneId = ids[Math.floor(Math.random() * ids.length)];
      session.dlgIdx = 0;
      session.optGroup = null;
      if (render !== false) renderScene();
    }
    return true;
  }
  if (a === "end_game") {
    var endTitle = String(o.value || "").trim();
    if (endTitle) {
      recordEndingUnlock(session.game.id, session.sceneId || "end", endTitle);
      showCinematicBanner(stageEl, endTitle, "Ending Reached", "ach");
    }
    setTimeout(function () {
      if (!session) return;
      session.showTitleMenu = true;
      renderTitleScreenOverlay(document.getElementById("plStage"));
    }, endTitle ? 1800 : 120);
    return true;
  }
  if (a === "open_map") {
    stopAutoAndSkip();
    openWorldMapOverlay(stageEl, session.game, session, function (sid) {
      if (findScene(session.game, sid)) {
        pushRollback();
        session.sceneId = sid;
        session.dlgIdx = 0;
        session.optGroup = null;
        renderScene();
      }
    }, execTriggerAction);
    return true;
  }
  if (a === "unlock_location") {
    var lid = String(o.value || "").trim();
    if (lid) {
      session.sys.unlockedLocs[lid] = true;
      toast("Location unlocked: " + lid);
    }
    return true;
  }
  if (a === "lock_location") {
    var lid2 = String(o.value || "").trim();
    if (lid2) delete session.sys.unlockedLocs[lid2];
    return true;
  }
  if (a === "set_char_location") {
    var partsCL = String(o.value || "").split("=");
    var cId = (partsCL[0] || "").trim();
    var lId = (partsCL[1] || "").trim();
    if (cId) {
      if (lId) session.sys.charLocs[cId] = lId;
      else delete session.sys.charLocs[cId];
    }
    return true;
  }
  if (a === "multiply_value") {
    var pMul = String(o.value || "").split("=");
    var mvVar = o.varId || (pMul[0] || "").trim();
    var mvFac = parseFloat(pMul.length > 1 ? pMul[1] : o.value);
    if (mvVar && isFinite(mvFac)) {
      var curM = Number(getVar(mvVar) || 0);
      setVar(mvVar, Math.round(curM * mvFac * 1000) / 1000);
      if (render !== false) renderScene();
    }
    return true;
  }
  if (a === "random_var") {
    var pRng = String(o.value || "").split("=");
    var rvVar = o.varId || (pRng[0] || "").trim();
    var rngSpec = (pRng.length > 1 ? pRng[1] : o.value || "1..100").trim();
    var bounds = rngSpec.split("..");
    var lo = parseInt(bounds[0], 10);
    var hi = parseInt(bounds[1], 10);
    if (!isFinite(lo)) lo = 1;
    if (!isFinite(hi)) hi = 100;
    if (hi < lo) { var t = lo; lo = hi; hi = t; }
    if (rvVar) {
      setVar(rvVar, lo + Math.floor(Math.random() * (hi - lo + 1)));
      if (render !== false) renderScene();
    }
    return true;
  }
  if (a === "toggle_flag") {
    var fVar = o.varId || String(o.value || "").trim();
    if (fVar) {
      setVar(fVar, !getVar(fVar));
      if (render !== false) renderScene();
    }
    return true;
  }
  if (a === "add_affinity" || a === "set_affinity") {
    var pAff = String(o.value || "").split("=");
    var aChar = (pAff[0] || "").trim();
    var aAmt = parseFloat(pAff[1]);
    if (aChar && isFinite(aAmt)) {
      var prevA = Number(session.sys.affinity[aChar] || 0);
      session.sys.affinity[aChar] = a === "set_affinity" ? aAmt : prevA + aAmt;
      if (a === "add_affinity" && aAmt !== 0) {
        var chObj = ((session.game.assets && session.game.assets.characters) || []).find(function (c) { return c.id === aChar; });
        var chNm = (chObj && chObj.name) || aChar;
        toast(chNm + " affinity " + (aAmt > 0 ? "+" : "") + aAmt);
      }
    }
    return true;
  }
  if (a === "open_relationships") {
    stopAutoAndSkip();
    openRelationshipsOverlay(stageEl, session.game, session);
    return true;
  }
  if (a === "give_item" || a === "take_item") {
    var pIt = String(o.value || "").split("=");
    var itId = (pIt[0] || "").trim();
    var itQty = Math.max(1, parseInt(pIt[1], 10) || 1);
    if (itId) {
      var curQ = Number(session.sys.inventory[itId] || 0);
      var nextQ = a === "give_item" ? curQ + itQty : Math.max(0, curQ - itQty);
      if (nextQ > 0) session.sys.inventory[itId] = nextQ;
      else delete session.sys.inventory[itId];
      var itDef = ensureSystemsShape(session.game).items.find(function (x) { return x.id === itId; });
      toast((a === "give_item" ? "Received: " : "Removed: ") + ((itDef && itDef.name) || itId) + (itQty > 1 ? " x" + itQty : ""));
    }
    return true;
  }
  if (a === "open_inventory") {
    stopAutoAndSkip();
    openInventoryOverlay(stageEl, session.game, session, function (sid) {
      if (findScene(session.game, sid)) {
        pushRollback();
        session.sceneId = sid;
        session.dlgIdx = 0;
        session.optGroup = null;
        renderScene();
      }
    });
    return true;
  }
  if (a === "advance_time") {
    var sysC = ensureSystemsShape(session.game).calendar;
    var steps = Math.max(1, parseInt(o.value, 10) || 1);
    var pLen = (sysC.periods && sysC.periods.length) || 4;
    var total = (session.sys.timeIdx || 0) + steps;
    session.sys.day = (session.sys.day || 1) + Math.floor(total / pLen);
    session.sys.timeIdx = total % pLen;
    toast("Day " + session.sys.day + " · " + currentPeriodName(session.game, session.sys));
    evaluateGlobalTriggers("on_time_change", {}, session.game, session, execTriggerAction);
    if (render !== false) renderScene();
    return true;
  }
  if (a === "set_time") {
    var sysC2 = ensureSystemsShape(session.game).calendar;
    var pTm = String(o.value || "").split("|");
    var dNum = parseInt(pTm[0], 10);
    if (isFinite(dNum) && dNum >= 1) session.sys.day = dNum;
    if (pTm[1]) {
      var perName = pTm[1].trim().toLowerCase();
      var pIdx = (sysC2.periods || []).findIndex(function (x) { return x.toLowerCase() === perName; });
      if (pIdx >= 0) session.sys.timeIdx = pIdx;
    }
    evaluateGlobalTriggers("on_time_change", {}, session.game, session, execTriggerAction);
    if (render !== false) renderScene();
    return true;
  }
  if (a === "set_quest") {
    var pQ = String(o.value || "").split("=");
    var qId = (pQ[0] || "").trim();
    var qNote = (pQ[1] || "").trim();
    if (qId) {
      session.sys.quests[qId] = { status: "active", note: qNote };
      var qDef = ensureSystemsShape(session.game).quests.find(function (x) { return x.id === qId; });
      showCinematicBanner(stageEl, (qDef && qDef.title) || qId, "Quest Updated", "info");
    }
    return true;
  }
  if (a === "complete_quest") {
    var qId2 = String(o.value || "").trim();
    if (qId2) {
      session.sys.quests[qId2] = { status: "completed", note: (session.sys.quests[qId2] && session.sys.quests[qId2].note) || "Completed" };
      var qDef2 = ensureSystemsShape(session.game).quests.find(function (x) { return x.id === qId2; });
      showCinematicBanner(stageEl, (qDef2 && qDef2.title) || qId2, "Quest Completed", "ach");
    }
    return true;
  }
  if (a === "open_quests") {
    stopAutoAndSkip();
    openQuestsOverlay(stageEl, session.game, session);
    return true;
  }
  if (a === "unlock_codex") {
    var cxId = String(o.value || "").trim();
    if (cxId) {
      session.sys.codexUnlocked[cxId] = true;
      var cxDef = ensureSystemsShape(session.game).codex.find(function (x) { return x.id === cxId; });
      showCinematicBanner(stageEl, (cxDef && cxDef.title) || cxId, "Codex Entry Unlocked", "info");
    }
    return true;
  }
  if (a === "open_codex") {
    stopAutoAndSkip();
    openCodexOverlay(stageEl, session.game, session);
    return true;
  }
  if (a === "unlock_achievement") {
    var acId = String(o.value || "").trim();
    if (acId) {
      var isNewAch = recordAchievement(session.game.id, acId);
      var acDef = ensureSystemsShape(session.game).achievements.find(function (x) { return x.id === acId; });
      if (isNewAch) showCinematicBanner(stageEl, (acDef && acDef.title) || acId, "Achievement Unlocked", "ach");
    }
    return true;
  }
  if (a === "stage_fx") {
    var fxList = String(o.value || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
    if (fxList.length) triggerStageFxList(plCanvas(stageEl), fxList);
    return true;
  }
  if (a === "set_atmosphere") {
    var atmoVal = String(o.value || "").trim();
    var cnv = plCanvas(stageEl);
    stopAtmosphere(cnv);
    if (atmoVal && atmoVal !== "none") mountAtmosphere(cnv, atmoVal);
    lastAtmoKey = (session.sceneId || "") + "|" + atmoVal;
    return true;
  }
  if (a === "clear_nvl") {
    session.nvlLog = [];
    if (render !== false) renderScene();
    return true;
  }
  if (a === "show_banner") {
    var bTxt = expandSystemTokens(renderUserText(session.game, String(o.value || ""), mcName(), function (id) { return getVar(id); }), session.game, session.sys);
    if (bTxt) showCinematicBanner(stageEl, bTxt, "", "info");
    return true;
  }
  if (a === "play_bgm") {
    if (o.value) playMusicTrack(session.game, String(o.value).trim(), 550);
    return true;
  }
  if (a === "stop_bgm") {
    stopMusic(550);
    return true;
  }
  if (a === "open_menu") {
    stopAutoAndSkip();
    openCustomMenuOverlay(stageEl, session.game, session, { onExecAction: execTriggerAction });
    return true;
  }
  if (a === "open_achievements") {
    stopAutoAndSkip();
    openAchievementsOverlay(stageEl, session.game);
    return true;
  }
  if (a === "open_gallery") {
    stopAutoAndSkip();
    openGalleryOverlay();
    return true;
  }
  if (a === "trigger_event") {
    evaluateGlobalTriggers("manual", { eventId: String(o.value || "").trim() }, session.game, session, execTriggerAction);
    return true;
  }
  if (a === "run_js") {
    if (dracoRuntime && o.value) dracoRuntime.runInline(o.value);
    return true;
  }
  if (a === "input_var") {
    var pIv = String(o.value || "").split("|");
    var ivVar = (pIv[0] || "").trim();
    var ivPrompt = (pIv[1] || "Enter value:").trim();
    if (ivVar && stageEl) {
      stopAutoAndSkip();
      var ovIv = document.createElement("div");
      ovIv.className = "player-save-overlay";
      ovIv.addEventListener("click", function (ev) { ev.stopPropagation(); });
      var cIv = document.createElement("div");
      cIv.className = "save-card";
      cIv.innerHTML = '<div class="save-head"><b>' + esc(ivPrompt) + '</b></div><input class="input" id="plIvInp" maxlength="80" placeholder="Type your answer..."><div class="row" style="margin-top:10px;justify-content:flex-end"><button class="btn btn-primary" id="plIvOk">Confirm</button></div>';
      ovIv.appendChild(cIv);
      stageEl.appendChild(ovIv);
      var inpIv = cIv.querySelector("#plIvInp");
      if (inpIv) inpIv.focus();
      function submitIv() {
        var v = inpIv ? inpIv.value.trim() : "";
        setVar(ivVar, parseVarValue(v));
        ovIv.remove();
        renderScene();
      }
      cIv.querySelector("#plIvOk").addEventListener("click", submitIv);
      if (inpIv) inpIv.addEventListener("keydown", function (ke) { if (ke.key === "Enter") submitIv(); });
    }
    return true;
  }
  if (a === "change_value" || a === "add_value" || a === "remove_value") {
    if (o.varId) {
      if (a === "change_value") {
        setVar(o.varId, parseVarValue(o.value));
      } else if (a === "add_value") {
        var cur = getVar(o.varId);
        var op = parseVarValue(o.value);
        if (typeof cur === "number" && typeof op === "number") setVar(o.varId, cur + op);
        else setVar(o.varId, stringifyVar(cur == null ? "" : cur) + String(o.value == null ? "" : o.value));
      } else {
        var cur2 = getVar(o.varId);
        var op2 = parseVarValue(o.value);
        if (typeof cur2 === "number" && typeof op2 === "number") setVar(o.varId, cur2 - op2);
        else {
          var s = cur2 == null ? "" : String(cur2);
          var sub = String(o.value == null ? "" : o.value);
          setVar(o.varId, sub ? s.split(sub).join("") : s);
        }
      }
      if (render !== false) renderScene();
    }
    return true;
  }
  if (a === "if") {
    var cond = false;
    try { cond = compareVar(o.ifOp, getVar(o.ifVar), parseVarValue(o.ifVal)); } catch (e) { cond = false; }
    // Branch input_name carries its own name question / OK action / style
    // on the Then/Else row (like an installed input_name); older games fall
    // back to the holder's fields.
    var sidePrompt = cond ? o.thenPrompt : o.elsePrompt;
    var sideOk = cond ? o.thenOkAction : o.elseOkAction;
    var sideStyle = cond ? o.thenStyleId : o.elseStyleId;
    var br = cond
      ? { action: o.thenAction, value: o.thenValue, varId: o.varId }
      : { action: o.elseAction, value: o.elseValue, varId: o.varId };
    br.inputPrompt = sidePrompt || (holder && holder.inputPrompt) || null;
    br.inputOkAction = sideOk || (holder && holder.inputOkAction) || "jump_to_scene";
    br.inputStyleId = sideStyle || (holder && holder.inputStyleId) || null;
    if (guiBranchDepth < 8) {
      guiBranchDepth++;
      try { runBranchAction(br, holder, render); } catch (e) {}
      guiBranchDepth--;
    }
    return true;
  }
  return false;
}
// Runs any action with neutral semantics (no dialog auto-advance, no option
// close). Used for if-then/else branches, GUI element taps and opened hooks.
// When render is false (opened hooks running mid-renderScene) state changes
// apply but no extra render is triggered - the outer renderScene shows them.
function neutralSingle(e, sceneId, render) {
  var g = session.game;
  var v = e.value || "";
  var a = e.action || "no_action";
  if (a === "jump_to_scene") {
    if (v && findScene(g, v)) { session.sceneId = v; session.dlgIdx = 0; session.optGroup = null; renderScene(); return true; }
  } else if (a === "open_dialog") {
    var f = findDialog(g, v);
    if (f) { session.sceneId = f.scene.id; session.dlgIdx = f.index; session.optGroup = null; renderScene(); return true; }
  } else if (a === "open_options") {
    session.optGroup = v;
    renderScene(); return true;
  } else if (a === "play_sound") {
    try { playSound(v); } catch (err) {}
  } else if (a === "stop_sound") {
    try { stopSoundAction(); } catch (err) {}
  } else if (a === "change_scheme") {
    try { applySchemeAction(v, sceneId == null ? session.sceneId : sceneId); } catch (err) {}
    if (render !== false) renderScene();
  } else if (a === "change_bg") {
    try { applyBgAction(v, sceneId == null ? session.sceneId : sceneId); } catch (err) {}
    if (render !== false) renderScene();
  } else if (a === "change_expression") {
    try { applyExprAction(v, sceneId == null ? session.sceneId : sceneId); } catch (err) {}
    if (render !== false) renderScene();
  } else if (a === "open_save_menu") {
    try { openSaveOverlay("save"); } catch (err) {}
  } else if (a === "open_load_menu" || a === "open_saves") {
    try { openSaveOverlay("load"); } catch (err) {}
  }
  return false;
}
function runNeutralEntries(list, sceneId, render, holder) {
  runNeutralAt(list || [], 0, sceneId, render, holder);
}
// Sequential neutral runner (supports input_name, which pauses for the name
// box, then continues the remaining entries and follows the holder's OK
// action). holder carries the name fields (inputPrompt/inputStyleId/
// inputOkAction) — a dialog, option, tap, GUI element or scene.
function runNeutralAt(list, i, sceneId, render, holder) {
  if (!session) return;
  var stage = document.getElementById("plStage");
  for (; i < list.length; i++) {
    var e = list[i] || { action: "no_action" };
    if (!e || !session) return;
    if ((e.action || "no_action") === "input_name") {
      if (!stage) return;
      (function (idx, entry) {
        openNameBox(stage, (holder && holder.inputPrompt) || null, (holder && holder.inputStyleId) || null, function () {
          runNeutralAt(list, idx + 1, sceneId, render, holder);
          afterNameSubmit({ inputOkAction: (holder && holder.inputOkAction) || "jump_to_scene", value: entry.value }, session.game ? findScene(session.game, sceneId) : null);
        });
      })(i, e);
      return;
    }
    if (handleSharedAction(e, holder, render)) continue;
    neutralSingle(e, sceneId, render);
  }
}
function runBranchAction(h, holder, render) {
  if (!h || !session) return;
  // h already carries its resolved name fields (branch-own, else the
  // holder's), so it must be the holder here — not the outer holder.
  // render passes through (undefined = immediate, like before).
  runNeutralEntries([h], session.sceneId, render, h);
}
var lastGuiKey = null;
function renderGuiLayer(stage) {
  if (!stage || !session) return;
  var canvas = plCanvas(stage);
  var g = session.game;
  // GUI rebuilt every render used to destroy + recreate its <img>s on each
  // dialog/action (visible flicker). Skip when nothing it shows changed.
  var guiKey = ((session.guis || []).join(",")) + "|" + (session.mcName || "") + "|" + (session.fontScale || 0) + "|" + JSON.stringify(session.vars || {});
  var keptLayer = canvas.querySelector(".player-gui.pl-el");
  if (keptLayer && guiKey === lastGuiKey) { layoutGuiLayer(stage); return; }
  lastGuiKey = guiKey;
  canvas.querySelectorAll(".player-gui.pl-el").forEach(function (e) { e.remove(); });
  if (!g || !(session.guis || []).length) return;
  var layer = document.createElement("div");
  layer.className = "player-gui pl-el";
  session.guis.forEach(function (gid) {
    var f = findGui(g, gid);
    if (!f) return;
    (f.groups || []).forEach(function (gr) {
      (gr.elements || []).forEach(function (el) {
        try {
          var d = buildGuiEl(el, g, {
            vars: session.vars, user: mcName(), clickable: true,
            onTap: function (t) { pushRollback(); runNeutralEntries(holderActionList(t), session.sceneId, true, t); }
          });
          d.setAttribute("data-gui", gid);
          d.setAttribute("data-eid", el.eid);
          layer.appendChild(d);
        } catch (e) {}
      });
    });
  });
  canvas.appendChild(layer);
  layoutGuiLayer(stage);
}
function layoutGuiLayer(stage) {
  if (!stage || !session) return;
  var canvas = plCanvas(stage);
  var layer = canvas.querySelector(".player-gui.pl-el");
  if (!layer) return;
  var sw = STAGE_W;
  var sh = STAGE_H;
  var d = dimsFromEl(canvas.querySelector(".p-bg"));
  if (d) { try { canvas._tapDims = { w: d.w, h: d.h }; } catch (e) {} }
  var sd = canvas._tapDims || { w: sw, h: sh };
  layer.querySelectorAll(".gui-el").forEach(function (d) {
    var ref = findGuiEl(session.game, d.getAttribute("data-gui"), d.getAttribute("data-eid"));
    if (!ref) return;
    var r = guiRectPx(ref.el, sw, sh, sd.w, sd.h);
    d.style.left = r.x + "px";
    d.style.top = r.y + "px";
    d.style.width = r.w + "px";
    d.style.height = r.h + "px";
    try { applyGuiFontScale(d, ref.el, sw, sh); } catch (e) {}
  });
}
function exitPlayer() {
  stopMusic();
  cleanupPlayerGuard();
  if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
  clearTypewriter();
  clearPlaybackTimers();
  stopAtmosphere(plCanvas(document.getElementById("plStage")));
  lastRenderedSceneId = null;
  lastBgKey = null; lastCharsKey = null; lastCharsStructKey = null; lastAtmoKey = null; lastGuiKey = null; plSeenSrc = {};
  if (session && session.returnToDev) {
    var gid = session.returnToDev;
    window.dispatchEvent(new CustomEvent("draco-devmode", { detail: { gameId: gid } }));
  } else {
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {}
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
    window.dispatchEvent(new CustomEvent("draco-back"));
  }
}
export async function openPlayer(root, game, opts) {
  root.innerHTML = "";
  cleanupPlayerGuard();
  if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
  try { ensureGameShape(game); } catch (e) {}
  session = {
    game: game, sceneId: null, dlgIdx: 0, optGroup: null, mcName: "",
    schemes: {}, bgs: {}, expr: {}, rollback: [], nvlLog: [], activeBgmId: null,
    textSpeed: loadTextSpeed(game), returnToDev: (opts && opts.returnToDev) || null,
    saveCfg: loadSaveCfg(game), fontScale: loadFontScale(game) / 100, autoLeft: 0,
    pendingOpenLoad: !!(opts && opts.openLoad), pendingApply: (opts && opts.applySave) || null,
    continuePortrait: true, showTitleMenu: false
  };
  session.vars = initSessionVars(game);
  session.sys = initSystemsSession(game);
  session.guis = [];
  if (dracoRuntime) { try { dracoRuntime.destroy(); } catch (e) {} dracoRuntime = null; }
  dracoRuntime = createDracoRuntimeApi({
    game: game,
    session: session,
    getVar: getVar,
    setVar: setVar,
    jump: function (sid, didx) {
      if (sid && findScene(game, sid)) {
        session.sceneId = sid;
        session.dlgIdx = typeof didx === "number" ? Math.max(0, didx) : 0;
        session.optGroup = null;
        renderScene();
      }
    },
    showOptions: function (gid) {
      if (gid && findOptions(game, gid)) {
        session.optGroup = gid;
        renderScene();
      }
    },
    execAction: execTriggerAction,
    banner: function (title, sub) { showCinematicBanner(document.getElementById("plStage"), title, sub, "info"); }
  });
  try { dracoRuntime.emit("boot", { game: game, session: session }); } catch (e) {}
  lastBgKey = null; lastCharsKey = null; lastCharsStructKey = null; lastAtmoKey = null; lastGuiKey = null; plSeenSrc = {};
  session.autoLeft = session.saveCfg.autoSecs;
  if (session.pendingApply && session.pendingApply.mcName) session.mcName = session.pendingApply.mcName;
  if (!game.scenes || (!game.scenes.dynamic && !game.scenes.static)) { root.innerHTML = '<div class="empty-note">Game data incomplete</div>'; return; }
  var reqStart = (opts && opts.startSceneId) ? findScene(game, opts.startSceneId) : null;
  var first = reqStart || startScene(game);
  if (!first) { root.innerHTML = '<div class="empty-note">No scenes</div>'; return; }
  session.sceneId = first.id;
  if (opts && typeof opts.startDialogIdx === "number" && first.kind === "dynamic" && Array.isArray(first.dialogs) && first.dialogs.length) {
    session.dlgIdx = Math.max(0, Math.min(Math.floor(opts.startDialogIdx), first.dialogs.length - 1));
  }
  var wantTitle = !!(game.scenes.settings && game.scenes.settings.titleScreen) && !opts?.startSceneId && !opts?.applySave && !opts?.openLoad;
  session.showTitleMenu = wantTitle;
  var mySession = session;
  var wrap = document.createElement("div");
  wrap.className = "player-root";
  wrap.innerHTML = '<div class="player-stage" id="plStage">' +
    '<div class="rotate-gate" id="plRotateGate" hidden><div class="rotate-card"><svg viewBox="0 0 24 24"><path d="M4 9v6h2V9H4zm12 0v6h2V9h-2zM7 5h10a2 2 0 012 2v10a2 2 0 01-2 2H7a2 2 0 01-2-2V7a2 2 0 012-2zm0 2v10h10V7H7z" fill="currentColor"/></svg><b>Rotate to landscape</b><span>Story plays best sideways</span></div></div></div>';
  root.appendChild(wrap);
  var stage = wrap.querySelector("#plStage");
  ensureStageCanvas(stage);
  fitStageCanvas(stage);
  stage.addEventListener("wheel", function (ev) {
    if (!session || session.showTitleMenu) return;
    if (stage.querySelector(".player-save-overlay") || stage.querySelector(".player-namebox")) return;
    if (ev.deltaY <= -30) {
      doRollback();
    } else if (ev.deltaY >= 40 && !session.optGroup) {
      var dlgBox = stage.querySelector(".player-dialog, .player-nvl, .player-centered");
      if (dlgBox) dlgBox.click();
    }
  }, { passive: true });
  // Mobile & tablet touch gestures: swipe right = rollback, swipe up = history log, 2-finger tap = hide UI
  (function () {
    var tx0 = 0, ty0 = 0, tAt = 0, tFingers = 0;
    stage.addEventListener("touchstart", function (ev) {
      if (!session || session.showTitleMenu) return;
      tFingers = ev.touches ? ev.touches.length : 0;
      if (tFingers === 1) {
        tx0 = ev.touches[0].clientX;
        ty0 = ev.touches[0].clientY;
        tAt = Date.now();
      }
    }, { passive: true });
    stage.addEventListener("touchend", function (ev) {
      if (!session || session.showTitleMenu) return;
      if (stage.querySelector(".player-save-overlay") || stage.querySelector(".player-namebox")) return;
      if (tFingers >= 2 && ev.touches.length === 0) {
        tFingers = 0;
        toggleHideUi(stage);
        return;
      }
      if (tFingers === 1 && ev.changedTouches && ev.changedTouches.length) {
        var dx = ev.changedTouches[0].clientX - tx0;
        var dy = ev.changedTouches[0].clientY - ty0;
        var dt = Date.now() - tAt;
        tFingers = 0;
        if (dt < 550) {
          if (dx > 75 && Math.abs(dy) < 55) {
            doRollback();
          } else if (dy < -80 && Math.abs(dx) < 55) {
            openLogOverlay();
          }
        }
      }
    }, { passive: true });
  })();
  try {
    var gateCard = wrap.querySelector(".rotate-card");
    if (gateCard && !gateCard.querySelector("#plPortraitGo")) {
      var goBtn = document.createElement("button");
      goBtn.id = "plPortraitGo";
      goBtn.className = "btn btn-small btn-primary";
      goBtn.textContent = "Continue anyway";
      goBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        if (session === mySession) session.continuePortrait = true;
        checkRotate();
      });
      gateCard.appendChild(goBtn);
    }
  } catch (e) {}
  function sleepMs(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  // 1. Attempt fullscreen entry cleanly with a short timeout before rendering.
  try {
    var fsPromise = null;
    if (root.requestFullscreen) {
      try { fsPromise = root.requestFullscreen(); } catch (e) { fsPromise = null; }
    }
    if (fsPromise && fsPromise.then) {
      try {
        await Promise.race([
          fsPromise.catch(function () {}),
          sleepMs(1500)
        ]);
      } catch (e) {}
    } else {
      await sleepMs(120);
    }
    if (screen.orientation && screen.orientation.lock) { try { screen.orientation.lock("landscape").catch(function () {}); } catch (e) {} }
  } catch (e) {}
  try { if (screen.orientation && screen.orientation.unlock) { /* unlock handled on exit */ } } catch (e) {}
  function checkRotate() {
    var gate = document.getElementById("plRotateGate");
    if (!gate) return;
    var dismissed = !!(session && session === mySession && session.continuePortrait);
    gate.hidden = !((window.innerHeight > window.innerWidth && window.innerWidth < 820) && !dismissed);
  }
  checkRotate();
  window.addEventListener("resize", checkRotate);
  window.addEventListener("orientationchange", function () { setTimeout(checkRotate, 300); });
  // 2. Show asset preload overlay briefly even with 0 assets, removing it once ready.
  var loadingEl = null;
  var loadStart = Date.now();
  try {
    var totalAssets = countGameAssets(game);
    loadingEl = document.createElement("div");
    loadingEl.className = "player-loading";
    loadingEl.innerHTML = '<div class="player-loading-card"><span class="loading-spin player-loading-spin"></span><div class="player-loading-title">Loading assets..</div><div class="player-loading-pct">0%</div><div class="player-loading-bar"><div class="player-loading-fill"></div></div><div class="player-loading-sub muted"></div></div>';
    stage.appendChild(loadingEl);
    var pctEl = loadingEl.querySelector(".player-loading-pct");
    var fillEl = loadingEl.querySelector(".player-loading-fill");
    var subEl = loadingEl.querySelector(".player-loading-sub");
    if (subEl) subEl.textContent = totalAssets > 0 ? "0/" + totalAssets + " files" : "Preparing scene..";
    // Allow the browser to paint the loading overlay before preloading assets.
    try {
      await new Promise(function (res) {
        try {
          requestAnimationFrame(function () {
            try { requestAnimationFrame(res); } catch (e) { setTimeout(res, 50); }
          });
        } catch (e) { setTimeout(res, 50); }
      });
    } catch (e) {}
    await sleepMs(80);
    if (session !== mySession) return;
    if (totalAssets > 0) {
      try {
        await preloadGameAssets(game, function (p) {
          if (session !== mySession) return;
          if (pctEl) pctEl.textContent = p.pct + "%";
          if (fillEl) fillEl.style.width = p.pct + "%";
          if (subEl) subEl.textContent = p.done + "/" + p.total + " files" + (p.failed ? " (" + p.failed + " failed)" : "");
        });
      } catch (e) {}
      if (session !== mySession) return;
    } else {
      if (pctEl) pctEl.textContent = "100%";
      if (fillEl) fillEl.style.width = "100%";
      if (subEl) subEl.textContent = "Ready";
    }
    // Minimum duration so the overlay is actually visible to the player.
    var elapsed = Date.now() - loadStart;
    if (elapsed < 1000) await sleepMs(1000 - elapsed);
    if (session !== mySession) return;
    try { if (loadingEl) loadingEl.remove(); } catch (e) {}
    loadingEl = null;
  } catch (e) {
    try { if (loadingEl) loadingEl.remove(); } catch (e2) {}
    loadingEl = null;
  }
  if (session !== mySession) return;
  startMusic(game);
  if (autoTimer) { try { clearInterval(autoTimer); } catch (e) {} autoTimer = null; }
  autoTimer = setInterval(tickAutosave, 1000);
  cleanupPlayerGuard();
  try {
    document.addEventListener("fullscreenchange", onPlayerFsLoss);
    window.addEventListener("resize", onPlayerGuardResize);
    window.addEventListener("orientationchange", onPlayerGuardResize);
    window.addEventListener("resize", onPlayerTapResize);
    window.addEventListener("orientationchange", onPlayerTapResize);
    document.addEventListener("visibilitychange", onPlayerGuardVisible);
    document.addEventListener("keydown", onPlayerKey);
  document.addEventListener("keyup", onPlayerKeyUp);
  } catch (e) {}
  if (plGuardTimer) { clearTimeout(plGuardTimer); plGuardTimer = null; }
  plGuardGraceUntil = Date.now() + 6000;
  plGuardTimer = setTimeout(function () { plGuardTimer = null; playerGuardKick(); }, 5000);
  if (plSizeTimer) { clearInterval(plSizeTimer); plSizeTimer = null; }
  plLastStageW = 0; plLastStageH = 0;
  plSizeTimer = setInterval(onPlayerSizePoll, 500);
  renderScene();
  maybeOpenLoad();
  maybeApplySave();
}
function maybeApplySave() {
  if (session && session.pendingApply) {
    var s = session.pendingApply;
    session.pendingApply = null;
    if (!applySave(s)) toast("Save point missing", true);
  }
}
function maybeOpenLoad() {
  if (session && session.pendingOpenLoad) {
    session.pendingOpenLoad = false;
    openSaveOverlay("load");
  }
}
function openNameBox(stage, promptText, styleId, onSubmit) {
  if (stage.querySelector(".player-namebox")) return;
  var g = session.game;
  var d = document.createElement("div");
  d.className = "player-namebox";
  d.innerHTML = '<div class="name-card" id="plNameCard"><div class="name-q">' + esc(promptText || DEFAULT_INPUT_PROMPT) + '</div><input class="input" id="plNameInput" maxlength="40" placeholder="e.g. Aria" value="' + esc(session.mcName || storedMcName(session.game.id) || "") + '"><button class="btn btn-primary" id="plNameGo" style="width:100%">OK</button></div>';
  var card = d.querySelector("#plNameCard");
  if (styleId) {
    var a = lookupAsset(g, styleId);
    var src = a ? assetSrc(a) : null;
    if (a && a.styleCode) {
      if (src) {
        card.style.backgroundImage = "url('" + resolveAssetUrl(src).replace(/'/g, "") + "')";
        card.style.backgroundSize = "cover";
        card.style.backgroundPosition = "center";
      }
      applyStyleCode(card, a.styleCode);
    } else if (src) {
      card.classList.add("has-custom-bg");
      card.style.backgroundColor = "#0b0e0c";
      card.style.backgroundImage = "url('" + resolveAssetUrl(src).replace(/'/g, "") + "')";
    }
    card.style.opacity = "1";
  }
  stage.appendChild(d);
  var input = d.querySelector("#plNameInput");
  function go() {
    var v = input.value.trim();
    if (v) {
      session.mcName = v.slice(0, 40);
      setStoredMcName(session.game.id, session.mcName);
    }
    d.remove();
    onSubmit();
  }
  d.querySelector("#plNameGo").addEventListener("click", function (e) { e.stopPropagation(); go(); });
  d.addEventListener("click", function (e) { e.stopPropagation(); });
  input.addEventListener("keydown", function (e) { if (e.key === "Enter") go(); });
  setTimeout(function () { try { input.focus(); } catch (e) {} }, 100);
}
var musicEl = null;
var currentBgmTrackId = null;
function gameMusicIds(game) {
  var st = (game.scenes && game.scenes.settings) || {};
  var ids = [];
  if (st.musicIds && st.musicIds.length) ids = st.musicIds.slice();
  else if (st.musicId) ids = [st.musicId];
  var sounds = (game.assets.utils.sounds || []);
  return ids.filter(function (id) {
    var s = sounds.find(function (x) { return x.id === id; });
    return !!(s && assetSrc(s));
  });
}
function fadeAudioEl(el, fromVol, toVol, durationMs, onDone) {
  if (!el) { if (onDone) onDone(); return; }
  var dur = Math.max(0, Number(durationMs) || 0);
  if (dur < 40) {
    try { el.volume = Math.max(0, Math.min(1, toVol)); } catch (e) {}
    if (onDone) onDone();
    return;
  }
  var steps = Math.max(4, Math.min(24, Math.round(dur / 35)));
  var cur = 0;
  var stepMs = dur / steps;
  var iv = setInterval(function () {
    cur++;
    var frac = Math.min(1, cur / steps);
    var v = fromVol + (toVol - fromVol) * frac;
    try { el.volume = Math.max(0, Math.min(1, v)); } catch (e) {}
    if (cur >= steps) {
      clearInterval(iv);
      if (onDone) onDone();
    }
  }, stepMs);
}
function playMusicTrack(game, id, fadeMs) {
  var s = (game.assets.utils.sounds || []).find(function (x) { return x.id === id; });
  if (!s) return false;
  var src = assetSrc(s);
  if (!src) return false;
  var st = (game.scenes && game.scenes.settings) || {};
  var fade = fadeMs != null ? fadeMs : Number(st.bgmFadeMs != null ? st.bgmFadeMs : 500);
  var prevEl = musicEl;
  if (prevEl) {
    var prevVol = prevEl.volume || 0;
    fadeAudioEl(prevEl, prevVol, 0, Math.min(fade, 500), function () {
      try { prevEl.pause(); } catch (e) {}
    });
  }
  try {
    currentBgmTrackId = id;
    if (session) session.activeBgmId = id;
    var nextEl = new Audio(src);
    musicEl = nextEl;
    var targetVol = (session && session.vol) ? session.vol.bgm : 0.8;
    nextEl.volume = fade > 40 ? 0.001 : targetVol;
    if (st.musicLoop !== false && !st.musicRandom) nextEl.loop = true;
    else nextEl.onended = function () {
      if (!session || session.game !== game || musicEl !== nextEl) return;
      if (st.musicLoop === false) return;
      var ids = gameMusicIds(game);
      if (!ids.length) return;
      var next = ids[Math.floor(Math.random() * ids.length)];
      if (ids.length > 1) {
        var guard = 0;
        while (next === id && guard++ < 5) next = ids[Math.floor(Math.random() * ids.length)];
      }
      playMusicTrack(game, next, 400);
    };
    var p = nextEl.play();
    if (p && p.then) {
      p.then(function () {
        if (musicEl === nextEl && fade > 40) fadeAudioEl(nextEl, 0.001, targetVol, fade);
      }).catch(function () {});
    } else if (fade > 40) {
      fadeAudioEl(nextEl, 0.001, targetVol, fade);
    }
    return true;
  } catch (e) { musicEl = null; return false; }
}
function startMusic(game) {
  stopMusic();
  stopSfx();
  var st = (game.scenes && game.scenes.settings) || {};
  var ids = gameMusicIds(game);
  if (!ids.length) return;
  var id = st.musicRandom ? ids[Math.floor(Math.random() * ids.length)] : ids[0];
  playMusicTrack(game, id, 450);
}
function stopMusic(fadeMs) {
  var el = musicEl;
  musicEl = null;
  currentBgmTrackId = null;
  if (session) session.activeBgmId = null;
  if (el) {
    if (fadeMs && fadeMs > 40) {
      fadeAudioEl(el, el.volume || 0, 0, fadeMs, function () { try { el.pause(); } catch (e) {} });
    } else {
      try { el.pause(); } catch (e) {}
    }
  }
}
function syncSceneBgm(game, sc) {
  if (!sc) return;
  var mode = sc.bgmMode || "";
  if (mode === "stop" || sc.bgmId === "__none__") {
    stopMusic(500);
  } else if (sc.bgmId && sc.bgmId !== "__none__") {
    if (currentBgmTrackId !== sc.bgmId) {
      playMusicTrack(game, sc.bgmId, 550);
    }
  }
}
var sfxEl = null;
function stopSfx() {
  if (sfxEl) { try { sfxEl.pause(); } catch (e) {} sfxEl = null; }
}
function stopSoundAction() {
  stopSfx();
}
// Independent concurrent SFX channel: plays over BGM without pausing music (Ren'Py channel model).
function playSound(assetId) {
  if (!session || !session.game || !assetId) return;
  var g = session.game;
  var s = (g.assets.utils.sounds || []).find(function (x) { return x.id === assetId; });
  if (!s) return;
  var src = assetSrc(s);
  if (!src) return;
  stopSfx();
  try {
    sfxEl = new Audio(src);
    sfxEl.volume = (session && session.vol) ? session.vol.sfx : 0.9;
    sfxEl.onended = function () { sfxEl = null; };
    var p = sfxEl.play();
    if (p && p.catch) p.catch(function () { sfxEl = null; });
  } catch (e) { sfxEl = null; }
}
export function closePlayerMusic() {
  if (dracoRuntime) { try { dracoRuntime.destroy(); } catch (e) {} dracoRuntime = null; }
  stopMusic();
  clearTypewriter();
  cleanupPlayerGuard();
  if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
}
var plGuardTimer = null;
var plGuardGraceUntil = 0;
function playerGuardShouldExit() {
  // Unified 16:9 virtual stage scales cleanly on mobile portrait, landscape, tablet, and desktop.
  return false;
}
function playerGuardKick() {
  if (!session || !document.querySelector(".player-root")) return;
  if (session.continuePortrait) return;
  if (Date.now() < plGuardGraceUntil) return;
  if (!playerGuardShouldExit()) return;
  cleanupPlayerGuard();
  exitPlayer();
  toast("Story needs fullscreen landscape - back to menu", true);
}
function onPlayerFsLoss() { playerGuardKick(); }
function onPlayerKey(e) {
  if (!session || !document.querySelector(".player-root")) return;
  if (e.repeat) return;
  var t = e.target;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
  var stage = document.getElementById("plStage");
  if (!stage) return;
  var k = e.key.toLowerCase();
  if (k === "h" && !stage.querySelector(".player-save-overlay") && !stage.querySelector(".player-namebox")) {
    e.preventDefault(); toggleHideUi(stage); return;
  }
  if (k === "l" && !stage.querySelector(".player-namebox")) {
    e.preventDefault();
    var exLog = stage.querySelector(".player-log-overlay");
    if (exLog) exLog.remove(); else openLogOverlay();
    return;
  }
  if (k === "a" && !stage.querySelector(".player-save-overlay") && !stage.querySelector(".player-namebox")) {
    e.preventDefault();
    session.autoPlay = !session.autoPlay;
    session.skipping = false;
    toast(session.autoPlay ? "Auto-Play ON" : "Auto-Play OFF");
    renderScene();
    return;
  }
  if (k === "g" && !stage.querySelector(".player-namebox")) {
    e.preventDefault();
    var exGal = stage.querySelector(".player-gallery-overlay");
    if (exGal) exGal.remove(); else openGalleryOverlay();
    return;
  }
  if (k === "m" && !stage.querySelector(".player-namebox") && gameHasSystems(session.game)) {
    e.preventDefault(); stopAutoAndSkip();
    openWorldMapOverlay(stage, session.game, session, function (sid) {
      if (findScene(session.game, sid)) { pushRollback(); session.sceneId = sid; session.dlgIdx = 0; session.optGroup = null; renderScene(); }
    });
    return;
  }
  if (k === "i" && !stage.querySelector(".player-namebox") && gameHasSystems(session.game)) {
    e.preventDefault(); stopAutoAndSkip();
    openInventoryOverlay(stage, session.game, session, function (sid) {
      if (findScene(session.game, sid)) { pushRollback(); session.sceneId = sid; session.dlgIdx = 0; session.optGroup = null; renderScene(); }
    });
    return;
  }
  if (k === "q" && !stage.querySelector(".player-namebox") && gameHasSystems(session.game)) {
    e.preventDefault(); stopAutoAndSkip(); openQuestsOverlay(stage, session.game, session); return;
  }
  if (k === "c" && !e.ctrlKey && !e.metaKey && !stage.querySelector(".player-namebox") && gameHasSystems(session.game)) {
    e.preventDefault(); stopAutoAndSkip(); openCodexOverlay(stage, session.game, session); return;
  }
  if (k === "s" && !e.ctrlKey && !e.metaKey && !stage.querySelector(".player-namebox")) {
    e.preventDefault();
    stopAutoAndSkip();
    openSaveOverlay("save");
    return;
  }
  if (e.key === "Control" && !stage.querySelector(".player-save-overlay") && !stage.querySelector(".player-namebox")) {
    if (!vnCtrlHold) {
      vnCtrlHold = true;
      session.skipping = true;
      session.autoPlay = false;
      renderScene();
    }
    return;
  }
  if (e.key === "F5" && !stage.querySelector(".player-namebox")) {
    e.preventDefault(); doQuickSave(); return;
  }
  if (e.key === "F9" && !stage.querySelector(".player-namebox")) {
    e.preventDefault(); doQuickLoad(); return;
  }
  if ((e.key === "ArrowLeft" || e.key === "Backspace") && !stage.querySelector(".player-save-overlay") && !stage.querySelector(".player-namebox")) {
    e.preventDefault(); doRollback(); return;
  }
  if (e.key !== "Enter" && e.key !== " " && e.key !== "ArrowRight") return;
  if (session.uiHidden) { e.preventDefault(); toggleHideUi(stage); return; }
  if (stage.querySelector(".player-save-overlay") || stage.querySelector(".player-namebox")) return;
  var box = stage.querySelector(".player-dialog");
  if (!box) return;
  e.preventDefault();
  box.click();
}
function onPlayerGuardResize() {
  if (plGuardTimer) { clearTimeout(plGuardTimer); plGuardTimer = null; }
  plGuardTimer = setTimeout(function () { plGuardTimer = null; playerGuardKick(); }, 400);
}
function onPlayerGuardVisible() {
  if (document.hidden) return;
  setTimeout(playerGuardKick, 600);
}
function cleanupPlayerGuard() {
  if (plGuardTimer) { clearTimeout(plGuardTimer); plGuardTimer = null; }
  if (plTapTimer) { clearTimeout(plTapTimer); plTapTimer = null; }
  if (plSizeTimer) { clearInterval(plSizeTimer); plSizeTimer = null; }
  try {
    document.removeEventListener("fullscreenchange", onPlayerFsLoss);
    window.removeEventListener("resize", onPlayerGuardResize);
    window.removeEventListener("orientationchange", onPlayerGuardResize);
    window.removeEventListener("resize", onPlayerTapResize);
    window.removeEventListener("orientationchange", onPlayerTapResize);
    document.removeEventListener("visibilitychange", onPlayerGuardVisible);
    document.removeEventListener("keydown", onPlayerKey);
    document.removeEventListener("keyup", onPlayerKeyUp);
  } catch (e) {}
  vnCtrlHold = false;
}
function onPlayerKeyUp(e) {
  if (e.key === "Control" && vnCtrlHold) {
    vnCtrlHold = false;
    if (session && session.skipping) {
      stopAutoAndSkip();
      renderScene();
    }
  }
}
function sceneSchemeVisual(game, sc) {
  var base = { layout: "none", charSlots: [] };
  if (game && sc && session && session.schemes && session.schemes[sc.id]) {
    var list = sc.schemes || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === session.schemes[sc.id]) { base = { layout: list[i].layout || "none", charSlots: list[i].charSlots || [] }; break; }
    }
  } else if (sc) {
    base = { layout: sc.layout || "none", charSlots: sc.charSlots || [] };
  }
  // change_expression overrides (session.expr[sceneId][charId] = poseId).
  // Applied on top of the active scheme/base layout, so the media key below
  // changes and the char sprites rebuild with the new poses.
  if (game && sc && session && session.expr && session.expr[sc.id] && base.layout !== "none" && base.charSlots) {
    var exMap = session.expr[sc.id];
    var anyEx = false;
    for (var k in exMap) { if (Object.prototype.hasOwnProperty.call(exMap, k)) { anyEx = true; break; } }
    if (anyEx) {
      base = {
        layout: base.layout,
        charSlots: (base.charSlots || []).map(function (s) {
          var pid = slotPoseId(s);
          if (!pid) return s;
          var ch = poseCharOf(game, pid);
          if (!ch || !exMap[ch.id] || exMap[ch.id] === pid) return s;
          return slotFlip(s) ? { id: exMap[ch.id], flip: true } : exMap[ch.id];
        })
      };
    }
  }
  return base;
}
// Character asset that owns a pose id, or null.
function poseCharOf(game, poseId) {
  if (!game || !poseId) return null;
  var chars = (game.assets && game.assets.characters) || [];
  for (var i = 0; i < chars.length; i++) {
    var items = (chars[i] && chars[i].items) || [];
    for (var k = 0; k < items.length; k++) {
      if (items[k] && items[k].id === poseId) return chars[i];
    }
  }
  return null;
}
// Resolvable image URL for a pose id (same rule as the char build path:
// direct data:/http URLs are used as-is, otherwise the asset lookup).
function poseImageUrl(game, poseId) {
  var id = poseId;
  if (typeof id === "string" && (id.indexOf("data:") === 0 || /^https?:\/\//.test(id))) return id;
  return lookup(game, id) || "src/asset/blank_character.png";
}
// Visible-content fractions per art URL: {top, bottom} transparent insets as
// fractions of image height (null = unscannable, treat as opaque).
var plAlphaCache = {};
// Alpha-scan an art URL (CORS-safe probe: the displayed <img> is never
// touched, so a cross-origin host without ACAO just falls back to opaque).
function charAlphaFrac(url, done) {
  if (!url) { done(null); return; }
  if (Object.prototype.hasOwnProperty.call(plAlphaCache, url)) { done(plAlphaCache[url]); return; }
  var probe = new Image();
  var settled = false;
  function fail() { if (settled) return; settled = true; plAlphaCache[url] = null; done(null); }
  probe.onload = function () {
    if (settled) return; settled = true;
    var fr = null;
    try {
      var nw = probe.naturalWidth || 0, nh = probe.naturalHeight || 0;
      if (nw > 0 && nh > 0) {
        var sc = 96 / Math.max(nw, nh);
        var w = Math.max(1, Math.round(nw * sc)), h = Math.max(1, Math.round(nh * sc));
        var cv = document.createElement("canvas"); cv.width = w; cv.height = h;
        var cx = cv.getContext("2d", { willReadFrequently: true });
        cx.drawImage(probe, 0, 0, w, h);
        var d = cx.getImageData(0, 0, w, h).data;
        var need = Math.max(2, Math.floor(w * 0.02));
        var r, c, n, topF = 0, botF = 0, found = false;
        for (r = 0; r < h; r++) {
          n = 0;
          for (c = 0; c < w; c++) { if (d[(r * w + c) * 4 + 3] >= 16) { if (++n >= need) break; } }
          if (n >= need) { topF = r / h; found = true; break; }
        }
        if (found) {
          for (r = h - 1; r >= 0; r--) {
            n = 0;
            for (c = 0; c < w; c++) { if (d[(r * w + c) * 4 + 3] >= 16) { if (++n >= need) break; } }
            if (n >= need) { botF = (h - 1 - r) / h; break; }
          }
          fr = { top: topF, bottom: botF };
        }
      }
    } catch (e) { fr = null; }
    plAlphaCache[url] = fr;
    done(fr);
  };
  probe.onerror = fail;
  try { probe.crossOrigin = "anonymous"; probe.src = url; } catch (e) { fail(); }
}
// Ground the VISIBLE content (classic VN staging): the subject's visible
// bottom rests just behind the CURRENT dialog top edge (small overlap so it
// reads as standing behind the box, never floating above it); when no dialog
// is shown it rests on the floor (stage bottom). Padding hides invisibly
// below the stage edge (clipped) and behind the dialog. No-op for opaque art.
function charDlgTarget() {
  // Logical px of (current dialog top + tuck), or 720 when no dialog.
  try {
    var st = document.getElementById("plStage");
    if (st && st.classList && st.classList.contains("pl-ui-hidden")) return 720;
    var dlg = document.querySelector("#plStage .player-dialog");
    if (dlg) {
      var r = dlg.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        var c0 = dlg.closest ? dlg.closest(".vn-stage-canvas") : null;
        var s0 = (c0 && c0._vnScale) || 1;
        var o0 = 0;
        try { o0 = c0 ? c0.getBoundingClientRect().top : 0; } catch (e) {}
        return (r.top - o0) / s0 + 12;
      }
    }
  } catch (e) {}
  return 720;
}
function groundCharImg(img, url) {
  if (!img || !url) return;
  charAlphaFrac(url, function (fr) {
    try {
      if (!img.isConnected) return;
      var tgt = charDlgTarget();
      if (img._groundKey === url && img._groundTgt === tgt) return;
      img._groundKey = url;
      img._groundTgt = tgt;
      var scale = 1;
      try {
        var cvs = img.closest ? img.closest(".vn-stage-canvas") : null;
        if (cvs && cvs._vnScale) scale = cvs._vnScale;
      } catch (e) {}
      var rect = img.getBoundingClientRect();
      var dispH = rect.height / scale;
      if (!dispH) return;
      var tb = (fr && fr.bottom) ? fr.bottom * dispH : 0;
      // Never slide up (content below the dialog top is safely tucked);
      // never slide down more than the transparent padding itself.
      var shift = tgt - (720 - tb);
      if (shift > tb) shift = tb;
      if (shift < 0) shift = 0;
      var cap = dispH * 0.45;
      if (shift > cap) shift = cap;
      if (shift < dispH * 0.01) shift = 0;
      img.style.position = "relative";
      img.style.top = shift.toFixed(1) + "px";
    } catch (e) {}
  });
}
// Re-ground after the dialog for this render is known (dialog height varies
// with text length). Cheap: cached fractions, skips unchanged targets.
function regroundCharBox(canvas) {
  try {
    var imgs = canvas.querySelectorAll('[data-pl-persist="chars"] img');
    for (var i = 0; i < imgs.length; i++) {
      var im = imgs[i];
      groundCharImg(im, im.getAttribute("src"));
    }
  } catch (e) {}
}
// change_expression: value = comma-separated pose ids. Records a per-scene
// character -> pose override in session.expr. The next renderScene draws it.
function applyExprAction(value, currentSceneId) {
  if (!session || !session.game) return false;
  var sid = currentSceneId || session.sceneId;
  var sc = findScene(session.game, sid);
  if (!sc || sc.kind === "static") return false;
  var g = session.game;
  var map = null;
  String(value || "").split(",").forEach(function (x) {
    var pid = String(x || "").trim();
    if (!pid) return;
    var ch = poseCharOf(g, pid);
    if (!ch) return;
    if (!map) map = {};
    map[ch.id] = pid;
  });
  if (!map) return false;
  if (!session.expr) session.expr = {};
  var cur = session.expr[sid] || {};
  Object.keys(map).forEach(function (cid) { cur[cid] = map[cid]; });
  session.expr[sid] = cur;
  return true;
}
function applySchemeAction(value, currentSceneId) {
  if (!session || !session.game) return false;
  var sid = String(value || "").trim();
  if (!sid) return false;
  var dyn = session.game.scenes.dynamic || [];
  var owner = null, found = null, i, k;
  for (i = 0; i < dyn.length; i++) {
    if (dyn[i].id === currentSceneId && Array.isArray(dyn[i].schemes)) {
      for (k = 0; k < dyn[i].schemes.length; k++) {
        if (dyn[i].schemes[k].id === sid) { owner = dyn[i]; found = dyn[i].schemes[k]; break; }
      }
    }
    if (found) break;
  }
  if (!found) {
    for (i = 0; i < dyn.length; i++) {
      var list = dyn[i].schemes || [];
      for (k = 0; k < list.length; k++) {
        if (list[k].id === sid) { owner = dyn[i]; found = list[k]; break; }
      }
      if (found) break;
    }
  }
  if (!found || !owner) return false;
  if (!session.schemes) session.schemes = {};
  session.schemes[owner.id] = found.id;
  // A new scheme defines exact poses, so expression overrides for this scene
  // are cleared (the author's scheme poses win).
  try { if (session.expr) delete session.expr[currentSceneId || session.sceneId]; } catch (e) {}
  return true;
}
// Per-scene background override for the change_bg action. The override lives
// in session.bgs (sceneId -> backgroundId) so it survives saves/loads like
// schemes do, and renderScene draws it instead of the scene's own bg.
function sceneBgId(game, sc) {
  if (session && session.bgs && sc && session.bgs[sc.id]) return session.bgs[sc.id];
  return sc ? sc.backgroundId : null;
}
function applyBgAction(value, currentSceneId) {
  if (!session || !session.game) return false;
  var bid = String(value || "").trim();
  if (!bid) return false;
  var list = (session.game.assets && session.game.assets.backgrounds) || [];
  var found = null;
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === bid) { found = list[i]; break; }
  }
  if (!found) return false;
  if (!session.bgs) session.bgs = {};
  session.bgs[currentSceneId || session.sceneId] = found.id;
  return true;
}
var typeState = null;
function clearTypewriter() {
  if (typeState) {
    if (typeState.ctrl && typeState.ctrl.stop) { try { typeState.ctrl.stop(); } catch (e) {} }
    if (typeState.timer) { try { clearInterval(typeState.timer); } catch (e) {} }
    typeState = null;
  }
}
function finishTyping(box) {
  if (!typeState || typeState.done) return false;
  if (box && typeState.box !== box) return false;
  if (typeState.ctrl && typeState.ctrl.finish) {
    typeState.done = true;
    try { typeState.ctrl.finish(); } catch (e) {}
    typeState = null;
    return true;
  }
  try { clearInterval(typeState.timer); } catch (e) {}
  typeState.timer = null;
  typeState.done = true;
  try {
    if (typeState.rich) typeState.el.innerHTML = typeState.full;
    else typeState.el.textContent = typeState.full;
  } catch (e) {}
  typeState = null;
  return true;
}
function startTypewriter(box, el, full, secs, rich) {
  clearTypewriter();
  var total = rich ? richVisibleLength(full) : String(full).length;
  if (!total) {
    try {
      if (rich) el.innerHTML = full;
      else el.textContent = full;
    } catch (e) {}
    return;
  }
  var per = Math.max(1, Math.round(total / ((secs * 1000) / 30)));
  var shown = 0;
  try {
    if (rich) el.innerHTML = "";
    else el.textContent = "";
  } catch (e) {}
  var st = { box: box, el: el, full: full, done: false, timer: null, rich: !!rich };
  typeState = st;
  st.timer = setInterval(function () {
    if (!document.body.contains(el)) { try { clearInterval(st.timer); } catch (e) {} if (typeState === st) typeState = null; return; }
    shown += per;
    if (shown >= total) {
      shown = total;
      try { clearInterval(st.timer); } catch (e) {}
      st.timer = null; st.done = true;
      if (typeState === st) typeState = null;
    }
    try {
      if (st.rich) st.el.innerHTML = richSlice(full, shown);
      else st.el.textContent = full.slice(0, shown);
    } catch (e) {}
  }, 30);
}
var renderSeq = 0;
// Persistent media layer keys. renderScene used to destroy + recreate every
// <img>/<video> on each dialog advance (visible reload/flash, video restart,
// atmosphere particle reset). Bg + char sprites are now rebuilt ONLY when
// their content key changes; speaking highlight refreshes in place.
var lastBgKey = null;
var lastCharsKey = null;
// Slot structure of the live char layer (layout + slot count). Poses/flips
// inside the same structure update in place; only a structure change rebuilds.
var lastCharsStructKey = null;
// Image URLs already shown once this session: rebuilt <img> nodes using one
// appear instantly (no entrance animation replay = no perceived reload).
var plSeenSrc = {};
var lastAtmoKey = null;
// Explicit per-dialog highlight override (dialog.focusCharId). Falls back to
// the linked speaker character. Returns a character id or null.
function speakingCharIdFor(g, dlg) {
  if (dlg && dlg.focusCharId) {
    var chars = (g.assets && g.assets.characters) || [];
    for (var i = 0; i < chars.length; i++) {
      if (chars[i] && chars[i].id === dlg.focusCharId) return chars[i].id;
    }
  }
  if (dlg && dlg.speakerMode === "char" && dlg.speakerCharId) {
    var chs = (g.assets && g.assets.characters) || [];
    for (var k = 0; k < chs.length; k++) {
      if (chs[k] && chs[k].id === dlg.speakerCharId) return chs[k].id;
    }
  }
  return null;
}
function activePoseIdsFor(g, slots, curDlgObj) {
  if (!slots || !slots.length || !curDlgObj) return null;
  var cid = speakingCharIdFor(g, curDlgObj);
  if (!cid) return null;
  var spkChar = ((g.assets || {}).characters || []).find(function (c) { return c.id === cid; });
  if (!spkChar) return null;
  return (spkChar.items || []).map(function (it) { return it.id; });
}
// Parse a "left:right" stage layout into side counts.
function layoutSides(layout) {
  var m = String(layout || "").match(/^(\d+)\s*:\s*(\d+)$/);
  if (!m) return null;
  return { left: parseInt(m[1], 10) || 0, right: parseInt(m[2], 10) || 0 };
}
function refreshSpeakingHighlight(canvas, activeCharPoseIds) {
  var box = canvas.querySelector('[data-pl-persist="chars"]');
  if (!box) return;
  var imgs = box.querySelectorAll("img");
  var anyMatched = false;
  if (activeCharPoseIds) {
    for (var i = 0; i < imgs.length; i++) {
      var pid = imgs[i].getAttribute("data-pose");
      if (pid && activeCharPoseIds.indexOf(pid) >= 0) { anyMatched = true; break; }
    }
  }
  for (var k = 0; k < imgs.length; k++) {
    var p2 = imgs[k].getAttribute("data-pose");
    // The speaking character moves forward (top z + scale pop); everyone
    // else is dimmed slightly. Nobody speaking (narration, options view,
    // Custom without focus) dims the whole stage slightly.
    var speaking = anyMatched && p2 && activeCharPoseIds.indexOf(p2) >= 0;
    imgs[k].classList.remove("pl-char-speaking", "pl-char-dim");
    imgs[k].classList.add(speaking ? "pl-char-speaking" : "pl-char-dim");
    try { imgs[k].style.zIndex = speaking ? "60" : (imgs[k].getAttribute("data-z") || ""); } catch (e) {}
  }
}
// Opened hooks (dialog opened, scene opened) run exactly once per open.
// They run BEFORE the stage is rebuilt, so state-only entries (variables,
// GUI, scheme, bg, expression) apply silently and the outer renderScene
// draws once with the final state. Only navigation entries (jump_to_scene,
// open_dialog, open_options, e.g. from an if-branch) rebuild mid-hook, and
// the sequence check below skips the now-redundant outer build.
// Scene opened runs first (broader scope), then the dialog opened hook.
function fireOpenedHooks(sc) {
  var sk = "s:" + sc.id;
  if (session._openedKey !== sk) {
    session._openedKey = sk;
    runNeutralEntries(holderActionList({ actions: sc.openActions }), sc.id, false, sc);
    // A branch inside the hook may have navigated away; the nested
    // renderScene already drew the new scene, so don't run this scene's
    // dialog hook with a stale scene.
    if (!session || !session.game || session.sceneId !== sc.id) return;
  }
  if (sc.kind !== "static" && !session.optGroup) {
    var curDlg = (sc.dialogs || [])[session.dlgIdx];
    if (curDlg) {
      var dk = "d:" + sc.id + ":" + session.dlgIdx;
      if (session._dlgOpenedKey !== dk) {
        session._dlgOpenedKey = dk;
        var oh = curDlg.openActions && curDlg.openActions.length ? { actions: curDlg.openActions } : { action: curDlg.openAction, value: curDlg.openValue };
        runNeutralEntries(holderActionList(oh), sc.id, false, curDlg);
      }
    }
  }
}
function renderScene() {
  var stage = document.getElementById("plStage");
  if (!stage || !session) return;
  var canvas = plCanvas(stage);
  fitStageCanvas(stage);
  var g = session.game;
  var sc = findScene(g, session.sceneId);
  if (!sc) return;
  var seq0 = renderSeq;
  fireOpenedHooks(sc);
  if (renderSeq !== seq0) return;
  renderSeq++;
  clearTypewriter();
  clearPlaybackTimers();
  if (!session.vol) session.vol = loadAudioVol(g.id);
  if (!Array.isArray(session.history)) session.history = [];
  var sceneChanged = lastRenderedSceneId !== null && lastRenderedSceneId !== sc.id;
  lastRenderedSceneId = sc.id;
  if (sc.cgUnlock && recordCgUnlock(g.id, sc.id, sc.cgTitle || sc.id, sc.backgroundId)) {
    toast("CG Unlocked: " + (sc.cgTitle || sc.id));
  }
  if (sc.endingTitle && String(sc.endingTitle).trim() && recordEndingUnlock(g.id, sc.id, sc.endingTitle)) {
    toast("Ending Unlocked: " + sc.endingTitle);
  }
  canvas.classList.remove("pl-fx-dim", "pl-fx-zoom_in");
  // Media keys for this render. Same bg/chars across dialogs (or scenes)
  // keep their DOM nodes — no reload, no video restart, no decode flash.
  var mediaBgId = sceneBgId(g, sc);
  var mediaBgAsset = lookupAsset(g, mediaBgId);
  var mediaBgUrl = lookup(g, mediaBgId);
  var mediaBgIsVid = !!mediaBgUrl && assetIsVideo(mediaBgAsset, mediaBgUrl);
  var mediaVis = sceneSchemeVisual(g, sc);
  var mediaSlots = (sc.kind !== "static" && mediaVis.layout !== "none") ? (mediaVis.charSlots || []) : null;
  var mediaBgKey = "bg:" + (mediaBgId || "") + (mediaBgIsVid ? ":v" : ":i") + (mediaBgAsset && mediaBgAsset.styleCode ? ":s" : "");
  var mediaChKey = "ch:" + sc.kind + ":" + (mediaSlots ? mediaVis.layout + ":" + mediaSlots.map(function (s) { return slotPoseId(s) + (slotFlip(s) ? "~f" : ""); }).join(",") : "-");
  var keptBg = (mediaBgKey === lastBgKey) && !!canvas.querySelector('[data-pl-persist="bg"]');
  // Same slot structure (layout + slot count) also keeps the char layer:
  // pose/flip swaps patch the affected <img> in place below, so untouched
  // characters never reload. Computed BEFORE the sweep removes anything.
  var mediaStructKey = mediaSlots ? (mediaVis.layout + "|" + mediaSlots.length) : null;
  var liveCharsBox = mediaSlots ? canvas.querySelector('[data-pl-persist="chars"]') : null;
  var sameCharStruct = !!(mediaSlots && liveCharsBox && mediaStructKey === lastCharsStructKey && liveCharsBox.querySelectorAll("img").length === mediaSlots.length);
  var keptChars = ((mediaChKey === lastCharsKey) && !!liveCharsBox) || sameCharStruct;
  canvas.querySelectorAll(".pl-el").forEach(function (e) {
    var pk = e.getAttribute && e.getAttribute("data-pl-persist");
    if ((pk === "bg" && keptBg) || (pk === "chars" && keptChars)) return;
    e.remove();
  });
  if (sceneChanged || currentBgmTrackId === null) {
    if (sc.bgmId === "__none__") {
      stopMusic();
    } else if (sc.bgmId && sc.bgmId !== currentBgmTrackId) {
      stopMusic();
      playMusicTrack(g, sc.bgmId);
    }
  }
  if (!keptBg) {
    lastBgKey = mediaBgKey;
    if (mediaBgUrl) {
      var el = document.createElement(mediaBgIsVid ? "video" : "img");
      el.className = "p-bg pl-el";
      el.setAttribute("data-pl-persist", "bg");
      el.src = resolveAssetUrl(mediaBgUrl);
      if (mediaBgIsVid) { el.muted = false; el.loop = true; el.autoplay = true; el.play().catch(function () {}); }
      canvas.appendChild(el);
    } else {
      if (mediaBgAsset && mediaBgAsset.styleCode) {
        var sd = document.createElement("div");
        sd.className = "p-bg styled-bg pl-el";
        sd.setAttribute("data-pl-persist", "bg");
        applyStyleCode(sd, mediaBgAsset.styleCode);
        canvas.appendChild(sd);
      }
    }
  }
  var curDlgObj = (!session.optGroup && sc.dialogs) ? sc.dialogs[session.dlgIdx] : null;
  var activeCharPoseIds = activePoseIdsFor(g, mediaSlots, curDlgObj);
  // Inside one structure, pose/flip swaps (change_expression,
  // change_scheme, jump_to_scene) update the affected <img> in place —
  // untouched characters keep their DOM node, so nothing reloads or
  // flashes. Only a structure change (other layout / other slot count)
  // rebuilds the layer (rebuilt art already seen appears instantly).
  if (keptChars && !sameCharStruct) {
    refreshSpeakingHighlight(canvas, activeCharPoseIds);
  } else if (mediaSlots && liveCharsBox && sameCharStruct) {
    // Same structure: patch only what changed. An unchanged pose keeps its
    // node AND its src (no reload); a swapped pose loads its new image
    // (already preloaded to a blob URL, so no network either).
    lastCharsKey = mediaChKey;
    var liveImgs = liveCharsBox.querySelectorAll("img");
    for (var si = 0; si < mediaSlots.length; si++) {
      var slotS = mediaSlots[si];
      var liveImg = liveImgs[si];
      if (!liveImg) continue;
      var wantPoseS = slotPoseId(slotS) || "";
      var wantFlipS = !!slotFlip(slotS);
      if (liveImg.classList.contains("pl-char-flip") !== wantFlipS) {
        try { liveImg.classList.toggle("pl-char-flip", wantFlipS); } catch (e) {}
      }
      if ((liveImg.getAttribute("data-pose") || "") === wantPoseS) continue;
      liveImg.setAttribute("data-pose", wantPoseS);
      // Reset grounding: the creation-time load listener re-grounds once
      // the new art arrives (async, so measurement uses the new size).
      liveImg._groundKey = null;
      var wantSrcS = resolveAssetUrl(poseImageUrl(g, wantPoseS));
      if (liveImg.getAttribute("src") !== wantSrcS) liveImg.src = wantSrcS;
    }
    refreshSpeakingHighlight(canvas, activeCharPoseIds);
  } else if (mediaSlots) {
    lastCharsKey = mediaChKey;
    lastCharsStructKey = mediaStructKey;
    var chars = document.createElement("div");
    chars.className = "player-chars pl-el";
    chars.setAttribute("data-pl-persist", "chars");
    var pslots = mediaSlots.map(function (s) { return { id: slotPoseId(s), flip: slotFlip(s) }; });
    // One consistent size for every scheme (see .player-chars img CSS):
    // a fixed W×H fit-box — wide/square art is width-capped, tall art is
    // height-capped, aspect never distorted. Characters stand on the floor
    // (stage bottom); the dialog overlaps them from the front, classic VN
    // style. Transparent padding is auto-grounded to the floor.
    // Side-huddle layout: with more than 2 staged characters the left/right
    // sides overlap within their side (first slot of each side on top).
    // 1-2 characters keep the classic flat row.
    var sides = layoutSides(mediaVis.layout);
    var grouped = !!sides && pslots.length > 2;
    if (!grouped) {
      if (pslots.length === 2) chars.style.gap = "8%";
    } else {
      chars.style.gap = "0";
    }
    var anyMatched = activeCharPoseIds && pslots.some(function (s) { return activeCharPoseIds.indexOf(s.id) >= 0; });
    var leftCount = grouped ? Math.min(sides.left, pslots.length) : pslots.length;
    pslots.forEach(function (s, idx) {
      var url = poseImageUrl(g, s.id);
      var img = document.createElement("img");
      var rs = resolveAssetUrl(url);
      img.src = rs;
      img.setAttribute("data-pose", s.id || "");
      // Already shown this session (change_scheme / jump_to_scene rebuilds
      // the same art): appear instantly instead of replaying the entrance.
      if (plSeenSrc[rs]) { try { img.style.animation = "none"; } catch (e) {} }
      (function (key, node) {
        function mark() {
          plSeenSrc[key] = true;
          groundCharImg(node, node.getAttribute("src") || key);
        }
        img.addEventListener("load", mark);
        img.addEventListener("error", mark);
      })(rs, img);
      if (s.flip) img.classList.add("pl-char-flip");
      if (grouped) {
        var isRight = idx >= leftCount;
        var sidePos = isRight ? idx - leftCount : idx;
        // Later same-side characters tuck behind the side's first one;
        // the right side starts after a center separation.
        if (sidePos > 0) img.style.marginLeft = "-150px";
        else if (isRight) img.style.marginLeft = "70px";
        var baseZ = String(30 - sidePos);
        img.setAttribute("data-z", baseZ);
        img.style.zIndex = baseZ;
      }
      var isSpeaking = anyMatched && activeCharPoseIds.indexOf(s.id) >= 0;
      if (isSpeaking) {
        img.classList.add("pl-char-speaking");
        try { img.style.zIndex = "60"; } catch (e) {}
      } else {
        img.classList.add("pl-char-dim");
      }
      chars.appendChild(img);
    });
    canvas.appendChild(chars);
  } else {
    lastCharsKey = mediaChKey;
    lastCharsStructKey = null;
  }
  if (sc.kind === "static") {
    (sc.taps || []).forEach(function (t) {
      var b = document.createElement("button");
      b.className = "player-tap pl-el";
      b.setAttribute("data-tap-id", t.id);
      b.setAttribute("aria-label", t.id);
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        handleTapAction(t);
      });
      canvas.appendChild(b);
    });
    try { delete canvas._tapDims; } catch (e) {}
    layoutPlayerTaps(stage);
    try {
      var pbg = canvas.querySelector(".p-bg");
      var mys = session;
      onDimsReady(pbg, function () {
        if (session !== mys) return;
        var stg = document.getElementById("plStage");
        if (!stg) return;
        layoutPlayerTaps(stg);
        layoutGuiLayer(stg);
      });
    } catch (e) {}
    renderStaticMenu(canvas);
  } else {
    if (session.optGroup) renderOptions(canvas);
    else renderDialog(canvas, sc);
  }
  // Dialog height varies with text: re-ground now that it is drawn.
  regroundCharBox(canvas);
  renderGuiLayer(stage);
  // Atmosphere used to restart its particles on every dialog. Keep the
  // running layer when the scene's atmosphere is unchanged.
  var atmoKey = sc.id + "|" + (sc.atmosphere || "");
  if (atmoKey !== lastAtmoKey) {
    lastAtmoKey = atmoKey;
    stopAtmosphere(canvas);
    if (sc.atmosphere) mountAtmosphere(canvas, sc.atmosphere);
  }
  if (sceneChanged) {
    session.nvlLog = [];
    syncSceneBgm(g, sc);
    evaluateGlobalTriggers("on_scene_enter", { sceneId: sc.id }, g, session, execTriggerAction);
  }
  canvas.querySelectorAll(".pl-time-hud").forEach(function (e) { e.remove(); });
  var calCfg = ensureSystemsShape(g).calendar;
  if (calCfg && calCfg.enabled && session.sys) {
    var thud = document.createElement("div");
    var posCls = "pl-time-pos-" + (calCfg.position || "top-left");
    thud.className = "pl-time-hud pl-el " + posCls;
    if (calCfg.position === "custom") {
      thud.style.left = (calCfg.x != null ? calCfg.x : 2) + "%";
      thud.style.top = (calCfg.y != null ? calCfg.y : 2) + "%";
      thud.style.right = "auto";
      thud.style.bottom = "auto";
    }
    if (calCfg.fontSize) thud.style.fontSize = calCfg.fontSize + "px";
    if (calCfg.hudStyle) { try { applyStyleCode(thud, calCfg.hudStyle); } catch (e) {} }
    var fmtText = expandSystemTokens(calCfg.format || "Day {{day}} · {{time}}", g, session.sys);
    thud.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 2a10 10 0 100 20 10 10 0 000-20zm1 11h4v-2h-3V7h-2v6z" fill="currentColor"/></svg><span>' + esc(fmtText) + '</span>';
    canvas.appendChild(thud);
  }
  if (sceneChanged && sc.transition) triggerSceneTransition(canvas, sc.transition);
  if (dracoRuntime) { try { dracoRuntime.emit("scene", { scene: sc, stage: stage, canvas: canvas, session: session }); } catch (e) {} }
  if (session.showTitleMenu) {
    renderTitleScreenOverlay(stage);
  }
  try {
    var pbgAll = canvas.querySelector(".p-bg");
    var mysAll = session;
    onDimsReady(pbgAll, function () {
      if (session !== mysAll) return;
      var stgAll = document.getElementById("plStage");
      if (!stgAll) return;
      layoutGuiLayer(stgAll);
    });
  } catch (e) {}
}
function toggleHideUi(stage) {
  if (!session || !stage) return;
  session.uiHidden = !session.uiHidden;
  stage.classList.toggle("pl-ui-hidden", !!session.uiHidden);
  if (session.uiHidden) {
    stopAutoAndSkip();
    var restore = document.createElement("div");
    restore.className = "pl-unhide-catch";
    restore.title = "Tap anywhere to show UI";
    restore.addEventListener("click", function (e) { e.stopPropagation(); toggleHideUi(stage); });
    stage.appendChild(restore);
  } else {
    stage.querySelectorAll(".pl-unhide-catch").forEach(function (el) { el.remove(); });
  }
  try { regroundCharBox(plCanvas(stage)); } catch (e) {}
}
function openLogOverlay() {
  var stage = document.getElementById("plStage");
  if (!stage || !session) return;
  stopAutoAndSkip();
  stage.querySelectorAll(".player-log-overlay").forEach(function (e) { e.remove(); });
  var ov = document.createElement("div");
  ov.className = "player-save-overlay player-log-overlay";
  ov.addEventListener("click", function (e) { e.stopPropagation(); if (e.target === ov) ov.remove(); });
  var card = document.createElement("div");
  card.className = "save-card";
  var hist = session.history || [];
  card.innerHTML =
    '<div class="save-head"><b>Dialogue Log (' + hist.length + ')</b><button class="pl-foot-btn" id="plLogClose">Close</button></div>' +
    '<div class="pl-log-list">' +
    (hist.length ? hist.map(function (h, idx) {
      var body = "";
      try { body = (h && h.html) ? String(h.html) : renderRichPlain((h && h.text) || ""); }
      catch (e) { try { body = esc((h && h.text) || ""); } catch (e2) { body = ""; } }
      var canJump = typeof h.rbIdx === "number" && session.rollback && session.rollback[h.rbIdx];
      var jumpBtn = canJump ? '<button class="pl-foot-btn pl-log-jump" data-rb="' + h.rbIdx + '" title="Rewind to this line">Jump</button>' : '';
      return '<div class="pl-log-item"><div class="pl-log-head"><div class="pl-log-spk"' + (h.color ? ' style="color:' + esc(h.color) + '"' : '') + '>' + esc(h.speaker || "Narrator") + '</div>' + jumpBtn + '</div><div class="pl-log-txt">' + body + '</div></div>';
    }).join("") : '<div class="muted" style="padding:14px;text-align:center">No dialogue history yet.</div>') +
    '</div>';
  card.querySelectorAll(".pl-log-jump").forEach(function (jb) {
    jb.addEventListener("click", function (ev) {
      ev.stopPropagation();
      var idx = parseInt(jb.getAttribute("data-rb"), 10);
      if (!session || !Array.isArray(session.rollback) || !session.rollback[idx]) return;
      var target = session.rollback[idx];
      session.rollback = session.rollback.slice(0, idx);
      ov.remove();
      applySave(target, true);
    });
  });
  card.querySelector("#plLogClose").addEventListener("click", function () { ov.remove(); });
  ov.appendChild(card);
  stage.appendChild(ov);
  var listEl = card.querySelector(".pl-log-list");
  if (listEl) listEl.scrollTop = listEl.scrollHeight;
}
function openVarsDebugOverlay() {
  var stage = document.getElementById("plStage");
  if (!stage || !session) return;
  stopAutoAndSkip();
  stage.querySelectorAll(".player-vars-overlay").forEach(function (e) { e.remove(); });
  var ov = document.createElement("div");
  ov.className = "player-save-overlay player-vars-overlay";
  ov.addEventListener("click", function (e) { e.stopPropagation(); if (e.target === ov) ov.remove(); });
  var card = document.createElement("div");
  card.className = "save-card";
  var keys = Object.keys(session.vars || {});
  card.innerHTML =
    '<div class="save-head"><b>Live Variables (' + keys.length + ')</b><button class="pl-foot-btn" id="plVarsClose">Close</button></div>' +
    '<div class="muted" style="font-size:11.5px">Scene: <b>' + esc(session.sceneId) + '</b> · Open GUIs: ' + esc((session.guis || []).join(", ") || "none") + '</div>' +
    '<div id="plVarsList"></div>';
  var list = card.querySelector("#plVarsList");
  if (!keys.length) {
    list.innerHTML = '<div class="muted" style="padding:10px;text-align:center">No game variables defined yet.</div>';
  } else {
    keys.forEach(function (k) {
      var row = document.createElement("div");
      row.className = "save-row";
      row.innerHTML = '<div class="grow"><b>' + esc(k) + '</b></div><input class="input" style="width:140px;padding:6px 8px;font-size:12px" value="' + esc(stringifyVar(session.vars[k])) + '">';
      row.querySelector("input").addEventListener("change", function (ev) {
        setVar(k, parseVarValue(ev.target.value));
        renderScene();
        toast("Updated " + k);
      });
      list.appendChild(row);
    });
  }
  card.querySelector("#plVarsClose").addEventListener("click", function () { ov.remove(); });
  ov.appendChild(card);
  stage.appendChild(ov);
}
function renderTitleScreenOverlay(stage) {
  if (!stage || !session || !session.game) return;
  var host = stage.querySelector(".vn-stage-canvas") || stage;
  host.querySelectorAll(".pl-title-overlay").forEach(function (e) { e.remove(); });
  var g = session.game;
  var td = ensureSystemsShape(g).titleDesigner || {};
  var isCustom = td.layout === "custom";
  var ov = document.createElement("div");
  ov.className = "pl-title-overlay pl-title-layout-" + (td.layout || "left");
  ov.addEventListener("click", function (e) { e.stopPropagation(); });
  var tdBgAsset = td.bgId ? lookupAsset(g, td.bgId) : null;
  var bgRaw = (tdBgAsset && assetSrc(tdBgAsset)) || g.background || null;
  var bgUrl = bgRaw ? resolveAssetUrl(bgRaw) : null;
  if (bgUrl) {
    ov.style.backgroundImage = "linear-gradient(90deg, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.5) 55%, rgba(0,0,0,0.24) 100%), url('" + bgUrl.replace(/'/g, "") + "')";
    ov.style.backgroundSize = "cover";
    ov.style.backgroundPosition = "center";
  }

  var latest = latestSaveOf(g.id);
  var hasGal = gameHasGallery(g);
  var btnDefs = Array.isArray(td.buttons) && td.buttons.length ? td.buttons : [
    { label: "Start New Game", action: "start", primary: true },
    { label: "Continue", action: "continue" },
    { label: "Load", action: "load" },
    { label: "Gallery", action: "gallery" },
    { label: "Preferences", action: "settings" },
    { label: "Exit", action: "exit" }
  ];

  function buildTitleButtons(container) {
    btnDefs.forEach(function (tb) {
      if (tb.action === "continue" && !latest) return;
      if (tb.action === "gallery" && !hasGal) return;
      var bt = document.createElement("button");
      bt.type = "button";
      bt.className = "btn" + (tb.primary ? " btn-primary" : "");
      bt.textContent = tb.label || "Button";
      if (td.btnStyle) { try { applyStyleCode(bt, td.btnStyle); } catch (e) {} }
      bt.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var act = tb.action || "start";
        if (act === "start") {
          session.showTitleMenu = false; ov.remove(); renderScene();
        } else if (act === "continue" && latest) {
          session.showTitleMenu = false; ov.remove(); applySave(latest, false);
        } else if (act === "load") {
          openSaveOverlay("load");
        } else if (act === "gallery") {
          openGalleryOverlay();
        } else if (act === "settings") {
          openSettingsOverlay();
        } else if (act === "open_map") {
          session.showTitleMenu = false; ov.remove();
          openWorldMapOverlay(stage, g, session, function (sid) {
            if (findScene(g, sid)) { session.sceneId = sid; session.dlgIdx = 0; session.optGroup = null; renderScene(); }
          }, execTriggerAction);
        } else if (act === "jump_to_scene" && tb.value && findScene(g, tb.value)) {
          session.showTitleMenu = false; ov.remove();
          session.sceneId = tb.value; session.dlgIdx = 0; session.optGroup = null; renderScene();
        } else if (act === "run_js" && tb.value && dracoRuntime) {
          dracoRuntime.runInline(tb.value);
        } else if (act === "exit") {
          exitPlayer();
        }
      });
      container.appendChild(bt);
    });
  }

  if (isCustom) {
    (td.images || []).forEach(function (im) {
      var uA = lookupAsset(g, im.imageId);
      var uSrc = uA ? assetSrc(uA) : null;
      if (!uSrc) return;
      var iWrap = document.createElement("div");
      iWrap.style.cssText = "position:absolute;left:" + (im.x || 52) + "%;top:" + (im.y || 16) + "%;width:" + (im.w || 30) + "%;height:" + (im.h || 58) + "%;pointer-events:none;";
      if (im.rot) iWrap.style.transform = "rotate(" + im.rot + "deg)";
      if (im.styleCode) { try { applyStyleCode(iWrap, im.styleCode); } catch (e) {} }
      iWrap.innerHTML = '<img src="' + esc(resolveAssetUrl(uSrc)) + '" alt="" style="width:100%;height:100%;object-fit:contain">';
      ov.appendChild(iWrap);
    });
    if (td.showIcon !== false && g.icon) {
      var ico = document.createElement("img");
      ico.className = "pl-title-icon";
      ico.src = resolveAssetUrl(g.icon);
      ico.alt = "";
      ico.style.position = "absolute";
      ico.style.left = (td.iconX != null ? td.iconX : 6) + "%";
      ico.style.top = (td.iconY != null ? td.iconY : 10) + "%";
      ico.style.width = (td.iconSize || 76) + "px";
      ico.style.height = (td.iconSize || 76) + "px";
      ov.appendChild(ico);
    }
    if (td.showTitle !== false) {
      var nm = document.createElement("div");
      nm.className = "pl-title-name";
      nm.textContent = g.title || "Untitled Novel";
      nm.style.position = "absolute";
      nm.style.left = (td.titleX != null ? td.titleX : 6) + "%";
      nm.style.top = (td.titleY != null ? td.titleY : 24) + "%";
      if (td.titleSize) nm.style.fontSize = td.titleSize + "px";
      if (td.titleColor) nm.style.color = td.titleColor;
      if (td.fontFamily) nm.style.fontFamily = td.fontFamily;
      ov.appendChild(nm);
    }
    // Free-form Title Elements (boxes, text, images)
    (td.elements || []).forEach(function (el) {
      var d = document.createElement("div");
      d.style.cssText = "position:absolute;left:" + (el.x || 10) + "%;top:" + (el.y || 10) + "%;width:" + (el.w || 24) + "%;height:" + (el.h || 12) + "%;display:flex;align-items:center;justify-content:center;pointer-events:none;";
      if (el.rot) d.style.transform = "rotate(" + el.rot + "deg)";
      if (el.kind === "text") { d.style.fontWeight = "800"; d.style.fontSize = (el.fontSize || 22) + "px"; d.textContent = el.text || ""; }
      else if (el.kind === "image" && el.imageId) {
        var ia = lookupAsset(g, el.imageId);
        if (ia && assetSrc(ia)) d.innerHTML = '<img src="' + esc(resolveAssetUrl(assetSrc(ia))) + '" alt="" style="width:100%;height:100%;object-fit:contain">';
      }
      if (el.styleCode) { try { applyStyleCode(d, el.styleCode); } catch (e) {} }
      ov.appendChild(d);
    });
    // Independent free-form Title Buttons (no longer trapped in one rigid box!)
    var btnHolder = document.createElement("div");
    buildTitleButtons(btnHolder);
    var builtBtns = Array.prototype.slice.call(btnHolder.children);
    var visIdx = 0;
    btnDefs.forEach(function (tb) {
      if (tb.action === "continue" && !latest) return;
      if (tb.action === "gallery" && !hasGal) return;
      var bt = builtBtns[visIdx++];
      if (!bt) return;
      var bx = tb.x != null ? tb.x : (td.menuX != null ? td.menuX : 6);
      var by = tb.y != null ? tb.y : Math.min(84, (td.menuY != null ? td.menuY : 38) + (visIdx - 1) * 9);
      var bw = tb.w != null ? tb.w : (td.menuW || 24);
      var bh = tb.h != null ? tb.h : 7.5;
      bt.style.position = "absolute";
      bt.style.left = bx + "%";
      bt.style.top = by + "%";
      bt.style.width = bw + "%";
      bt.style.height = bh + "%";
      if (tb.rot) bt.style.transform = "rotate(" + tb.rot + "deg)";
      if (tb.styleCode) { try { applyStyleCode(bt, tb.styleCode); } catch (e) {} }
      ov.appendChild(bt);
    });
  } else {
    var pnl2 = document.createElement("div");
    pnl2.className = "pl-title-panel";
    if (td.panelStyle) { try { applyStyleCode(pnl2, td.panelStyle); } catch (e) {} }
    if (td.showIcon !== false && g.icon) {
      var ico2 = document.createElement("img");
      ico2.className = "pl-title-icon";
      ico2.src = resolveAssetUrl(g.icon);
      ico2.alt = "";
      if (td.iconSize) { ico2.style.width = td.iconSize + "px"; ico2.style.height = td.iconSize + "px"; }
      pnl2.appendChild(ico2);
    }
    if (td.showTitle !== false) {
      var nm2 = document.createElement("div");
      nm2.className = "pl-title-name";
      nm2.textContent = g.title || "Untitled Novel";
      if (td.titleSize) nm2.style.fontSize = td.titleSize + "px";
      if (td.titleColor) nm2.style.color = td.titleColor;
      if (td.fontFamily) nm2.style.fontFamily = td.fontFamily;
      pnl2.appendChild(nm2);
    }
    var actBox2 = document.createElement("div");
    actBox2.className = "pl-title-actions";
    actBox2.style.marginTop = "16px";
    buildTitleButtons(actBox2);
    pnl2.appendChild(actBox2);
    ov.appendChild(pnl2);
  }
  host.appendChild(ov);
}
function footButtons(isDialog) {
  var foot = document.createElement("div");
  foot.className = "pl-foot";
  var canBack = !!(session && Array.isArray(session.rollback) && session.rollback.length > 0);
  var hasGal = !!(session && gameHasGallery(session.game));
  var extra = isDialog
    ? '<button class="pl-foot-btn" data-b="back" title="Previous line (Left / Backspace)"' + (canBack ? '' : ' disabled') + '>Back</button>' +
      '<button class="pl-foot-btn" data-b="log" title="Dialogue backlog (L)">Log</button>' +
      '<button class="pl-foot-btn" data-b="auto" data-active="' + String(!!(session && session.autoPlay)) + '" title="Auto-play (A)">Auto</button>' +
      '<button class="pl-foot-btn" data-b="skip" data-active="' + String(!!(session && session.skipping)) + '" title="Skip dialogue">Skip</button>' +
      '<button class="pl-foot-btn" data-b="hide" title="Hide UI (H)">Hide</button>'
    : '<button class="pl-foot-btn" data-b="log" title="Dialogue backlog (L)">Log</button>';
  var qBtns = '<button class="pl-foot-btn" data-b="qsave" title="Quick Save (F5)">Q.Save</button><button class="pl-foot-btn" data-b="qload" title="Quick Load (F9)">Q.Load</button>';
  var galBtn = hasGal ? '<button class="pl-foot-btn" data-b="gallery" title="CG Gallery &amp; Endings (G)">Gallery</button>' : '';
  var hasSys = !!(session && gameHasSystems(session.game));
  var sysBtn = hasSys ? '<button class="pl-foot-btn" data-b="menu" title="Story Menu: Map, Bag, Quests, Codex (M)">Menu</button>' : '';
  var devDbg = (session && session.returnToDev) ? '<button class="pl-foot-btn" data-b="vars" title="Live Variables Debugger">Vars</button>' : '';
  foot.innerHTML = extra + sysBtn + qBtns + galBtn + devDbg + '<button class="pl-foot-btn" data-b="save">Save</button><button class="pl-foot-btn" data-b="load">Load</button><button class="pl-foot-btn" data-b="settings">Settings</button><button class="pl-foot-btn" data-b="exit">Exit</button>';
  foot.addEventListener("click", function (e) { e.stopPropagation(); });
  var backB = foot.querySelector('[data-b="back"]');
  if (backB) backB.addEventListener("click", function (e) { e.stopPropagation(); doRollback(); });
  var qsaveB = foot.querySelector('[data-b="qsave"]');
  if (qsaveB) qsaveB.addEventListener("click", function (e) { e.stopPropagation(); doQuickSave(); });
  var qloadB = foot.querySelector('[data-b="qload"]');
  if (qloadB) qloadB.addEventListener("click", function (e) { e.stopPropagation(); doQuickLoad(); });
  var galB = foot.querySelector('[data-b="gallery"]');
  if (galB) galB.addEventListener("click", function (e) { e.stopPropagation(); stopAutoAndSkip(); openGalleryOverlay(); });
  var menuB = foot.querySelector('[data-b="menu"]');
  if (menuB) menuB.addEventListener("click", function (e) { e.stopPropagation(); stopAutoAndSkip(); openSystemsHubOverlay(document.getElementById("plStage"), session.game, session, { onJumpScene: function (sid) { if (findScene(session.game, sid)) { pushRollback(); session.sceneId = sid; session.dlgIdx = 0; session.optGroup = null; renderScene(); } } }); });
  var logB = foot.querySelector('[data-b="log"]');
  if (logB) logB.addEventListener("click", function (e) { e.stopPropagation(); openLogOverlay(); });
  var varsB = foot.querySelector('[data-b="vars"]');
  if (varsB) varsB.addEventListener("click", function (e) { e.stopPropagation(); openVarsDebugOverlay(); });
  var autoB = foot.querySelector('[data-b="auto"]');
  if (autoB) autoB.addEventListener("click", function (e) {
    e.stopPropagation();
    session.autoPlay = !session.autoPlay;
    session.skipping = false;
    renderScene();
  });
  var skipB = foot.querySelector('[data-b="skip"]');
  if (skipB) skipB.addEventListener("click", function (e) {
    e.stopPropagation();
    session.skipping = !session.skipping;
    session.autoPlay = false;
    renderScene();
  });
  var hideB = foot.querySelector('[data-b="hide"]');
  if (hideB) hideB.addEventListener("click", function (e) {
    e.stopPropagation();
    toggleHideUi(document.getElementById("plStage"));
  });
  foot.querySelector('[data-b="save"]').addEventListener("click", function (e) { e.stopPropagation(); stopAutoAndSkip(); openSaveOverlay("save"); });
  foot.querySelector('[data-b="load"]').addEventListener("click", function (e) { e.stopPropagation(); stopAutoAndSkip(); openSaveOverlay("load"); });
  foot.querySelector('[data-b="settings"]').addEventListener("click", function (e) { e.stopPropagation(); stopAutoAndSkip(); openSettingsOverlay(); });
  foot.querySelector('[data-b="exit"]').addEventListener("click", function (e) { e.stopPropagation(); stopAutoAndSkip(); exitPlayer(); });
  return foot;
}
function renderDialog(stage, sc) {
  if (session.optGroup) return;
  var dlg = sc.dialogs[session.dlgIdx];
  if (!dlg) return;
  var g = session.game;
  var box = document.createElement("div");
  box.className = "player-dialog pl-el";
  var dA = dlg.dialogAssetId ? lookupAsset(g, dlg.dialogAssetId) : null;
  var customBg = dA ? assetSrc(dA) : null;
  if (dA && dA.styleCode) {
    if (customBg) {
      box.style.backgroundImage = "url('" + resolveAssetUrl(customBg).replace(/'/g, "") + "')";
      box.style.backgroundSize = "cover";
      box.style.backgroundPosition = "center";
    }
    box.classList.add("has-custom-code");
    applyStyleCode(box, dA.styleCode);
  } else if (customBg) {
    box.classList.add("has-custom-bg");
    box.style.backgroundColor = "#0b0e0c";
    box.style.backgroundImage = "url('" + resolveAssetUrl(customBg).replace(/'/g, "") + "')";
  }
  if (dlg.isBreak) {
    var brkCatch = document.createElement("div");
    brkCatch.className = "pl-break-catch pl-el";
    brkCatch.style.cssText = "position:absolute;inset:0;z-index:9;cursor:pointer;";
    var brkDone = false;
    function finishBreak() {
      if (brkDone || !session) return;
      brkDone = true;
      if (vnAutoPlayTimer) { clearTimeout(vnAutoPlayTimer); vnAutoPlayTimer = null; }
      pushRollback();
      var list = holderActionList(dlg);
      if (!list.length) list = [{ action: "no_action" }];
      runDialogEntries(dlg, list, 0, sc, true);
    }
    brkCatch.addEventListener("click", function (e) { e.stopPropagation(); finishBreak(); });
    stage.appendChild(brkCatch);
    var bSecs = parseFloat(dlg.breakSecs) || 0;
    if (bSecs > 0 && !session.skipping) {
      vnAutoPlayTimer = setTimeout(finishBreak, Math.round(bSecs * 1000));
    } else if (session.skipping) {
      vnSkipTimer = setTimeout(finishBreak, 60);
    }
    return;
  }
  var displayMode = dlg.displayMode || sc.displayMode || "adv";
  if (displayMode === "centered") {
    box.className = "player-centered pl-el";
  } else if (displayMode === "nvl") {
    box.className = "player-nvl pl-el";
  }
  box.style.opacity = "1";
  var spkResolved = resolveSpeakerName(g, dlg, mcName());
  var spkCharObj = (dlg.speakerMode === "char" && dlg.speakerCharId)
    ? ((g.assets && g.assets.characters) || []).find(function (c) { return c.id === dlg.speakerCharId; })
    : null;
  var spkColor = (spkCharObj && spkCharObj.color) ? spkCharObj.color : "";
  var fullText = expandSystemTokens(renderUserText(g, dlg.text, mcName(), function (id) { return getVar(id); }), g, session.sys);
  var parsedRich = renderRichDialogueFull(fullText);
  var fullHTML = parsedRich.html || esc(fullText);

  var textEl = null;
  var spkEl = null;
  if (displayMode === "nvl") {
    if (dlg.nvlClear) session.nvlLog = [];
    var nvlKey = sc.id + ":" + session.dlgIdx + ":" + dlg.id;
    var nvlBody = document.createElement("div");
    nvlBody.className = "pl-nvl-scroll";
    (session.nvlLog || []).forEach(function (entry) {
      if (entry.key === nvlKey) return;
      var item = document.createElement("div");
      item.className = "pl-nvl-entry pl-nvl-past";
      item.innerHTML =
        (entry.speaker ? '<div class="pl-nvl-spk"' + (entry.color ? ' style="color:' + esc(entry.color) + '"' : '') + '>' + esc(entry.speaker) + '</div>' : '') +
        '<div class="pl-nvl-txt">' + entry.html + '</div>';
      nvlBody.appendChild(item);
    });
    var curItem = document.createElement("div");
    curItem.className = "pl-nvl-entry pl-nvl-current";
    curItem.innerHTML =
      (spkResolved ? '<div class="speaker pl-nvl-spk"' + (spkColor ? ' style="color:' + esc(spkColor) + '"' : '') + '>' + esc(spkResolved) + '</div>' : '') +
      '<div class="text pl-nvl-txt"></div>';
    nvlBody.appendChild(curItem);
    box.appendChild(nvlBody);
    textEl = curItem.querySelector(".text");
    spkEl = curItem.querySelector(".speaker");
    if (!session.nvlLog) session.nvlLog = [];
    if (!session.nvlLog.some(function (e) { return e.key === nvlKey; })) {
      session.nvlLog.push({ key: nvlKey, speaker: spkResolved, color: spkColor, html: fullHTML });
      if (session.nvlLog.length > 24) session.nvlLog.shift();
    }
    setTimeout(function () { try { nvlBody.scrollTop = nvlBody.scrollHeight; } catch (e) {} }, 10);
  } else if (displayMode === "centered") {
    box.innerHTML =
      '<div class="pl-centered-inner">' +
      (spkResolved ? '<div class="speaker pl-centered-spk"' + (spkColor ? ' style="color:' + esc(spkColor) + '"' : '') + '>' + esc(spkResolved) + '</div>' : '') +
      '<div class="text pl-centered-txt"></div>' +
      '</div>';
    textEl = box.querySelector(".text");
    spkEl = box.querySelector(".speaker");
  } else {
    box.innerHTML = '<div class="speaker">' + esc(spkResolved) + '</div><div class="text"></div>';
    textEl = box.querySelector(".text");
    spkEl = box.querySelector(".speaker");
  }

  if (spkEl) {
    spkEl.style.fontSize = fontPx(displayMode === "centered" ? 18 : 21);
    if (spkColor) spkEl.style.color = spkColor;
  }
  if (textEl) textEl.style.fontSize = fontPx(displayMode === "centered" ? 28 : 18);
  if (displayMode === "adv" && dA && dA.advStyle && dA.advStyle.enabled) {
    applyAdvancedDialogStyle(box, spkEl, textEl, dA, g);
  }

  var voiceId = dlg.voiceId || (spkCharObj && spkCharObj.voiceId) || null;
  var voicePreset = (spkCharObj && spkCharObj.voicePreset) || "off";
  if (voiceId && !session.skipping) playSound(voiceId);

  // Skip-Seen-Only Ren'Py guard
  var wasSeen = isLineSeen(g.id, sc.id, session.dlgIdx);
  if (session.skipping && !vnCtrlHold && !(session.vol && session.vol.skipUnseen) && !wasSeen) {
    stopAutoAndSkip();
    toast("Paused skip at unread line");
  }
  markLineSeen(g.id, sc.id, session.dlgIdx);

  function advanceDialog() {
    if (finishTyping(box)) return;
    pushRollback();
    var list = holderActionList(dlg);
    if (!list.length) list = [{ action: "no_action" }];
    runDialogEntries(dlg, list, 0, sc, true);
  }

  stage.appendChild(box);
  if (dracoRuntime) { try { dracoRuntime.emit("dialog", { dialog: dlg, scene: sc, box: box, speakerEl: spkEl, textEl: textEl, stage: document.getElementById("plStage"), canvas: stage }); } catch (e) {} }
  var spd = session.textSpeed != null ? session.textSpeed : 1;
  var shouldAnimate = dlg.animated !== false && spd > 0 && !session.skipping;
  if (shouldAnimate && fullText) {
    var animSecs = parseFloat(dlg.animSecs);
    var baseCps = 42 * spd;
    if (isFinite(animSecs) && animSecs > 0 && fullText.length > 0) {
      baseCps = Math.max(8, Math.min(260, (fullText.length / Math.min(60, animSecs)) * spd));
    }
    clearTypewriter();
    var ctrl = runRichTypewriter(textEl, fullText, {
      cps: baseCps,
      instant: false,
      onBlip: (!voiceId && voicePreset && voicePreset !== "off")
        ? function (chCode) { playVoiceBlip(voicePreset, (session && session.vol) ? session.vol.blip : 0.45, chCode); }
        : null,
      onDone: function (info) {
        if (typeState && typeState.ctrl === ctrl) typeState = null;
        if (info && info.noWait && session && !session.optGroup && !session.showTitleMenu) {
          setTimeout(function () {
            if (!session || session.optGroup || session.showTitleMenu) return;
            advanceDialog();
          }, 90);
        }
      }
    });
    typeState = { box: box, el: textEl, full: fullHTML, done: false, rich: true, ctrl: ctrl };
  } else {
    try { textEl.innerHTML = fullHTML; } catch (e) {}
  }

  var histKey = sc.id + ":" + session.dlgIdx + ":" + dlg.id;
  if (session._lastHistKey !== histKey) {
    session._lastHistKey = histKey;
    if (!Array.isArray(session.history)) session.history = [];
    var rbIdx = Array.isArray(session.rollback) ? session.rollback.length - 1 : -1;
    session.history.push({ speaker: spkResolved, color: spkColor, text: fullText, html: fullHTML, rbIdx: rbIdx >= 0 ? rbIdx : null });
    if (session.history.length > 120) session.history.shift();
  }
  if (dlg.fx || (Array.isArray(dlg.fxList) && dlg.fxList.length)) {
    triggerStageFxList(stage, (Array.isArray(dlg.fxList) && dlg.fxList.length ? dlg.fxList : [dlg.fx]));
  }
  // Character ATL motion effect (hop, bounce, shake, slide_left, slide_right, sink, fade_in, zoom_in)
  if (dlg.charFx && dlg.charFx !== "none") {
    var cfxCls = "pl-cfx-" + String(dlg.charFx).replace(/[^a-z0-9_-]/gi, "");
    var targetImgs = stage.querySelectorAll(".player-chars img.pl-char-speaking");
    if (!targetImgs.length) targetImgs = stage.querySelectorAll(".player-chars img");
    targetImgs.forEach(function (img) {
      img.classList.remove("pl-cfx-hop", "pl-cfx-bounce", "pl-cfx-shake", "pl-cfx-slide_left", "pl-cfx-slide_right", "pl-cfx-sink", "pl-cfx-fade_in", "pl-cfx-zoom_in");
      void img.offsetWidth;
      img.classList.add(cfxCls);
      setTimeout(function () { try { img.classList.remove(cfxCls); } catch (e) {} }, 750);
    });
  }
  box.appendChild(footButtons(true));
  box.addEventListener("click", function () {
    if (session.skipping) stopAutoAndSkip();
    advanceDialog();
  });
  if (session.skipping) {
    finishTyping(box);
    vnSkipTimer = setTimeout(function () {
      if (!session || !session.skipping || session.optGroup) return;
      advanceDialog();
    }, vnCtrlHold ? 75 : 110);
  } else if (session.autoPlay) {
    var waitMs = ((session.vol && session.vol.autoSec) || 3) * 1000;
    if (dlg.animated !== false && dlg.animSecs) waitMs += Math.min(8000, parseFloat(dlg.animSecs) * 1000);
    vnAutoPlayTimer = setTimeout(function () {
      if (!session || !session.autoPlay || session.optGroup) return;
      if (stage.querySelector(".player-save-overlay") || stage.querySelector(".player-namebox")) return;
      finishTyping(box);
      advanceDialog();
    }, waitMs);
  }
}
function afterNameTarget(value, sc) {
  var g = session.game;
  if (value) {
    if (findScene(g, value)) { session.sceneId = value; session.dlgIdx = 0; session.optGroup = null; renderScene(); return; }
    var f = findDialog(g, value);
    if (f) { session.sceneId = f.scene.id; session.dlgIdx = f.index; session.optGroup = null; renderScene(); return; }
    if (findOptions(g, value)) { session.optGroup = value; renderScene(); return; }
  }
  if (sc && sc.kind === "dynamic") {
    if (session.dlgIdx < sc.dialogs.length - 1) { session.dlgIdx++; renderScene(); return; }
  }
  session.optGroup = null;
  renderScene();
}
function afterNameSubmit(o, sc) {
  var g = session.game;
  var act = (o && o.inputOkAction) || "";
  var value = (o && o.value || "").trim();
  if (act === "jump_to_scene") {
    if (value && findScene(g, value)) { session.sceneId = value; session.dlgIdx = 0; session.optGroup = null; renderScene(); return; }
  } else if (act === "open_dialog") {
    var f = findDialog(g, value);
    if (f) { session.sceneId = f.scene.id; session.dlgIdx = f.index; session.optGroup = null; renderScene(); return; }
  } else if (act === "open_options") {
    if (value && findOptions(g, value)) { session.optGroup = value; renderScene(); return; }
  }
  afterNameTarget(value, sc);
}
// Single dialog-tap entry navigation. Returns true when it navigated.
function dialogNavSingle(dlg, e, sc) {
  var g = session.game;
  var v = e.value || "";
  var a = e.action || "no_action";
  if (a === "jump_to_scene") {
    if (v && findScene(g, v)) { session.sceneId = v; session.dlgIdx = 0; session.optGroup = null; renderScene(); return true; }
  } else if (a === "open_options") {
    session.optGroup = v || (sc.optionsGroups[0] ? sc.optionsGroups[0].id : null);
    renderScene(); return true;
  } else if (a === "open_dialog") {
    var f = findDialog(g, v);
    if (f) { session.sceneId = f.scene.id; session.dlgIdx = f.index; session.optGroup = null; renderScene(); return true; }
  } else if (a === "play_sound") {
    playSound(v);
  } else if (a === "stop_sound") {
    stopSoundAction();
  } else if (a === "change_scheme") {
    applySchemeAction(v, sc.id);
    renderScene();
  } else if (a === "change_bg") {
    applyBgAction(v, sc.id);
    renderScene();
  } else if (a === "change_expression") {
    applyExprAction(v, sc.id);
    renderScene();
  } else if (a === "open_save_menu") {
    openSaveOverlay("save");
  } else if (a === "open_load_menu" || a === "open_saves") {
    openSaveOverlay("load");
  }
  return false;
}
// Runs a dialog's tap action list from index i. allowAdvance only for the
// initial tap (legacy advances only on plain no_action).
function runDialogEntries(dlg, list, i, sc, allowAdvance) {
  var g = session.game;
  var nav = false;
  for (; i < list.length; i++) {
    var e = list[i] || { action: "no_action" };
    var a = e.action || "no_action";
    /* input_name allowed freely */
    if (a === "input_name") {
      openNameBox(document.getElementById("plStage"), dlg.inputPrompt, dlg.inputStyleId, (function (idx, entry) { return function () {
        runDialogEntries(dlg, list, idx + 1, sc, false);
        afterNameSubmit({ inputOkAction: dlg.inputOkAction, value: entry.value }, sc);
      }; })(i, e));
      return;
    }
    if (handleSharedAction(e, dlg, true)) continue;
    if (dialogNavSingle(dlg, e, sc)) nav = true;
  }
  if (allowAdvance && !nav && list.every(function (x) { return ((x && x.action) || "no_action") === "no_action"; })) {
    if (session.dlgIdx < sc.dialogs.length - 1) { session.dlgIdx++; renderScene(); }
  }
}
function renderOptions(stage) {
  if (!session.optGroup) return;
  var g = session.game;
  var grp = findOptions(g, session.optGroup);
  if (!grp) { session.optGroup = null; return; }
  var box = document.createElement("div");
  box.className = "player-options pl-el";

  var firstUnlockedOpt = null;
  var visibleCount = 0;

  if (grp.timerSecs && Number(grp.timerSecs) > 0) {
    var secs = Math.max(1, Math.min(120, Number(grp.timerSecs)));
    var tWrap = document.createElement("div");
    tWrap.className = "pl-opt-timer";
    tWrap.innerHTML = '<div class="pl-opt-timer-fill"></div>';
    box.appendChild(tWrap);
    var fill = tWrap.querySelector(".pl-opt-timer-fill");
    requestAnimationFrame(function () {
      if (fill) {
        fill.style.transition = "width " + secs + "s linear";
        fill.style.width = "0%";
      }
    });
    if (vnChoiceTimer) { clearTimeout(vnChoiceTimer); vnChoiceTimer = null; }
    var myGroupId = grp.id;
    vnChoiceTimer = setTimeout(function () {
      vnChoiceTimer = null;
      if (!session || session.optGroup !== myGroupId) return;
      if (grp.timeoutTarget) {
        if (findScene(g, grp.timeoutTarget)) {
          pushRollback();
          session.sceneId = grp.timeoutTarget;
          session.dlgIdx = 0;
          session.optGroup = null;
          renderScene();
          return;
        }
        var fd = findDialog(g, grp.timeoutTarget);
        if (fd) {
          pushRollback();
          session.sceneId = fd.scene.id;
          session.dlgIdx = fd.index;
          session.optGroup = null;
          renderScene();
          return;
        }
      }
      if (firstUnlockedOpt) handleOptionAction(firstUnlockedOpt);
    }, Math.round(secs * 1000));
  }

  (grp.options || []).forEach(function (o) {
    var condPassed = true;
    if (o.showIf && o.showIf.varId) {
      try {
        condPassed = compareVar(o.showIf.op || "==", getVar(o.showIf.varId), o.showIf.value);
      } catch (e) { condPassed = true; }
    }
    if (!condPassed && !o.lockWhenFalse) return;

    visibleCount++;
    var b = document.createElement("button");
    var labelText = o.name;
    try { labelText = expandSystemTokens(replaceVars(o.name, function (id) { return getVar(id); }), g, session.sys); }
    catch (e) { labelText = o.name; }
    b.style.fontSize = fontPx(18);

    if (!condPassed && o.lockWhenFalse) {
      b.disabled = true;
      b.classList.add("pl-opt-locked");
      var lockReason = o.lockLabel ? " (" + o.lockLabel + ")" : " (Locked)";
      b.innerHTML = '<svg class="pl-opt-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8h-1V6a5 5 0 00-10 0v2H6a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V10a2 2 0 00-2-2zm-9-2a3 3 0 016 0v2H9V6z" fill="currentColor"/></svg><span>' + esc(labelText + lockReason) + '</span>';
    } else {
      if (!firstUnlockedOpt) firstUnlockedOpt = o;
      var visited = isChoiceSeen(g.id, grp.id, o.name);
      if (visited) {
        b.classList.add("pl-opt-visited");
        b.innerHTML = '<span>' + esc(labelText) + '</span><svg class="pl-opt-ico pl-opt-seen-ico" viewBox="0 0 24 24" aria-hidden="true" title="Previously chosen"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill="currentColor"/></svg>';
      } else {
        b.textContent = labelText;
      }
      if (o.buttonAssetId) {
        var bA = lookupAsset(g, o.buttonAssetId);
        var bUrl = bA ? assetSrc(bA) : null;
        if (bA && bA.styleCode) {
          if (bUrl) {
            b.style.backgroundImage = "url('" + resolveAssetUrl(bUrl).replace(/'/g, "") + "')";
            b.style.backgroundSize = "cover";
            b.style.backgroundPosition = "center";
          }
          applyStyleCode(b, bA.styleCode);
        } else if (bUrl) {
          b.classList.add("has-custom-bg");
          b.style.backgroundImage = "url('" + resolveAssetUrl(bUrl).replace(/'/g, "") + "')";
        }
      }
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        if (vnChoiceTimer) { clearTimeout(vnChoiceTimer); vnChoiceTimer = null; }
        markChoiceSeen(g.id, grp.id, o.name);
        handleOptionAction(o);
      });
    }
    box.appendChild(b);
  });

  if (visibleCount === 0) {
    var fb = document.createElement("button");
    fb.textContent = "Continue";
    fb.addEventListener("click", function (e) {
      e.stopPropagation();
      session.optGroup = null;
      renderScene();
    });
    box.appendChild(fb);
  }
  box.appendChild(footButtons());
  stage.appendChild(box);
  if (dracoRuntime) { try { dracoRuntime.emit("options", { group: grp, box: box, stage: stage }); } catch (e) {} }
}
function renderStaticMenu(stage) {
  var bar = document.createElement("div");
  bar.className = "player-menu pl-el";
  bar.appendChild(footButtons());
  stage.appendChild(bar);
}
// Static taps are positioned from background-image fractions (staticTaps.js)
// so they cover the same art at any viewport. Re-run on resize.
function layoutPlayerTaps(stage) {
  if (!stage || !session || !session.game) return;
  var canvas = plCanvas(stage);
  var sc = findScene(session.game, session.sceneId);
  if (!sc || sc.kind !== "static") return;
  var sw = STAGE_W;
  var sh = STAGE_H;
  var d = dimsFromEl(canvas.querySelector(".p-bg"));
  if (d) { try { canvas._tapDims = { w: d.w, h: d.h }; } catch (e) {} }
  var sd = canvas._tapDims || { w: sw, h: sh };
  var btns = canvas.querySelectorAll(".player-tap.pl-el");
  for (var i = 0; i < btns.length; i++) {
    (function (b) {
      var t = (sc.taps || []).find(function (x) { return x.id === b.getAttribute("data-tap-id"); });
      if (!t) return;
      var r = tapToPx(t, sw, sh, sd.w, sd.h);
      b.style.left = r.cx + "px";
      b.style.top = r.cy + "px";
      b.style.width = r.d + "px";
      b.style.height = r.d + "px";
    })(btns[i]);
  }
}
var plTapTimer = null;
var plSizeTimer = null;
var plLastStageW = 0;
var plLastStageH = 0;
// Safety net: some stage resizes (fullscreen transitions, split-screen,
// embedded previews) fire no resize/orientation event. Poll cheaply and
// re-run the art-anchored layouts only when the size actually changed.
function onPlayerSizePoll() {
  try {
    var st = document.getElementById("plStage");
    if (!st || !session) return;
    var w = st.clientWidth || 0;
    var h = st.clientHeight || 0;
    if (w === plLastStageW && h === plLastStageH) return;
    plLastStageW = w; plLastStageH = h;
    fitStageCanvas(st);
    layoutPlayerTaps(st);
    layoutGuiLayer(st);
    applyFontScaleToStage();
    try {
      var gate = document.getElementById("plRotateGate");
      if (gate) {
        var dismissed = !!(session && session.continuePortrait);
        gate.hidden = !((window.innerHeight > window.innerWidth && window.innerWidth < 820) && !dismissed);
      }
    } catch (e2) {}
  } catch (e) {}
}
function onPlayerTapResize() {
  if (plTapTimer) { clearTimeout(plTapTimer); plTapTimer = null; }
  plTapTimer = setTimeout(function () {
    plTapTimer = null;
    try {
      var st = document.getElementById("plStage");
      if (st && session) { fitStageCanvas(st); layoutPlayerTaps(st); layoutGuiLayer(st);
    applyFontScaleToStage(); }
    } catch (e) {}
  }, 150);
}
function currentOptKind() {
  var g = session.game;
  var gid = session.optGroup;
  if (!g || !gid) return "dynamic";
  var dyn = g.scenes.dynamic || [];
  for (var i = 0; i < dyn.length; i++) {
    var groups = dyn[i].optionsGroups || [];
    for (var k = 0; k < groups.length; k++) {
      if (groups[k].id === gid) return "dynamic";
    }
  }
  return "static";
}
function builtInOn(game) {
  return !game || !game.scenes || !game.scenes.settings || game.scenes.settings.builtInMC !== false;
}
function optionNavSingle(o, e, kind) {
  var g = session.game;
  var v = e.value || "";
  var a = e.action || "open_dialog";
  if (a === "play_sound") { playSound(v); return; }
  if (a === "stop_sound") { stopSoundAction(); return; }
  if (a === "change_scheme") { applySchemeAction(v, session.sceneId); session.optGroup = null; renderScene(); return; }
  if (a === "change_bg") { applyBgAction(v, session.sceneId); session.optGroup = null; renderScene(); return; }
  if (a === "change_expression") { applyExprAction(v, session.sceneId); session.optGroup = null; renderScene(); return; }
  if (a === "no_action") { session.optGroup = null; renderScene(); }
  else if (a === "jump_to_scene") {
    if (v && findScene(g, v)) { session.sceneId = v; session.dlgIdx = 0; session.optGroup = null; renderScene(); }
    else { session.optGroup = null; renderScene(); }
  } else if (a === "open_dialog") {
    var f = findDialog(g, v);
    if (f) { session.sceneId = f.scene.id; session.dlgIdx = f.index; session.optGroup = null; renderScene(); }
    else { session.optGroup = null; renderScene(); }
  } else if (a === "open_options") {
    session.optGroup = v;
    renderScene();
  } else if (a === "open_save_menu") {
    openSaveOverlay("save");
  } else if (a === "open_load_menu" || a === "open_saves") {
    openSaveOverlay("load");
  }
}
function runOptionEntries(o, list, i, kind, stage) {
  var g = session.game;
  for (; i < list.length; i++) {
    var e = list[i] || { action: "open_dialog" };
    var a = e.action || "open_dialog";
    /* input_name allowed freely */
    if (a === "input_name") {
      openNameBox(stage, o.inputPrompt, o.inputStyleId, (function (idx, entry) { return function () {
        runOptionEntries(o, list, idx + 1, kind, stage);
        afterNameSubmit({ inputOkAction: o.inputOkAction, value: entry.value }, null);
      }; })(i, e));
      return;
    }
    if (handleSharedAction(e, o, true)) continue;
    optionNavSingle(o, e, kind);
  }
}
function handleOptionAction(o) {
  pushRollback();
  var list = holderActionList(o);
  if (!list.length) list = [{ action: "open_dialog", value: "" }];
  runOptionEntries(o, list, 0, currentOptKind(), document.getElementById("plStage"));
}
function tapNavSingle(t, e) {
  var g = session.game;
  var value = e.value || "";
  var action = e.action || "jump_to_scene";
  if (action === "play_sound") { playSound(value); return; }
  if (action === "stop_sound") { stopSoundAction(); return; }
  if (action === "change_scheme") { applySchemeAction(value, session.sceneId); renderScene(); return; }
  if (action === "change_bg") { applyBgAction(value, session.sceneId); renderScene(); return; }
  if (action === "jump_to_scene") {
    if (value && findScene(g, value)) { session.sceneId = value; session.dlgIdx = 0; session.optGroup = null; renderScene(); }
  } else if (action === "no_action") {
    return;
  } else if (action === "open_options") {
    session.optGroup = value;
    renderScene();
  } else if (action === "open_save_menu") {
    openSaveOverlay("save");
  } else if (action === "open_load_menu" || action === "open_saves") {
    openSaveOverlay("load");
  }
}
function runTapEntries(t, list, i, stage) {
  var g = session.game;
  for (; i < list.length; i++) {
    var e = list[i] || { action: "jump_to_scene" };
    var action = e.action || "jump_to_scene";
    /* input_name allowed freely */
    if (action === "input_name") {
      openNameBox(stage, t.inputPrompt, t.inputStyleId, (function (idx, entry) { return function () {
        runTapEntries(t, list, idx + 1, stage);
        afterNameSubmit({ inputOkAction: t.inputOkAction, value: entry.value }, null);
      }; })(i, e));
      return;
    }
    if (handleSharedAction(e, t, true)) continue;
    tapNavSingle(t, e);
  }
}
function handleTapAction(t) {
  pushRollback();
  var list = holderActionList(t);
  if (!list.length) list = [{ action: "jump_to_scene", value: "" }];
  runTapEntries(t, list, 0, document.getElementById("plStage"));
}
function tickAutosave() {
  if (!session) return;
  if (!session.saveCfg.autoEnabled) return;
  var stage = document.getElementById("plStage");
  if (!stage) return;
  if (stage.querySelector(".player-save-overlay") || stage.querySelector(".player-namebox")) return;
  session.autoLeft--;
  if (session.autoLeft <= 0) {
    var box = loadSaveBox(session.game.id);
    box.auto = snapshotSave(session.game, session);
    writeSaveBox(session.game.id, box);
    session.autoLeft = session.saveCfg.autoSecs;
  }
}
function fontPx(base) {
  var userScale = (session && session.fontScale) || 1;
  return (Math.max(12, Math.round(base * userScale * 10) / 10)) + "px";
}
function applyFontScaleToStage() {
  if (!session) return;
  var stage = document.getElementById("plStage");
  if (!stage) return;
  stage.querySelectorAll(".player-dialog .speaker").forEach(function (el) { el.style.fontSize = fontPx(21); });
  stage.querySelectorAll(".player-dialog .text").forEach(function (el) { el.style.fontSize = fontPx(18); });
  stage.querySelectorAll(".player-options button").forEach(function (el) { el.style.fontSize = fontPx(18); });
}
function openSettingsOverlay() {
  var stage = document.getElementById("plStage");
  if (!stage || !session) return;
  stage.querySelectorAll(".player-settings-overlay").forEach(function (e) { e.remove(); });
  var g = session.game;
  var ov = document.createElement("div");
  ov.className = "player-save-overlay player-settings-overlay";
  ov.addEventListener("click", function (e) { e.stopPropagation(); });
  var card = document.createElement("div");
  card.className = "save-card";
  ov.appendChild(card);
  function fontPct() { return Math.round(((session && session.fontScale) || 1) * 100); }
  function paint() {
    card.innerHTML = "";
    var head = document.createElement("div");
    head.className = "save-head";
    head.innerHTML = "<b>Settings</b>";
    var x = document.createElement("button");
    x.className = "pl-foot-btn";
    x.textContent = "Close";
    x.addEventListener("click", function () { ov.remove(); });
    head.appendChild(x);
    card.appendChild(head);
    var frow = document.createElement("div");
    frow.className = "set-row";
    frow.innerHTML = '<div class="grow"><b>Font Size</b><div class="muted"><span class="set-val">' + fontPct() + '%</span> - dialog name, text and options (slider 70-160, value up to 500)</div></div>';
    var slider = document.createElement("input");
    slider.type = "range";
    slider.min = "70";
    slider.max = "160";
    slider.step = "1";
    slider.value = String(fontPct());
    slider.className = "set-slider";
    slider.setAttribute("aria-label", "Font size percent");
    var num = document.createElement("input");
    num.type = "number";
    num.min = "70";
    num.max = "500";
    num.value = String(fontPct());
    num.className = "input set-num";
    num.setAttribute("aria-label", "Font size value");
    (function () {
      var valEl = frow.querySelector(".set-val");
      function apply(n, fromSlider) {
        n = parseInt(n);
        if (!(n >= 70)) n = 70;
        if (fromSlider) { if (n > 160) n = 160; }
        else if (n > 500) n = 500;
        session.fontScale = n / 100;
        writeFontScale(g.id, n);
        applyFontScaleToStage();
        if (valEl) valEl.textContent = n + "%";
        return n;
      }
      slider.addEventListener("input", function () {
        var n = apply(slider.value, true);
        num.value = String(n);
      });
      num.addEventListener("change", function () {
        var n = apply(num.value, false);
        slider.value = String(Math.min(n, 160));
        num.value = String(n);
      });
    })();
    var ctl = document.createElement("div");
    ctl.className = "set-controls";
    ctl.appendChild(slider);
    ctl.appendChild(num);
    frow.appendChild(ctl);
    card.appendChild(frow);
    // Voice Blip Volume & Skip Unseen Text (Ren'Py Preferences)
    var vrow = document.createElement("div");
    vrow.className = "set-row";
    var curBlip = Math.round(((session.vol && session.vol.blip != null) ? session.vol.blip : 0.45) * 100);
    vrow.innerHTML = '<div class="grow"><b>Voice Blip Volume</b><div class="muted"><span class="set-blip-val">' + curBlip + '%</span> - synthesized character speech ticks</div></div>' +
      '<div class="set-controls"><input type="range" class="set-slider" id="plBlipSlider" min="0" max="100" step="5" value="' + curBlip + '"></div>';
    vrow.querySelector("#plBlipSlider").addEventListener("input", function (ev) {
      var pct = parseInt(ev.target.value, 10) || 0;
      if (!session.vol) session.vol = loadAudioVol(g.id);
      session.vol.blip = pct / 100;
      saveAudioVol(g.id, session.vol);
      var lblEl = vrow.querySelector(".set-blip-val");
      if (lblEl) lblEl.textContent = pct + "%";
    });
    card.appendChild(vrow);

    var srow = document.createElement("div");
    srow.className = "set-row";
    var skipOn = !!(session.vol && session.vol.skipUnseen);
    srow.innerHTML = '<div class="set-line"><div class="grow"><b>Skip Unread Text</b><div class="muted">When off, Skip pauses automatically on unread dialogue (hold Ctrl to force-skip)</div></div><div class="toggle" id="plSkipUnseenTgl" data-on="' + String(skipOn) + '"><div class="toggle-dot"></div></div></div>';
    srow.querySelector("#plSkipUnseenTgl").addEventListener("click", function () {
      if (!session.vol) session.vol = loadAudioVol(g.id);
      session.vol.skipUnseen = !session.vol.skipUnseen;
      saveAudioVol(g.id, session.vol);
      this.setAttribute("data-on", String(!!session.vol.skipUnseen));
    });
    card.appendChild(srow);

    var crow = document.createElement("div");
    crow.className = "set-row";
    crow.innerHTML = '<div class="grow"><b>Controls &amp; Gestures</b><div class="muted" style="font-size:11.5px;line-height:1.55">Desktop: Space/Enter/Click advance · Wheel Up/Left/Backspace rollback · Hold Ctrl skip · A Auto · L Log · H Hide UI · S Save · F5/F9 Quick Save/Load.<br>Touch: Tap advance · Swipe Right rollback · Swipe Up History · Two-finger tap Hide UI.</div></div>';
    card.appendChild(crow);

    var arow = document.createElement("div");
    arow.className = "set-row";
    arow.innerHTML = '<div class="grow"><b>Autosaves</b></div>';
    var aline = document.createElement("div");
    aline.className = "set-line";
    var tgl = document.createElement("div");
    tgl.className = "toggle";
    tgl.setAttribute("data-on", String(!!session.saveCfg.autoEnabled));
    tgl.innerHTML = '<div class="toggle-dot"></div>';
    var lbl = document.createElement("div");
    lbl.className = "muted grow";
    var lastAutoTxt = "";
    try {
      var ab0 = loadSaveBox(g.id);
      if (ab0.auto && ab0.auto.savedAt) lastAutoTxt = " - last " + new Date(ab0.auto.savedAt).toLocaleTimeString();
    } catch (e) {}
    lbl.textContent = session.saveCfg.autoEnabled ? "Autosave on every " + session.saveCfg.autoSecs + "s" + lastAutoTxt : "Autosave off";
    var secs = document.createElement("input");
    secs.className = "input set-num";
    secs.type = "number";
    secs.min = "5";
    secs.max = "300";
    secs.value = String(session.saveCfg.autoSecs);
    secs.title = "Seconds between autosaves";
    tgl.addEventListener("click", function () {
      session.saveCfg.autoEnabled = !session.saveCfg.autoEnabled;
      writeSaveCfg(g.id, session.saveCfg);
      session.autoLeft = session.saveCfg.autoSecs;
      paint();
    });
    secs.addEventListener("change", function () {
      var n = parseInt(secs.value);
      if (!(n >= 5)) n = 5;
      if (n > 300) n = 300;
      session.saveCfg.autoSecs = n;
      writeSaveCfg(g.id, session.saveCfg);
      session.autoLeft = n;
      paint();
    });
    var secsLbl = document.createElement("span");
    secsLbl.className = "muted";
    secsLbl.textContent = "sec";
    aline.appendChild(tgl);
    aline.appendChild(lbl);
    aline.appendChild(secs);
    aline.appendChild(secsLbl);
    arow.appendChild(aline);
    card.appendChild(arow);
    if (!session.vol) session.vol = loadAudioVol(g.id);
    var vrow = document.createElement("div");
    vrow.className = "set-row";
    vrow.innerHTML =
      '<div class="grow"><b>Audio &amp; Auto-Play</b></div>' +
      '<div class="set-controls"><span class="muted" style="width:72px">BGM</span><input type="range" class="set-slider" id="plVolBgm" min="0" max="100" value="' + Math.round(session.vol.bgm * 100) + '"><span class="muted" id="plVolBgmV" style="width:36px;text-align:right">' + Math.round(session.vol.bgm * 100) + '%</span></div>' +
      '<div class="set-controls"><span class="muted" style="width:72px">SFX</span><input type="range" class="set-slider" id="plVolSfx" min="0" max="100" value="' + Math.round(session.vol.sfx * 100) + '"><span class="muted" id="plVolSfxV" style="width:36px;text-align:right">' + Math.round(session.vol.sfx * 100) + '%</span></div>' +
      '<div class="set-controls"><span class="muted" style="width:72px">Auto wait</span><input type="range" class="set-slider" id="plAutoSpd" min="1" max="10" step="0.5" value="' + session.vol.autoSec + '"><span class="muted" id="plAutoSpdV" style="width:36px;text-align:right">' + session.vol.autoSec + 's</span></div>' +
      '<div class="set-controls"><span class="muted" style="width:72px">Text speed</span><select class="select" id="plTxtSpd" style="padding:5px 8px;font-size:12px"><option value="0.5"' + (session.textSpeed === 0.5 ? ' selected' : '') + '>Slow</option><option value="1"' + (session.textSpeed === 1 ? ' selected' : '') + '>Normal</option><option value="1.8"' + (session.textSpeed === 1.8 ? ' selected' : '') + '>Fast</option><option value="0"' + (session.textSpeed === 0 ? ' selected' : '') + '>Instant</option></select></div>';
    vrow.querySelector("#plVolBgm").addEventListener("input", function (e) {
      session.vol.bgm = Number(e.target.value) / 100;
      vrow.querySelector("#plVolBgmV").textContent = e.target.value + "%";
      saveAudioVol(g.id, session.vol); applyAudioVolumes();
    });
    vrow.querySelector("#plVolSfx").addEventListener("input", function (e) {
      session.vol.sfx = Number(e.target.value) / 100;
      vrow.querySelector("#plVolSfxV").textContent = e.target.value + "%";
      saveAudioVol(g.id, session.vol); applyAudioVolumes();
    });
    vrow.querySelector("#plAutoSpd").addEventListener("input", function (e) {
      session.vol.autoSec = Number(e.target.value);
      vrow.querySelector("#plAutoSpdV").textContent = e.target.value + "s";
      saveAudioVol(g.id, session.vol);
    });
    vrow.querySelector("#plTxtSpd").addEventListener("change", function (e) {
      session.textSpeed = Number(e.target.value);
      writeTextSpeed(g.id, session.textSpeed);
    });
    card.appendChild(vrow);
  }
  paint();
  stage.appendChild(ov);
}
function openSaveOverlay(mode) {
  var stage = document.getElementById("plStage");
  if (!stage || !session) return;
  stage.querySelectorAll(".player-save-overlay").forEach(function (e) { e.remove(); });
  var g = session.game;
  var ov = document.createElement("div");
  ov.className = "player-save-overlay";
  ov.addEventListener("click", function (e) { e.stopPropagation(); });
  var card = document.createElement("div");
  card.className = "save-card";
  ov.appendChild(card);
  function paint() {
    card.innerHTML = "";
    var head = document.createElement("div");
    head.className = "save-head";
    head.innerHTML = "<b>" + (mode === "save" ? "Save progress" : "Load progress") + "</b>";
    var x = document.createElement("button");
    x.className = "pl-foot-btn";
    x.textContent = "Close";
    x.addEventListener("click", function () { ov.remove(); });
    head.appendChild(x);
    card.appendChild(head);
    var autoNote = document.createElement("div");
    autoNote.className = "muted";
    autoNote.style.padding = "2px 4px";
    autoNote.textContent = session.saveCfg.autoEnabled ? "Autosave on every " + session.saveCfg.autoSecs + "s (see Settings)" : "Autosave off (see Settings)";
    card.appendChild(autoNote);
    var box = loadSaveBox(g.id);
    var autoRow = document.createElement("div");
    autoRow.className = "save-row";
    if (box.auto) {
      autoRow.innerHTML = '<div class="grow"><b>Auto save</b><div class="muted">' + esc(savePosText(g, box.auto)) + "<br>" + esc(saveTimeText(box.auto)) + (box.auto.mcName ? "<br>MC: " + esc(box.auto.mcName) : "") + "</div></div>";
      if (mode === "load") {
        var lb = document.createElement("button");
        lb.className = "pl-foot-btn";
        lb.textContent = "Load";
        lb.addEventListener("click", function () { applySave(box.auto); ov.remove(); });
        autoRow.appendChild(lb);
      } else {
        var tag = document.createElement("span");
        tag.className = "muted";
        tag.textContent = "auto";
        autoRow.appendChild(tag);
      }
    } else {
      autoRow.innerHTML = '<div class="grow"><b>Auto save</b><div class="muted">Empty - autosaves land here every ' + session.saveCfg.autoSecs + 's</div></div>';
    }
    card.appendChild(autoRow);
    SAVE_SLOTS.forEach(function (slot) {
      var s = box.slots[slot] || null;
      var row = document.createElement("div");
      row.className = "save-row";
      if (!s) {
        row.innerHTML = '<div class="grow"><b>Slot ' + slot + '</b><div class="muted">Empty</div></div>';
        if (mode === "save") {
          var sv = document.createElement("button");
          sv.className = "pl-foot-btn";
          sv.textContent = "Save";
          sv.addEventListener("click", function () {
            var b2 = loadSaveBox(g.id);
            b2.slots[slot] = snapshotSave(g, session);
            writeSaveBox(g.id, b2);
            paint();
          });
          row.appendChild(sv);
        }
      } else {
        row.innerHTML = '<div class="grow"><b>Slot ' + slot + '</b><div class="muted">' + esc(saveTimeText(s)) + " - " + esc(saveSizeText(s)) + "<br>" + esc(savePosText(g, s)) + (s.mcName ? "<br>MC: " + esc(s.mcName) : "") + " - v" + esc(s.ver || "?") + "</div></div>";
        if (mode === "save") {
          var ow = document.createElement("button");
          ow.className = "pl-foot-btn";
          ow.textContent = "Overwrite";
          ow.addEventListener("click", function () {
            row.innerHTML = '<div class="grow"><b>Overwrite Slot ' + slot + "?</b></div>";
            var yes = document.createElement("button");
            yes.className = "pl-foot-btn";
            yes.textContent = "Yes";
            yes.addEventListener("click", function () {
              var b3 = loadSaveBox(g.id);
              b3.slots[slot] = snapshotSave(g, session);
              writeSaveBox(g.id, b3);
              paint();
            });
            var no = document.createElement("button");
            no.className = "pl-foot-btn";
            no.textContent = "No";
            no.addEventListener("click", paint);
            row.appendChild(yes);
            row.appendChild(no);
          });
          row.appendChild(ow);
        } else {
          var ld = document.createElement("button");
          ld.className = "pl-foot-btn";
          ld.textContent = "Load";
          ld.addEventListener("click", function () { applySave(s); ov.remove(); });
          row.appendChild(ld);
        }
        var del = document.createElement("button");
        del.className = "pl-foot-btn pl-del";
        del.textContent = "Delete";
        del.addEventListener("click", function () {
          row.innerHTML = '<div class="grow"><b>Delete Slot ' + slot + "?</b></div>";
          var y2 = document.createElement("button");
          y2.className = "pl-foot-btn";
          y2.textContent = "Yes";
          y2.addEventListener("click", function () {
            var b4 = loadSaveBox(g.id);
            delete b4.slots[slot];
            writeSaveBox(g.id, b4);
            paint();
          });
          var n2 = document.createElement("button");
          n2.className = "pl-foot-btn";
          n2.textContent = "No";
          n2.addEventListener("click", paint);
          row.appendChild(y2);
          row.appendChild(n2);
        });
        row.appendChild(del);
      }
      card.appendChild(row);
    });
  }
  paint();
  stage.appendChild(ov);
}
function applySave(s, isRollback) {
  if (!s || !session) return false;
  var g = session.game;
  if (s.gameId !== g.id) return false;
  var sc = s.sceneId ? findScene(g, s.sceneId) : null;
  if (!sc) return false;
  session.sceneId = sc.id;
  session.dlgIdx = Math.max(0, Math.min(s.dlgIdx || 0, Math.max(0, (sc.dialogs || []).length - 1)));
  session.optGroup = s.optGroup && findOptions(g, s.optGroup) ? s.optGroup : null;
  session.vars = (s.vars && typeof s.vars === "object") ? s.vars : initSessionVars(g);
  session.guis = Array.isArray(s.guis) ? s.guis.filter(function (id) { return !!findGui(g, id); }) : [];
  session.schemes = (s.schemes && typeof s.schemes === "object") ? s.schemes : {};
  session.bgs = (s.bgs && typeof s.bgs === "object") ? s.bgs : {};
  session.expr = (s.expr && typeof s.expr === "object") ? s.expr : {};
  session.nvlLog = Array.isArray(s.nvlLog) ? s.nvlLog.slice(-24) : [];
  session.sys = (s.sys && typeof s.sys === "object") ? JSON.parse(JSON.stringify(s.sys)) : initSystemsSession(g);
  if (s.activeBgmId && s.activeBgmId !== currentBgmTrackId) {
    playMusicTrack(g, s.activeBgmId, 300);
  }
  // True undo: restore the dialogue log and its dedup key exactly as they
  // were, so going back never appends a duplicate entry and
  // change_expression / scheme / bg / vars visibly revert.
  if (Array.isArray(s.history)) {
    session.history = s.history.slice(-120).map(function (h) {
      return { speaker: String((h && h.speaker) || ""), color: String((h && h.color) || ""), text: String((h && h.text) || ""), html: String((h && h.html) || "") };
    });
  } else {
    session.history = [];
  }
  session._lastHistKey = s.histKey || null;
  // A fresh load starts a new undo branch: stale rollback steps from before
  // the load must not resurface. Real Back keeps the stack (doRollback
  // passes isRollback=true).
  if (!isRollback) session.rollback = [];
  session._openedKey = "s:" + sc.id;
  session._dlgOpenedKey = "d:" + sc.id + ":" + session.dlgIdx;
  if (s.mcName) {
    session.mcName = s.mcName;
    setStoredMcName(g.id, s.mcName);
  }
  session.autoLeft = session.saveCfg.autoSecs;
  renderScene();
  return true;
}
