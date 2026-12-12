// Static-scene tap coordinates that stay accurate on any viewport.
//
// Old taps store x/y as % of the stage plus size in px. That breaks across
// viewports two ways: px sizes never scale, and % positions drift against the
// background art because object-fit:cover crops the image differently on every
// aspect ratio (a tap placed over a door on mobile lands off the door on desktop).
//
// New taps store fx/fy/fs: center + diameter as % of the BACKGROUND IMAGE
// (fs = % of image width). Editor and player map image space to stage px with
// the same cover math the browser uses, so a tap covers the same art on every
// screen. When no image is set, the stage itself is the reference (identity
// mapping), which is exact.
//
// Legacy fields (x/y/size) are rewritten on every edit to current-view
// equivalents, so old clients keep working and untouched taps render exactly
// as before until re-saved (drag the dot or move the size slider once to
// convert a tap to the resolution-independent form).

export function clampNum(n, lo, hi) {
  n = Number(n);
  if (!isFinite(n)) n = lo;
  return Math.max(lo, Math.min(hi, n));
}

function round1(n) { return Math.round(n * 10) / 10; }

// Cover mapping: image iw x ih drawn into stage sw x sh with object-fit:cover,
// centered (the CSS default object-position). Returns displayed size + offset.
export function coverMap(sw, sh, iw, ih) {
  sw = Math.max(1, Number(sw) || 0);
  sh = Math.max(1, Number(sh) || 0);
  iw = Math.max(1, Number(iw) || 0);
  ih = Math.max(1, Number(ih) || 0);
  var scale = Math.max(sw / iw, sh / ih);
  var dw = iw * scale;
  var dh = ih * scale;
  return { scale: scale, dw: dw, dh: dh, ox: (sw - dw) / 2, oy: (sh - dh) / 2 };
}

export function tapFractions(t) {
  t = t || {};
  var fx = (t.fx != null && isFinite(+t.fx)) ? +t.fx : clampNum(t.x == null ? 50 : t.x, 0, 100);
  var fy = (t.fy != null && isFinite(+t.fy)) ? +t.fy : clampNum(t.y == null ? 40 : t.y, 0, 100);
  var fs = (t.fs != null && isFinite(+t.fs) && +t.fs > 0) ? +t.fs : 0;
  return { fx: fx, fy: fy, fs: fs };
}

// Center (cx, cy) + diameter d in stage px for tap t. iw/ih = background
// image px (fall back to sw/sh = stage space when unknown or no image).
// Legacy taps (no fs) keep their exact px diameter here; they convert on edit.
export function tapToPx(t, sw, sh, iw, ih) {
  sw = Math.max(1, Number(sw) || 0);
  sh = Math.max(1, Number(sh) || 0);
  if (!(iw > 0) || !(ih > 0)) { iw = sw; ih = sh; }
  var map = coverMap(sw, sh, iw, ih);
  var f = tapFractions(t);
  var legacyPx = (t && t.size != null && isFinite(+t.size) && +t.size > 0) ? +t.size : 80;
  var fs = f.fs > 0 ? f.fs : (legacyPx / map.dw * 100);
  return {
    cx: map.ox + f.fx / 100 * map.dw,
    cy: map.oy + f.fy / 100 * map.dh,
    d: Math.max(2, fs / 100 * map.dw),
    fx: f.fx, fy: f.fy, fs: fs
  };
}

// Stage px point -> image-fraction coords (always within 0..100 for stage points).
export function pxToTapFractions(px, py, sw, sh, iw, ih) {
  sw = Math.max(1, Number(sw) || 0);
  sh = Math.max(1, Number(sh) || 0);
  if (!(iw > 0) || !(ih > 0)) { iw = sw; ih = sh; }
  var map = coverMap(sw, sh, iw, ih);
  return {
    fx: clampNum((px - map.ox) / map.dw * 100, 0, 100),
    fy: clampNum((py - map.oy) / map.dh * 100, 0, 100)
  };
}

// Write image-fraction coords plus legacy stage-%/px equivalents for the
// current view, so old clients keep rendering the same picture. Returns tapToPx.
export function assignTap(t, fx, fy, fs, sw, sh, iw, ih) {
  sw = Math.max(1, Number(sw) || 0);
  sh = Math.max(1, Number(sh) || 0);
  if (!(iw > 0) || !(ih > 0)) { iw = sw; ih = sh; }
  var r = tapToPx({ fx: fx, fy: fy, fs: fs }, sw, sh, iw, ih);
  t.fx = round1(clampNum(fx, 0, 100));
  t.fy = round1(clampNum(fy, 0, 100));
  t.fs = Math.max(2, round1(fs));
  t.x = Math.round(clampNum(r.cx / sw * 100, 0, 100));
  t.y = Math.round(clampNum(r.cy / sh * 100, 0, 100));
  t.size = Math.max(1, Math.round(r.d));
  return r;
}

// Natural dims of an already-created bg element, or null when not known yet
// (image still loading) or not applicable (styled div = stage space).
export function dimsFromEl(el) {
  if (!el || !el.tagName) return null;
  var tag = String(el.tagName).toLowerCase();
  if (tag === "img") {
    return el.naturalWidth > 0 ? { w: el.naturalWidth, h: el.naturalHeight } : null;
  }
  if (tag === "video") {
    return el.videoWidth > 0 ? { w: el.videoWidth, h: el.videoHeight } : null;
  }
  return null;
}

// Run cb(dims|null) as soon as dims are known. Returns a cleanup function.
export function onDimsReady(el, cb) {
  var noop = function () {};
  try {
    var now = dimsFromEl(el);
    if (now) { cb(now); return noop; }
    if (!el || !el.tagName) { cb(null); return noop; }
    var tag = String(el.tagName).toLowerCase();
    if (tag === "img") {
      var imgDone = function () { imgCleanup(); cb(dimsFromEl(el)); };
      var imgFail = function () { imgCleanup(); cb(null); };
      var imgCleanup = function () {
        try { el.removeEventListener("load", imgDone); el.removeEventListener("error", imgFail); } catch (e) {}
      };
      el.addEventListener("load", imgDone);
      el.addEventListener("error", imgFail);
      if (el.complete) { imgCleanup(); cb(dimsFromEl(el)); return noop; }
      return imgCleanup;
    }
    if (tag === "video") {
      var vDone = function () { vCleanup(); cb(dimsFromEl(el)); };
      var vCleanup = function () {
        try { el.removeEventListener("loadedmetadata", vDone); el.removeEventListener("error", vDone); } catch (e) {}
      };
      el.addEventListener("loadedmetadata", vDone);
      el.addEventListener("error", vDone);
      if (el.videoWidth > 0) { vCleanup(); cb(dimsFromEl(el)); return noop; }
      return vCleanup;
    }
    cb(null);
  } catch (e) { try { cb(null); } catch (e2) {} }
  return noop;
}
