const bar = window.bottomBar;
const view = new URLSearchParams(location.search).get("view");
const audio = view === "audio";
const status = document.querySelector("#audio-status");
const selects = [document.querySelector("#outputs"), document.querySelector("#inputs")];
const activePanel = document.querySelector(view === "start" ? "#start" : view === "application" ? "#application" : view === "tray" ? "#tray" : audio ? "#audio" : "#context");
activePanel.hidden = false;
bar.onMenuClosing(() => document.documentElement.classList.add("menu-closing"));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !event.defaultPrevented) bar.action("close-menu");
});
for (const button of activePanel.querySelectorAll("[data-action]")) {
  button.onclick = async () => {
    const done = await bar.action(button.dataset.action);
    if (view === "application" && !done) document.querySelector("#application-status").textContent = "Pencere artık açık değil veya işlem tamamlanamadı.";
  };
}
if (view === "start") {
  const search = document.querySelector("#start-search");
  const list = document.querySelector("#start-apps");
  const feedback = document.querySelector("#start-status");
  let apps = null;
  function drawApps() {
    if (!apps) return;
    const query = search.value.trim().toLocaleLowerCase("tr-TR");
    const matches = apps.filter(item => item.name.toLocaleLowerCase("tr-TR").includes(query));
    list.replaceChildren(...matches.map(item => {
      const button = document.createElement("button");
      const glyph = document.createElement("span");
      const name = document.createElement("span");
      glyph.className = "start-glyph";
      glyph.setAttribute("aria-hidden", "true");
      glyph.textContent = item.name.trim().slice(0, 1).toLocaleUpperCase("tr-TR");
      name.textContent = item.name;
      button.append(glyph, name);
      button.onclick = () => bar.action("start-launch", item.key);
      return button;
    }));
    list.scrollTop = 0;
    feedback.hidden = matches.length > 0;
    feedback.textContent = query ? "Uygulama bulunamadı." : "Listelenecek uygulama yok.";
  }
  search.oninput = drawApps;
  search.onkeydown = event => {
    const first = list.querySelector("button");
    if (!first || !["ArrowDown", "Enter"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "Enter") first.click();
    else first.focus();
  };
  search.focus();
  bar.action("start-list").then(entries => { apps = Array.isArray(entries) ? entries : []; drawApps(); })
    .catch(() => { feedback.textContent = "Uygulamalar yüklenemedi."; });
}
if (audio) {
  async function refresh(action, id) {
    for (const select of selects) select.disabled = true;
    status.textContent = action === "audio-select" ? "Değiştiriliyor…" : "";
    const devices = await bar.action(action, id).catch(() => null);
    if (!Array.isArray(devices)) {
      status.textContent = "Ses aygıtları güncellenemedi.";
      for (const select of selects) select.disabled = select.options.length <= 1;
      return;
    }
    for (const [flow, select] of selects.entries()) {
      const options = devices.filter(device => device.flow === flow);
      select.replaceChildren(...options.map(device => new Option(device.title, device.id, false, device.selected)));
      if (!options.length) select.add(new Option("Aygıt bulunamadı"));
      select.disabled = options.length < 2;
    }
    status.textContent = action === "audio-select" ? "Varsayılan aygıt değiştirildi." : "";
  }
  for (const select of selects) select.onchange = () => refresh("audio-select", select.value);
  refresh("audio-list");
} else if (view === "context" || view === "application") {
  if (view === "context") {
    bar.action("capabilities").then(capabilities => { document.querySelector("#windows-widgets").hidden = !capabilities?.widgets; });
  } else {
    document.querySelector("#application-title").textContent = new URLSearchParams(location.search).get("title");
  }
  activePanel.querySelector("button").focus({ preventScroll: true });
  activePanel.addEventListener("keydown", event => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...activePanel.querySelectorAll("button:not([hidden])")];
    const index = buttons.indexOf(document.activeElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length].focus();
  });
}
window.bottomBar.onAppearance(({theme, motion}) => {
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.motion = motion;
});
if (audio) {
  const slider = document.querySelector("#sound-volume");
  const display = document.querySelector("#volume-value");
  let pending, request = 0;
  async function volume(level) {
    const version = ++request;
    const state = await bar.action("audio-volume", level).catch(() => null);
    if (version !== request) return;
    slider.disabled = !Number.isFinite(state?.vol);
    if (slider.disabled) return;
    slider.value = Math.round(state.vol * 100);
    display.value = "%" + slider.value;
  }
  slider.oninput = () => { display.value = "%" + slider.value; };
  slider.onchange = () => {
    clearTimeout(pending);
    const level = Number(slider.value);
    pending = setTimeout(() => volume(level), 150);
  };
  for (const select of selects) select.addEventListener("change", () => {
    if (select === selects[0]) setTimeout(() => volume(), 500);
  });
  volume();
}

if (view === "tray") {
  const list = document.querySelector("#tray-apps");
  const actions = document.querySelector("#tray-actions");
  const feedback = document.querySelector("#tray-status");
  let selected = null;
  const action = name => { if (selected) bar.action(name, selected.id); };
  document.querySelector("#tray-open").onclick = () => action("background-open");
  document.querySelector("#tray-location").onclick = () => action("background-location");
  function showActions(item, button) {
    selected = item;
    for (const icon of list.querySelectorAll("button")) icon.setAttribute("aria-pressed", String(icon === button));
    actions.hidden = false;
    feedback.textContent = item.title;
    fitTray();
    document.querySelector("#tray-open").focus();
  }
  function fitTray() {
    const height = Math.ceil(activePanel.getBoundingClientRect().height) + 22;
    bar.action("tray-size", Math.max(80, Math.min(230, height)));
  }
  feedback.textContent = "Yükleniyor…";
  fitTray();
  bar.action("background-list").then(apps => {
    feedback.textContent = apps?.length ? "" : "Algılanan arka plan simgesi yok.";
    for (const item of apps ?? []) {
      const button = document.createElement("button");
      button.title = item.title;
      button.setAttribute("aria-label", item.title);
      button.setAttribute("aria-pressed", "false");
      if (item.icon) {
        const img = document.createElement("img");
        img.src = item.icon;
        img.alt = "";
        button.append(img);
      } else {
        const symbol = document.createElement("span");
        symbol.className = "generic-app";
        symbol.textContent = item.title.trim().slice(0, 1).toLocaleUpperCase("tr-TR");
        button.append(symbol);
      }
      button.onclick = () => bar.action("background-open", item.id);
      button.oncontextmenu = event => { event.preventDefault(); showActions(item, button); };
      button.onkeydown = event => {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          event.preventDefault();
          showActions(item, button);
        }
      };
      list.append(button);
    }
    fitTray();
  }).catch(() => { feedback.textContent = "Arka plan uygulamaları okunamadı."; fitTray(); });
}
