// Visual Asset Picker Stacked Modal for DracoEngine Studio (vXe 1.0 — Resurrection).
// Opens as an independent high-z-index modal so it NEVER closes or destroys parent popups
// (such as Add/Edit Inventory Item, Map Location, or Element editors).

import { esc, assetSrc, assetIsVideo } from "./utils.js";

function collectItems(game, opts, activeCharFilter) {
  var items = [];
  var a = (game && game.assets) || {};
  var u = a.utils || {};
  var kind = opts.kind || "image";

  if (kind === "background") {
    (a.backgrounds || []).forEach(function (bg) {
      items.push({ id: bg.id, label: bg.id, src: assetSrc(bg), isVideo: assetIsVideo(bg, assetSrc(bg)), sub: "Background" });
    });
  } else if (kind === "character") {
    (a.characters || []).forEach(function (ch) {
      var first = (ch.items && ch.items[0]) ? assetSrc(ch.items[0]) : null;
      items.push({ id: ch.id, label: ch.name || ch.id, src: first, sub: (ch.items || []).length + " poses" });
    });
  } else if (kind === "pose") {
    var chars = a.characters || [];
    var filterCid = opts.charId || activeCharFilter || "";
    if (filterCid) {
      chars = chars.filter(function (c) { return c.id === filterCid; });
    }
    chars.forEach(function (ch) {
      (ch.items || []).forEach(function (it) {
        items.push({ id: it.id, label: it.id, src: assetSrc(it), sub: ch.name || ch.id });
      });
    });
  } else if (kind === "sound") {
    (u.sounds || []).forEach(function (s) {
      items.push({ id: s.id, label: s.id, src: null, isAudio: true, sub: "Audio" });
    });
  } else if (kind === "dialog" || kind === "button") {
    var arr = kind === "dialog" ? (u.dialogs || []) : (u.buttons || []);
    arr.forEach(function (x) {
      items.push({ id: x.id, label: x.id, src: assetSrc(x), sub: kind === "dialog" ? "Dialog Style" : "Button Style" });
    });
  } else {
    (a.backgrounds || []).forEach(function (bg) {
      items.push({ id: bg.id, label: bg.id, src: assetSrc(bg), sub: "Background" });
    });
    (u.misc || []).forEach(function (m) {
      items.push({ id: m.id, label: m.id, src: assetSrc(m), sub: "Misc" });
    });
    (a.characters || []).forEach(function (ch) {
      (ch.items || []).forEach(function (it) {
        items.push({ id: it.id, label: it.id, src: assetSrc(it), sub: ch.name || ch.id });
      });
    });
  }
  return items;
}

export function openAssetPickerPopup(game, opts) {
  opts = opts || {};
  document.querySelectorAll(".ap-stacked-overlay").forEach(function (e) { e.remove(); });

  var chars = (game && game.assets && game.assets.characters) || [];
  var activeChar = opts.charId || "";

  var overlay = document.createElement("div");
  overlay.className = "popup-overlay ap-stacked-overlay";
  overlay.setAttribute("data-open", "true");
  overlay.style.cssText = "position:fixed;inset:0;z-index:10060;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,0.74);backdrop-filter:blur(6px)";

  var box = document.createElement("div");
  box.className = "popup popup-wide";
  box.style.cssText = "width:min(680px,94vw);max-height:86vh;display:flex;flex-direction:column;overflow:hidden";

  var charBarHtml = "";
  if (opts.kind === "pose" && !opts.charId && chars.length > 0) {
    charBarHtml =
      '<div class="ap-char-tabs" id="apCharTabs">' +
      '<button type="button" class="css-chip css-chip-main" data-cid="">All Characters</button>' +
      chars.map(function (c) {
        return '<button type="button" class="css-chip" data-cid="' + esc(c.id) + '">' + esc(c.name || c.id) + ' (' + (c.items || []).length + ')</button>';
      }).join("") +
      '</div>';
  }

  box.innerHTML =
    '<div class="popup-head" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 16px;border-bottom:1px solid var(--line-soft)">' +
      '<h3 style="margin:0;font-size:15px">' + esc(opts.title || "Select Asset") + '</h3>' +
      '<button type="button" class="btn btn-small" id="apCloseBtn">Close</button>' +
    '</div>' +
    '<div class="popup-body" style="padding:14px 16px;overflow-y:auto;flex:1;min-height:0">' +
      '<div class="row" style="gap:6px;margin-bottom:8px">' +
      '<input class="input grow" id="apSearch" placeholder="Search assets..." style="padding:8px 10px;font-size:13px">' +
      (opts.allowEmpty !== false ? '<button type="button" class="btn btn-small" id="apClear">None / Clear</button>' : '') +
      '</div>' +
      charBarHtml +
      '<div class="ap-grid" id="apGrid"></div>' +
    '</div>';

  function dismiss() {
    document.removeEventListener("keydown", onEsc);
    overlay.remove();
  }
  function onEsc(ev) {
    if (ev.key === "Escape") { ev.stopPropagation(); dismiss(); }
  }
  document.addEventListener("keydown", onEsc);
  overlay.addEventListener("click", function (ev) { if (ev.target === overlay) dismiss(); });
  box.querySelector("#apCloseBtn").addEventListener("click", dismiss);

  var grid = box.querySelector("#apGrid");
  function paint(q) {
    grid.innerHTML = "";
    var items = collectItems(game, opts, activeChar);
    var query = String(q || "").trim().toLowerCase();
    var shown = items.filter(function (it) {
      return !query || it.id.toLowerCase().indexOf(query) >= 0 || it.label.toLowerCase().indexOf(query) >= 0 || (it.sub && it.sub.toLowerCase().indexOf(query) >= 0);
    });
    if (!shown.length) {
      grid.innerHTML = '<div class="empty-note" style="grid-column:1/-1">No matching assets found.</div>';
      return;
    }
    shown.forEach(function (it) {
      var tile = document.createElement("button");
      tile.type = "button";
      tile.className = "ap-tile" + (opts.currentId === it.id ? " ap-tile-active" : "");
      var media = "";
      if (it.src) {
        media = it.isVideo
          ? '<video src="' + esc(it.src) + '" muted playsinline></video>'
          : '<img src="' + esc(it.src) + '" loading="lazy" alt="">';
      } else if (it.isAudio) {
        media = '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M12 3v10.55A4 4 0 1014 17V7h4V3h-6z" fill="currentColor"/></svg>';
      } else {
        media = '<span class="muted" style="font-size:11px">Style</span>';
      }
      tile.innerHTML =
        '<div class="ap-media">' + media + '</div>' +
        '<div class="ap-name">' + esc(it.label) + '</div>' +
        '<div class="ap-sub">' + esc(it.sub || "") + '</div>';
      tile.addEventListener("click", function () {
        dismiss();
        if (opts.onPick) opts.onPick(it.id);
      });
      grid.appendChild(tile);
    });
  }
  paint("");

  box.querySelectorAll("#apCharTabs [data-cid]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      activeChar = btn.getAttribute("data-cid") || "";
      box.querySelectorAll("#apCharTabs [data-cid]").forEach(function (x) { x.classList.toggle("css-chip-main", x === btn); });
      paint(box.querySelector("#apSearch").value);
    });
  });
  box.querySelector("#apSearch").addEventListener("input", function (e) { paint(e.target.value); });
  var clr = box.querySelector("#apClear");
  if (clr) clr.addEventListener("click", function () { dismiss(); if (opts.onPick) opts.onPick(""); });

  overlay.appendChild(box);
  document.body.appendChild(overlay);
}

export function attachVisualPicker(selectEl, game, opts) {
  if (!selectEl || !selectEl.parentNode || selectEl._apAttached) return;
  selectEl._apAttached = true;
  selectEl.style.display = "none";

  var btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn btn-small ap-trigger-btn";
  btn.style.cssText = "width:100%;justify-content:space-between;text-align:left;padding:9px 12px";

  function syncLabel() {
    var val = selectEl.value || "";
    var opt = selectEl.options && selectEl.selectedIndex >= 0 ? selectEl.options[selectEl.selectedIndex] : null;
    var txt = (opt && opt.textContent) || val || "Select Asset...";
    btn.innerHTML = '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(txt) + '</span><span class="muted" style="font-size:11px;flex:none">Pick</span>';
  }
  syncLabel();

  btn.addEventListener("click", function (ev) {
    ev.preventDefault();
    ev.stopPropagation();
    openAssetPickerPopup(typeof game === "function" ? game() : game, Object.assign({}, opts, {
      currentId: selectEl.value || "",
      onPick: function (id) {
        selectEl.value = id;
        syncLabel();
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }));
  });
  selectEl.addEventListener("change", syncLabel);
  selectEl.parentNode.insertBefore(btn, selectEl.nextSibling);
}
