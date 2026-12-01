const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("songChange", {
  onTrack: fn => ipcRenderer.on("song-change", (_, track) => fn(track)),
  onExit: fn => ipcRenderer.on("song-exit", () => fn()),
});
