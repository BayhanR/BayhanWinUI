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
function drawWindows(list) {
  if (!Array.isArray(list)) return;
  const signature = JSON.stringify(list);
  if (signature === displayed) return;
  displayed = signature;
  appList.replaceChildren(...list.map(item => {
    const button = document.createElement("button");
    button.className = "window";
    button.title = item.title;
    button.setAttribute("aria-label", item.title);
    if (item.icon) {
      const img = document.createElement("img");
      img.src = item.icon;
      img.alt = "";
      button.append(img);
    } else {
      const symbol = document.createElement("span");
      symbol.className = "generic-app";
      symbol.setAttribute("aria-hidden", "true");
      button.append(symbol);
    }
    button.onclick = () => api.action("activate", item.id);
    return button;
  }));
  appList.hidden = list.length === 0;
  measure();
}
appList.addEventListener("wheel", event => {
  if (!event.deltaY || appList.scrollWidth <= appList.clientWidth) return;
  event.preventDefault();
  appList.scrollLeft += event.deltaY;
}, { passive: false });
bar.addEventListener("contextmenu", event => {
  event.preventDefault();
  api.action("context-menu");
});
for (const button of bar.querySelectorAll("[data-action]")) {
  button.onclick = async () => {
    const result = await api.action(button.dataset.action);
    if (button.dataset.action === "tray" && result !== true) {
      button.title = result === "focused" ? "Windows bildirim alanı seçildi, Enter ile aç" : "Windows gizli simge menüsünü bulamadı";
      button.setAttribute("aria-label", button.title);
    }
  };
}
api.onAppearance(({theme, motion, clockPanel}) => {
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.motion = motion;
  clock.closest("button").hidden = clockPanel === "top";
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
api.onWindows(drawWindows);
api.action("list").then(drawWindows);
requestAnimationFrame(measure);
