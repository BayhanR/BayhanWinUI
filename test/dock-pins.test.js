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
  assert.deepEqual(combine(restored, [running], icons), [{ ...running, title: "Editor", pinKey: pin.key }]);
  assert.deepEqual(combine(restored, [], icons), [{ title: "Editor", pinKey: pin.key, icon: "saved-icon" }]);
  assert.equal(makePin("C:\\Desktop\\document.lnk", () => ({ target: "C:\\Docs\\note.txt" })), null);
  assert.equal(combine([], [], icons).length, 0);
  const source = readFileSync(path.join(__dirname, "../src/main.js"), "utf8");
  const shortcut = readFileSync(path.join(__dirname, "../src/bottom-panel.ps1"), "utf8");
  assert.match(source, /case "start":[\s\S]*?case "notifications":\s*return runScript\("bottom-panel\.ps1", \[action\]\)/);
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
});
