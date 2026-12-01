const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("bottomBar", {
  action: (name, value) => ipcRenderer.invoke("bottom-panel", name, value),
});
