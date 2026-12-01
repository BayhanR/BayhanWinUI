const test = require("node:test");
const assert = require("node:assert/strict");
const { gameTarget, frameSampler } = require("../src/game-mode");
const config = { gameStrip: true, gameExecutables: "gta5.exe; firefox.exe" };
test("game telemetry targets the foreground game and excludes browsers", () => {
  const target = { fullscreen: true, fgPid: 123, app: "GTA5", fgPath: "" };
  assert.deepEqual(gameTarget(target, config), { pid: 123, name: "GTA5" });
  assert.equal(gameTarget({ ...target, fullscreen: false }, config), null);
  assert.equal(gameTarget({ ...target, app: "firefox" }, config), null);
  assert.equal(gameTarget({ ...target, app: "unlisted" }, config), null);
  assert.equal(gameTarget({ ...target, app: "steamgame", fgPath: "D:\\Steam\\steamapps\\common\\Game\\run.exe" }, config)?.pid, 123);
});
test("FPS uses the dominant swap chain and blanks an empty interval", () => {
  const sample = frameSampler();
  sample.line("SwapChainAddress,MsBetweenDisplayChange");
  sample.line("main,16.67");
  sample.line("other,2.0");
  sample.line("main,16.67");
  assert.equal(sample.take(), 60);
  assert.equal(sample.take(), null);
});
