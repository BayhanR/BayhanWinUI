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
    // margins count too: the divider's 3 px each side left the app strip short and cut off its last icon
    const style = getComputedStyle(child);
    controls += (child === appList ? child.children.length * 39 + 2 : child.offsetWidth) +
      parseFloat(style.marginLeft) + parseFloat(style.marginRight);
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
  // one window: bring it up, or minimize it when it is already in front (or start the pin). Several: the first, then the next one each click while the app is in front
  button.onclick = () => {
    const current = button.item;
    const windows = current.windows || [];
    if (windows.length > 1) {
      button.cycle = current.active ? ((button.cycle ?? 0) + 1) % windows.length : 0;
      const window = windows[button.cycle];
      return api.action("activate", { id: window.id, handle: window.handle });
    }
    return current.pinKey ? api.action("launch-pin", current.pinKey) : api.action("activate", { id: Number(button.dataset.id), handle: button.dataset.handle, toggle: true });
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
  sendDockRects();
}
// Windows asks where a minimizing window should shrink to; main hands the helper each button's spot
let rectsTimer = 0;
function sendDockRects() {
  clearTimeout(rectsTimer);
  rectsTimer = setTimeout(() => {
    const list = [];
    for (const button of appList.children) {
      const handles = (button.item?.windows || []).map(window => window.handle).filter(Boolean);
      if (!handles.length && button.dataset.handle) handles.push(button.dataset.handle);
      if (!handles.length) continue;
      const rect = button.getBoundingClientRect();
      list.push({ handles, x: rect.x, y: rect.y, w: rect.width, h: rect.height });
    }
    api.action("dock-rects", list);
  }, 400);
}
window.addEventListener("resize", sendDockRects);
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
  // hidden icons: one click opens our list, a double click Windows' own overflow with the apps' real menus
  if (name === "tray") {
    let single;
    button.onclick = event => {
      clearTimeout(single);
      if (event.detail <= 0) invoke();
      else if (event.detail === 1) single = setTimeout(invoke, 280);
    };
    button.ondblclick = () => { clearTimeout(single); api.action("native-tray"); };
  } else button.onclick = invoke;
}
api.onAppearance(({theme, motion, clockPanel, collapsed, tone, buttons, custom}) => {
  // buttons turned off in Settings › Sistem › Alt çubuktaki düğmeler
  for (const [name, shown] of Object.entries(buttons || {})) {
    const button = bar.querySelector(`[data-action="${name}"]`);
    if (button) button.hidden = shown === false;
  }
  document.documentElement.dataset.theme = theme;
  window.applyCustomLook?.(custom || null);
  document.documentElement.dataset.tone = tone || "dark";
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
// the quick settings button shows how the PC is connected
const NETWORK = {
  wifi: ["M3 9a14 14 0 0 1 18 0M6 12a9 9 0 0 1 12 0m-9 3a5 5 0 0 1 6 0m-3 3h.01", "Wi-Fi"],
  ethernet: ["M7 4h10v7H7zM9 4v3m3-3v3m3-3v3M12 11v4M5 15h14v5H5z", "Ethernet"],
  none: ["M3 9a14 14 0 0 1 18 0M6 12a9 9 0 0 1 12 0m-3 6h.01M4 4l16 16", "bağlantı yok"],
};
api.onNetwork(kind => {
  const [shape, name] = NETWORK[kind] || NETWORK.wifi;
  const button = document.querySelector('[data-action="quick"]');
  button.querySelector("path").setAttribute("d", shape);
  button.title = `Hızlı ayarlar · ${name}`;
  button.setAttribute("aria-label", button.title);
});
// the sound button shows the system volume: a number and a short line that fills with it
const SOUND = {
  off: "M3 10v4h4l5 4V6l-5 4H3zm13 0 5 5m0-5-5 5",
  low: "M3 10v4h4l5 4V6l-5 4H3zm12-1a4 4 0 0 1 0 6",
  high: "M3 10v4h4l5 4V6l-5 4H3zm12-1a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10",
};
api.onVolume?.(({vol, mute}) => {
  const button = document.querySelector('[data-action="audio"]');
  const level = button.querySelector(".vol-level");
  const percent = Math.round(Math.min(1, Math.max(0, Number(vol) || 0)) * 100);
  const silent = !!mute || percent === 0;
  button.querySelector("path").setAttribute("d", silent ? SOUND.off : percent < 50 ? SOUND.low : SOUND.high);
  button.dataset.muted = String(!!mute);
  level.querySelector("b").textContent = String(percent);
  level.querySelector("i i").style.width = (mute ? 0 : percent) + "%";
  const changed = level.hidden;
  level.hidden = false;
  button.title = `Ses: ${mute ? "kapalı" : "%" + percent} · giriş ve çıkış`;
  button.setAttribute("aria-label", button.title);
  if (changed) measure();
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

// ---- Magnifying icons ----
// App icons near the pointer grow from their base. They stay in their slots: pushing neighbours
// aside ran the last ones off the end of the strip, and at this size two grown icons still fit; a press squeezes the icon a little, and on leaving they spring back. Start, search and
// the tray stay still. The loop only runs while the pointer is on the bar or the icons are still
// settling, so a quiet dock costs nothing.
const goo = { on: false, x: null, pressed: null, frame: 0, items: [] };
const SPREAD = 44, GROW = 0.28;
function gooMeasure() {
  goo.items = [...appList.querySelectorAll(".window")].map(button => {
    const old = goo.items.find(item => item.button === button);
    const rect = button.getBoundingClientRect();
    const center = rect.left + rect.width / 2;
    return old ? Object.assign(old, { center }) : { button, center, s: spring(1) };
  });
}
function spring(x) { return { x, v: 0 }; }
function step(s, target, k, damping) {
  s.v = (s.v + (target - s.x) * k) * damping;
  s.x += s.v;
  if (Math.abs(s.v) > 0.0005 || Math.abs(target - s.x) > 0.0005) return true;
  s.x = target;
  return false;
}
function gooFrame() {
  goo.frame = 0;
  let moving = false;
  for (const item of goo.items) {
    let target = 1;
    if (goo.x !== null) {
      const d = goo.x - item.center;
      target = (1 + GROW * Math.exp(-(d * d) / (2 * SPREAD * SPREAD))) * (goo.pressed === item.button ? 0.9 : 1);
    }
    if (step(item.s, target, 0.24, 0.62)) moving = true;
  }
  for (const item of goo.items) {
    item.button.style.zIndex = item.s.x > 1.01 ? String(Math.round(item.s.x * 100)) : "";
    const icon = item.button.firstElementChild;
    if (icon) {
      icon.classList.add("goo");
      icon.style.transform = item.s.x === 1 ? "" : `scale(${item.s.x.toFixed(4)})`;
    }
  }
  if (moving || goo.x !== null) goo.frame = requestAnimationFrame(gooFrame);
}
function gooRest() {
  for (const item of goo.items) {
    item.s = spring(1);
    item.button.style.zIndex = "";
    const icon = item.button.firstElementChild;
    if (icon) icon.style.transform = "";
  }
}
function gooKick() { if (!goo.frame) goo.frame = requestAnimationFrame(gooFrame); }
function gooEnabled() {
  return goo.on && document.documentElement.dataset.collapsed !== "true" &&
    document.documentElement.dataset.motion !== "off" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}
bar.addEventListener("pointermove", event => {
  if (!gooEnabled() || resizeDrag) return;
  if (goo.x === null) gooMeasure();
  goo.x = event.clientX;
  gooKick();
});
bar.addEventListener("pointerleave", () => { goo.x = null; goo.pressed = null; if (goo.items.length) gooKick(); });
bar.addEventListener("pointerdown", event => {
  if (!gooEnabled() || event.button !== 0) return;
  goo.pressed = goo.items.find(item => item.button.contains(event.target))?.button || null;
  gooKick();
});
addEventListener("pointerup", () => { if (goo.pressed) { goo.pressed = null; gooKick(); } });
// the strip scrolls and redraws: measure again on the next move
appList.addEventListener("scroll", () => { if (goo.x !== null) gooMeasure(); }, { passive: true });
new MutationObserver(() => { if (goo.x !== null) gooMeasure(); }).observe(appList, { childList: true });
api.onAppearance(({dockStyle, magnify}) => {
  document.documentElement.dataset.dockStyle = dockStyle === "flat" ? "flat" : "glass";
  goo.on = magnify !== false;
  bar.classList.toggle("magnify", goo.on);
  if (!gooEnabled()) { goo.x = null; cancelAnimationFrame(goo.frame); goo.frame = 0; gooRest(); }
});
