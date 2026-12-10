const bar = window.bottomBar;
const view = new URLSearchParams(location.search).get("view");
const audio = view === "audio";
const status = document.querySelector("#audio-status");
const selects = [document.querySelector("#outputs"), document.querySelector("#inputs")];
const activePanel = document.querySelector(view === "application" ? "#application" : view === "tray" ? "#tray" : view === "display" ? "#display" : view === "brightness" ? "#brightness" : audio ? "#audio" : "#context");
activePanel.hidden = false;
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !event.defaultPrevented) bar.action("close-menu");
});
for (const button of activePanel.querySelectorAll("[data-action]")) {
  button.onclick = async () => {
    const done = await bar.action(button.dataset.action);
    if (view === "application" && !done) document.querySelector("#application-status").textContent = "Pencere artık açık değil veya işlem tamamlanamadı.";
  };
}
function showVolume(vol) {
  const slider = document.querySelector("#sound-volume");
  slider.disabled = false;
  slider.dataset.known = "true";
  slider.value = Math.round(vol * 100);
  document.querySelector("#volume-value").value = "%" + slider.value;
}
if (audio) {
  let shown = false;
  function draw(devices) {
    shown = true;
    for (const [flow, select] of selects.entries()) {
      const options = devices.filter(device => device.flow === flow);
      select.replaceChildren(...options.map(device => new Option(device.title, device.id, false, device.selected)));
      if (!options.length) select.add(new Option("Aygıt bulunamadı"));
      select.disabled = options.length < 2;
    }
  }
  async function refresh(action, id) {
    // a fresh list in the background leaves the last known one usable; a change locks it until done
    if (action === "audio-select" || !shown) for (const select of selects) select.disabled = true;
    status.textContent = action === "audio-select" ? "Değiştiriliyor…" : "";
    const devices = await bar.action(action, id).catch(() => null);
    if (!Array.isArray(devices)) {
      status.textContent = "Ses aygıtları güncellenemedi.";
      for (const select of selects) select.disabled = select.options.length <= 1;
      return;
    }
    if (action === "audio-select" || !selects.some(select => select.matches(":focus"))) draw(devices);
    status.textContent = action === "audio-select" ? "Varsayılan aygıt değiştirildi." : "";
  }
  for (const select of selects) select.onchange = () => refresh("audio-select", select.value);
  bar.action("audio-cached").then(cache => {
    if (Array.isArray(cache?.devices) && !shown) draw(cache.devices);
    if (Number.isFinite(cache?.vol)) showVolume(cache.vol);
  }).finally(() => refresh("audio-list"));
} else if (view === "context" || view === "application") {
  if (view === "context") {
    bar.action("capabilities").then(capabilities => { document.querySelector("#windows-widgets").hidden = !capabilities?.widgets; });
  } else {
    const params = new URLSearchParams(location.search);
    document.querySelector("#application-title").textContent = params.get("title");
    activePanel.querySelector('[data-action="unpin"]').hidden = params.get("pinned") !== "true";
    if (params.get("running") !== "true") {
      activePanel.querySelector('[data-action="window-focus"]').hidden = true;
      activePanel.querySelector('[data-action="window-close"]').hidden = true;
    }
  }
  activePanel.querySelector("button:not([hidden])").focus({ preventScroll: true });
  activePanel.addEventListener("keydown", event => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...activePanel.querySelectorAll("button:not([hidden])")];
    const index = buttons.indexOf(document.activeElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length].focus();
  });
}
window.bottomBar.onAppearance(({theme, motion, tone, custom}) => {
  document.documentElement.dataset.theme = theme;
  window.applyCustomLook?.(custom || null);
  document.documentElement.dataset.tone = tone || "dark";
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
    if (!Number.isFinite(state?.vol)) { slider.disabled = slider.dataset.known !== "true"; return; }
    if (level === undefined && document.activeElement === slider) return;
    showVolume(state.vol);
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

// brightness: the built-in screen, or an external one that takes DDC/CI; null means neither
if (view === "brightness") {
  const slider = document.querySelector("#screen-brightness");
  const display = document.querySelector("#brightness-value");
  const note = document.querySelector("#brightness-status");
  let pending, request = 0;
  function show(bright, fresh) {
    if (Number.isFinite(bright)) {
      slider.disabled = false;
      if (document.activeElement !== slider || !fresh) slider.value = Math.round(bright);
      display.value = "%" + slider.value;
      note.textContent = "";
    } else if (fresh) {
      slider.disabled = true;
      slider.closest("label").hidden = true;
      note.textContent = "Bu ekranın parlaklığı buradan ayarlanamıyor; monitörün kendi düğmelerini kullan.";
    }
  }
  async function level(value) {
    const version = ++request;
    const state = await bar.action("bright-level", value).catch(() => null);
    if (version !== request) return;
    if (!state) { note.textContent = "Parlaklık okunamadı."; return; }
    show(state.bright, true);
  }
  slider.oninput = () => {
    display.value = "%" + slider.value;
    clearTimeout(pending);
    const value = Number(slider.value);
    pending = setTimeout(() => level(value), 120);
  };
  bar.action("bright-cached").then(bright => { if (Number.isFinite(bright)) show(bright, false); }).finally(() => level());
}

if (view === "tray") {
  const list = document.querySelector("#tray-apps");
  const actions = document.querySelector("#tray-actions");
  const feedback = document.querySelector("#tray-status");
  let selected = null;
  const action = name => { if (selected) bar.action(name, selected.id); };
  document.querySelector("#tray-open").onclick = () => action("background-open");
  document.querySelector("#tray-location").onclick = () => action("background-location");
  // close asks the app to quit; an app that ignores that gets a second, forced try only on another click
  const closeButton = document.querySelector("#tray-close");
  closeButton.onclick = async () => {
    if (!selected) return;
    const item = selected, button = list.querySelector('[aria-pressed="true"]');
    const force = closeButton.dataset.force === item.id + "";
    closeButton.disabled = true;
    feedback.textContent = force ? item.title + " zorla kapatılıyor…" : item.title + " kapatılıyor…";
    const result = await bar.action("background-close", { id: item.id, force }).catch(() => "running");
    closeButton.disabled = false;
    if (result === "running") {
      closeButton.dataset.force = item.id + "";
      closeButton.textContent = "Zorla kapat";
      feedback.textContent = item.title + " kapanmadı. Kaydedilmemiş işi gidebilir.";
    } else {
      button?.remove();
      selected = null;
      actions.hidden = true;
      feedback.textContent = item.title + (result === "gone" ? " artık çalışmıyor." : " kapatıldı.");
      if (!list.children.length) feedback.textContent += " Başka arka plan simgesi yok.";
    }
    fitTray();
  };
  function showActions(item, button) {
    selected = item;
    delete closeButton.dataset.force;
    closeButton.textContent = "Kapat";
    for (const icon of list.querySelectorAll("button")) icon.setAttribute("aria-pressed", String(icon === button));
    actions.hidden = false;
    feedback.textContent = item.title;
    fitTray();
    document.querySelector("#tray-open").focus();
  }
  function fitTray() {
    const height = Math.ceil(activePanel.getBoundingClientRect().height) + 22;
    bar.action("tray-size", Math.max(80, Math.min(280, height)));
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

// Win+P: the modes Windows' own Project panel offers, switched by DisplaySwitch
if (view === "display") {
  const feedback = document.querySelector("#display-status");
  const modes = [...document.querySelectorAll("#display [data-mode]")];
  bar.action("display-state").then(state => {
    for (const button of modes) button.setAttribute("aria-pressed", String(button.dataset.mode === state?.mode));
    feedback.textContent = state?.count > 1 ? state.count + " ekran bağlı" : "Tek ekran bağlı";
  });
  for (const button of modes) button.onclick = async () => {
    for (const other of modes) other.disabled = true;
    feedback.textContent = "Değiştiriliyor…";
    const done = await bar.action("project", button.dataset.mode).catch(() => false);
    if (!done) {
      for (const other of modes) other.disabled = false;
      feedback.textContent = "Ekran modu değiştirilemedi.";
    }
  };
}
