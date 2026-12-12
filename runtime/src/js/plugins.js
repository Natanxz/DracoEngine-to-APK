// Custom Global CSS & JavaScript Plugin Engine for DracoEngine Xenon v3.5.
// Makes the entire Visual Novel player 100% customizable: everything built-in is a template
// that creators can restyle with Global CSS or extend/animate/override with JavaScript
// via the Draco lifecycle API (Draco.on("boot"|"scene"|"dialog"|"options"|"action"|"exit", fn)).
// 100% optional per game (off by default).

import { esc } from "./utils.js";
import { toast } from "./ui.js";

var CUSTOM_CSS_STYLE_ID = "dracoGameCustomCss";
var RUNTIME_CSS_STYLE_ID = "dracoGameRuntimeCss";

export function ensureCustomCodeShape(game) {
  if (!game) return { enabled: false, css: "", js: "" };
  if (!game.customCode || typeof game.customCode !== "object") {
    game.customCode = { enabled: false, css: "", js: "" };
  }
  if (typeof game.customCode.css !== "string") game.customCode.css = "";
  if (typeof game.customCode.js !== "string") game.customCode.js = "";
  game.customCode.enabled = !!game.customCode.enabled;
  return game.customCode;
}

export function injectGameCustomCss(game) {
  removeGameCustomCss();
  if (!game) return;
  var cc = ensureCustomCodeShape(game);
  if (!cc.css || !cc.css.trim()) return;
  try {
    var st = document.createElement("style");
    st.id = CUSTOM_CSS_STYLE_ID;
    st.textContent = cc.css;
    document.head.appendChild(st);
  } catch (e) {}
}

export function removeGameCustomCss() {
  try {
    var el = document.getElementById(CUSTOM_CSS_STYLE_ID);
    if (el) el.remove();
    var rt = document.getElementById(RUNTIME_CSS_STYLE_ID);
    if (rt) rt.remove();
  } catch (e) {}
}

export function createDracoRuntimeApi(ctx) {
  var hooks = { boot: [], scene: [], dialog: [], options: [], action: [], exit: [] };
  var timers = [];

  var api = {
    game: ctx.game,
    session: ctx.session,
    get stage() { return document.getElementById("plStage"); },
    get canvas() {
      var st = document.getElementById("plStage");
      return st ? st.querySelector(".vn-stage-canvas") : null;
    },
    get vars() { return (ctx.session && ctx.session.vars) || {}; },
    getVar: function (id) { return ctx.getVar ? ctx.getVar(id) : undefined; },
    setVar: function (id, val) { if (ctx.setVar) ctx.setVar(id, val); },
    jump: function (sceneId, dlgIdx) { if (ctx.jump) ctx.jump(sceneId, dlgIdx); },
    showOptions: function (groupId) { if (ctx.showOptions) ctx.showOptions(groupId); },
    action: function (name, value) { if (ctx.execAction) ctx.execAction({ action: name, value: value != null ? String(value) : "" }); },
    notify: function (msg, isErr) { try { toast(String(msg || ""), !!isErr); } catch (e) {} },
    banner: function (title, sub) { if (ctx.banner) ctx.banner(title, sub); },
    css: function (cssText) {
      try {
        var el = document.getElementById(RUNTIME_CSS_STYLE_ID);
        if (!el) {
          el = document.createElement("style");
          el.id = RUNTIME_CSS_STYLE_ID;
          document.head.appendChild(el);
        }
        el.textContent = String(cssText || "");
      } catch (e) {}
    },
    setTimeout: function (fn, ms) {
      var id = window.setTimeout(fn, ms);
      timers.push({ type: "t", id: id });
      return id;
    },
    setInterval: function (fn, ms) {
      var id = window.setInterval(fn, ms);
      timers.push({ type: "i", id: id });
      return id;
    },
    on: function (name, fn) {
      if (typeof fn !== "function") return;
      if (!hooks[name]) hooks[name] = [];
      hooks[name].push(fn);
    },
    emit: function (name, payload) {
      var list = hooks[name];
      if (!list || !list.length) return;
      for (var i = 0; i < list.length; i++) {
        try { list[i](payload || {}); } catch (err) {
          try { console.error("[DracoJS hook:" + name + "]", err); } catch (e2) {}
        }
      }
    },
    runInline: function (codeStr) {
      var src = String(codeStr || "").trim();
      if (!src) return;
      try {
        var fn = new Function("Draco", src);
        fn(api);
      } catch (err) {
        try { console.error("[DracoJS run_js]", err); } catch (e2) {}
        try { toast("JS error: " + (err && err.message ? err.message : "check console"), true); } catch (e3) {}
      }
    },
    destroy: function () {
      api.emit("exit", {});
      timers.forEach(function (t) {
        try {
          if (t.type === "t") clearTimeout(t.id);
          else clearInterval(t.id);
        } catch (e) {}
      });
      timers = [];
      hooks = { boot: [], scene: [], dialog: [], options: [], action: [], exit: [] };
      removeGameCustomCss();
    }
  };

  var cc = ensureCustomCodeShape(ctx.game);
  injectGameCustomCss(ctx.game);
  if (cc.enabled && cc.js && cc.js.trim()) {
    try {
      var runner = new Function("Draco", cc.js);
      runner(api);
    } catch (err) {
      try { console.error("[DracoJS boot]", err); } catch (e2) {}
      try { toast("Custom JS error: " + (err && err.message ? err.message : "syntax error"), true); } catch (e3) {}
    }
  }
  return api;
}

// ---- Starter Templates for Studio Code Tab ----
var CSS_TEMPLATES = [
  {
    name: "Animated Glowing Dialog",
    code:
      "/* Animated entrance & subtle glow on the dialog box */\n" +
      ".player-dialog {\n" +
      "  animation: customDlgIn 0.28s cubic-bezier(0.22, 1, 0.36, 1);\n" +
      "  box-shadow: 0 0 28px color-mix(in srgb, var(--primary) 35%, transparent), 0 14px 40px rgba(0,0,0,0.75);\n" +
      "}\n" +
      "@keyframes customDlgIn {\n" +
      "  from { transform: translateY(14px); opacity: 0; }\n" +
      "  to { transform: translateY(0); opacity: 1; }\n" +
      "}\n"
  },
  {
    name: "Character Idle Breathing",
    code:
      "/* Gentle idle breathing motion for all standing sprites */\n" +
      ".player-chars img {\n" +
      "  animation: charBreath 3.8s ease-in-out infinite;\n" +
      "}\n" +
      "@keyframes charBreath {\n" +
      "  0%, 100% { transform: translateY(0); }\n" +
      "  50% { transform: translateY(-4px); }\n" +
      "}\n"
  },
  {
    name: "Glassmorphism Frosted UI",
    code:
      "/* Frosted glass dialog box & choice buttons */\n" +
      ".player-dialog, .player-options button {\n" +
      "  background: rgba(12, 14, 16, 0.72) !important;\n" +
      "  backdrop-filter: blur(12px);\n" +
      "  border: 1px solid rgba(255, 255, 255, 0.24) !important;\n" +
      "  color: #f5f5f5 !important;\n" +
      "}\n"
  },
  {
    name: "Retro CRT Scanlines",
    code:
      "/* Subtle CRT scanline overlay across the 16:9 stage */\n" +
      ".vn-stage-canvas::after {\n" +
      "  content: '';\n" +
      "  position: absolute;\n" +
      "  inset: 0;\n" +
      "  pointer-events: none;\n" +
      "  z-index: 40;\n" +
      "  background: repeating-linear-gradient(0deg, rgba(0,0,0,0.14) 0px, rgba(0,0,0,0.14) 1px, transparent 1px, transparent 3px);\n" +
      "}\n"
  }
];

var JS_TEMPLATES = [
  {
    name: "Animate Dialog Per Speaker",
    code:
      "// Animate the dialog box whenever a new line renders\n" +
      "Draco.on('dialog', function (ev) {\n" +
      "  if (!ev.box) return;\n" +
      "  ev.box.style.transition = 'transform 0.22s ease, opacity 0.22s ease';\n" +
      "  ev.box.style.transform = 'translateY(8px)';\n" +
      "  ev.box.style.opacity = '0.85';\n" +
      "  requestAnimationFrame(function () {\n" +
      "    ev.box.style.transform = 'translateY(0)';\n" +
      "    ev.box.style.opacity = '1';\n" +
      "  });\n" +
      "});\n"
  },
  {
    name: "Custom Floating Stat HUD",
    code:
      "// Render a live custom HUD badge synced with a variable (e.g. 'hp')\n" +
      "Draco.on('scene', function (ev) {\n" +
      "  if (!ev.canvas) return;\n" +
      "  var old = ev.canvas.querySelector('#myCustomHud');\n" +
      "  if (old) old.remove();\n" +
      "  var hud = document.createElement('div');\n" +
      "  hud.id = 'myCustomHud';\n" +
      "  hud.style.cssText = 'position:absolute;top:16px;right:18px;z-index:15;padding:6px 14px;border-radius:999px;background:rgba(0,0,0,0.78);border:1px solid var(--primary);color:#fff;font-weight:800;font-size:13px;pointer-events:none;';\n" +
      "  hud.textContent = 'HP: ' + (Draco.getVar('hp') ?? 100);\n" +
      "  ev.canvas.appendChild(hud);\n" +
      "});\n"
  },
  {
    name: "Custom run_js Function",
    code:
      "// Define reusable helpers you can call from any Dialog/Option via the run_js action!\n" +
      "// Example in run_js value: Draco.emit('action', { name: 'celebrate' })\n" +
      "Draco.on('action', function (payload) {\n" +
      "  if (payload && payload.name === 'celebrate') {\n" +
      "    Draco.banner('Special Event!', 'Triggered from Custom JavaScript');\n" +
      "    Draco.action('stage_fx', 'flash');\n" +
      "  }\n" +
      "});\n"
  }
];

export function renderCodeTab(body, getGame, saveAndRefresh, dropdownFn) {
  var g = getGame();
  if (!g) return;
  var cc = ensureCustomCodeShape(g);

  var info = document.createElement("div");
  info.className = "muted";
  info.style.marginBottom = "10px";
  info.innerHTML = "Everything in DracoEngine is a customizable template. Use optional <b>Global CSS</b> to restyle or animate any element, and optional <b>Custom JavaScript</b> to hook into scenes, dialogues, choices, or build custom mechanics.";
  body.appendChild(info);

  // 1. Custom Global CSS section
  var cssDd = dropdownFn("Global Custom CSS (Optional)", true, "codeCss");
  cssDd.body.innerHTML =
    '<div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">' +
    '<select class="select grow" id="ccCssTpl" style="font-size:12px;padding:6px 8px"><option value="">+ Insert CSS Template...</option>' +
    CSS_TEMPLATES.map(function (t, i) { return '<option value="' + i + '">' + esc(t.name) + '</option>'; }).join("") +
    '</select>' +
    '<button type="button" class="btn btn-small" id="ccCssPreview">Preview CSS</button></div>' +
    '<textarea class="textarea" id="ccCssArea" spellcheck="false" style="min-height:150px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px" placeholder="/* Override .player-dialog, .player-options button, .player-chars img, @keyframes... */">' + esc(cc.css || "") + '</textarea>';

  cssDd.body.querySelector("#ccCssTpl").addEventListener("change", function (e) {
    var idx = parseInt(e.target.value, 10);
    if (!isFinite(idx) || !CSS_TEMPLATES[idx]) return;
    var area = cssDd.body.querySelector("#ccCssArea");
    area.value = (area.value ? area.value + "\n" : "") + CSS_TEMPLATES[idx].code;
    e.target.value = "";
    var gg = getGame();
    ensureCustomCodeShape(gg).css = area.value;
    injectGameCustomCss(gg);
    saveAndRefresh(gg, true);
    toast("Inserted CSS template");
  });
  cssDd.body.querySelector("#ccCssArea").addEventListener("change", function (e) {
    var gg = getGame();
    ensureCustomCodeShape(gg).css = e.target.value;
    injectGameCustomCss(gg);
    saveAndRefresh(gg, true);
  });
  cssDd.body.querySelector("#ccCssPreview").addEventListener("click", function () {
    var gg = getGame();
    ensureCustomCodeShape(gg).css = cssDd.body.querySelector("#ccCssArea").value;
    injectGameCustomCss(gg);
    saveAndRefresh(gg, true);
    toast("Global CSS applied to preview");
  });
  body.appendChild(cssDd.root);

  // 2. Custom JavaScript section
  var jsDd = dropdownFn("Custom JavaScript Engine (Optional)", true, "codeJs");
  jsDd.body.innerHTML =
    '<div class="row" style="margin-bottom:8px">' +
    '<div class="toggle" id="ccJsEnable" data-on="' + String(!!cc.enabled) + '"><div class="toggle-dot"></div></div>' +
    '<span class="muted grow">' + (cc.enabled ? "Custom JS Enabled (runs in Player)" : "Custom JS Off (template mode only)") + '</span>' +
    '<button type="button" class="btn btn-small" id="ccJsCheck">Check Syntax</button>' +
    '</div>' +
    '<div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">' +
    '<select class="select grow" id="ccJsTpl" style="font-size:12px;padding:6px 8px"><option value="">+ Insert JS Template...</option>' +
    JS_TEMPLATES.map(function (t, i) { return '<option value="' + i + '">' + esc(t.name) + '</option>'; }).join("") +
    '</select></div>' +
    '<textarea class="textarea" id="ccJsArea" spellcheck="false" style="min-height:175px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px" placeholder="// Use Draco.on(\'dialog\', ({ box, dialog }) => { ... })">' + esc(cc.js || "") + '</textarea>' +
    '<details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;font-weight:800;color:var(--primary)">Draco JS API Reference</summary>' +
    '<div class="muted" style="font-size:11.5px;line-height:1.6;padding-top:6px">' +
    '<code>Draco.on("boot"|"scene"|"dialog"|"options"|"action"|"exit", fn)</code><br>' +
    '<code>Draco.getVar(id)</code> / <code>Draco.setVar(id, val)</code><br>' +
    '<code>Draco.jump(sceneId, dlgIdx)</code> / <code>Draco.showOptions(groupId)</code><br>' +
    '<code>Draco.action("stage_fx", "shake")</code> (run any of 46+ built-in actions)<br>' +
    '<code>Draco.css(".player-dialog { ... }")</code> / <code>Draco.banner(title, sub)</code><br>' +
    '<code>Draco.stage</code> / <code>Draco.canvas</code> / <code>Draco.setTimeout(fn, ms)</code><br>' +
    'Also trigger inline JS from any Dialog/Option/UI using the <code>run_js</code> action!' +
    '</div></details>';

  jsDd.body.querySelector("#ccJsEnable").addEventListener("click", function () {
    var gg = getGame();
    var c2 = ensureCustomCodeShape(gg);
    c2.enabled = !c2.enabled;
    saveAndRefresh(gg);
  });
  jsDd.body.querySelector("#ccJsTpl").addEventListener("change", function (e) {
    var idx = parseInt(e.target.value, 10);
    if (!isFinite(idx) || !JS_TEMPLATES[idx]) return;
    var area = jsDd.body.querySelector("#ccJsArea");
    area.value = (area.value ? area.value + "\n" : "") + JS_TEMPLATES[idx].code;
    e.target.value = "";
    var gg = getGame();
    var c2 = ensureCustomCodeShape(gg);
    c2.js = area.value;
    c2.enabled = true;
    saveAndRefresh(gg);
    toast("Inserted JS template & enabled Custom JS");
  });
  jsDd.body.querySelector("#ccJsArea").addEventListener("change", function (e) {
    var gg = getGame();
    ensureCustomCodeShape(gg).js = e.target.value;
    saveAndRefresh(gg, true);
  });
  jsDd.body.querySelector("#ccJsCheck").addEventListener("click", function () {
    var src = jsDd.body.querySelector("#ccJsArea").value;
    try {
      new Function("Draco", src);
      toast("JavaScript syntax OK!");
    } catch (err) {
      toast("Syntax Error: " + (err && err.message ? err.message : "Invalid JS"), true);
    }
  });
  body.appendChild(jsDd.root);
}
