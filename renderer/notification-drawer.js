const list = document.querySelector("#items");
const empty = document.querySelector("#empty");
document.querySelector("#close").onclick = () => window.drawer.close();
document.addEventListener("mouseenter", () => window.drawer.hover(true));
document.addEventListener("mouseleave", () => window.drawer.hover(false));
window.drawer.onTheme(tokens => {
  for (const [name, value] of Object.entries(tokens)) document.documentElement.style.setProperty("--" + name, value);
});
let latestId;
window.drawer.onItems(items => {
  const scroll = latestId === items[0]?.id ? list.scrollTop : 0;
  latestId = items[0]?.id;
  empty.hidden = !!items.length;
  list.replaceChildren(...items.map(item => {
    const li = document.createElement("li");
    const button = document.createElement("button");
    if (item.icon) {
      const icon = document.createElement("img");
      icon.src = item.icon;
      icon.alt = "";
      button.append(icon);
    }
    const text = document.createElement("span");
    for (const [tag, value] of [["small", item.app], ["strong", item.title], ["span", item.body]]) {
      if (!value) continue;
      const part = document.createElement(tag);
      if (tag === "span") part.className = "body";
      part.textContent = value;
      text.append(part);
    }
    button.append(text);
    button.onclick = () => window.drawer.open(item.id);
    li.append(button);
    if (item.actions) {
      const actions = document.createElement("div");
      actions.className = "actions";
      for (const [action, label, available] of [["reply", "Yanıtla", item.actions.reply], ["snooze", "Ertele", true], ["dismiss", "Sil", item.actions.dismiss]]) {
        if (!available) continue;
        const control = document.createElement("button");
        control.textContent = label;
        control.onclick = () => action === "reply" ? window.drawer.open(item.id) : window.drawer.action(action, item.id);
        actions.append(control);
      }
      li.append(actions);
    }
    return li;
  }));
  list.scrollTop = scroll;
});
