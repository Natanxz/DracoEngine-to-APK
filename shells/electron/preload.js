const { contextBridge, ipcRenderer } = require("electron");

// boot.js calls dracoNative.quit() when the player's Exit button is pressed.
contextBridge.exposeInMainWorld("dracoNative", {
  quit: () => ipcRenderer.send("draco:quit"),
  toggleFullscreen: () => ipcRenderer.send("draco:fullscreen"),
});
