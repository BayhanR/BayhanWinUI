const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld("bottomBar", {
  action: (name, value) => ipcRenderer.invoke("bottom-panel", name, value),
  onWindows: fn => ipcRenderer.on("bottom-windows", (_, value) => fn(value)),
  onAppearance: fn => ipcRenderer.on("bottom-appearance", (_, value) => fn(value)),
  onNetwork: fn => ipcRenderer.on("bottom-network", (_, value) => fn(value)),
  onMedia: fn => ipcRenderer.on("bottom-media", (_, value) => fn(value)),
  onVolume: fn => ipcRenderer.on("bottom-volume", (_, value) => fn(value)),
  start: (name, value) => ipcRenderer.invoke("start-menu", name, value),
  onStart: fn => ipcRenderer.on("start-data", (_, value) => fn(value)),
  onStartUpdate: fn => ipcRenderer.on("start-update", (_, value) => fn(value === true)),
});

// Start and the taskbar's menus: main says when one is about to close, so it can fall back into the bar first
if (/\/(start-menu|bottom-menu)\.html$/.test(location.pathname)) {
  ipcRenderer.on("menu-exit", () => document.documentElement.classList.add("leaving"));
}
if (location.pathname.endsWith("/bottom.html")) {
  let overDock = false;
  function markDropTarget(active) {
    if (overDock === active) return;
    overDock = active;
    document.querySelector(".bar")?.classList.toggle("pin-drop-target", active);
    if (active) ipcRenderer.invoke("bottom-panel", "dock-hover", true);
  }
  // Like the Windows taskbar: a file held over an open app's button for a moment brings that window
  // to the front, so the file can be dropped into it (a photo into Claude, a document into Word).
  // Only programs and their shortcuts are pinned when dropped on the dock; a photo or a document
  // gets no "drop here" highlight, so it does not look as if it would be pinned.
  let hoverButton = null, hoverTimer = null;
  function hoverApp(button) {
    if (button === hoverButton) return;
    hoverButton?.classList.remove("drop-raise");
    clearTimeout(hoverTimer);
    hoverButton = button;
    if (!button) return;
    button.classList.add("drop-raise");
    hoverTimer = setTimeout(() => {
      ipcRenderer.invoke("bottom-panel", "activate", { id: Number(button.dataset.id), handle: button.dataset.handle });
    }, 550);
  }
  // while dragging only the kind of each file is known, not its name: a program or a shortcut has
  // no picture, text or media type
  const mayBeApp = transfer => !transfer.items || Array.from(transfer.items).some(item => item.kind === "file" &&
    (!item.type || /^application\/(x-msdownload|x-ms-shortcut|octet-stream)$/.test(item.type)));
  document.addEventListener("dragover", event => {
    const transfer = event.dataTransfer;
    if (!transfer?.types.includes("Files") && !transfer?.files.length) return;
    const button = event.target?.closest?.("button.window");
    hoverApp(button && /^\d+$/.test(button.dataset.handle || "") ? button : null);
    if (!mayBeApp(transfer)) return; // not ours to take: the cursor says so
    event.preventDefault();
    // Explorer usually offers copy or copyMove. Select an operation it allows.
    transfer.dropEffect = transfer.effectAllowed.toLowerCase().includes("copy") ||
      ["all", "uninitialized"].includes(transfer.effectAllowed) ? "copy" : "link";
    markDropTarget(true);
  }, true);
  document.addEventListener("dragleave", event => {
    if (!event.relatedTarget) { markDropTarget(false); hoverApp(null); }
  }, true);
  document.addEventListener("drop", event => {
    markDropTarget(false);
    hoverApp(null);
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    const paths = Array.from(event.dataTransfer.files, file => webUtils.getPathForFile(file)).filter(Boolean);
    if (paths.length) ipcRenderer.invoke("bottom-panel", "pin-files", paths);
  }, true);
}
