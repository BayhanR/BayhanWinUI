// BayhanWinUİ Start menu: the A–Z app list, pinned apps, recent files, power commands and
// where the window goes. No Electron here so it can be tested alone.
const fs = require("fs");
const path = require("path");

const appId = entry => "app:" + (entry.appId || entry.file);
const collator = new Intl.Collator("tr-TR", { sensitivity: "base", numeric: true });
const letterOf = name => {
  const first = String(name).trim().charAt(0).toLocaleUpperCase("tr-TR");
  return /\p{L}/u.test(first) ? first : "#";
};

// one entry per app id, sorted the way a Turkish reader expects (Ç after C, İ after I)
function appList(index) {
  const seen = new Set(), list = [];
  for (const entry of Array.isArray(index) ? index : []) {
    if (!entry || typeof entry.name !== "string" || !entry.name.trim() || (!entry.appId && !entry.file)) continue;
    const id = appId(entry);
    if (seen.has(id)) continue;
    seen.add(id);
    list.push({ id, name: entry.name.trim(), letter: letterOf(entry.name) });
  }
  return list.sort((a, b) => collator.compare(a.name, b.name));
}

const MAX_PINS = 24;
function validStartPins(pins) {
  return Array.isArray(pins) && pins.length <= MAX_PINS && new Set(pins).size === pins.length &&
    pins.every(id => typeof id === "string" && id.startsWith("app:") && id.length > 4 && id.length <= 600);
}
function togglePin(pins, id) {
  if (typeof id !== "string" || !id.startsWith("app:")) return pins;
  if (pins.includes(id)) return pins.filter(item => item !== id);
  return pins.length >= MAX_PINS ? pins : [...pins, id];
}
function movePin(pins, id, anchor, after) {
  if (id === anchor || !pins.includes(id) || !pins.includes(anchor)) return pins;
  const order = pins.filter(item => item !== id);
  order.splice(order.indexOf(anchor) + (after ? 1 : 0), 0, id);
  return order.every((item, index) => item === pins[index]) ? pins : order;
}

// first run: a few apps most people open, from what is installed, in this order
const SUGGESTED = [/^(dosya gezgini|file explorer)$/i, /^(ayarlar|settings)$/i, /^google chrome$/i, /^microsoft edge$/i, /^firefox$/i,
  /^(not defteri|notepad)$/i, /^(hesap makinesi|calculator)$/i, /^(fotoğraflar|photos)$/i, /^spotify/i, /^discord$/i,
  /^visual studio code$/i, /^(terminal|windows terminal)$/i, /^microsoft store$/i, /^paint$/i];
function suggestedPins(list, limit = 12) {
  const out = [];
  for (const pattern of SUGGESTED) {
    const hit = list.find(item => pattern.test(item.name));
    if (hit && !out.includes(hit.id)) out.push(hit.id);
    if (out.length >= limit) break;
  }
  return out;
}

// newest shortcuts in the Recent folder as { file, time }; main reads their targets and keeps the files that still exist
function recentLinks(dir, limit = 24) {
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names
    .filter(name => /\.lnk$/i.test(name))
    .map(name => {
      const file = path.join(dir, name);
      try { return { file, time: fs.statSync(file).mtimeMs }; } catch { return null; }
    })
    .filter(Boolean)
    .sort((a, b) => b.time - a.time)
    .slice(0, limit);
}

// apps opened from Start or the search, newest first: [{ id, at }]
const MAX_RECENT_APPS = 12;
function validRecentApps(list) {
  return Array.isArray(list) && list.length <= MAX_RECENT_APPS && list.every(item => item && typeof item.id === "string" &&
    item.id.startsWith("app:") && item.id.length <= 600 && Number.isFinite(item.at));
}
function recordApp(list, id, at = Date.now()) {
  if (typeof id !== "string" || !id.startsWith("app:")) return list;
  return [{ id, at }, ...list.filter(item => item.id !== id)].slice(0, MAX_RECENT_APPS);
}
// opened apps and files in one list, newest first
function mergeRecent(apps, files, limit = 8) {
  return [...apps, ...files].sort((a, b) => b.at - a.at).slice(0, limit);
}

const SLEEP = "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)";
const POWER = {
  lock: ["rundll32.exe", ["user32.dll,LockWorkStation"]],
  sleep: ["powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", SLEEP]],
  signout: ["shutdown.exe", ["/l"]],
  restart: ["shutdown.exe", ["/r", "/t", "0"]],
  shutdown: ["shutdown.exe", ["/s", "/t", "0"]],
  // Windows Update waits for a restart: install it while turning off, like Windows' own Start
  "update-shutdown": ["powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", path.join(__dirname, "power-update.ps1"), "shutdown"]],
  "update-restart": ["powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", path.join(__dirname, "power-update.ps1"), "restart"]],
};

// centred over the dock, inside the work area, a gap above the dock
function placement(work, dock, width, height, gap = 10) {
  const w = Math.min(width, work.width - 16), h = Math.min(height, work.height - 16);
  const centre = dock ? dock.x + dock.width / 2 : work.x + work.width / 2;
  const x = Math.round(Math.max(work.x + 8, Math.min(centre - w / 2, work.x + work.width - w - 8)));
  const bottom = dock ? Math.min(dock.y, work.y + work.height) - gap : work.y + work.height - gap;
  const y = Math.round(Math.max(work.y + 8, bottom - h));
  return { x, y, width: w, height: h };
}

module.exports = { appId, appList, validStartPins, togglePin, movePin, suggestedPins, recentLinks, validRecentApps, recordApp, mergeRecent, POWER, placement, MAX_PINS };
