const api = window.bottomBar;
const $ = id => document.getElementById(id);
const query = $("query");
const views = { home: $("home"), all: $("all"), results: $("results") };
const pinDragType = "application/x-bayhan-start-pin";
let data = { apps: [], pins: [], recent: [], user: { name: "", initial: "" } };
let apps = new Map();
const icons = new Map();
const iconWaiters = new Map();

function show(view) {
  for (const [name, section] of Object.entries(views)) section.hidden = name !== view;
  closeFloats();
}

// ---- icons: fetched for what is drawn, a batch at a time ----
let iconQueue = new Set(), iconTimer = 0;
function requestIcon(id, img) {
  if (icons.has(id)) { if (icons.get(id)) img(icons.get(id)); return; }
  if (!iconWaiters.has(id)) iconWaiters.set(id, []);
  iconWaiters.get(id).push(img);
  iconQueue.add(id);
  clearTimeout(iconTimer);
  iconTimer = setTimeout(flushIcons, 30);
}
async function flushIcons() {
  const batch = [...iconQueue].slice(0, 24);
  for (const id of batch) iconQueue.delete(id);
  if (!batch.length) return;
  // one request per icon: each logo shows as soon as it is ready, and one slow icon (a game
  // that needs the list of installed apps) no longer holds back the rest of the batch
  await Promise.all(batch.map(async id => {
    const result = await api.start("icons", [id]).catch(() => []);
    const hit = Array.isArray(result) ? result[0] : null;
    const icon = hit?.icon ? { src: hit.icon, thumb: !!hit.thumb } : null;
    icons.set(id, icon);
    if (icon) for (const set of iconWaiters.get(id) || []) set(icon);
    iconWaiters.delete(id);
  }));
  if (iconQueue.size) flushIcons();
}
const visible = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    visible.unobserve(entry.target);
    const holder = entry.target;
    requestIcon(holder.dataset.icon, icon => {
      const img = document.createElement("img");
      img.src = icon.src; img.alt = ""; img.draggable = false;
      holder.classList.toggle("thumb", icon.thumb);
      holder.replaceChildren(img);
    });
  }
});
function iconFor(id, name) {
  const holder = document.createElement("span");
  holder.className = "icon";
  holder.dataset.icon = id;
  const letter = document.createElement("span");
  letter.className = "letter";
  letter.textContent = String(name).trim().charAt(0).toLocaleUpperCase("tr-TR") || "?";
  holder.append(letter);
  visible.observe(holder);
  return holder;
}

// ---- drawing ----
function appButton(app, kind) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = kind;
  button.setAttribute("role", "listitem");
  button.dataset.id = app.id;
  button.title = app.name;
  const label = document.createElement("span");
  label.textContent = app.name;
  if (kind === "row") {
    const text = document.createElement("span");
    text.className = "text";
    text.append(label);
    button.append(iconFor(app.id, app.name), text);
  } else button.append(iconFor(app.id, app.name), label);
  button.onclick = () => launch(app.id);
  button.oncontextmenu = event => openAppMenu(event, app);
  return button;
}
function drawPins() {
  const pins = data.pins.map(id => apps.get(id)).filter(Boolean);
  $("pins").replaceChildren(...pins.map(app => {
    const tile = appButton(app, "tile");
    tile.draggable = true;
    tile.addEventListener("dragstart", event => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(pinDragType, app.id);
      tile.classList.add("dragging");
    });
    tile.addEventListener("dragend", () => tile.classList.remove("dragging"));
    return tile;
  }));
  $("pins-empty").hidden = pins.length > 0;
}
function clearDropMarks() {
  for (const tile of $("pins").querySelectorAll(".drop-before, .drop-after")) tile.classList.remove("drop-before", "drop-after");
}
$("pins").addEventListener("dragover", event => {
  const tile = event.target.closest(".tile");
  if (!tile || !event.dataTransfer.types.includes(pinDragType)) return;
  event.preventDefault();
  const box = tile.getBoundingClientRect();
  clearDropMarks();
  tile.classList.add(event.clientX >= box.left + box.width / 2 ? "drop-after" : "drop-before");
});
$("pins").addEventListener("dragleave", event => { if (!$("pins").contains(event.relatedTarget)) clearDropMarks(); });
$("pins").addEventListener("drop", async event => {
  const tile = event.target.closest(".tile");
  clearDropMarks();
  if (!tile) return;
  event.preventDefault();
  const box = tile.getBoundingClientRect();
  const pins = await api.start("move-pin", { id: event.dataTransfer.getData(pinDragType), anchor: tile.dataset.id, after: event.clientX >= box.left + box.width / 2 });
  if (Array.isArray(pins)) { data.pins = pins; drawPins(); }
});
function fileButton(item) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "row";
  button.setAttribute("role", "listitem");
  button.title = item.name;
  const text = document.createElement("span");
  text.className = "text";
  const name = document.createElement("span");
  name.textContent = item.name;
  const folder = document.createElement("small");
  folder.textContent = item.folder;
  text.append(name, folder);
  button.append(iconFor(item.id, item.name), text);
  if (item.preview) button.classList.add("has-preview");
  button.dataset.id = item.id;
  button.onclick = () => item.kind === "app" ? launch(item.id) : run("open-recent", item.id);
  if (item.kind === "app" && apps.has(item.id)) button.oncontextmenu = event => openAppMenu(event, apps.get(item.id));
  return button;
}
function drawRecent() {
  $("recent").replaceChildren(...data.recent.map(fileButton));
  $("recent-empty").hidden = data.recent.length > 0;
}
let allDrawn = false;
function drawAll() {
  if (allDrawn) return;
  allDrawn = true;
  const nodes = [];
  let letter = "";
  for (const app of data.apps) {
    if (app.letter !== letter) {
      letter = app.letter;
      const head = document.createElement("div");
      head.className = "letter-head";
      head.textContent = letter;
      nodes.push(head);
    }
    nodes.push(appButton(app, "row"));
  }
  $("apps").replaceChildren(...nodes);
}

// ---- search: prefix, then word prefix, then anywhere, like the notch search ----
function score(q, name) {
  const t = name.toLocaleLowerCase("tr-TR");
  if (t === q) return 4;
  if (t.startsWith(q)) return 3;
  if (t.split(/[\s\-_.()]+/).some(word => word.startsWith(q))) return 2;
  return t.includes(q) ? 1 : 0;
}
let selected = 0, fileSearch = 0, fileTimer = 0;
function heading(text) {
  const head = document.createElement("div");
  head.className = "letter-head";
  head.textContent = text;
  return head;
}
async function searchFiles(q) {
  const seq = ++fileSearch;
  const files = await api.start("search", q).catch(() => []);
  if (seq !== fileSearch || views.results.hidden || !Array.isArray(files) || !files.length) return;
  $("matches").append(heading(files.every(file => file.preview) ? "Resimler" : "Dosyalar"), ...files.map(fileButton));
  $("matches-empty").hidden = true;
  markSelected();
}
// Windows Settings pages: "ekran ayarları" opens Display settings, like Windows Start
let settingsSearch = 0;
function settingButton(page) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "row setting";
  button.setAttribute("role", "listitem");
  button.title = page.name;
  const icon = document.createElement("span");
  icon.className = "icon gear";
  icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>';
  const text = document.createElement("span");
  text.className = "text";
  const name = document.createElement("span");
  name.textContent = page.name;
  const where = document.createElement("small");
  where.textContent = "Windows Ayarlar";
  text.append(name, where);
  button.append(icon, text);
  button.onclick = () => run("settings-open", page.key);
  return button;
}
async function searchSettings(q, appCount) {
  const seq = ++settingsSearch;
  const pages = await api.start("settings-search", q).catch(() => []);
  if (seq !== settingsSearch || views.results.hidden || !Array.isArray(pages) || !pages.length) return;
  const nodes = [heading("Ayarlar"), ...pages.map(settingButton)];
  // a settings page that fits the words better than any app goes first, like Windows
  const list = $("matches"), first = list.firstChild;
  const fileHead = [...list.children].find(node => node.classList.contains("letter-head") && node.textContent !== "Uygulamalar");
  if (!appCount) list.prepend(...nodes);
  else if (fileHead) fileHead.before(...nodes);
  else list.append(...nodes);
  if (!appCount && first) selected = 0;
  $("matches-empty").hidden = true;
  markSelected();
}
function drawResults() {
  const q = query.value.trim().toLocaleLowerCase("tr-TR");
  if (!q) { show("home"); return; }
  show("results");
  const hits = data.apps
    .map((app, order) => ({ app, s: score(q, app.name), order }))
    .filter(hit => hit.s > 0)
    .sort((a, b) => b.s - a.s || a.order - b.order)
    .slice(0, 12)
    .map(hit => hit.app);
  selected = 0;
  $("matches").replaceChildren(...(hits.length ? [heading("Uygulamalar")] : []), ...hits.map(app => appButton(app, "row")));
  $("matches-empty").hidden = hits.length > 0;
  markSelected();
  searchSettings(query.value.trim(), hits.length);
  fileSearch++;
  clearTimeout(fileTimer);
  fileTimer = setTimeout(() => searchFiles(query.value.trim()), 150);
}
const resultRows = () => [...$("matches").querySelectorAll("button")];
function markSelected() {
  const rows = resultRows();
  rows.forEach((row, index) => row.classList.toggle("selected", index === selected));
  rows[selected]?.scrollIntoView({ block: "nearest" });
}
query.addEventListener("input", drawResults);
query.addEventListener("keydown", event => {
  if (views.results.hidden) return;
  const rows = resultRows();
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!rows.length) return;
    selected = (selected + (event.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length;
    markSelected();
  } else if (event.key === "Enter" && rows[selected]) {
    event.preventDefault();
    rows[selected].click();
  }
});
// typing anywhere goes to the search box, like Windows Start
document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    event.preventDefault();
    if (!$("power-menu").hidden || !$("app-menu").hidden) closeFloats();
    else if (query.value) { query.value = ""; drawResults(); }
    else if (!views.all.hidden) show("home");
    else api.start("close");
    return;
  }
  if (document.activeElement !== query && event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) query.focus();
});

// ---- actions ----
function setStatus(text) {
  $("status").textContent = text;
  if (text) setTimeout(() => { if ($("status").textContent === text) $("status").textContent = ""; }, 3000);
}
async function run(action, value) {
  const done = await api.start(action, value).catch(() => false);
  if (!done) setStatus("İşlem tamamlanamadı.");
  return done;
}
const launch = id => run("launch", id);

let menuApp = null;
function closeFloats() {
  closePower();
  $("app-menu").hidden = true;
}
function openAppMenu(event, app) {
  event.preventDefault();
  closeFloats();
  menuApp = app;
  const menu = $("app-menu");
  menu.querySelector('[data-menu="pin"]').textContent = data.pins.includes(app.id) ? "Başlat’tan kaldır" : "Başlat’a sabitle";
  menu.querySelector('[data-menu="dock"]').hidden = !app.file;
  menu.querySelector('[data-menu="location"]').hidden = !app.file;
  menu.hidden = false;
  const box = document.querySelector(".start").getBoundingClientRect();
  const width = menu.offsetWidth, height = menu.offsetHeight;
  menu.style.left = Math.min(event.clientX, box.width - width - 8) + "px";
  menu.style.top = Math.min(event.clientY, box.height - height - 8) + "px";
  menu.querySelector("button").focus();
}
$("app-menu").addEventListener("click", async event => {
  const action = event.target.closest("[data-menu]")?.dataset.menu;
  if (!action || !menuApp) return;
  const app = menuApp;
  closeFloats();
  if (action === "open") launch(app.id);
  else if (action === "pin") {
    const pins = await api.start("toggle-pin", app.id);
    if (Array.isArray(pins)) { data.pins = pins; drawPins(); }
  } else if (action === "dock") {
    if (await run("pin-dock", app.id)) setStatus("Alt çubuğa sabitlendi.");
  } else if (action === "location") run("location", app.id);
});

// ---- power: the choices drip up out of the button; one click on a choice runs it ----
let powerTimer = 0;
function powerButtons() { return [...$("power-menu").querySelectorAll("button:not([hidden])")]; }
function showUpdate(pending) {
  for (const button of $("power-menu").querySelectorAll(".update")) button.hidden = !pending;
  $("power").querySelector(".update-dot").hidden = !pending;
}
function openPower() {
  const menu = $("power-menu");
  clearTimeout(powerTimer);
  menu.classList.remove("leaving");
  menu.hidden = false;
  // the one nearest the button rises first, and each starts from the button itself
  const buttons = powerButtons(), button = $("power").getBoundingClientRect();
  buttons.reverse().forEach((item, index) => {
    item.style.setProperty("--i", index);
    item.style.animation = "none"; // measured where it ends up, then the drop starts over
    item.style.setProperty("--from", Math.round(button.top + button.height / 2 - item.getBoundingClientRect().bottom) + "px");
    void item.offsetWidth;
    item.style.animation = "";
  });
  $("power").setAttribute("aria-expanded", "true");
  buttons.at(-1)?.focus({ preventScroll: true });
}
function closePower() {
  const menu = $("power-menu");
  $("power").setAttribute("aria-expanded", "false");
  if (menu.hidden || menu.classList.contains("leaving")) return;
  const motion = document.documentElement.dataset.motion !== "off" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!motion) { menu.hidden = true; return; }
  menu.classList.add("leaving");
  powerTimer = setTimeout(() => { menu.hidden = true; menu.classList.remove("leaving"); }, 360);
}
$("power").onclick = () => {
  const open = $("power-menu").hidden || $("power-menu").classList.contains("leaving");
  $("app-menu").hidden = true;
  if (open) openPower(); else closePower();
};
$("power-menu").addEventListener("click", event => {
  const button = event.target.closest("[data-power]");
  if (!button) return;
  closeFloats();
  run("power", button.dataset.power);
});
document.addEventListener("pointerdown", event => {
  if (!event.target.closest(".float, .bubbles, #power")) closeFloats();
});
$("show-all").onclick = () => { drawAll(); show("all"); };
$("show-home").onclick = () => show("home");
$("windows-start").onclick = () => run("windows-start");
$("open-files").onclick = () => run("files");
$("open-settings").onclick = () => run("settings");

// ---- data ----
function apply(next) {
  data = next;
  apps = new Map(data.apps.map(app => [app.id, app]));
  allDrawn = false;
  $("user-name").textContent = data.user.name || "Kullanıcı";
  $("avatar").textContent = data.user.initial || "•";
  showUpdate(!!data.updatePending);
  drawPins();
  drawRecent();
  if (!views.all.hidden) drawAll();
  if (!views.results.hidden) drawResults();
}
api.onAppearance(({ theme, motion, tone, custom }) => {
  document.documentElement.dataset.theme = theme;
  window.applyCustomLook?.(custom || null);
  document.documentElement.dataset.tone = tone || "dark";
  document.documentElement.dataset.motion = motion;
});
api.onStart(next => {
  apply(next);
  query.value = "";
  show("home");
  query.focus();
});
api.onStartUpdate?.(showUpdate);
api.start("data").then(next => { if (next) apply(next); query.focus(); });
