import { esc } from "./utils.js";
var popupOverlay = null;
var popupBox = null;
var fsOverlay = null;
var fsBox = null;
var fsToasts = null;
var tipBubble = null;
var tipBubbleFor = null;
export function initUI() {
  popupOverlay = document.getElementById("popupOverlay");
  popupBox = document.getElementById("popupBox");
  if (popupOverlay) popupOverlay.addEventListener("click", function (e) { if (e.target === popupOverlay) closePopup(); });
}
function fullscreenEl() {
  try { return document.fullscreenElement || null; }
  catch (e) { return null; }
}
function containers() {
  var fsEl = fullscreenEl();
  if (fsEl && fsEl.nodeType === 1) {
    if (!fsOverlay || fsOverlay.parentNode !== fsEl) {
      fsOverlay = document.createElement("div");
      fsOverlay.className = "popup-overlay";
      fsOverlay.setAttribute("data-open", "false");
      fsOverlay.innerHTML = '<div class="popup" role="dialog"></div>';
      (function (ov) { ov.addEventListener("click", function (e) { if (e.target === ov) closePopup(); }); })(fsOverlay);
      fsEl.appendChild(fsOverlay);
      fsBox = fsOverlay.firstChild;
    }
    return { overlay: fsOverlay, box: fsBox };
  }
  return { overlay: popupOverlay, box: popupBox };
}
function toastParent() {
  var fsEl = fullscreenEl();
  if (fsEl && fsEl.nodeType === 1) {
    if (!fsToasts || fsToasts.parentNode !== fsEl) {
      fsToasts = document.createElement("div");
      fsToasts.className = "toast-wrap";
      fsEl.appendChild(fsToasts);
    }
    return fsToasts;
  }
  return document.getElementById("toastWrap");
}
export function showPopup(opts) {
  var c = containers();
  if (!c.overlay || !c.box) return { body: null, close: closePopup };
  var box = c.box;
  var overlay = c.overlay;
  var title = opts.title || "";
  var wide = !!opts.wide;
  box.classList.toggle("popup-wide", wide);
  box.classList.toggle("popup-mini", !!opts.mini);
  box.classList.toggle("popup-scroll-all", !!opts.scrollAll);
  box.innerHTML = "";
  if (opts.noHead) {
    var x = document.createElement("button");
    x.className = "popup-x-plain";
    x.setAttribute("aria-label", "Close");
    x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>';
    x.addEventListener("click", closePopup);
    box.appendChild(x);
  } else {
    var head = document.createElement("div");
    head.className = "popup-head";
    var t = document.createElement("div");
    t.className = "grow";
    t.style.fontWeight = "800";
    t.textContent = title;
    var x = document.createElement("button");
    x.className = "icon-btn";
    x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>';
    x.addEventListener("click", closePopup);
    head.appendChild(t);
    head.appendChild(x);
    box.appendChild(head);
  }
  var body = document.createElement("div");
  body.className = "popup-body";
  if (typeof opts.body === "string") body.innerHTML = opts.body;
  else if (opts.body) body.appendChild(opts.body);
  var foot = document.createElement("div");
  foot.className = "popup-foot" + (opts.stacked ? " popup-foot-stacked" : "");
  (opts.actions || []).forEach(function (a) {
    var b = document.createElement("button");
    b.className = "btn" + (a.kind === "primary" ? " btn-primary" : "") + (a.kind === "danger" ? " btn-danger" : "");
    b.textContent = a.label;
    b.addEventListener("click", async function () {
      b.disabled = true;
      try {
        var r = await a.onClick();
        if (r !== false) { if (!a.keepOpen) { /* caller closes */ } }
      } catch (err) {
        try { toast("Failed: " + ((err && err.message) || "unknown error"), true); } catch (e) {}
      } finally { b.disabled = false; }
    });
    foot.appendChild(b);
  });
  var cancel = document.createElement("button");
  cancel.className = "btn btn-small";
  cancel.textContent = "Close";
  cancel.addEventListener("click", closePopup);
  if ((opts.actions || []).length && !opts.hideCancel) foot.appendChild(cancel);
  box.appendChild(body);
  if ((opts.actions || []).length) box.appendChild(foot);
  overlay.setAttribute("data-open", "true");
  return { body: body, close: closePopup };
}
export function closePopup() {
  if (popupOverlay) popupOverlay.setAttribute("data-open", "false");
  if (fsOverlay) fsOverlay.setAttribute("data-open", "false");
}
var uploadBlockEl = null;
var uploadBlockDepth = 0;
function uploadBlockParent() {
  try {
    var fsEl = document.fullscreenElement || null;
    if (fsEl && fsEl.nodeType === 1) return fsEl;
  } catch (e) {}
  return document.body;
}
export function openUploadBlock(title) {
  uploadBlockDepth++;
  var parent = uploadBlockParent();
  if (!uploadBlockEl || uploadBlockEl.parentNode !== parent) {
    if (uploadBlockEl && uploadBlockEl.parentNode) uploadBlockEl.parentNode.removeChild(uploadBlockEl);
    uploadBlockEl = document.createElement("div");
    uploadBlockEl.className = "upload-block-overlay";
    uploadBlockEl.innerHTML =
      '<div class="upload-block-card" role="alertdialog" aria-live="polite">' +
      '<span class="loading-spin upload-block-spin"></span>' +
      '<div class="upload-block-title"></div>' +
      '<div class="upload-block-pct">0%</div>' +
      '<div class="upload-block-bar"><div class="upload-block-fill"></div></div>' +
      '<div class="upload-block-sub muted"></div>' +
      '</div>';
    parent.appendChild(uploadBlockEl);
  }
  uploadBlockEl.querySelector(".upload-block-title").textContent = title || "Uploading...";
  setUploadBlock(0, null);
  return uploadBlockEl;
}
export function setUploadBlock(pct, sub) {
  if (!uploadBlockEl) return;
  var p = Math.max(0, Math.min(100, Math.round(pct)));
  uploadBlockEl.querySelector(".upload-block-pct").textContent = p + "%";
  uploadBlockEl.querySelector(".upload-block-fill").style.width = p + "%";
  if (typeof sub === "string") uploadBlockEl.querySelector(".upload-block-sub").textContent = sub;
}
export function closeUploadBlock() {
  if (uploadBlockDepth > 0) uploadBlockDepth--;
  if (uploadBlockDepth > 0) return;
  uploadBlockDepth = 0;
  if (uploadBlockEl && uploadBlockEl.parentNode) uploadBlockEl.parentNode.removeChild(uploadBlockEl);
  uploadBlockEl = null;
}
export function toast(msg, isErr) {
  var wrap = toastParent();
  if (!wrap) return;
  var d = document.createElement("div");
  d.className = "toast" + (isErr ? " toast-error" : "");
  d.textContent = msg;
  wrap.appendChild(d);
  setTimeout(function () { d.remove(); }, 3400);
}
export function confirmTwoDigits(opts) {
  var code = String(Math.floor(10 + Math.random() * 90));
  var wrap = document.createElement("div");
  wrap.innerHTML =
    '<div class="muted">' + (opts.hint || "Type the 2 digits to confirm") + '</div>' +
    '<div class="confirm-code">' + code + '</div>' +
    '<div class="field"><label>Confirm code</label><input class="input" id="cfInput" inputmode="numeric" maxlength="2" placeholder="__"></div>';
  showPopup({
    title: opts.title || "Are you sure",
    body: wrap,
    actions: [{
      label: opts.okLabel || "Delete", kind: "danger", onClick: function () {
        var v = wrap.querySelector("#cfInput").value.trim();
        if (v !== code) { toast("Code does not match", true); return false; }
        closePopup();
        opts.onConfirm();
      }
    }]
  });
}
export function copyText(text) {
  text = String(text == null ? "" : text);
  if (!text) { toast("Nothing to copy", true); return Promise.resolve(false); }
  function done(ok) {
    toast(ok ? "Copied to clipboard" : "Copy failed", !ok);
    return ok;
  }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return done(true); }, function () { return fallback(); });
    }
  } catch (e) {}
  return Promise.resolve(fallback());
  function fallback() {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      try { ta.remove(); } catch (e2) {}
      return done(!!ok);
    } catch (e) { return done(false); }
  }
}
export function testImageUrl(url) {
  return new Promise(function (resolve) {
    var done = false;
    function fin(ok) { if (!done) { done = true; resolve(ok); } }
    try {
      var im = new Image();
      var to = setTimeout(function () { try { im.src = ""; } catch (e) {} fin(false); }, 15000);
      im.onload = function () { clearTimeout(to); fin(true); };
      im.onerror = function () { clearTimeout(to); fin(false); };
      im.src = url;
    } catch (e) { fin(false); }
  });
}
// Avatar source picker: "Internal" (a file from this device, handled by the
// caller) or "Via URL" (a pasted http(s) image link, load-tested before it
// is accepted). Own independent overlay (not showPopup): callers often live
// inside a popup themselves, and showPopup is single-slot.
export function avatarSourcePopup(opts) {
  opts = opts || {};
  var ov = document.createElement("div");
  ov.className = "avsrc-overlay";
  ov.innerHTML = '<div class="avsrc-box" role="dialog" aria-label="Avatar source">' +
    '<div class="avsrc-title">Avatar source</div>' +
    '<button class="btn btn-small btn-primary" data-a="internal" style="width:100%;margin-bottom:10px">Internal (this device)</button>' +
    '<div class="muted" style="text-align:center;margin-bottom:10px">— or —</div>' +
    '<div class="field"><label>Image URL</label><input class="input" data-a="url" inputmode="url" placeholder="https://..."></div>' +
    '<button class="btn btn-small" data-a="useurl" style="width:100%">Use URL</button>' +
    (opts.note ? '<div class="muted" style="font-size:11px;margin-top:8px">' + esc(opts.note) + "</div>" : "") +
    '<input type="file" data-a="file" accept="image/*" hidden></div>';
  function close() { if (ov.parentNode) { try { ov.parentNode.removeChild(ov); } catch (e) {} } }
  ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
  try { document.body.appendChild(ov); } catch (eA) { return; }
  var fileInput = ov.querySelector('[data-a="file"]');
  ov.querySelector('[data-a="internal"]').addEventListener("click", function () { fileInput.click(); });
  fileInput.addEventListener("change", function () {
    var f = fileInput.files && fileInput.files[0];
    fileInput.value = "";
    if (!f) return;
    if (!/^image\//.test(f.type || "")) { toast("Pick an image file", true); return; }
    close();
    try { opts.onFile(f); } catch (e) {}
  });
  ov.querySelector('[data-a="useurl"]').addEventListener("click", async function () {
    var btn = this;
    var url = ov.querySelector('[data-a="url"]').value.trim();
    if (!/^https?:\/\//i.test(url)) { toast("URL must start with http:// or https://", true); return; }
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = "Checking...";
    try {
      var ok = await testImageUrl(url);
      if (!ok) { toast("Could not load an image from that URL (the host may block hotlinking)", true); return; }
      close();
      try { opts.onUrl(url); } catch (e) {}
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  });
}
export function starSVG() {
  return '<svg viewBox="0 0 24 24"><path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z"/></svg>';
}
var ICONS = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19.5 8.5a2.1 2.1 0 000-3L16.5 2.5a2.1 2.1 0 00-3 0L2 14v6h2zm11.7-11.3l2.6 2.6-8.8 8.8H7V17l8.7-8.3z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M6 7h12l-1 14H7L6 7zm3-4h6l1 2h4v2H4V5h4l1-2z"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 3v10.6l3.3-3.3 1.4 1.4-5.7 5.7-5.7-5.7 1.4-1.4L11 13.6V3h1zM5 19h14v2H5z"/></svg>',
  publish: '<svg viewBox="0 0 24 24"><path d="M3 11l18-7-7 18-2.5-7.5L3 11zm5.5 2.5L17 6l-7.5 8.5V19l2-2.5z"/></svg>',
  test: '<svg viewBox="0 0 24 24"><path d="M9 3h6v2h3v3l-5 9v4h-2v-4L6 8V5h3V3zm2 4.4L8.2 12h7.6L13 7.4V5h-2v2.4z"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 21C7 16.5 2 12.8 2 8.5 2 5.5 4.5 3 7.5 3c1.8 0 3.4 1 4.5 2.6C13.1 4 14.7 3 16.5 3 19.5 3 22 5.5 22 8.5c0 4.3-5 8-10 12.5z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><path d="M10 2a8 8 0 105.3 14l4 4 1.4-1.4-4-4A8 8 0 0010 2zm0 2a6 6 0 110 12 6 6 0 010-12z"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg>',
  exit: '<svg viewBox="0 0 24 24"><path d="M10 5V2L3 8l7 6v-3h7v-6h-7zM19 5h2v14h-2v-6h-2v6a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 00-2-2h-2a2 2 0 00-2 2v6h2V5z" transform="scale(0.9) translate(1.3,1.3)"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 8.6L8.7 11.9l-1.4-1.4L12 5.8l4.7 4.7-1.4 1.4L12 8.6zM5 15h14v2H5zm0 4h14v2H5z" transform="rotate(180 12 12)"/></svg>',
  image: '<svg viewBox="0 0 24 24"><path d="M4 4h16a1 1 0 011 1v14a1 1 0 01-1 1H4a1 1 0 01-1-1V5a1 1 0 011-1zm1 2v10.6l4.5-4.5 3.5 3.5 3-3 4 4V6H5zm4.5 2A1.75 1.75 0 119.5 9.75 1.75 1.75 0 019.5 8z"/></svg>',
  music: '<svg viewBox="0 0 24 24"><path d="M9 3l12 2v11a3.5 3.5 0 01-2-3.2V6.3L11 4.7V16a3.5 3.5 0 01-2-3.2V3h0zm-2 15.5A1.5 1.5 0 108.5 20 1.5 1.5 0 007 18.5zm12-3A1.5 1.5 0 1019 17a1.5 1.5 0 000-3z"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M9.6 15.6l-3-3 1.4-1.4 1.6 1.6 4.4-4.4 1.4 1.4zM12 2a10 10 0 100 20 10 10 0 000-20z"/></svg>',
  user: '<svg viewBox="0 0 24 24"><path d="M12 12a4.5 4.5 0 100-9 4.5 4.5 0 000 9zm0 2c-4 0-8 2-8 6v1h16v-1c0-4-4-6-8-6z"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><path d="M2 5a2 2 0 012-2h16a2 2 0 012 2v14a2 2 0 01-2 2H4a2 2 0 01-2-2V5zm2.3.5L12 12l7.7-6.5H4.3zM20 7.3l-8 6.8-8-6.8V19h16V7.3z"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><path d="M12 2a5 5 0 00-5 5v3H6a2 2 0 00-2 2v8a2 2 0 002 2h12a2 2 0 002-2v-8a2 2 0 00-2-2h-1V7a5 5 0 00-5-5zm-3 8V7a3 3 0 016 0v3H9z"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M12 22c1.1 0 2-.9 2-2h-4a2 2 0 002 2zm6-6v-5a6 6 0 00-4.5-5.8V4.5a1.5 1.5 0 00-3 0v.7A6 6 0 006 10v5l-2 2v1h16v-1l-2-2z"/></svg>',
  follow: '<svg viewBox="0 0 24 24"><path d="M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>',
  unfollow: '<svg viewBox="0 0 24 24"><path d="M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zM6 10V7H4v3H2v2h4v3h2v-3h4v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z"/></svg>',
  filter: '<svg viewBox="0 0 24 24"><path d="M3 4h18v2.4l-7 8.2v6.2l-4 2v-8.2L3 6.4V4z"/></svg>',
  comment: '<svg viewBox="0 0 24 24"><path d="M4 3h16a1 1 0 011 1v12a1 1 0 01-1 1H8l-5 4V4a1 1 0 011-1zm3 5v2h10V8H7zm0 4v2h7v-2H7z"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="M2 21l21-9L2 3v7l15 2-15 2z"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M2 5a2 2 0 012-2h4l2 2h8a2 2 0 012 2v11a2 2 0 01-2 2H4a2 2 0 01-2-2V5z"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M17.65 6.35A8 8 0 1019.73 14h-2.08a6 6 0 11-1.41-6.24L13 11h7V4z"/></svg>',
  unpublish: '<svg viewBox="0 0 24 24"><path d="M3 11l18-7-7 18-2.5-7.5L3 11zm5.5 2.5L17 6l-7.5 8.5V19l2-2.5z"/><path d="M4 4l16 16" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>',
  plug: '<svg viewBox="0 0 24 24"><path d="M9 2v5h2V2H9zm4 0v5h2V2h-2zM7 7v4a5 5 0 004 4.9V22h2v-6.1A5 5 0 0017 11V7H7zm2 2h6v2a3 3 0 01-6 0V9z"/></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M12 2l2.2 6.3L20.5 10.5l-6.3 2.2L12 19l-2.2-6.3L3.5 10.5l6.3-2.2L12 2zm7 13l1.1 2.9L23 19l-2.9 1.1L19 23l-1.1-2.9L15 19l2.9-1.1L19 15z"/></svg>',
  sliders: '<svg viewBox="0 0 24 24"><path d="M4 6h9v2H4V6zm12 0h4v2h-4V6zm-3-2h2v6h-2V4zM4 11h4v2H4v-2zm7 0h9v2h-9v-2zm-3-2h2v6H8V9zm-4 7h11v2H4v-2zm14 0h2v2h-2v-2zm-3-2h2v6h-2v-6z"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M12 5C6.5 5 2.2 8.4 1 12c1.2 3.6 5.5 7 11 7s9.8-3.4 11-7c-1.2-3.6-5.5-7-11-7zm0 11.5A4.5 4.5 0 1112 7.5a4.5 4.5 0 010 9zm0-7a2.5 2.5 0 100 5 2.5 2.5 0 000-5z"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M14 4v5.5l2.5 2.5V14H13v7l-1 1-1-1v-7H7.5v-2L10 9.5V4H8.5V2h7v2H14z"/></svg>',
  scissors: '<svg viewBox="0 0 24 24"><path d="M9.6 7.6a3 3 0 10-4.2 4.2 3 3 0 004.2-4.2zm-1.4 2.8a1 1 0 11-1.4-1.4 1 1 0 011.4 1.4zm1.4 6a3 3 0 10-4.2 4.2 3 3 0 004.2-4.2zm-1.4 2.8a1 1 0 11-1.4-1.4 1 1 0 011.4 1.4zM20 4l-9.2 9.2 1.4 1.4L21.4 5.4 20 4zm-6.4 9.2L12.2 14.6 20 22l1.4-1.4-7.8-7.4z"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><path d="M8 4h11a1 1 0 011 1v13h-2V6H8V4zM4 8h11a1 1 0 011 1v11a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1zm1 2v9h9v-9H5z"/></svg>'
};
export function icon(name) { return ICONS[name] || ""; }
export function gridSVG() {
  return '<svg viewBox="0 0 24 24"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/></svg>';
}
export function detailSVG() {
  return '<svg viewBox="0 0 24 24"><path d="M4 5h16v3H4zM4 10.5h16v3H4zM4 16h16v3H4z"/></svg>';
}
export function hamburgerSVG() {
  return '<svg viewBox="0 0 24 24"><path d="M4 6h16v2H4zM4 11h16v2H4zM4 16h16v2H4z"/></svg>';
}
