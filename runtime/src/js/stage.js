// Unified 16:9 Virtual Stage Canvas (1280x720 logical coordinates).
// Both Studio (devmode.js) and In-Game Player (player.js) render all visual novel
// layers (background, characters, atmosphere, dialog, choices, taps, custom UI)
// inside this fixed 1280x720 canvas scaled uniformly to fit any screen.
// This guarantees identical background crops, character-to-background proportions,
// UI outline thicknesses, border radii, and font proportions across mobile and desktop.

export var STAGE_W = 1280;
export var STAGE_H = 720;

export function ensureStageCanvas(outerEl) {
  if (!outerEl) return null;
  var existing = outerEl.querySelector(":scope > .vn-stage-canvas");
  if (existing) return existing;
  var canvas = document.createElement("div");
  canvas.className = "vn-stage-canvas";
  canvas.style.width = STAGE_W + "px";
  canvas.style.height = STAGE_H + "px";
  outerEl.insertBefore(canvas, outerEl.firstChild);
  return canvas;
}

export function fitStageCanvas(outerEl) {
  if (!outerEl) return 1;
  var canvas = ensureStageCanvas(outerEl);
  if (!canvas) return 1;
  var ow = outerEl.clientWidth || window.innerWidth || STAGE_W;
  var oh = outerEl.clientHeight || window.innerHeight || STAGE_H;
  var scale = Math.min(ow / STAGE_W, oh / STAGE_H);
  if (!isFinite(scale) || scale <= 0) scale = 1;
  scale = Math.max(0.1, scale);
  canvas._vnScale = scale;
  canvas.style.transform = "translate(-50%, -50%) scale(" + scale + ")";
  outerEl.style.setProperty("--vn-scale", String(scale));
  canvas.style.setProperty("--vn-scale", String(scale));
  return scale;
}

export function stageScaleOf(canvasEl) {
  if (!canvasEl) return 1;
  if (canvasEl._vnScale && isFinite(canvasEl._vnScale) && canvasEl._vnScale > 0) {
    return canvasEl._vnScale;
  }
  var r = canvasEl.getBoundingClientRect();
  if (r && r.width > 0) return r.width / STAGE_W;
  return 1;
}

export function clientToStage(canvasEl, clientX, clientY) {
  if (!canvasEl) return { x: 0, y: 0 };
  var r = canvasEl.getBoundingClientRect();
  var s = stageScaleOf(canvasEl);
  return {
    x: (clientX - r.left) / s,
    y: (clientY - r.top) / s
  };
}
