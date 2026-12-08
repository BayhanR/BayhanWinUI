const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const start = require("../src/start-menu");
const { checkConfig } = require("../src/config-check");

test("apps are listed once, A to Z the Turkish way, with a letter heading", () => {
  const list = start.appList([
    { name: "Zoom", file: "C:/z.lnk" }, { name: "Çizim", appId: "A!Draw" }, { name: "Chrome", file: "C:/c.lnk", appId: "Chrome" },
    { name: "Chrome", file: "C:/c.lnk", appId: "Chrome" }, { name: "7-Zip", file: "C:/7.lnk" }, { name: "  ", file: "C:/x.lnk" }, null,
  ]);
  assert.deepEqual(list.map(item => item.name), ["7-Zip", "Chrome", "Çizim", "Zoom"]);
  assert.deepEqual(list.map(item => item.letter), ["#", "C", "Ç", "Z"]);
  assert.equal(list[1].id, "app:Chrome");
});

test("pins toggle, reorder and stay valid", () => {
  let pins = start.togglePin([], "app:a");
  pins = start.togglePin(pins, "app:b");
  assert.deepEqual(pins, ["app:a", "app:b"]);
  assert.deepEqual(start.movePin(pins, "app:a", "app:b", true), ["app:b", "app:a"]);
  assert.equal(start.movePin(pins, "app:a", "app:b", false), pins);
  assert.deepEqual(start.togglePin(pins, "app:a"), ["app:b"]);
  assert.equal(start.togglePin(pins, "recent:0"), pins);
  assert.equal(start.validStartPins(pins), true);
  assert.equal(start.validStartPins(["app:a", "app:a"]), false);
  assert.equal(start.validStartPins([1]), false);
  const full = Array.from({ length: start.MAX_PINS }, (_, i) => "app:" + i);
  assert.equal(start.togglePin(full, "app:new"), full);
});

test("first run suggests common installed apps", () => {
  const list = start.appList([{ name: "Not Defteri", appId: "np" }, { name: "Dosya Gezgini", appId: "fe" }, { name: "Oyun", appId: "g" }]);
  assert.deepEqual(start.suggestedPins(list), ["app:fe", "app:np"]);
});

test("recent shortcuts come newest first", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recent-"));
  for (const [name, age] of [["old.lnk", 3000], ["new.lnk", 0], ["skip.txt", 0]]) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, "");
    const time = new Date(Date.now() - age * 1000);
    fs.utimesSync(file, time, time);
  }
  assert.deepEqual(start.recentLinks(dir).map(item => path.basename(item.file)), ["new.lnk", "old.lnk"]);
  assert.deepEqual(start.recentLinks(path.join(dir, "missing")), []);
});

test("the menu sits over the dock, inside the work area", () => {
  const work = { x: 0, y: 0, width: 1920, height: 1026 };
  const dock = { x: 700, y: 1026, width: 520, height: 54 };
  assert.deepEqual(start.placement(work, dock, 640, 690), { x: 640, y: 326, width: 640, height: 690 });
  assert.deepEqual(start.placement({ x: 0, y: 0, width: 500, height: 400 }, null, 640, 690), { x: 8, y: 8, width: 484, height: 384 });
});

test("only known power commands; installing updates goes through its own script", () => {
  assert.deepEqual(Object.keys(start.POWER).sort(), ["lock", "restart", "shutdown", "signout", "sleep", "update-restart", "update-shutdown"]);
  assert.match(start.POWER["update-shutdown"][1].join(" "), /power-update\.ps1 shutdown$/);
  assert.match(start.POWER["update-restart"][1].join(" "), /power-update\.ps1 restart$/);
});

test("start settings are checked when read from disk", () => {
  const defaults = { startMenu: "bayhan", startPins: null, winKeyStart: true };
  assert.deepEqual(checkConfig({ startMenu: "windows", startPins: ["app:x"], winKeyStart: false }, defaults).invalid, []);
  assert.deepEqual(checkConfig({ startMenu: "mac", startPins: "x", winKeyStart: 1 }, defaults).invalid, ["startPins", "startMenu", "winKeyStart"]);
});

test("opened apps are remembered newest first, once each, and mixed with files by time", () => {
  let list = start.recordApp([], "app:a", 1);
  list = start.recordApp(list, "app:b", 2);
  list = start.recordApp(list, "app:a", 3);
  assert.deepEqual(list, [{ id: "app:a", at: 3 }, { id: "app:b", at: 2 }]);
  assert.equal(start.recordApp(list, "recent:0"), list);
  assert.equal(start.validRecentApps(list), true);
  assert.equal(start.validRecentApps([{ id: "app:a" }]), false);
  for (let i = 0; i < 20; i++) list = start.recordApp(list, "app:" + i, 10 + i);
  assert.equal(list.length, 12);
  const merged = start.mergeRecent([{ id: "app:x", at: 5 }, { id: "app:y", at: 1 }], [{ id: "recent:0", at: 3 }], 2);
  assert.deepEqual(merged.map(item => item.id), ["app:x", "recent:0"]);
});
