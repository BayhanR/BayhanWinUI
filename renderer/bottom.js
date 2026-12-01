const windows = document.querySelector("#windows");
const clock = document.querySelector("#clock");
const timeFormat = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "full" });
function updateClock() {
  const now = new Date();
  clock.textContent = timeFormat.format(now);
  clock.parentElement.title = dateFormat.format(now);
}
updateClock();
function scheduleClock() {
  setTimeout(() => {
    updateClock();
    scheduleClock();
  }, 60000 - Date.now() % 60000);
}
scheduleClock();
document.addEventListener("visibilitychange", () => { if (!document.hidden) updateClock(); });

let lastRefresh = 0;
let displayedWindows = "";
async function refreshWindows() {
  if (Date.now() - lastRefresh < 2000) return;
  lastRefresh = Date.now();
  const list = await window.bottomBar.action("list");
  if (!Array.isArray(list)) return;
  const signature = JSON.stringify(list);
  if (signature === displayedWindows) return;
  displayedWindows = signature;
  windows.replaceChildren(...list.map(item => {
    const button = document.createElement("button");
    button.className = "window";
    button.title = item.title;
    button.textContent = item.title;
    button.onclick = () => window.bottomBar.action("activate", item.id);
    return button;
  }));
}
windows.addEventListener("wheel", event => {
  if (!event.deltaY || windows.scrollWidth <= windows.clientWidth) return;
  event.preventDefault();
  windows.scrollLeft += event.deltaY;
}, { passive: false });
const bar = document.querySelector(".bar");
bar.addEventListener("contextmenu", event => {
  event.preventDefault();
  window.bottomBar.action("context-menu");
});
bar.addEventListener("pointerenter", refreshWindows);
bar.addEventListener("focusin", refreshWindows);
for (const button of document.querySelectorAll("[data-action]")) {
  button.onclick = () => window.bottomBar.action(button.dataset.action);
}
refreshWindows();

window.bottomBar.action("capabilities").then(capabilities => {
  document.querySelector('[data-action="widgets"]').hidden = !capabilities?.widgets;
});
