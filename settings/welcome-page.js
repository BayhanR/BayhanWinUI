const field = id => document.getElementById(id);

window.welcome.load().then(({ node, showBattery }) => {
  field("login").checked = false;
  field("notifications").checked = false;
  field("hooks").checked = false;
  field("showBattery").checked = showBattery === true;
  if (!node) field("hooksNote").textContent += " Bağlantı için gerekli Node.js, PATH üzerinde bulunamadı.";
});

field("continue").addEventListener("click", async () => {
  field("continue").disabled = true;
  try {
    await window.welcome.finish({ login: field("login").checked, notifications: field("notifications").checked, hooks: field("hooks").checked, showBattery: field("showBattery").checked });
  } catch (e) {
    field("status").textContent = `Bağlantı kurulamadı: ${e.message}. Devam etmek için bu seçeneği kapat.`;
    field("continue").disabled = false;
  }
});
