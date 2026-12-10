// Settings form: every change is saved straight away.
const form = document.querySelector("main");
const field = n => form.querySelector(`[name="${n}"]`);
const status = document.getElementById("status");
let saved, saves = 0, loaded = false, changedEarly = false;

const read = el => (el.type === "checkbox" || el.type === "radio" ? el.checked : el.value);
const snapshot = () => new Map([...form.querySelectorAll("[name]")].map(el => [el, read(el)]));

// `since` is the form when this answer was asked for: a field that differs now holds
// newer input than the answer, so it's left alone
function fill(s, since) {
  const fresh = el => read(el) === since.get(el);
  for (const el of form.querySelectorAll("[name]")) {
    if (!fresh(el)) continue;
    const v = s[el.name];
    if (el.type === "checkbox") el.checked = !!v;
    else if (el.type !== "radio" && v !== undefined && v !== null) el.value = v;
  }
  const fixed = /^#[0-9a-f]{6}$/i.test(s.accent);
  if (fresh(field("accentColor"))) field("accentColor").value = fixed ? s.accent : "#bf8cff";
  const mode = form.querySelector(`[name="accentMode"][value="${fixed ? "fixed" : "album"}"]`);
  if (fresh(mode)) mode.checked = true;
}

function collect() {
  const out = {};
  for (const el of form.querySelectorAll("[name]")) {
    if (el.type === "radio" || el.name === "accentColor") continue;
    out[el.name] = el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value.trim();
  }
  out.accent = form.querySelector('[name="accentMode"]:checked').value === "fixed" ? field("accentColor").value : "album";
  return out;
}

async function save() {
  const mine = ++saves, since = snapshot();
  try {
    saved = await window.settings.save(collect());
    if (mine === saves) fill(saved, since); // a newer save's answer is still to come
    drawEditor();
    status.textContent = "Kaydedildi.";
  } catch (e) {
    status.textContent = `Kaydedilemedi: ${e.message}`;
  }
  clearTimeout(form._t);
  form._t = setTimeout(() => (status.textContent = ""), 2000);
}
// before the settings have loaded the form is mostly empty: saving it would wipe them
form.addEventListener("change", () => { if (loaded) save(); else changedEarly = true; });
// picking a colour means using it
field("accentColor").addEventListener("input", () => { form.querySelector('[name="accentMode"][value="fixed"]').checked = true; });

// Theme Studio: share the current look as a code, or apply someone else's
document.getElementById("themeCopy").addEventListener("click", async () => {
  const code = await window.settings.themeCode();
  try { await navigator.clipboard.writeText(code); status.textContent = "Tema kodu kopyalandı."; }
  catch { document.getElementById("themeCode").value = code; status.textContent = "Kodu kutudan kopyala."; }
});
document.getElementById("themeApply").addEventListener("click", async () => {
  const box = document.getElementById("themeCode");
  try {
    saved = await window.settings.themeApply(box.value);
    fill(saved, snapshot());
    drawEditor();
    box.value = "";
    status.textContent = "Tema uygulandı.";
  } catch { status.textContent = "Tema kodu geçersiz."; }
});

// Theme editor: shown for the "Özel" theme; the small picture follows every change at once
const FONT_CSS = { system: '"Segoe UI Variable Text", "Segoe UI", sans-serif', mono: '"Cascadia Mono", Consolas, monospace', serif: "Georgia, Cambria, serif", narrow: 'Bahnschrift, "Segoe UI", sans-serif', retro: "Tahoma, Verdana, sans-serif" };
const RADIUS = { sharp: "3px", normal: "12px", round: "20px" };
function drawEditor() {
  const editor = document.getElementById("customEditor");
  if (!editor || !field("themeBase") || !field("customBg")) return;
  editor.hidden = field("themeBase").value !== "custom";
  const pv = document.getElementById("customPreview").style;
  pv.setProperty("--pv-bg", field("customBg").value);
  pv.setProperty("--pv-text", field("customText").value);
  pv.setProperty("--pv-accent", field("customAccent").value);
  pv.setProperty("--pv-alpha", String(Number(field("customOpacity").value) / 100));
  pv.setProperty("--pv-font", FONT_CSS[field("customFont").value] || "inherit");
  pv.setProperty("--pv-radius", RADIUS[field("customCorners").value] || "12px");
  document.getElementById("customOpacityValue").textContent = `%${field("customOpacity").value}`;
}
form.addEventListener("input", drawEditor);
form.addEventListener("change", drawEditor);
window.settings.themePresets?.().then(presets => {
  const box = document.getElementById("customPresets");
  if (!box) return;
  for (const [id, p] of Object.entries(presets || {})) {
    const button = document.createElement("button");
    button.type = "button";
    const dot = document.createElement("i");
    dot.style.background = `linear-gradient(135deg, ${p.bg} 50%, ${p.accent} 50%)`;
    button.append(dot, p.name);
    button.dataset.preset = id;
    button.onclick = () => {
      field("themeBase").value = "custom";
      field("customBg").value = p.bg; field("customText").value = p.text; field("customAccent").value = p.accent;
      field("customOpacity").value = p.opacity; field("customFont").value = p.font; field("customCorners").value = p.corners;
      drawEditor();
      if (loaded) save();
    };
    box.append(button);
  }
});

const atStart = snapshot();
window.settings.load().then(s => {
  saved = s; fill(s, atStart); loaded = true; drawEditor();
  if (changedEarly) save();
});

document.getElementById("closeSettings").onclick = () => window.close();
document.getElementById("quitApp").onclick = () => window.settings.quit();
