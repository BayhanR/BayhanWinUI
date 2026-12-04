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

function combine(pins, windows, icons) {
  const matched = new Map();
  const unassigned = [];
  const pinsByPath = new Map(pins.filter(pin => pin.target).map(pin => [pin.key, pin]));
  for (const item of windows) {
    const pin = pinsByPath.get(appKey(item.path));
    if (pin) {
      if (!matched.has(pin.key)) matched.set(pin.key, item);
    } else unassigned.push(item);
  }

  const used = new Set();
  for (const pin of pins) {
    const name = processName(pin.target || pin.link);
    if (!name || pins.filter(other => processName(other.target || other.link) === name).length !== 1) continue;
    const exact = matched.has(pin.key);
    const candidates = unassigned.filter(item => (!exact || !appKey(item.path)) && processName(item.path || item.name) === name);
    const paths = new Set(candidates.map(item => appKey(item.path)).filter(Boolean));
    if (!candidates.length || paths.size > 1) continue;
    if (!exact) matched.set(pin.key, candidates[0]);
    for (const item of candidates) used.add(item);
  }

  const saved = pins.map(pin => {
    const running = matched.get(pin.key);
    return { ...running, title: pin.title, ...(running && { windowTitle: running.title }), icon: running?.icon || icons.get(pin.key) || "", pinKey: pin.key };
  });
  return [...saved, ...unassigned.filter(item => !used.has(item))];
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
  if (!item.handle || /^applicationframehost$/i.test(item.name || "")) return "";
  return appKey(item.path) || (item.name ? "name:" + item.name.toLowerCase() : "");
}
function group(entries) {
  const out = [], owners = new Map();
  for (const item of entries) {
    const key = groupKey(item);
    const window = item.handle ? { id: item.id, handle: item.handle, title: item.windowTitle || item.title } : null;
    const owner = key && owners.get(key);
    if (owner) { owner.windows.push(window); continue; }
    const { windowTitle, ...entry } = item;
    entry.windows = window ? [window] : [];
    if (key) owners.set(key, entry);
    out.push(entry);
  }
  return out;
}
module.exports = { makePin, validPins, combine, movePin, group };
