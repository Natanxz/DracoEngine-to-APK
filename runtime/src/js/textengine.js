// Ren'Py-inspired rich dialogue parser and kinetic typewriter engine.
// Backward compatible with DracoEngine formatting (*bold*, _italic_, <color:...>, {{user}}, {{var:id}})
// and adds Ren'Py inline controls:
//   {w} / {w=0.6}     - mid-line pause in seconds (default 0.45s)
//   {nw}              - no-wait: auto-advance immediately once line finishes
//   {cps=30} / {/cps} - inline characters-per-second override
//   {fast}            - instant reveal from this point onward
//   {shake}...{/shake}- kinetic trembling text
//   {size=26}...{/size}- inline font-size span (clamped 10..64px)

import { esc } from "./utils.js";

function safeColorToken(raw) {
  var c = String(raw || "").trim();
  if (!c) return null;
  if (/^#[0-9a-fA-F]{3,8}$/.test(c)) return c;
  if (/^[a-zA-Z]{3,20}$/.test(c)) return c;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)$/.test(c)) return c;
  return null;
}

export function stripControlTags(raw) {
  return String(raw == null ? "" : raw)
    .replace(/\{(?:w(?:=\d+(?:\.\d+)?)?|nw|fast|cps=\d+(?:\.\d+)?|\/cps|shake|\/shake|size=\d+|\/size|b|\/b|i|\/i)\}/gi, "");
}

export function parseDialogueTimeline(resolvedText) {
  var src = String(resolvedText == null ? "" : resolvedText).replace(/\r\n?/g, "\n");
  var tokens = [];
  var noWait = false;

  var bold = false;
  var italic = false;
  var shake = false;
  var colorStack = [];
  var sizeStack = [];
  var cpsStack = [];

  var i = 0;
  var n = src.length;

  function curStyle() {
    return {
      bold: bold,
      italic: italic,
      shake: shake,
      color: colorStack.length ? colorStack[colorStack.length - 1] : null,
      size: sizeStack.length ? sizeStack[sizeStack.length - 1] : null,
      cps: cpsStack.length ? cpsStack[cpsStack.length - 1] : null
    };
  }

  while (i < n) {
    var ch = src[i];

    if (ch === "\n") {
      tokens.push({ kind: "br" });
      i++;
      continue;
    }

    if (ch === "{") {
      var closeCurly = src.indexOf("}", i + 1);
      if (closeCurly > i + 1 && closeCurly - i <= 24) {
        var inner = src.slice(i + 1, closeCurly).trim();
        var lower = inner.toLowerCase();
        if (lower === "nw") { noWait = true; i = closeCurly + 1; continue; }
        if (lower === "fast") { cpsStack.push(9999); i = closeCurly + 1; continue; }
        if (lower === "w" || /^w=\d+(?:\.\d+)?$/.test(lower)) {
          var wSec = lower === "w" ? 0.45 : Math.max(0.05, Math.min(10, parseFloat(lower.slice(2)) || 0.45));
          tokens.push({ kind: "wait", secs: wSec });
          i = closeCurly + 1;
          continue;
        }
        if (/^cps=\d+(?:\.\d+)?$/.test(lower)) {
          var cVal = Math.max(2, Math.min(500, parseFloat(lower.slice(4)) || 40));
          cpsStack.push(cVal);
          i = closeCurly + 1;
          continue;
        }
        if (lower === "/cps") { if (cpsStack.length) cpsStack.pop(); i = closeCurly + 1; continue; }
        if (lower === "shake") { shake = true; i = closeCurly + 1; continue; }
        if (lower === "/shake") { shake = false; i = closeCurly + 1; continue; }
        if (/^size=\d+$/.test(lower)) {
          var sz = Math.max(10, Math.min(64, parseInt(lower.slice(5), 10) || 20));
          sizeStack.push(sz);
          i = closeCurly + 1;
          continue;
        }
        if (lower === "/size") { if (sizeStack.length) sizeStack.pop(); i = closeCurly + 1; continue; }
        if (lower === "b") { bold = true; i = closeCurly + 1; continue; }
        if (lower === "/b") { bold = false; i = closeCurly + 1; continue; }
        if (lower === "i") { italic = true; i = closeCurly + 1; continue; }
        if (lower === "/i") { italic = false; i = closeCurly + 1; continue; }
      }
    }

    if (ch === "<") {
      var closeAng = src.indexOf(">", i + 1);
      if (closeAng > i + 1 && closeAng - i <= 48) {
        var tagBody = src.slice(i + 1, closeAng).trim();
        var mCol = tagBody.match(/^color\s*[:=]\s*(.+)$/i);
        if (mCol) {
          var sc = safeColorToken(mCol[1]);
          if (sc) { colorStack.push(sc); i = closeAng + 1; continue; }
        }
        if (/^\/\s*color$/i.test(tagBody)) {
          if (colorStack.length) colorStack.pop();
          i = closeAng + 1;
          continue;
        }
      }
    }

    if (ch === "*" && src[i + 1] !== " " && src[i + 1] !== "\n") {
      var nextStar = src.indexOf("*", i + 1);
      if (bold) { bold = false; i++; continue; }
      else if (nextStar > i + 1 && src.slice(i + 1, nextStar).indexOf("\n") < 0) { bold = true; i++; continue; }
    }
    if (ch === "_" && src[i + 1] !== " " && src[i + 1] !== "\n") {
      var nextUnder = src.indexOf("_", i + 1);
      if (italic) { italic = false; i++; continue; }
      else if (nextUnder > i + 1 && src.slice(i + 1, nextUnder).indexOf("\n") < 0) { italic = true; i++; continue; }
    }

    tokens.push({ kind: "char", ch: ch, style: curStyle() });
    i++;
  }

  return { tokens: tokens, noWait: noWait };
}

function sameStyle(a, b) {
  if (!a || !b) return false;
  return a.bold === b.bold && a.italic === b.italic && a.shake === b.shake &&
    a.color === b.color && a.size === b.size;
}

function wrapStyledRun(text, style) {
  var html = esc(text);
  if (!style) return html;
  if (style.bold) html = "<strong>" + html + "</strong>";
  if (style.italic) html = "<em>" + html + "</em>";
  var attrs = [];
  var css = "";
  if (style.color) css += "color:" + style.color + ";";
  if (style.size) css += "font-size:" + style.size + "px;line-height:1.25;";
  if (style.shake) attrs.push('class="vn-kinetic-shake"');
  if (css) attrs.push('style="' + css + '"');
  if (attrs.length) {
    html = "<span " + attrs.join(" ") + ">" + html + "</span>";
  }
  return html;
}

export function renderTimelineHTML(timeline, charLimit) {
  var toks = (timeline && timeline.tokens) || [];
  var limit = typeof charLimit === "number" ? charLimit : Infinity;
  var out = [];
  var runText = "";
  var runStyle = null;
  var visible = 0;

  function flush() {
    if (!runText) return;
    out.push(wrapStyledRun(runText, runStyle));
    runText = "";
    runStyle = null;
  }

  for (var i = 0; i < toks.length; i++) {
    var t = toks[i];
    if (t.kind === "wait") continue;
    if (t.kind === "br") {
      if (visible >= limit) break;
      flush();
      out.push("<br>");
      continue;
    }
    if (t.kind === "char") {
      if (visible >= limit) break;
      visible++;
      if (runStyle && sameStyle(runStyle, t.style) && !t.style.shake) {
        runText += t.ch;
      } else {
        flush();
        runText = t.ch;
        runStyle = t.style;
      }
    }
  }
  flush();
  return out.join("");
}

export function renderRichDialogueFull(resolvedText) {
  var tl = parseDialogueTimeline(resolvedText);
  return {
    html: renderTimelineHTML(tl, Infinity),
    noWait: tl.noWait,
    hasControls: tl.noWait || tl.tokens.some(function (t) { return t.kind === "wait" || (t.style && t.style.cps); })
  };
}

// Run a tag-aware typewriter on `el` with support for {w=N}, {cps=N}, {fast}, {nw},
// and optional character voice blip callback.
// Safe even if called right before `el` is attached to the DOM (defers DOM-connected check
// until after the first async timer tick).
export function runRichTypewriter(el, resolvedText, opts) {
  opts = opts || {};
  var tl = parseDialogueTimeline(resolvedText);
  var fullHTML = renderTimelineHTML(tl, Infinity);
  var baseCps = Math.max(5, Number(opts.cps || 42));
  var onBlip = typeof opts.onBlip === "function" ? opts.onBlip : null;
  var onDone = typeof opts.onDone === "function" ? opts.onDone : null;

  var steps = [];
  var visCount = 0;
  for (var i = 0; i < tl.tokens.length; i++) {
    var t = tl.tokens[i];
    if (t.kind === "wait") {
      steps.push({ kind: "wait", secs: t.secs });
    } else if (t.kind === "char") {
      visCount++;
      steps.push({ kind: "char", vis: visCount, ch: t.ch, cps: (t.style && t.style.cps) || null });
    }
  }

  var done = false;
  var timer = null;
  var stepIdx = 0;
  var asyncTicks = 0;

  function complete(fromFinish) {
    if (done) return;
    done = true;
    if (timer) { clearTimeout(timer); timer = null; }
    try { el.innerHTML = fullHTML; } catch (e) {}
    if (onDone) {
      try { onDone({ noWait: tl.noWait && !fromFinish }); } catch (e) {}
    }
  }

  if (opts.instant || !steps.length) {
    complete(false);
    return {
      finish: function () { complete(true); },
      stop: function () { done = true; if (timer) { clearTimeout(timer); timer = null; } },
      isDone: function () { return true; },
      noWait: tl.noWait
    };
  }

  try { el.innerHTML = ""; } catch (e) {}

  function tick() {
    if (done) return;
    // Only abort for detached DOM after at least 1 async tick so calling before appendChild never hides text
    if (asyncTicks > 0 && !el.isConnected && !document.body.contains(el)) {
      done = true;
      timer = null;
      return;
    }
    asyncTicks++;
    if (stepIdx >= steps.length) {
      complete(false);
      return;
    }
    var st = steps[stepIdx++];
    if (st.kind === "wait") {
      timer = setTimeout(tick, Math.round(st.secs * 1000));
      return;
    }

    var cps = st.cps || baseCps;
    if (cps >= 9000) {
      var lastVis = st.vis;
      while (stepIdx < steps.length && steps[stepIdx].kind === "char" && (steps[stepIdx].cps || baseCps) >= 9000) {
        lastVis = steps[stepIdx].vis;
        stepIdx++;
      }
      try { el.innerHTML = renderTimelineHTML(tl, lastVis); } catch (e) {}
      timer = setTimeout(tick, 16);
      return;
    }

    try { el.innerHTML = renderTimelineHTML(tl, st.vis); } catch (e) {}
    if (onBlip && st.ch && !/\s/.test(st.ch)) {
      try { onBlip(st.ch.charCodeAt(0)); } catch (e) {}
    }

    var delayMs = Math.max(12, Math.round(1000 / cps));
    if (st.ch === "." || st.ch === "!" || st.ch === "?") delayMs = Math.min(260, delayMs * 3);
    else if (st.ch === "," || st.ch === ";") delayMs = Math.min(160, delayMs * 2);

    timer = setTimeout(tick, delayMs);
  }

  tick();

  return {
    finish: function () { complete(true); },
    stop: function () {
      done = true;
      if (timer) { clearTimeout(timer); timer = null; }
    },
    isDone: function () { return done; },
    noWait: tl.noWait
  };
}
