const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { makePin, validPins, combine, movePin } = require("../src/dock-pins");

test("a dropped app stays on the dock after closing, and Start routes to Windows", () => {
  const pin = makePin("C:\\Users\\Sam\\Desktop\\Editor.lnk", () => ({ target: "C:\\Apps\\EDITOR.exe" }));
  const restored = JSON.parse(JSON.stringify([pin]));
  assert.equal(validPins(restored), true);
  const icons = new Map([[pin.key, "saved-icon"]]);
  const running = { id: 7, handle: "8", title: "Document", path: "c:\\apps\\editor.EXE", icon: "live-icon" };
  assert.deepEqual(combine(restored, [running], icons), [{ ...running, title: "Editor", windowTitle: "Document", pinKey: pin.key }]);
  assert.deepEqual(combine(restored, [], icons), [{ title: "Editor", pinKey: pin.key, icon: "saved-icon" }]);
  assert.equal(makePin("C:\\Desktop\\document.lnk", () => ({ target: "C:\\Docs\\note.txt" })), null);
  assert.equal(combine([], [], icons).length, 0);
  const source = readFileSync(path.join(__dirname, "../src/main.js"), "utf8");
  const shortcut = readFileSync(path.join(__dirname, "../src/bottom-panel.ps1"), "utf8");
  assert.match(source, /case "start":\s*if \(config\.startMenu === "windows"\) return pressWindowsKey\("start"\);\s*openStartMenu\(\);/);
  assert.match(source, /case "notifications":\s*return pressWindowsKey\(action\);/);
  assert.match(source, /function pressWindowsKey[\s\S]*?return runScript\("bottom-panel\.ps1", \[action\]\)/);
  assert.match(shortcut, /\bstart = 0x5B\b/);
  const shortcutPath = "C:/Users/Sam/Desktop/Store app.lnk";
  const storePin = makePin(shortcutPath, () => ({ target: "" }));
  assert.equal(validPins([storePin]), true);
  const order = [pin, storePin];
  assert.deepEqual(movePin(order, pin.key, storePin.key, true), [storePin, pin]);
  assert.equal(movePin(order, pin.key, storePin.key, false), order);
  const events = new Map(), calls = [];
  const file = { name: "Store app.lnk" };
  const { runInNewContext } = require("node:vm");
  runInNewContext(readFileSync(path.join(__dirname, "../src/bottom-preload.js"), "utf8"), {
    require: () => ({
      contextBridge: { exposeInMainWorld() {} },
      ipcRenderer: { invoke: (...args) => calls.push(args) },
      webUtils: { getPathForFile: dropped => dropped === file ? shortcutPath : "" },
    }),
    location: { pathname: "/renderer/bottom.html" },
    document: { querySelector: () => null, addEventListener: (event, fn) => events.set(event, fn) },
  });
  const transfer = { types: ["Files"], files: [file], effectAllowed: "copyMove" };
  events.get("dragover")({ dataTransfer: transfer, preventDefault() {} });
  assert.equal(transfer.dropEffect, "copy");
  events.get("drop")({ dataTransfer: transfer, preventDefault() {} });
  assert.equal(JSON.stringify(calls.at(-1)), JSON.stringify(["bottom-panel", "pin-files", [shortcutPath]]));
  // a photo on its way to an app's window is not taken for pinning: no drop effect, no highlight
  let taken = false;
  const photo = { types: ["Files"], files: [{ name: "shot.png" }], items: [{ kind: "file", type: "image/png" }], effectAllowed: "copyMove" };
  events.get("dragover")({ dataTransfer: photo, preventDefault() { taken = true; } });
  assert.equal(taken, false);
  assert.equal(photo.dropEffect, undefined);
  // a shortcut has no media type while it is dragged: still taken
  const link = { types: ["Files"], files: [file], items: [{ kind: "file", type: "" }], effectAllowed: "copyMove" };
  events.get("dragover")({ dataTransfer: link, preventDefault() { taken = true; } });
  assert.equal(taken, true);
});

test("windows of one app share a button, Store apps and idle pins keep their own", () => {
  const { group } = require("../src/dock-pins");
  const explorer = (id, handle, title) => ({ id, handle, title, name: "explorer", path: "C:/Windows/explorer.exe" });
  const entries = [
    { title: "Editor", pinKey: "c:/apps/editor.exe", icon: "" },
    explorer(10, "1", "Belgeler"), { id: 20, handle: "5", title: "Ayarlar", name: "ApplicationFrameHost", path: "C:/Windows/System32/ApplicationFrameHost.exe" },
    explorer(10, "2", "İndirilenler"), { id: 20, handle: "6", title: "Hesap Makinesi", name: "ApplicationFrameHost", path: "C:/Windows/System32/ApplicationFrameHost.exe" },
    { id: 30, handle: "9", title: "Yönetici", name: "elevated" }, { id: 31, handle: "11", title: "Yönetici 2", name: "Elevated" },
  ];
  const grouped = group(entries);
  assert.deepEqual(grouped.map(item => item.title), ["Editor", "Belgeler", "Ayarlar", "Hesap Makinesi", "Yönetici"]);
  assert.deepEqual(grouped[0].windows, []);
  assert.deepEqual(grouped[1].windows.map(window => window.title), ["Belgeler", "İndirilenler"]);
  assert.equal(grouped[4].windows.length, 2);
  const pinned = group([{ id: 7, handle: "8", title: "Editor", windowTitle: "Belge 1", path: "C:/Apps/editor.exe", pinKey: "k" },
    { id: 7, handle: "9", title: "Belge 2", path: "c:/apps/EDITOR.exe" }]);
  assert.equal(pinned.length, 1);
  assert.equal("windowTitle" in pinned[0], false);
  assert.deepEqual(pinned[0].windows.map(window => window.title), ["Belge 1", "Belge 2"]);
});
