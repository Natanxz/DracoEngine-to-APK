// Windows shell for a packaged DracoEngine game.
//
// The player is made of ES modules and calls fetch("game.json"), and neither
// works from file://. So the bundle in ./www is served through a private
// app:// protocol instead of a local web server (no open ports).
const { app, BrowserWindow, Menu, protocol, net, shell, ipcMain } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const WWW = path.join(__dirname, "www");
const ORIGIN = "app://game";

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

function gameTitle() {
  try { return JSON.parse(fs.readFileSync(path.join(WWW, "game.json"), "utf8")).title || app.getName(); } catch { return app.getName(); }
}

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 640,
    minHeight: 360,
    backgroundColor: "#000000",
    title: gameTitle(),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: "no-user-gesture-required",
      spellcheck: false,
    },
  });
  win.once("ready-to-show", () => win.show());
  win.on("page-title-updated", (e) => e.preventDefault());

  // Links to the web open in the real browser; the game window never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(ORIGIN)) { e.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url); }
  });
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    const alt = input.alt && input.key === "Enter";
    if (input.key === "F11" || alt) { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    else if (input.key === "Escape" && win.isFullScreen()) { win.setFullScreen(false); }
  });
  win.loadURL(ORIGIN + "/index.html");
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);

    protocol.handle("app", (request) => {
      const url = new URL(request.url);
      let rel = decodeURIComponent(url.pathname);
      if (rel === "/" || rel === "") rel = "/index.html";
      const file = path.normalize(path.join(WWW, rel));
      if (file !== WWW && !file.startsWith(WWW + path.sep)) return new Response("Forbidden", { status: 403 });
      return net.fetch(pathToFileURL(file).toString());
    });

    ipcMain.on("draco:quit", () => app.quit());
    ipcMain.on("draco:fullscreen", () => { if (win) win.setFullScreen(!win.isFullScreen()); });

    createWindow();
    app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on("window-all-closed", () => app.quit());
}
