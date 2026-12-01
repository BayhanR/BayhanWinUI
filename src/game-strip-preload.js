const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("gameStrip", {
  onSample: fn => ipcRenderer.on("game-strip", (_, sample) => fn(sample)),
});
