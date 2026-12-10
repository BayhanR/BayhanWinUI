const test = require("node:test");
const assert = require("node:assert/strict");
const { detectGame, hideNotch, frameSampler } = require("../src/game-mode");
const config = { gameStrip: true, gameExecutables: "gta5.exe; firefox.exe" };
test("game telemetry targets the foreground game and excludes browsers", () => {
  const target = { fullscreen: true, fgPid: 123, app: "GTA5", fgPath: "" };
  assert.deepEqual(detectGame(target, config), { pid: 123, name: "GTA5" });
  assert.equal(detectGame({ ...target, fullscreen: false }, config), null);
  assert.equal(detectGame({ ...target, app: "firefox" }, config), null);
  assert.equal(detectGame({ ...target, app: "unlisted" }, config), null);
  assert.equal(detectGame({ ...target, app: "steamgame", fgPath: "D:\\Steam\\steamapps\\common\\Game\\run.exe" }, config)?.pid, 123);
  // a borderless library game that doesn't quite fill the screen: a game for hiding, not for telemetry
  const windowed = { ...target, fullscreen: false, app: "steamgame", fgPath: "D:\\Steam\\steamapps\\common\\Game\\run.exe" };
  assert.equal(detectGame(windowed, config, true)?.pid, 123);
  assert.equal(detectGame(windowed, config), null);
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

test("a foreground game hides the pinned notch even with the FPS strip disabled", () => {
  const prefs = { ...config, gameStrip: false, topAlwaysOpen: true, hideInFullscreen: true };
  const game = detectGame({ gameFullscreen: true, fgPid: 123, app: "GTA5" }, prefs);
  assert.equal(hideNotch(game, true, prefs), true);
  assert.equal(hideNotch(null, false, prefs), false);
  // pinned: a full-screen browser or video keeps it, any other full-screen program (an unlisted game) hides it
  assert.equal(hideNotch(null, true, prefs, "chrome"), false);
  assert.equal(hideNotch(null, true, prefs, "vlc.exe"), false);
  assert.equal(hideNotch(null, true, prefs, "minecraft"), true);
  assert.equal(hideNotch(null, true, prefs), true);
  assert.equal(hideNotch(null, true, { ...prefs, topAlwaysOpen: false }, "chrome"), true);
  assert.equal(hideNotch(null, true, { ...prefs, hideInFullscreen: false }, "minecraft"), false);
});
