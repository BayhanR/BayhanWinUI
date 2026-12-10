const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("settings", {
  quit: () => ipcRenderer.send("settings:quit"),
  load: () => ipcRenderer.invoke("settings:load"),
  save: values => ipcRenderer.invoke("settings:save", values),
  pickPet: () => ipcRenderer.invoke("settings:pickPet"),
  clearPet: () => ipcRenderer.invoke("settings:clearPet"),
  useDoudou: () => ipcRenderer.invoke("settings:useBuiltinPet", "doudou"),
  themeCode: () => ipcRenderer.invoke("settings:themeCode"),
  themePresets: () => ipcRenderer.invoke("settings:themePresets"),
  themeApply: code => ipcRenderer.invoke("settings:themeApply", code),
});
