const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("bottomBar", {
  action: (name, value) => ipcRenderer.invoke("bottom-panel", name, value),
  onWindows: fn => ipcRenderer.on("bottom-windows", (_, value) => fn(value)),
  onAppearance: fn => ipcRenderer.on("bottom-appearance", (_, value) => fn(value)),
  onMenuClosing: fn => ipcRenderer.on("bottom-menu-closing", () => fn()),
  onMedia: fn => ipcRenderer.on("bottom-media", (_, value) => fn(value)),
});
