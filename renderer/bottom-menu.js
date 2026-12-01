const bar = window.bottomBar;
const audio = new URLSearchParams(location.search).get("view") === "audio";
const status = document.querySelector("#audio-status");
const selects = [document.querySelector("#outputs"), document.querySelector("#inputs")];
const activePanel = document.querySelector(audio ? "#audio" : "#context");
activePanel.hidden = false;
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !event.defaultPrevented) bar.action("close-menu");
});
for (const button of activePanel.querySelectorAll("[data-action]")) {
  button.onclick = () => bar.action(button.dataset.action);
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
} else {
  activePanel.querySelector("button").focus({ preventScroll: true });
  activePanel.addEventListener("keydown", event => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...activePanel.querySelectorAll("button")];
    const index = buttons.indexOf(document.activeElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length].focus();
  });
}
