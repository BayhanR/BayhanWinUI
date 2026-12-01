const list = document.querySelector("#items");
const empty = document.querySelector("#empty");
document.addEventListener("mouseenter", () => window.drawer.hover(true));
document.addEventListener("mouseleave", () => window.drawer.hover(false));
window.drawer.onTheme(tokens => {
  for (const [name, value] of Object.entries(tokens)) document.documentElement.style.setProperty("--" + name, value);
});
window.drawer.onItems(items => {
  const scroll = list.scrollTop;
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
    return li;
  }));
  list.scrollTop = scroll;
});
