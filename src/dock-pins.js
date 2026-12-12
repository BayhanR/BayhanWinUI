const path = require("node:path").win32;
const appKey = file => typeof file === "string" && path.isAbsolute(file) && path.extname(file).toLowerCase() === ".exe"
  ? path.normalize(file).toLowerCase() : "";
const linkKey = file => typeof file === "string" && path.isAbsolute(file) && path.extname(file).toLowerCase() === ".lnk"
  ? path.normalize(file).toLowerCase() : "";
function makePin(file, readShortcut) {
  if (typeof file !== "string" || !path.isAbsolute(file)) return null;
  const link = linkKey(file) ? file : "";
  let target = file;
  if (link) {
    try { target = readShortcut(link).target || ""; } catch { target = ""; }
  }
  const key = target ? appKey(target) : linkKey(link);
  if (!key) return null;
  return { key, target, link, title: path.basename(file, path.extname(file)) };
}
function validPins(pins) {
  return Array.isArray(pins) && pins.length <= 32 && pins.every(pin => pin && (pin.target ? appKey(pin.target) : linkKey(pin.link)) &&
    pin.key === (pin.target ? appKey(pin.target) : linkKey(pin.link)) && typeof pin.title === "string" && pin.title.length > 0 &&
    (pin.link === "" || !!linkKey(pin.link)));
}
const processName = value => path.basename(value || "").replace(/\.(?:exe|lnk)$/i, "").toLowerCase();

// Game libraries sit inside launcher folders (Steam's steamapps): their games are not the launcher
const LIBRARY = /[\\/](?:steamapps|epic games|xboxgames|gog games|riot games|ea games|ubisoft game launcher[\\/]games)[\\/]/i;
// A launcher's window often belongs to a helper program in its own folder: Steam's is
// bin\cef\…\steamwebhelper.exe. Such a window joins the pin when its program sits under the pin's
// folder, outside a game library, and its name or title says it is the same app.
function helperOf(pin, item) {
  if (!pin.target || !item.path) return false;
  const file = appKey(item.path), folder = path.dirname(appKey(pin.target)) + "\\";
  if (!file || !file.startsWith(folder) || LIBRARY.test(file.slice(folder.length - 1))) return false;
  const name = processName(pin.target), title = String(item.title || "").trim().toLowerCase();
  return name.length >= 3 && (processName(file).startsWith(name) || title === name || title === pin.title.toLowerCase());
}
function combine(pins, windows, icons) {
  const matched = new Map(), owner = new Map();
  const unassigned = [];
  const pinsByPath = new Map(pins.filter(pin => pin.target).map(pin => [pin.key, pin]));
  const claim = (pin, item) => {
    owner.set(item, pin.key);
    if (!matched.has(pin.key)) matched.set(pin.key, item);
  };
  for (const item of windows) {
    const pin = pinsByPath.get(appKey(item.path));
    if (pin) claim(pin, item);
    else unassigned.push(item);
  }

  for (const pin of pins) {
    const name = processName(pin.target || pin.link);
    if (!name || pins.filter(other => processName(other.target || other.link) === name).length !== 1) continue;
    const exact = matched.has(pin.key);
    const candidates = unassigned.filter(item => !owner.has(item) && (!exact || !appKey(item.path)) && processName(item.path || item.name) === name);
    const paths = new Set(candidates.map(item => appKey(item.path)).filter(Boolean));
    if (!candidates.length || paths.size > 1) continue;
    for (const item of candidates) claim(pin, item);
  }
  for (const item of unassigned) {
    if (owner.has(item)) continue;
    const owners = pins.filter(pin => helperOf(pin, item));
    if (owners.length === 1) claim(owners[0], item);
  }

  const saved = pins.map(pin => {
    const running = matched.get(pin.key);
    return { ...running, title: pin.title, ...(running && { windowTitle: running.title, group: pin.key }), icon: running?.icon || icons.get(pin.key) || "", pinKey: pin.key };
  });
  // a pinned app's other windows follow it, and group() puts them on its button
  const extra = windows.filter(item => owner.has(item) && matched.get(owner.get(item)) !== item).map(item => ({ ...item, group: owner.get(item) }));
  return [...saved, ...extra, ...unassigned.filter(item => !owner.has(item))];
}
function movePin(pins, key, anchor, after) {
  if (key === anchor) return pins;
  const pin = pins.find(item => item.key === key);
  if (!pin) return pins;
  const ordered = pins.filter(item => item !== pin);
  const target = ordered.findIndex(item => item.key === anchor);
  if (target < 0) return pins;
  ordered.splice(target + (after ? 1 : 0), 0, pin);
  return ordered.every((item, index) => item === pins[index]) ? pins : ordered;
}
// Windows of one app share a button: the first keeps its place and lists them all. Store apps
// all run in ApplicationFrameHost, so each of those keeps its own button.
function groupKey(item) {
  if (!item.handle) return "";
  if (item.group) return "pin:" + item.group;
  if (/^applicationframehost$/i.test(item.name || "")) return "";
  return appKey(item.path) || (item.name ? "name:" + item.name.toLowerCase() : "");
}
function group(entries) {
  const out = [], owners = new Map();
  for (const item of entries) {
    const key = groupKey(item);
    const window = item.handle ? { id: item.id, handle: item.handle, title: item.windowTitle || item.title } : null;
    const owner = key && owners.get(key);
    if (owner) { owner.windows.push(window); continue; }
    const { windowTitle, group: _group, ...entry } = item;
    entry.windows = window ? [window] : [];
    if (key) owners.set(key, entry);
    out.push(entry);
  }
  return out;
}
module.exports = { makePin, validPins, combine, movePin, group };
