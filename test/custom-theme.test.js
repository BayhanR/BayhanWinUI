const test = require("node:test");
const assert = require("node:assert");
const studio = require("../src/theme-studio");
const { checkConfig } = require("../src/config-check");

test("a custom theme keeps only known values, each within its range", () => {
  assert.deepStrictEqual(studio.cleanCustom({ bg: "#ABCDEF", text: "red", accent: "#123456", opacity: 20, font: "comic", corners: "round", extra: 1 }),
    { bg: "#abcdef", text: studio.CUSTOM_DEFAULT.text, accent: "#123456", opacity: 60, font: "system", corners: "round" });
  assert.strictEqual(studio.cleanCustom({ opacity: 140 }).opacity, 100);
  assert.deepStrictEqual(studio.cleanCustom("x"), studio.CUSTOM_DEFAULT);
});

test("both colour sets come from the three colours; a pale background makes a light theme", () => {
  const paper = studio.customLook(studio.CUSTOM_PRESETS.paper);
  assert.strictEqual(paper.tone, "light");
  assert.strictEqual(paper.notch.ink, "#f4efe4");
  assert.strictEqual(paper.notch.text, "#2b2620");
  assert.strictEqual(paper.bar.surface, "#f4efe4ff");
  assert.strictEqual(paper.bar.mark, "#b5562b");
  assert.match(paper.fontCss, /Georgia/);
  assert.strictEqual(studio.customLook(studio.CUSTOM_PRESETS.neon).tone, "dark");
});

test("the bars get the custom look only while the theme is Özel", () => {
  assert.strictEqual(studio.forBar({ themeBase: "ocean" }), null);
  const bar = studio.forBar({ themeBase: "custom", customTheme: studio.CUSTOM_PRESETS.terminal });
  assert.strictEqual(bar.corners, "sharp");
  assert.strictEqual(bar.vars.fg, "#8dffa3");
  assert.strictEqual(studio.forNotch({ themeBase: "custom", customTheme: studio.CUSTOM_PRESETS.terminal }).tokens.ink, "#070b07");
  assert.strictEqual(studio.isLight({ themeBase: "white" }), true);
});

test("a shared code carries the custom theme along, checked again on the other side", () => {
  const config = { themeBase: "custom", pillShape: "island", motion: "smooth", accent: "album", customTheme: studio.CUSTOM_PRESETS.retro };
  const back = studio.decode(studio.encode(config));
  assert.deepStrictEqual(back, { themeBase: "custom", pillShape: "island", motion: "smooth", accent: "album", customTheme: studio.cleanCustom(studio.CUSTOM_PRESETS.retro) });
  const forged = "islet-theme:" + Buffer.from(JSON.stringify({ v: 1, t: "custom", s: "notch", m: "off", a: "album", c: { bg: "url(x)", font: "evil" } })).toString("base64url");
  assert.deepStrictEqual(studio.decode(forged).customTheme, studio.CUSTOM_DEFAULT);
});

test("config.json may hold Özel and a valid custom theme; a broken one falls back", () => {
  const defaults = { themeBase: "bayhan", customTheme: { ...studio.CUSTOM_DEFAULT } };
  assert.deepStrictEqual(checkConfig({ themeBase: "custom", customTheme: studio.cleanCustom(studio.CUSTOM_PRESETS.neon) }, defaults).invalid, []);
  assert.deepStrictEqual(checkConfig({ customTheme: { bg: 3 } }, defaults).invalid, ["customTheme"]);
});

test("Albüm theme: the cover's vivid colour wins, grey covers fall back", () => {
  const studio = require("../src/theme-studio");
  const px = (list) => Uint8Array.from(list.flatMap(c => [...c, 255]));
  // mostly dark grey with a patch of strong blue: blue wins over the grey
  const cover = px([...Array(40).fill([30, 30, 30]), ...Array(12).fill([30, 90, 220])]);
  const color = studio.albumColor(cover);
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  assert.ok(b > r && b > g, color);
  assert.equal(studio.albumColor(px(Array(50).fill([128, 128, 128]))), null);
  const look = studio.albumTheme(color);
  assert.equal(studio.cleanCustom(look).bg, look.bg);
  assert.deepEqual(studio.albumTheme(null), studio.albumTheme("not a colour"));
  const bar = studio.forBar({ themeBase: "album" }, color);
  assert.equal(bar.fade, true);
  assert.equal(bar.tone, "dark");
  assert.equal(studio.forBar({ themeBase: "custom" }).fade, undefined);
  assert.equal(studio.forNotch({ themeBase: "album" }, color).tokens.ink, look.bg);
  assert.equal(studio.isLight({ themeBase: "album" }), false);
  assert.equal(studio.decode(studio.encode({ themeBase: "album", pillShape: "island", motion: "smooth" })).themeBase, "album");
  const { checkConfig } = require("../src/config-check");
  assert.deepEqual(checkConfig({ themeBase: "album" }, { themeBase: "bayhan" }).invalid, []);
});
