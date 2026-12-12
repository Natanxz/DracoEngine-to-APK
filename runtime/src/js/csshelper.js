// Built-in Visual CSS Style Helper & Quick Builder for DracoEngine (Xenon v6.0).
// Helps non-coders style any CSS field visually (colors, radius, border, shadow, blur, opacity)
// while keeping full raw CSS editable for power users.

import { esc } from "./utils.js";
import { showPopup, closePopup } from "./ui.js";

var QUICK_SNIPPETS = [
  { label: "Glass", css: "background: rgba(12,14,16,0.72); backdrop-filter: blur(10px); border: 1px solid rgba(255,255,255,0.2);" },
  { label: "Rounded", css: "border-radius: 16px;" },
  { label: "Shadow", css: "box-shadow: 0 12px 32px rgba(0,0,0,0.65);" },
  { label: "Glow", css: "border: 1.5px solid var(--primary); box-shadow: 0 0 18px var(--primary-glow);" },
  { label: "Clean Dark", css: "background: #0d0f0e; border: 1px solid #2b2b2b; color: #ffffff;" }
];

function mergeCssSnippet(existing, snippet) {
  var raw = String(existing || "").trim();
  if (!raw) return "{ " + snippet + " }";
  if (raw.startsWith("{") && raw.endsWith("}")) {
    var inner = raw.slice(1, -1).trim();
    if (inner && !inner.endsWith(";")) inner += ";";
    return "{ " + (inner ? inner + " " : "") + snippet + " }";
  }
  return "{ " + raw + (raw.endsWith(";") ? " " : "; ") + snippet + " }";
}

export function openVisualCssBuilder(initialCss, onApply) {
  var b = document.createElement("div");
  b.innerHTML =
    '<div class="muted" style="margin-bottom:8px">Build clean CSS visually without memorizing syntax.</div>' +
    '<div class="dm-grid2">' +
    '<div class="field" style="margin:0"><label>Background Color</label><input type="color" id="cbBg" value="#101211"></div>' +
    '<div class="field" style="margin:0"><label>Text Color</label><input type="color" id="cbTx" value="#ffffff"></div>' +
    '</div>' +
    '<div class="dm-grid2" style="margin-top:8px">' +
    '<div class="field" style="margin:0"><label>Border Color</label><input type="color" id="cbBr" value="#f2f2f2"></div>' +
    '<div class="field" style="margin:0"><label>Border Width (px)</label><input type="number" min="0" max="10" class="input" id="cbBw" value="1"></div>' +
    '</div>' +
    '<div class="dm-grid2" style="margin-top:8px">' +
    '<div class="field" style="margin:0"><label>Corner Radius (px)</label><input type="range" id="cbRad" min="0" max="40" value="12"></div>' +
    '<div class="field" style="margin:0"><label>BG Opacity (%)</label><input type="range" id="cbOp" min="0" max="100" value="85"></div>' +
    '</div>' +
    '<div class="row" style="gap:10px;margin-top:8px;flex-wrap:wrap">' +
    '<label style="margin:0;font-size:12px"><input type="checkbox" id="cbBlur" checked> Frosted Blur</label>' +
    '<label style="margin:0;font-size:12px"><input type="checkbox" id="cbShad" checked> Drop Shadow</label>' +
    '</div>' +
    '<div id="cbPrev" style="margin-top:10px;padding:14px;text-align:center;font-weight:800">Live Style Preview</div>';

  function buildCode() {
    var bgHex = b.querySelector("#cbBg").value || "#101211";
    var txHex = b.querySelector("#cbTx").value || "#ffffff";
    var brHex = b.querySelector("#cbBr").value || "#f2f2f2";
    var bw = Math.max(0, Number(b.querySelector("#cbBw").value) || 0);
    var rad = Math.max(0, Number(b.querySelector("#cbRad").value) || 0);
    var op = Math.max(0, Math.min(100, Number(b.querySelector("#cbOp").value) || 85)) / 100;
    var r = parseInt(bgHex.slice(1, 3), 16) || 16;
    var g = parseInt(bgHex.slice(3, 5), 16) || 18;
    var bl = parseInt(bgHex.slice(5, 7), 16) || 17;
    var parts = [
      "background: rgba(" + r + "," + g + "," + bl + "," + op.toFixed(2) + ")",
      "color: " + txHex,
      "border-radius: " + rad + "px",
      bw > 0 ? ("border: " + bw + "px solid " + brHex) : "border: none"
    ];
    if (b.querySelector("#cbBlur").checked) parts.push("backdrop-filter: blur(10px)");
    if (b.querySelector("#cbShad").checked) parts.push("box-shadow: 0 12px 30px rgba(0,0,0,0.65)");
    return "{ " + parts.join("; ") + "; }";
  }

  function paintPrev() {
    var prev = b.querySelector("#cbPrev");
    if (!prev) return;
    var css = buildCode().slice(1, -1);
    prev.style.cssText = "margin-top:10px;padding:14px;text-align:center;font-weight:800;" + css;
  }
  b.querySelectorAll("input").forEach(function (inp) {
    inp.addEventListener("input", paintPrev);
    inp.addEventListener("change", paintPrev);
  });
  paintPrev();

  showPopup({
    title: "Visual CSS Style Builder",
    body: b,
    actions: [{
      label: "Apply Style", kind: "primary", onClick: function () {
        var out = buildCode();
        closePopup();
        if (onApply) onApply(out);
      }
    }]
  });
}

// Attach a compact, beginner-friendly Visual CSS Helper bar right beneath any CSS input/textarea.
export function attachCssHelper(inputEl) {
  if (!inputEl || !inputEl.parentNode || inputEl._cssHelperAttached) return;
  inputEl._cssHelperAttached = true;
  var bar = document.createElement("div");
  bar.className = "css-helper-bar";
  bar.innerHTML =
    '<button type="button" class="css-chip css-chip-main" data-builder="1">Visual Builder</button>' +
    QUICK_SNIPPETS.map(function (s, i) {
      return '<button type="button" class="css-chip" data-snip="' + i + '">+ ' + esc(s.label) + '</button>';
    }).join("") +
    '<button type="button" class="css-chip" data-clr="1">Clear</button>';

  bar.querySelector("[data-builder]").addEventListener("click", function () {
    openVisualCssBuilder(inputEl.value, function (css) {
      inputEl.value = css;
      inputEl.dispatchEvent(new Event("change", { bubbles: true }));
    });
  });
  bar.querySelectorAll("[data-snip]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var sn = QUICK_SNIPPETS[parseInt(btn.getAttribute("data-snip"), 10)];
      if (!sn) return;
      inputEl.value = mergeCssSnippet(inputEl.value, sn.css);
      inputEl.dispatchEvent(new Event("change", { bubbles: true }));
    });
  });
  bar.querySelector("[data-clr]").addEventListener("click", function () {
    inputEl.value = "";
    inputEl.dispatchEvent(new Event("change", { bubbles: true }));
  });
  inputEl.parentNode.insertBefore(bar, inputEl.nextSibling);
}
