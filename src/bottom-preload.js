const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld("bottomBar", {
  action: (name, value) => ipcRenderer.invoke("bottom-panel", name, value),
  onWindows: fn => ipcRenderer.on("bottom-windows", (_, value) => fn(value)),
  onAppearance: fn => ipcRenderer.on("bottom-appearance", (_, value) => fn(value)),
  onNetwork: fn => ipcRenderer.on("bottom-network", (_, value) => fn(value)),
  onMedia: fn => ipcRenderer.on("bottom-media", (_, value) => fn(value)),
  start: (name, value) => ipcRenderer.invoke("start-menu", name, value),
  onStart: fn => ipcRenderer.on("start-data", (_, value) => fn(value)),
});

if (location.pathname.endsWith("/bottom.html")) {
  let overDock = false;
  function markDropTarget(active) {
    if (overDock === active) return;
    overDock = active;
    document.querySelector(".bar")?.classList.toggle("pin-drop-target", active);
    if (active) ipcRenderer.invoke("bottom-panel", "dock-hover", true);
  }
  document.addEventListener("dragover", event => {
    const transfer = event.dataTransfer;
    if (!transfer?.types.includes("Files") && !transfer?.files.length) return;
    event.preventDefault();
    // Explorer usually offers copy or copyMove. Select an operation it allows.
    transfer.dropEffect = transfer.effectAllowed.toLowerCase().includes("copy") ||
      ["all", "uninitialized"].includes(transfer.effectAllowed) ? "copy" : "link";
    markDropTarget(true);
  }, true);
  document.addEventListener("dragleave", event => {
    if (!event.relatedTarget) markDropTarget(false);
  }, true);
  document.addEventListener("drop", event => {
    markDropTarget(false);
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    const paths = Array.from(event.dataTransfer.files, file => webUtils.getPathForFile(file)).filter(Boolean);
    if (paths.length) ipcRenderer.invoke("bottom-panel", "pin-files", paths);
  }, true);
}
