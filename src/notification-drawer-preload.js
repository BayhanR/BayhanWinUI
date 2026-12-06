const {contextBridge, ipcRenderer} = require("electron");
contextBridge.exposeInMainWorld("drawer", {
  onItems: fn => ipcRenderer.on("drawer-items", (_, items) => fn(items)),
  onTheme: fn => ipcRenderer.on("drawer-theme", (_, tokens) => fn(tokens)),
  hover: active => ipcRenderer.send("drawer-hover", active),
  open: id => ipcRenderer.send("drawer-open", id),
  close: () => ipcRenderer.send("drawer-close"),
  action: (action, id) => ipcRenderer.send("drawer-action", action, id),
});
