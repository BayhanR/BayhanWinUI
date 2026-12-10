// Theme Studio (#222): colour themes, pill shapes, motion styles, and presets people can share as
// a short code. Everything is a closed list: a code from someone else can only pick from these.
const THEMES = {
  bayhan: { name: "Siyah", ink: "#141414", card: "#202020", secondary: "#303030", border: "#454545", faint: "#303030" },
  white: { name: "Beyaz", ink: "#eeeeee", card: "#ffffff", secondary: "#dddddd", border: "#aaaaaa", faint: "#cccccc", text: "#171717", muted: "#515151", primary: "#181818", "primary-fg": "#ffffff" },
  gray: { name: "Gri", ink: "#333333", card: "#424242", secondary: "#525252", border: "#686868", faint: "#505050" },
  red: { name: "Kırmızı", ink: "#42171a", card: "#542025", secondary: "#69272d", border: "#8f3c44", faint: "#673039" },
  midnight: { name: "Midnight", ink: "#000000", card: "#18181b", secondary: "#27272a", border: "#27272a", faint: "#27272a" },
  graphite: { name: "Graphite", ink: "#1c1c1e", card: "#2c2c2e", secondary: "#3a3a3c", border: "#3a3a3c", faint: "#3a3a3c" },
  ocean: { name: "Ocean", ink: "#08111f", card: "#0f1d33", secondary: "#182a47", border: "#1e3456", faint: "#1e3456" },
  forest: { name: "Forest", ink: "#0a140e", card: "#122119", secondary: "#1a3024", border: "#1f3a2b", faint: "#1f3a2b" },
  mocha: { name: "Mocha", ink: "#16100d", card: "#241b16", secondary: "#33271f", border: "#3d2f26", faint: "#3d2f26" },
  plum: { name: "Plum", ink: "#120b18", card: "#1f1428", secondary: "#2d1e3a", border: "#382548", faint: "#382548" },
  nord: { name: "Kutup", ink: "#1b2029", card: "#252c38", secondary: "#323b4a", border: "#3e4859", faint: "#323b4a" },
  teal: { name: "Turkuaz", ink: "#071816", card: "#0e2523", secondary: "#153532", border: "#1c423e", faint: "#1c423e" },
  amber: { name: "Kehribar", ink: "#1a1208", card: "#2a1d0e", secondary: "#3a2914", border: "#4a3519", faint: "#4a3519" },
  rose: { name: "Gül", ink: "#1a0d12", card: "#2a141d", secondary: "#3a1c29", border: "#4a2434", faint: "#4a2434" },
  peach: { name: "Şeftali", ink: "#fbe9df", card: "#fff5ef", secondary: "#f6d8c8", border: "#e8b9a1", faint: "#f1cfbd", text: "#3b2418", muted: "#8a6553", primary: "#3b2418", "primary-fg": "#fff5ef", claude: "#5b3fc4" },
  mint: { name: "Nane", ink: "#e3f4ec", card: "#f3fbf7", secondary: "#cdeadb", border: "#a6d5bd", faint: "#c3e5d3", text: "#163a2a", muted: "#4f7a66", primary: "#163a2a", "primary-fg": "#f3fbf7", claude: "#5b3fc4" },
  lavender: { name: "Lavanta", ink: "#ece6fb", card: "#f8f5ff", secondary: "#dcd2f6", border: "#bcaeea", faint: "#d4c8f3", text: "#2a1f4a", muted: "#6c5f92", primary: "#2a1f4a", "primary-fg": "#f8f5ff", claude: "#5b3fc4" },
  sky: { name: "Gökyüzü", ink: "#e2eefb", card: "#f3f8fe", secondary: "#cadff5", border: "#9fc2e8", faint: "#c0d8f2", text: "#142f4d", muted: "#4f6f91", primary: "#142f4d", "primary-fg": "#f3f8fe", claude: "#5b3fc4" },
  blush: { name: "Pudra", ink: "#fbe6ec", card: "#fff4f7", secondary: "#f5d0db", border: "#e6a9bb", faint: "#f0c5d2", text: "#43192a", muted: "#8d5a6c", primary: "#43192a", "primary-fg": "#fff4f7", claude: "#5b3fc4" },
  indigo: { name: "Çivit", ink: "#0e0f24", card: "#181a38", secondary: "#22254c", border: "#2c305e", faint: "#2c305e" },
};
// "Özel": the person's own theme, made in the theme editor from three colours and a few choices;
// both colour sets (the notch's and the bars') are worked out from them
const FONTS = {
  system: { name: "Sistem", css: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif' },
  mono: { name: "Terminal", css: '"Cascadia Mono", "Cascadia Code", Consolas, monospace' },
  serif: { name: "Kitap", css: 'Georgia, Cambria, "Times New Roman", serif' },
  narrow: { name: "Dar", css: 'Bahnschrift, "Segoe UI", sans-serif' },
  retro: { name: "Retro", css: 'Tahoma, Verdana, "MS Sans Serif", sans-serif' },
};
const CORNERS = { sharp: "Keskin", normal: "Normal", round: "Yuvarlak" };
const CUSTOM_DEFAULT = { bg: "#141414", text: "#f2f2f2", accent: "#bf8cff", opacity: 94, font: "system", corners: "normal" };
// ready-made starting points in the editor; each only fills the editor, the person changes it from there
const CUSTOM_PRESETS = {
  terminal: { name: "Terminal", bg: "#070b07", text: "#8dffa3", accent: "#3dff6e", opacity: 96, font: "mono", corners: "sharp" },
  paper: { name: "Kağıt", bg: "#f4efe4", text: "#2b2620", accent: "#b5562b", opacity: 100, font: "serif", corners: "normal" },
  neon: { name: "Neon", bg: "#0a0614", text: "#f4eaff", accent: "#ff3df2", opacity: 90, font: "system", corners: "round" },
  retro: { name: "Retro", bg: "#c3c3c3", text: "#000000", accent: "#000080", opacity: 100, font: "retro", corners: "sharp" },
  sea: { name: "Derin deniz", bg: "#04141c", text: "#d8f3ff", accent: "#38d6ff", opacity: 88, font: "narrow", corners: "round" },
};
const hex = v => /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null;
function cleanCustom(v = {}) {
  const c = v && typeof v === "object" ? v : {};
  const opacity = Math.round(Number(c.opacity));
  return {
    bg: hex(c.bg) || CUSTOM_DEFAULT.bg,
    text: hex(c.text) || CUSTOM_DEFAULT.text,
    accent: hex(c.accent) || CUSTOM_DEFAULT.accent,
    opacity: Number.isFinite(opacity) ? Math.min(100, Math.max(60, opacity)) : CUSTOM_DEFAULT.opacity,
    font: Object.hasOwn(FONTS, c.font) ? c.font : CUSTOM_DEFAULT.font,
    corners: Object.hasOwn(CORNERS, c.corners) ? c.corners : CUSTOM_DEFAULT.corners,
  };
}
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const toHex = c => "#" + c.map(x => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0")).join("");
// a share of b laid over a
const mix = (a, b, share) => toHex(rgb(a).map((x, i) => x + (rgb(b)[i] - x) * share));
const alpha = (h, share) => h + Math.round(share * 255).toString(16).padStart(2, "0");
function light(h) {
  const [r, g, b] = rgb(h).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4;
}
// ---- Albüm: the colours come from the cover of the song that is playing ----
// with nothing playing (or a cover with no colour in it) the theme is a calm dark grey
const ALBUM_IDLE = { bg: "#141416", text: "#f4f4f5", accent: "#a1a1aa", opacity: 92, font: "system", corners: "normal" };
// pixels: a flat list of r, g, b, a values (a small copy of the cover). The colour that is both
// vivid and common wins: pixels are grouped by hue and each group weighs its saturation. null when
// the cover is all grey, black or white.
function albumColor(pixels) {
  const groups = Array.from({ length: 12 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i + 2 < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), chroma = max - min;
    if (chroma < 28 || max < 40) continue; // grey, black or near it
    let hue = max === r ? ((g - b) / chroma) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
    hue = (hue * 60 + 360) % 360;
    const weight = (chroma / 255) * (0.35 + max / 255);
    const group = groups[Math.floor(hue / 30) % 12];
    group.weight += weight; group.r += r * weight; group.g += g * weight; group.b += b * weight;
  }
  const best = groups.reduce((a, b) => b.weight > a.weight ? b : a);
  if (best.weight < 1.5) return null;
  return toHex([best.r, best.g, best.b].map(v => v / best.weight));
}
// a cover colour -> the theme's own settings: a deep tint of it for the surfaces, the colour itself
// (brightened when it is dark) as the accent, light text
function albumTheme(color) {
  if (!hex(color)) return { ...ALBUM_IDLE };
  const c = hex(color);
  const lift = light(c) ? c : mix(c, "#ffffff", 0.2);
  return { ...ALBUM_IDLE, bg: mix(c, "#000000", 0.7), accent: lift, text: mix("#f4f4f5", c, 0.06) };
}

// everything a page needs to draw the person's theme
function customLook(value) {
  const c = cleanCustom(value);
  const tone = light(c.bg) ? "light" : "dark";
  return {
    ...c, tone, fontCss: FONTS[c.font].css,
    notch: {
      ink: c.bg, card: mix(c.bg, c.text, 0.07), secondary: mix(c.bg, c.text, 0.14), border: mix(c.bg, c.text, 0.24),
      faint: mix(c.bg, c.text, 0.14), text: c.text, muted: mix(c.text, c.bg, 0.4), primary: c.text, "primary-fg": c.bg,
    },
    bar: {
      surface: alpha(c.bg, c.opacity / 100), stroke: alpha(c.text, 0.25), fg: c.text,
      soft: mix(c.text, c.bg, 0.3), over: alpha(c.text, 0.12), mark: c.accent,
    },
  };
}

const SHAPES = { notch: "Notch", island: "Island", square: "Square" };
const MOTIONS = { bouncy: "Bouncy", smooth: "Smooth", snappy: "Snappy", off: "Off" };
const DEFAULT = { themeBase: "midnight", pillShape: "notch", motion: "bouncy" };

// any input -> a valid studio setting (unknown values fall back to the default)
function clean(v = {}) {
  return {
    themeBase: Object.hasOwn(THEMES, v.themeBase) || v.themeBase === "custom" || v.themeBase === "album" ? v.themeBase : DEFAULT.themeBase,
    pillShape: Object.hasOwn(SHAPES, v.pillShape) ? v.pillShape : DEFAULT.pillShape,
    motion: Object.hasOwn(MOTIONS, v.motion) ? v.motion : DEFAULT.motion,
  };
}

// what the notch needs: the colour tokens, the shape and the motion
// album: the cover colour now (a hex colour or null), used by the Albüm theme
const ownLook = (config, album) => customLook(clean(config).themeBase === "album" ? albumTheme(album) : config?.customTheme);
function forNotch(config, album = null) {
  const s = clean(config);
  if (s.themeBase === "custom" || s.themeBase === "album") {
    const look = ownLook(config, album);
    return { ...s, tokens: look.notch, font: look.fontCss, tone: look.tone };
  }
  const { name, ...tokens } = THEMES[s.themeBase];
  return { ...s, tokens: { text: "#fafafa", muted: "#a1a1aa", primary: "#fafafa", "primary-fg": "#18181b", ...tokens }, font: "" };
}
// what the bars, their menus and Start need: null for a built-in theme (their CSS has it)
function forBar(config, album = null) {
  const base = clean(config).themeBase;
  if (base !== "custom" && base !== "album") return null;
  const look = ownLook(config, album);
  // the album colours change with every song: the pages fade from one to the next
  return { vars: look.bar, tone: look.tone, font: look.fontCss, corners: look.corners, ...(base === "album" && { fade: true }) };
}
const isLight = config => clean(config).themeBase === "custom" ? customLook(config?.customTheme).tone === "light" :
  clean(config).themeBase === "album" ? false : !!THEMES[clean(config).themeBase]?.text;

// a preset as a code to paste anywhere: "islet-theme:" + base64url(JSON)
const PREFIX = "islet-theme:";
function encode(config) {
  const s = clean(config);
  const accent = /^#[0-9a-f]{6}$/i.test(config?.accent) ? config.accent.toLowerCase() : "album";
  const custom = s.themeBase === "custom" ? { c: cleanCustom(config?.customTheme) } : {};
  return PREFIX + Buffer.from(JSON.stringify({ v: 1, t: s.themeBase, s: s.pillShape, m: s.motion, a: accent, ...custom })).toString("base64url");
}
// a pasted code -> the settings it sets, or null when it isn't a valid Islet theme
function decode(code) {
  const text = String(code || "").trim();
  if (!text.startsWith(PREFIX) || text.length > 400) return null;
  let p;
  try { p = JSON.parse(Buffer.from(text.slice(PREFIX.length), "base64url").toString("utf8")); } catch { return null; }
  if (!p || p.v !== 1 || !(Object.hasOwn(THEMES, p.t) || p.t === "custom" || p.t === "album") || !Object.hasOwn(SHAPES, p.s) || !Object.hasOwn(MOTIONS, p.m)) return null;
  const accent = p.a === "album" || /^#[0-9a-f]{6}$/i.test(p.a) ? p.a : null;
  if (!accent) return null;
  // someone's own theme comes along in the code; only its known fields, each checked
  if (p.t === "custom" && (!p.c || typeof p.c !== "object")) return null;
  return { themeBase: p.t, pillShape: p.s, motion: p.m, accent, ...(p.t === "custom" && { customTheme: cleanCustom(p.c) }) };
}

module.exports = { THEMES, SHAPES, MOTIONS, DEFAULT, FONTS, CORNERS, CUSTOM_DEFAULT, CUSTOM_PRESETS, clean, cleanCustom, customLook, albumColor, albumTheme, forNotch, forBar, isLight, encode, decode };
