const api = window.bottomBar;
const bar = document.querySelector(".bar");
const appList = document.querySelector("#windows");
const clock = document.querySelector("#clock");
const date = document.querySelector("#date");
const timeFormat = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" });
function updateClock() {
  const now = new Date();
  clock.textContent = timeFormat.format(now);
  date.textContent = dateFormat.format(now);
  setTimeout(updateClock, 60000 - Date.now() % 60000);
}
updateClock();

function measure() {
  let columns = 0;
  let controls = 0;
  for (const child of bar.children) {
    if (child.hidden || (child === appList && !child.children.length)) continue;
    columns++;
    controls += child === appList ? child.children.length * 39 + 2 : child.offsetWidth;
  }
  api.action("measure", controls + Math.max(0, columns - 1) * 2 + 18);
}
let displayed = "";
const windowButtons = new Map();
const pinDragType = "application/x-bayhan-dock-pin";
const keyFor = item => item.pinKey || item.id + ":" + item.handle;
function buildWindowButton(item) {
  const button = document.createElement("button");
  button.className = "window";
  if (item.pinKey) {
    button.draggable = true;
    button.dataset.pinKey = item.pinKey;
    button.addEventListener("dragstart", event => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(pinDragType, item.pinKey);
    });
  }
  // one window: bring it up (or start the pin). Several: the first, then the next one each click while the app is in front
  button.onclick = () => {
    const current = button.item;
    const windows = current.windows || [];
    if (windows.length > 1) {
      button.cycle = current.active ? ((button.cycle ?? 0) + 1) % windows.length : 0;
      const window = windows[button.cycle];
      return api.action("activate", { id: window.id, handle: window.handle });
    }
    return current.pinKey ? api.action("launch-pin", current.pinKey) : api.action("activate", { id: Number(button.dataset.id), handle: button.dataset.handle });
  };
  // middle click opens another window of the app
  button.addEventListener("auxclick", event => {
    if (event.button !== 1) return;
    event.preventDefault();
    api.action("new-instance", { id: Number(button.dataset.id), handle: button.dataset.handle, pinKey: button.item.pinKey });
  });
  button.addEventListener("mousedown", event => { if (event.button === 1) event.preventDefault(); });
  function openWindowMenu(event) {
    event.preventDefault();
    event.stopPropagation();
    const rect = button.getBoundingClientRect();
    api.action("window-menu", { id: Number(button.dataset.id), handle: button.dataset.handle, pinKey: item.pinKey, anchor: rect.x + rect.width / 2 });
  }
  button.oncontextmenu = openWindowMenu;
  button.onkeydown = event => {
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) openWindowMenu(event);
  };
  return button;
}
function syncWindowButton(button, item) {
  button.item = item;
  button.dataset.id = String(item.id);
  button.dataset.handle = item.handle || "";
  button.classList.toggle("inactive-pin", !!item.pinKey && !item.handle);
  button.classList.toggle("active", !!item.active);
  button.classList.toggle("attention", !!item.attention);
  const count = item.windows?.length || 0;
  if (count > 1) button.dataset.count = String(count);
  else delete button.dataset.count;
  const title = count > 1 ? `${item.title} · ${count} pencere` : item.title;
  const label = title + (item.attention ? " · dikkat istiyor" : "");
  if (button.title !== label) {
    button.title = label;
    button.setAttribute("aria-label", label);
  }
  if (item.active) button.setAttribute("aria-current", "true");
  else button.removeAttribute("aria-current");
  const nextIcon = item.icon || "";
  if (button.dataset.icon !== nextIcon) {
    button.dataset.icon = nextIcon;
    if (nextIcon) {
      const img = document.createElement("img");
      img.src = nextIcon;
      img.alt = "";
      img.draggable = false;
      button.replaceChildren(img);
    } else {
      const symbol = document.createElement("span");
      symbol.className = "generic-app";
      symbol.textContent = item.title.trim().slice(0, 1).toLocaleUpperCase("tr-TR");
      symbol.setAttribute("aria-hidden", "true");
      button.replaceChildren(symbol);
    }
  }
  return button;
}
function drawWindows(list) {
  if (!Array.isArray(list)) return;
  const signature = JSON.stringify(list);
  if (signature === displayed) return;
  displayed = signature;
  const activeKeys = new Set();
  const nodes = list.map(item => {
    const key = keyFor(item);
    activeKeys.add(key);
    let button = windowButtons.get(key);
    if (!button) {
      button = buildWindowButton(item);
      windowButtons.set(key, button);
    }
    return syncWindowButton(button, item);
  });
  for (const key of windowButtons.keys()) {
    if (!activeKeys.has(key)) { windowButtons.get(key).remove(); windowButtons.delete(key); }
  }
  nodes.forEach((button, index) => {
    const current = appList.children[index];
    if (current !== button) appList.insertBefore(button, current || null);
  });
  appList.hidden = list.length === 0;
  measure();
}
appList.addEventListener("wheel", event => {
  if (!event.deltaY || appList.scrollWidth <= appList.clientWidth) return;
  event.preventDefault();
  appList.scrollLeft += event.deltaY;
}, { passive: false });
function pinDropTarget(event) {
  return event.dataTransfer.types.includes(pinDragType) ? event.target.closest("button[data-pin-key]") : null;
}
appList.addEventListener("dragover", event => {
  if (!pinDropTarget(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
});
appList.addEventListener("drop", event => {
  const target = pinDropTarget(event);
  if (!target) return;
  event.preventDefault();
  const bounds = target.getBoundingClientRect();
  api.action("move-pin", {
    key: event.dataTransfer.getData(pinDragType),
    anchor: target.dataset.pinKey,
    after: event.clientX >= bounds.left + bounds.width / 2,
  });
});
let hideDock;
bar.addEventListener("pointerenter", () => {
  clearTimeout(hideDock);
  api.action("dock-hover", true);
});
bar.addEventListener("pointerleave", () => {
  clearTimeout(hideDock);
  hideDock = setTimeout(() => api.action("dock-hover", false), 300);
});
bar.addEventListener("contextmenu", event => {
  event.preventDefault();
  api.action("context-menu");
});
for (const button of bar.querySelectorAll("[data-action]")) {
  const name = button.dataset.action;
  const invoke = () => {
    const rect = button.getBoundingClientRect();
    return api.action(name, rect.x + rect.width / 2);
  };
  button.onclick = invoke;
}
api.onAppearance(({theme, motion, clockPanel, collapsed}) => {
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.motion = motion;
  document.documentElement.dataset.collapsed = String(!!collapsed);
  clock.closest("button").hidden = clockPanel === "top";
  // the clock opens the notification center; the bell stands in for it when the clock is up top
  document.querySelector(".bell").hidden = clockPanel !== "top";
  measure();
});
api.onMedia(({active, playing}) => {
  const button = document.querySelector(".media");
  button.hidden = !active;
  button.dataset.playing = String(playing);
  button.setAttribute("aria-label", playing ? "Duraklat" : "Oynat");
  button.querySelector("path").setAttribute("d", playing ? "M9 6v12m6-12v12" : "M9 6v12l10-6z");
  measure();
});
let receivedWindows = false;
api.onWindows(list => { receivedWindows = true; drawWindows(list); });
api.action("list").then(list => { if (!receivedWindows) drawWindows(list); });
requestAnimationFrame(measure);

const grip = document.getElementById("dock-resize");
let resizeDrag = null, resizeFrame = 0;
function dragWidth(event) {
  return resizeDrag.width + 2 * (event.screenX - resizeDrag.x);
}
grip.addEventListener("pointerdown", event => {
  if (event.button !== 0) return;
  resizeDrag = { x: event.screenX, width: innerWidth };
  grip.setPointerCapture(event.pointerId);
});
grip.addEventListener("pointermove", event => {
  if (!resizeDrag) return;
  const width = dragWidth(event);
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => api.action("dock-width", { mode: "preview", width }));
});
function endResize(event, cancelled) {
  if (!resizeDrag) return;
  cancelAnimationFrame(resizeFrame);
  const width = cancelled ? resizeDrag.width : dragWidth(event);
  const moved = Math.abs(width - resizeDrag.width) > 4;
  resizeDrag = null;
  api.action("dock-width", { mode: !cancelled && moved ? "save" : "cancel", width });
}
grip.addEventListener("pointerup", event => endResize(event, false));
grip.addEventListener("pointercancel", event => endResize(event, true));
grip.addEventListener("dblclick", () => api.action("dock-width", { mode: "reset" }));
grip.addEventListener("keydown", event => {
  if (!["ArrowLeft", "ArrowRight", "Home"].includes(event.key)) return;
  event.preventDefault();
  if (event.key === "Home") api.action("dock-width", { mode: "reset" });
  else api.action("dock-width", { mode: "save", width: innerWidth + (event.key === "ArrowRight" ? 30 : -30) });
});
