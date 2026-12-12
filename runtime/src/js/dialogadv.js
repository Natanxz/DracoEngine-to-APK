// Advanced Dialog Box Style & Custom Keyframe Animation Designer (DracoEngine Xenon v6.0).
// Supports: box x/y/w/h/rot, message max-width, speaker & message typography/CSS with Visual CSS Helper,
// extra decorative shapes/images/labels, AND user-creatable Custom @keyframes Animations!

import { esc, assetSrc, applyStyleCode } from "./utils.js";
import { allImageOptions } from "./gui.js";
import { resolveAssetUrl } from "./preload.js";
import { getDraft, putDraft } from "./store.js";
import { showPopup, closePopup, toast } from "./ui.js";
import { attachCssHelper } from "./csshelper.js";
import { attachVisualPicker } from "./assetpicker.js";

function lookupImg(game, id) {
  if (!id || !game || !game.assets) return null;
  var bg = (game.assets.backgrounds || []).find(function (x) { return x.id === id; });
  if (bg && assetSrc(bg)) return resolveAssetUrl(assetSrc(bg));
  var m = ((game.assets.utils && game.assets.utils.misc) || []).find(function (x) { return x.id === id; });
  if (m && assetSrc(m)) return resolveAssetUrl(assetSrc(m));
  for (var i = 0; i < (game.assets.characters || []).length; i++) {
    var it = (game.assets.characters[i].items || []).find(function (x) { return x.id === id; });
    if (it && assetSrc(it)) return resolveAssetUrl(assetSrc(it));
  }
  return null;
}

function injectCustomKeyframes(animName, kfList) {
  if (!animName || !Array.isArray(kfList) || !kfList.length) return;
  var id = "dracoKf_" + animName;
  var st = document.getElementById(id);
  if (!st) {
    st = document.createElement("style");
    st.id = id;
    document.head.appendChild(st);
  }
  var sorted = kfList.slice().sort(function (a, b) { return (Number(a.pct) || 0) - (Number(b.pct) || 0); });
  var rules = sorted.map(function (k) {
    var pct = Math.max(0, Math.min(100, Number(k.pct) || 0));
    var tx = Number(k.x) || 0;
    var ty = Number(k.y) || 0;
    var sc = Number(k.scale != null ? k.scale : 1);
    var rot = Number(k.rot) || 0;
    var op = Math.max(0, Math.min(1, Number(k.opacity != null ? k.opacity : 1)));
    return pct + "% { transform: translate(" + tx + "px, " + ty + "px) scale(" + sc + ") rotate(" + rot + "deg); opacity: " + op + "; }";
  }).join(" ");
  st.textContent = "@keyframes " + animName + " { " + rules + " }";
}

export function applyAdvancedDialogStyle(box, speakerEl, textEl, dlgAsset, game) {
  if (!box || !dlgAsset || !dlgAsset.advStyle || !dlgAsset.advStyle.enabled) return;
  var adv = dlgAsset.advStyle;
  if (adv.x != null && adv.y != null && adv.w != null && adv.h != null) {
    box.style.left = adv.x + "%";
    box.style.right = "auto";
    box.style.bottom = "auto";
    box.style.top = adv.y + "%";
    box.style.width = adv.w + "%";
    box.style.height = adv.h + "%";
    box.style.minHeight = "0";
  }
  if (adv.rot) box.style.transform = "rotate(" + adv.rot + "deg)";
  if (adv.customAnim && adv.customAnim.enabled && Array.isArray(adv.customAnim.keyframes) && adv.customAnim.keyframes.length >= 2) {
    var safeName = "dracoDlgKf_" + String(dlgAsset.id || "custom").replace(/[^a-zA-Z0-9_]/g, "");
    injectCustomKeyframes(safeName, adv.customAnim.keyframes);
    var dur = Math.max(0.1, Number(adv.customAnim.duration) || 0.4);
    var ease = adv.customAnim.easing || "ease-out";
    var iter = adv.customAnim.loop ? "infinite" : "1";
    box.style.animation = "none";
    void box.offsetWidth;
    box.style.animation = safeName + " " + dur + "s " + ease + " " + iter + " forwards";
  } else if (adv.anim && adv.anim !== "none") {
    box.classList.remove("dlg-anim-fade_up", "dlg-anim-slide_bottom", "dlg-anim-pop_scale", "dlg-anim-glow_pulse", "dlg-anim-float_idle");
    void box.offsetWidth;
    box.classList.add("dlg-anim-" + adv.anim);
  }
  if (speakerEl) {
    if (adv.speakerFont) speakerEl.style.fontFamily = adv.speakerFont;
    if (adv.speakerSize) speakerEl.style.fontSize = adv.speakerSize + "px";
    if (adv.speakerColor) speakerEl.style.color = adv.speakerColor;
    if (adv.speakerCss) { try { applyStyleCode(speakerEl, adv.speakerCss); } catch (e) {} }
  }
  if (textEl) {
    if (adv.msgMaxW && adv.msgMaxW < 100) textEl.style.maxWidth = adv.msgMaxW + "%";
    if (adv.textFont) textEl.style.fontFamily = adv.textFont;
    if (adv.textSize) textEl.style.fontSize = adv.textSize + "px";
    if (adv.textColor) textEl.style.color = adv.textColor;
    if (adv.textLineHeight) textEl.style.lineHeight = String(adv.textLineHeight);
    if (adv.textCss) { try { applyStyleCode(textEl, adv.textCss); } catch (e) {} }
  }
  box.querySelectorAll(".dlg-adv-extra").forEach(function (n) { n.remove(); });
  (adv.extras || []).forEach(function (ex) {
    var el = document.createElement("div");
    el.className = "dlg-adv-extra";
    el.style.position = "absolute";
    el.style.left = (ex.x != null ? ex.x : 0) + "%";
    el.style.top = (ex.y != null ? ex.y : 0) + "%";
    el.style.width = (ex.w != null ? ex.w : 18) + "%";
    el.style.height = (ex.h != null ? ex.h : 24) + "%";
    if (ex.rot) el.style.transform = "rotate(" + ex.rot + "deg)";
    el.style.pointerEvents = "none";
    if (ex.kind === "image" && ex.imageId) {
      var u = lookupImg(game, ex.imageId);
      if (u) el.innerHTML = '<img src="' + esc(u) + '" alt="" style="width:100%;height:100%;object-fit:contain">';
    } else if (ex.kind === "text") {
      el.textContent = ex.text || "";
    }
    if (ex.styleCode) { try { applyStyleCode(el, ex.styleCode); } catch (e) {} }
    box.appendChild(el);
  });
}

export function openAdvancedDialogPopup(gameId, dialogId, onSaved) {
  var g0 = getDraft(gameId);
  var rec = g0 && g0.assets && g0.assets.utils && (g0.assets.utils.dialogs || []).find(function (x) { return x.id === dialogId; });
  if (!rec) { toast("Dialog asset not found", true); return; }
  var adv = Object.assign({
    enabled: true,
    x: 4, y: 68, w: 92, h: 28, rot: 0, msgMaxW: 100, anim: "none",
    speakerFont: "", speakerSize: 21, speakerColor: "", speakerCss: "",
    textFont: "", textSize: 18, textColor: "", textLineHeight: 1.5, textCss: "",
    customAnim: {
      enabled: false, duration: 0.45, easing: "ease-out", loop: false,
      keyframes: [
        { pct: 0, x: 0, y: 20, scale: 0.96, rot: 0, opacity: 0 },
        { pct: 100, x: 0, y: 0, scale: 1, rot: 0, opacity: 1 }
      ]
    },
    extras: []
  }, rec.advStyle ? JSON.parse(JSON.stringify(rec.advStyle)) : {});
  if (!Array.isArray(adv.extras)) adv.extras = [];
  if (!adv.customAnim || !Array.isArray(adv.customAnim.keyframes)) {
    adv.customAnim = { enabled: false, duration: 0.45, easing: "ease-out", loop: false, keyframes: [{ pct: 0, x: 0, y: 20, scale: 0.96, rot: 0, opacity: 0 }, { pct: 100, x: 0, y: 0, scale: 1, rot: 0, opacity: 1 }] };
  }

  var imgOpts = allImageOptions(g0);
  var b = document.createElement("div");

  function renderBody() {
    b.innerHTML =
      '<div class="row" style="margin-bottom:10px">' +
      '<div class="toggle" id="advEn" data-on="' + String(!!adv.enabled) + '"><div class="toggle-dot"></div></div>' +
      '<span class="muted grow">Enable Advanced Layout &amp; Keyframes for <b>' + esc(dialogId) + '</b></span>' +
      '</div>' +
      '<div class="dm-grid2">' +
      '<div class="field" style="margin:0"><label>Box X% / Y%</label><div class="row" style="gap:4px"><input type="number" class="input" id="advX" value="' + esc(adv.x) + '"><input type="number" class="input" id="advY" value="' + esc(adv.y) + '"></div></div>' +
      '<div class="field" style="margin:0"><label>Box W% / H% / Rot</label><div class="row" style="gap:4px"><input type="number" class="input" id="advW" value="' + esc(adv.w) + '"><input type="number" class="input" id="advH" value="' + esc(adv.h) + '"><input type="number" class="input" id="advRot" value="' + esc(adv.rot || 0) + '" title="Rotation deg"></div></div>' +
      '</div>' +
      '<div class="dm-grid2" style="margin-top:8px">' +
      '<div class="field" style="margin:0"><label>Speaker Font</label><input class="input" id="advSpF" value="' + esc(adv.speakerFont || "") + '" placeholder="e.g. Georgia, serif"></div>' +
      '<div class="field" style="margin:0"><label>Speaker Size / Color</label><div class="row" style="gap:6px"><input type="number" class="input grow" id="advSpS" value="' + esc(adv.speakerSize || 21) + '"><input type="color" id="advSpC" value="' + esc(adv.speakerColor || "#ffffff") + '"></div></div>' +
      '</div>' +
      '<div class="field" style="margin-top:6px"><label>Speaker Custom CSS</label><input class="input" id="advSpCss" value="' + esc(adv.speakerCss || "") + '" placeholder="Use Visual Builder below or type CSS"></div>' +
      '<div class="dm-grid2" style="margin-top:8px">' +
      '<div class="field" style="margin:0"><label>Message Font</label><input class="input" id="advTxF" value="' + esc(adv.textFont || "") + '" placeholder="e.g. Inter, sans-serif"></div>' +
      '<div class="field" style="margin:0"><label>Message Size / Color</label><div class="row" style="gap:6px"><input type="number" class="input grow" id="advTxS" value="' + esc(adv.textSize || 18) + '"><input type="color" id="advTxC" value="' + esc(adv.textColor || "#f0f0f0") + '"></div></div>' +
      '</div>' +
      '<div class="dm-grid2" style="margin-top:6px">' +
      '<div class="field" style="margin:0"><label>Message Max Width (%)</label><input type="number" min="25" max="100" class="input" id="advMsgW" value="' + esc(adv.msgMaxW || 100) + '"></div>' +
      '<div class="field" style="margin:0"><label>Quick Animation Preset</label><select class="select" id="advAnim">' +
      [["none", "None"], ["fade_up", "Fade Up"], ["slide_bottom", "Slide Bottom"], ["pop_scale", "Pop Scale"], ["glow_pulse", "Glow Pulse"], ["float_idle", "Gentle Float"]].map(function (p) {
        return '<option value="' + p[0] + '"' + ((adv.anim || "none") === p[0] ? " selected" : "") + '>' + p[1] + '</option>';
      }).join("") +
      '</select></div></div>' +
      '<div class="field" style="margin-top:6px"><label>Message Custom CSS</label><input class="input" id="advTxCss" value="' + esc(adv.textCss || "") + '" placeholder="Use Visual Builder below or type CSS"></div>' +

      // Custom User-Creatable Keyframe Animation Builder (Point 6!)
      '<div style="border-top:1px solid var(--line-soft);margin-top:10px;padding-top:10px">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:6px;gap:6px">' +
      '<label style="margin:0;text-transform:none;font-weight:800;font-size:12.5px"><input type="checkbox" id="advKfOn"' + (adv.customAnim.enabled ? " checked" : "") + '> Custom Keyframe Animation</label>' +
      '<button type="button" class="btn btn-small btn-primary" id="advAddKf">+ Keyframe Stop</button>' +
      '</div>' +
      (adv.customAnim.enabled ? (
        '<div class="dm-grid2" style="margin-bottom:6px">' +
        '<div class="field" style="margin:0"><label>Duration (s)</label><input type="number" step="0.05" min="0.1" max="10" class="input" id="advKfDur" value="' + esc(adv.customAnim.duration || 0.45) + '"></div>' +
        '<div class="field" style="margin:0"><label>Easing</label><select class="select" id="advKfEase">' +
        ["ease-out", "ease-in-out", "linear", "cubic-bezier(0.34,1.56,0.64,1)"].map(function (ea) {
          return '<option value="' + ea + '"' + (adv.customAnim.easing === ea ? " selected" : "") + '>' + ea + '</option>';
        }).join("") +
        '</select></div></div>' +
        '<div class="field" style="margin:0 0 6px 0"><label style="text-transform:none"><input type="checkbox" id="advKfLoop"' + (adv.customAnim.loop ? " checked" : "") + '> Loop infinitely</label></div>' +
        '<div id="advKfList"></div>'
      ) : '<div class="muted" style="font-size:11.5px">Turn on to build your own @keyframes stops (0%, 50%, 100% with X, Y, Scale, Rotate, Opacity).</div>') +
      '</div>' +

      '<div style="border-top:1px solid var(--line-soft);margin-top:10px;padding-top:10px">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:6px"><b style="font-size:12.5px">Extra Shapes / Images / Labels (' + adv.extras.length + ')</b><button type="button" class="btn btn-small btn-primary" id="advAddEx">+ Add Element</button></div>' +
      '<div id="advExList"></div></div>';

    attachCssHelper(b.querySelector("#advSpCss"));
    attachCssHelper(b.querySelector("#advTxCss"));

    b.querySelector("#advEn").addEventListener("click", function () { adv.enabled = !adv.enabled; renderBody(); });
    function syncInputs() {
      adv.x = Number(b.querySelector("#advX").value) || 0;
      adv.y = Number(b.querySelector("#advY").value) || 0;
      adv.w = Math.max(10, Number(b.querySelector("#advW").value) || 92);
      adv.h = Math.max(8, Number(b.querySelector("#advH").value) || 28);
      adv.rot = Number(b.querySelector("#advRot").value) || 0;
      adv.speakerFont = b.querySelector("#advSpF").value.trim();
      adv.speakerSize = Number(b.querySelector("#advSpS").value) || 21;
      adv.speakerColor = b.querySelector("#advSpC").value;
      adv.speakerCss = b.querySelector("#advSpCss").value.trim();
      adv.textFont = b.querySelector("#advTxF").value.trim();
      adv.textSize = Number(b.querySelector("#advTxS").value) || 18;
      adv.textColor = b.querySelector("#advTxC").value;
      adv.msgMaxW = Math.max(25, Math.min(100, Number(b.querySelector("#advMsgW").value) || 100));
      adv.anim = b.querySelector("#advAnim").value || "none";
      adv.textCss = b.querySelector("#advTxCss").value.trim();
    }
    ["#advX", "#advY", "#advW", "#advH", "#advRot", "#advSpF", "#advSpS", "#advSpC", "#advSpCss", "#advTxF", "#advTxS", "#advTxC", "#advMsgW", "#advAnim", "#advTxCss"].forEach(function (sel) {
      var el = b.querySelector(sel);
      if (el) el.addEventListener("change", syncInputs);
    });

    b.querySelector("#advKfOn").addEventListener("change", function (e) { syncInputs(); adv.customAnim.enabled = !!e.target.checked; renderBody(); });
    b.querySelector("#advAddKf").addEventListener("click", function () {
      syncInputs();
      adv.customAnim.enabled = true;
      adv.customAnim.keyframes.push({ pct: 50, x: 0, y: -6, scale: 1.02, rot: 0, opacity: 1 });
      renderBody();
    });
    if (adv.customAnim.enabled) {
      b.querySelector("#advKfDur").addEventListener("change", function (e) { adv.customAnim.duration = Math.max(0.1, Number(e.target.value) || 0.45); });
      b.querySelector("#advKfEase").addEventListener("change", function (e) { adv.customAnim.easing = e.target.value; });
      b.querySelector("#advKfLoop").addEventListener("change", function (e) { adv.customAnim.loop = !!e.target.checked; });
      var kfList = b.querySelector("#advKfList");
      adv.customAnim.keyframes.forEach(function (kf, kIdx) {
        var kr = document.createElement("div");
        kr.className = "scene-row";
        kr.style.cssText = "flex-wrap:wrap;gap:4px;margin-bottom:5px;padding:6px";
        kr.innerHTML =
          '<input type="number" class="input" data-kf="pct" value="' + esc(kf.pct) + '" title="%" style="width:52px;padding:4px" placeholder="%">' +
          '<input type="number" class="input" data-kf="x" value="' + esc(kf.x) + '" title="X px" style="width:50px;padding:4px" placeholder="X">' +
          '<input type="number" class="input" data-kf="y" value="' + esc(kf.y) + '" title="Y px" style="width:50px;padding:4px" placeholder="Y">' +
          '<input type="number" step="0.05" class="input" data-kf="scale" value="' + esc(kf.scale) + '" title="Scale" style="width:54px;padding:4px" placeholder="Sc">' +
          '<input type="number" class="input" data-kf="rot" value="' + esc(kf.rot) + '" title="Rot deg" style="width:50px;padding:4px" placeholder="Rot">' +
          '<input type="number" step="0.1" min="0" max="1" class="input" data-kf="opacity" value="' + esc(kf.opacity) + '" title="Opacity 0-1" style="width:50px;padding:4px" placeholder="Op">' +
          '<button type="button" class="btn btn-small btn-danger" data-kdel="1">Del</button>';
        kr.querySelectorAll("[data-kf]").forEach(function (inp) {
          inp.addEventListener("change", function () { kf[inp.getAttribute("data-kf")] = Number(inp.value) || 0; });
        });
        kr.querySelector("[data-kdel]").addEventListener("click", function () {
          if (adv.customAnim.keyframes.length <= 2) { toast("At least 2 keyframe stops required", true); return; }
          adv.customAnim.keyframes.splice(kIdx, 1);
          renderBody();
        });
        kfList.appendChild(kr);
      });
    }

    b.querySelector("#advAddEx").addEventListener("click", function () {
      syncInputs();
      adv.extras.push({ kind: "box", x: 0, y: -14, w: 22, h: 14, rot: 0, text: "", imageId: "", styleCode: "{ background: #141414; border: 1px solid #f2f2f2; border-radius: 8px; }" });
      renderBody();
    });
    var exList = b.querySelector("#advExList");
    adv.extras.forEach(function (ex, idx) {
      var row = document.createElement("div");
      row.className = "scene-row";
      row.style.cssText = "flex-direction:column;align-items:stretch;gap:6px;margin-bottom:6px";
      row.innerHTML =
        '<div class="row" style="gap:4px;flex-wrap:wrap">' +
        '<select class="select" data-k="kind" style="width:105px;padding:5px 7px;font-size:12px">' +
        '<option value="box"' + (ex.kind === "box" ? " selected" : "") + '>Shape / Box</option>' +
        '<option value="image"' + (ex.kind === "image" ? " selected" : "") + '>Image</option>' +
        '<option value="text"' + (ex.kind === "text" ? " selected" : "") + '>Text Label</option>' +
        '</select>' +
        '<input type="number" class="input" data-k="x" value="' + esc(ex.x) + '" title="X%" style="width:48px;padding:5px">' +
        '<input type="number" class="input" data-k="y" value="' + esc(ex.y) + '" title="Y%" style="width:48px;padding:5px">' +
        '<input type="number" class="input" data-k="w" value="' + esc(ex.w) + '" title="W%" style="width:48px;padding:5px">' +
        '<input type="number" class="input" data-k="h" value="' + esc(ex.h) + '" title="H%" style="width:48px;padding:5px">' +
        '<button type="button" class="btn btn-small btn-danger" data-del="1">Del</button></div>' +
        (ex.kind === "image"
          ? '<select class="select" data-k="imageId" style="font-size:12px;padding:5px 7px"><option value="">-- Pick Image --</option>' + imgOpts.map(function (im) { return '<option value="' + esc(im.id) + '"' + (ex.imageId === im.id ? " selected" : "") + '>' + esc(im.label) + '</option>'; }).join("") + '</select>'
          : (ex.kind === "text" ? '<input class="input" data-k="text" value="' + esc(ex.text || "") + '" placeholder="Label text" style="font-size:12px;padding:5px 8px">' : '')) +
        '<input class="input" data-k="styleCode" value="' + esc(ex.styleCode || "") + '" placeholder="CSS style" style="font-size:12px;padding:5px 8px">';

      var imgSel = row.querySelector('select[data-k="imageId"]');
      if (imgSel) attachVisualPicker(imgSel, g0, { kind: "image", title: "Pick Decorative Image" });
      var cssInp = row.querySelector('input[data-k="styleCode"]');
      if (cssInp) attachCssHelper(cssInp);

      row.querySelectorAll("[data-k]").forEach(function (inp) {
        inp.addEventListener("change", function () {
          var k = inp.getAttribute("data-k");
          ex[k] = (k === "x" || k === "y" || k === "w" || k === "h") ? (Number(inp.value) || 0) : inp.value;
          if (k === "kind") renderBody();
        });
      });
      row.querySelector("[data-del]").addEventListener("click", function () { adv.extras.splice(idx, 1); renderBody(); });
      exList.appendChild(row);
    });
  }

  renderBody();
  showPopup({
    title: "Advanced Dialog Style — " + dialogId,
    body: b,
    wide: true,
    actions: [{
      label: "Save Advanced Style", kind: "primary", onClick: function () {
        var g2 = getDraft(gameId);
        var r2 = g2 && g2.assets && g2.assets.utils && (g2.assets.utils.dialogs || []).find(function (x) { return x.id === dialogId; });
        if (!r2) return;
        r2.advStyle = adv;
        putDraft(g2);
        closePopup();
        if (onSaved) onSaved();
        toast("Saved Advanced Dialog Style");
      }
    }]
  });
}
