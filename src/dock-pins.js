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
function combine(pins, windows, icons) {
  const remaining = windows.slice();
  const saved = pins.map(pin => {
    const index = remaining.findIndex(item => appKey(item.path) === pin.key);
    const running = index < 0 ? null : remaining.splice(index, 1)[0];
    return { ...running, title: pin.title, icon: running?.icon || icons.get(pin.key) || "", pinKey: pin.key };
  });
  return [...saved, ...remaining];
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
module.exports = { makePin, validPins, combine, movePin };
