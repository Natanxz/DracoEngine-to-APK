// Standalone launcher for a packaged DracoEngine game.
// Loads game.json (every asset URL already rewritten to a local file by
// tools/prepare-game.mjs) and hands it to the stock DracoEngine player.
import { initUI } from "./src/js/ui.js";
import { openPlayer, closePlayerMusic } from "./src/js/player.js";

var root = document.getElementById("overlayRoot");
var splash = document.getElementById("bootSplash");
var errBox = document.getElementById("bsErr");
var started = false;

function hideSplash() {
  if (!splash) return;
  splash.classList.add("is-done");
  setTimeout(function () { if (splash && splash.parentNode) splash.remove(); splash = null; }, 450);
}

function showError(msg) {
  if (!splash) return;
  var fill = document.getElementById("bsFill");
  if (fill) fill.style.display = "none";
  if (errBox) { errBox.hidden = false; errBox.textContent = msg; }
}

async function loadGame() {
  var res = await fetch("game.json", { cache: "no-store" });
  if (!res.ok) throw new Error("game.json not found (HTTP " + res.status + ")");
  return await res.json();
}

// Native shells expose a quit hook: Electron via preload (dracoNative),
// Android via the Capacitor App plugin. In a plain browser we just restart.
function quitApp() {
  try { closePlayerMusic(); } catch (e) {}
  try {
    if (window.dracoNative && typeof window.dracoNative.quit === "function") { window.dracoNative.quit(); return; }
  } catch (e) {}
  try {
    var cap = window.Capacitor;
    if (cap && cap.Plugins && cap.Plugins.App && typeof cap.Plugins.App.exitApp === "function") { cap.Plugins.App.exitApp(); return; }
  } catch (e) {}
  start();
}

async function start() {
  try {
    var game = await loadGame();
    try { document.title = game.title || document.title; } catch (e) {}
    root.hidden = false;
    await openPlayer(root, game, {});
    started = true;
    hideSplash();
  } catch (e) {
    showError("Could not start the game.\n" + (e && e.message ? e.message : e));
  }
}

window.addEventListener("draco-back", quitApp);
// "draco-play" / "draco-devmode" belong to the editor and never fire here.

try { initUI(); } catch (e) {}
start();

// Block pinch-zoom and the long-press context menu inside the packaged app.
document.addEventListener("gesturestart", function (e) { e.preventDefault(); });
document.addEventListener("contextmenu", function (e) {
  var t = e.target;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
  e.preventDefault();
});

// Surface unexpected failures on the splash while it is still visible.
window.addEventListener("error", function (e) { if (!started) showError(String(e && e.message || "Unknown error")); });
