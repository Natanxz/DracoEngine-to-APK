// Lightweight 60fps Canvas Atmosphere & Particle Engine for DracoEngine stages (Xenon v5.0).
// Always renders strictly BELOW the dialog box (z-index: 2) so Vignette & particles never cover text!
// Presets: none, rain, lightning, snow, sakura, leaves, embers, fireflies, starfield, bubbles, dust_motes, fog, confetti, vignette

var activeLoops = new WeakMap();

export var ATMOSPHERE_OPTIONS = [
  { id: "", label: "None" },
  { id: "rain", label: "Rain" },
  { id: "lightning", label: "Thunderstorm & Lightning" },
  { id: "snow", label: "Snowfall" },
  { id: "sakura", label: "Sakura Petals" },
  { id: "leaves", label: "Autumn Leaves" },
  { id: "embers", label: "Floating Embers" },
  { id: "fireflies", label: "Golden Fireflies" },
  { id: "starfield", label: "Twinkling Starfield" },
  { id: "bubbles", label: "Dream Bubbles" },
  { id: "dust_motes", label: "Sunbeam Dust Motes" },
  { id: "fog", label: "Drifting Mist / Fog" },
  { id: "confetti", label: "Celebration Confetti" },
  { id: "vignette", label: "Cinematic Vignette" }
];

export function stopAtmosphere(stage) {
  if (!stage) return;
  var prev = activeLoops.get(stage);
  if (prev) {
    prev.alive = false;
    try { if (prev.raf) cancelAnimationFrame(prev.raf); } catch (e) {}
    try { if (prev.el && prev.el.parentNode) prev.el.remove(); } catch (e) {}
    activeLoops.delete(stage);
  }
  stage.querySelectorAll(".vn-atmo-layer").forEach(function (el) { el.remove(); });
}

export function mountAtmosphere(stage, kind) {
  stopAtmosphere(stage);
  if (!stage || !kind || kind === "none") return;

  if (kind === "vignette") {
    var vig = document.createElement("div");
    vig.className = "vn-atmo-layer vn-atmo-vignette";
    stage.appendChild(vig);
    activeLoops.set(stage, { alive: false, raf: null, el: vig });
    return;
  }

  var canvas = document.createElement("canvas");
  canvas.className = "vn-atmo-layer";
  stage.appendChild(canvas);
  var ctx = canvas.getContext("2d");
  if (!ctx) return;

  var state = { alive: true, raf: null, el: canvas };
  activeLoops.set(stage, state);

  function resize() {
    var w = stage.clientWidth || 1280;
    var h = stage.clientHeight || 720;
    canvas.width = Math.max(320, Math.min(1280, w));
    canvas.height = Math.max(180, Math.min(720, h));
  }
  resize();

  var W = canvas.width;
  var H = canvas.height;
  var count = kind === "rain" ? 75 : (kind === "lightning" ? 95 : (kind === "snow" ? 55 : (kind === "starfield" ? 80 : (kind === "fog" ? 14 : (kind === "confetti" ? 60 : 34)))));
  var parts = [];
  var paletteLeaf = ["#d97706", "#ea580c", "#b91c1c", "#f59e0b"];
  var paletteConfetti = ["#f43f5e", "#38bdf8", "#facc15", "#4ade80", "#c084fc", "#ffffff"];

  for (var i = 0; i < count; i++) {
    parts.push({
      x: Math.random() * W,
      y: Math.random() * H,
      r: kind === "fog" ? (90 + Math.random() * 140) : (kind === "bubbles" ? (4 + Math.random() * 12) : (1.5 + Math.random() * 4)),
      vx: (kind === "rain" || kind === "lightning") ? -2.2 : (kind === "fog" ? (0.25 + Math.random() * 0.45) : (Math.random() - 0.5) * 1.1),
      vy: (kind === "rain" || kind === "lightning") ? (11 + Math.random() * 6) : (kind === "embers" || kind === "bubbles") ? -(0.6 + Math.random() * 1.4) : (kind === "starfield" || kind === "fog") ? 0 : (0.6 + Math.random() * 1.4),
      phase: Math.random() * Math.PI * 2,
      alpha: 0.35 + Math.random() * 0.55,
      color: kind === "leaves" ? paletteLeaf[i % paletteLeaf.length] : paletteConfetti[i % paletteConfetti.length]
    });
  }

  var flashAlpha = 0;
  var nextFlashAt = performance.now() + 2600 + Math.random() * 4500;

  function step(now) {
    if (!state.alive || !document.body.contains(canvas)) {
      state.alive = false;
      return;
    }
    ctx.clearRect(0, 0, W, H);

    if (kind === "lightning") {
      if (now >= nextFlashAt) {
        flashAlpha = 0.55;
        nextFlashAt = now + 3200 + Math.random() * 5500;
      }
      if (flashAlpha > 0.01) {
        ctx.fillStyle = "rgba(220, 235, 255, " + flashAlpha.toFixed(2) + ")";
        ctx.fillRect(0, 0, W, H);
        flashAlpha *= 0.84;
      }
    }

    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      p.phase += 0.028;

      if (kind === "rain" || kind === "lightning") {
        p.x += p.vx;
        p.y += p.vy;
        if (p.y > H) { p.y = -20; p.x = Math.random() * (W + 120); }
        ctx.strokeStyle = "rgba(180, 215, 255, " + (p.alpha * 0.6) + ")";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - 4, p.y + 18);
        ctx.stroke();
      } else if (kind === "snow") {
        p.x += Math.sin(p.phase) * 0.7 + p.vx * 0.25;
        p.y += p.vy;
        if (p.y > H + 10) { p.y = -10; p.x = Math.random() * W; }
        ctx.fillStyle = "rgba(255, 255, 255, " + p.alpha + ")";
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === "sakura" || kind === "leaves") {
        p.x += Math.sin(p.phase) * 1.1 + 0.5;
        p.y += p.vy * 0.9;
        if (p.y > H + 14) { p.y = -14; p.x = Math.random() * W; }
        if (p.x > W + 14) p.x = -14;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.phase);
        ctx.fillStyle = kind === "sakura" ? "rgba(255, 182, 206, " + p.alpha + ")" : p.color;
        ctx.globalAlpha = p.alpha;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * 1.9, p.r * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (kind === "embers") {
        p.x += Math.sin(p.phase) * 0.8;
        p.y += p.vy;
        if (p.y < -12) { p.y = H + 12; p.x = Math.random() * W; }
        ctx.fillStyle = "rgba(255, 130, 45, " + (0.4 + 0.5 * Math.abs(Math.sin(p.phase))) + ")";
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 0.85, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === "fireflies") {
        p.x += Math.cos(p.phase * 0.7) * 0.65;
        p.y += Math.sin(p.phase * 0.9) * 0.5;
        if (p.x < 0) p.x = W; if (p.x > W) p.x = 0;
        if (p.y < 0) p.y = H; if (p.y > H) p.y = 0;
        var glow = 0.25 + 0.75 * Math.abs(Math.sin(p.phase));
        ctx.fillStyle = "rgba(255, 232, 120, " + glow + ")";
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 1.1, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === "starfield") {
        var tw = 0.2 + 0.8 * Math.abs(Math.sin(p.phase * 0.8));
        ctx.fillStyle = "rgba(255, 255, 255, " + (tw * p.alpha) + ")";
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.8, p.r * 0.45), 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === "bubbles") {
        p.x += Math.sin(p.phase) * 0.5;
        p.y += p.vy * 0.75;
        if (p.y < -20) { p.y = H + 20; p.x = Math.random() * W; }
        ctx.strokeStyle = "rgba(200, 240, 255, " + (p.alpha * 0.65) + ")";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (kind === "dust_motes") {
        p.x += Math.cos(p.phase * 0.4) * 0.3;
        p.y += Math.sin(p.phase * 0.35) * 0.22;
        if (p.x < 0) p.x = W; if (p.x > W) p.x = 0;
        if (p.y < 0) p.y = H; if (p.y > H) p.y = 0;
        ctx.fillStyle = "rgba(255, 244, 210, " + (p.alpha * 0.45) + ")";
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 0.7, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === "fog") {
        p.x += p.vx;
        if (p.x > W + p.r) p.x = -p.r;
        var grd = ctx.createRadialGradient(p.x, p.y, 10, p.x, p.y, p.r);
        grd.addColorStop(0, "rgba(220, 230, 240, 0.14)");
        grd.addColorStop(1, "rgba(220, 230, 240, 0)");
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === "confetti") {
        p.x += Math.sin(p.phase * 1.4) * 1.2;
        p.y += p.vy * 1.3;
        if (p.y > H + 12) { p.y = -12; p.x = Math.random() * W; }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.phase * 2);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r);
        ctx.restore();
      }
    }

    state.raf = requestAnimationFrame(step);
  }

  state.raf = requestAnimationFrame(step);
}
