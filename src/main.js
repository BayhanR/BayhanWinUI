const { app, BrowserWindow, globalShortcut, ipcMain, screen, Tray, Menu, nativeImage, shell, clipboard, dialog, powerMonitor, powerSaveBlocker } = require("electron");
const { spawn, spawnSync, execFile } = require("child_process");
const { StringDecoder } = require("string_decoder");
const fs = require("fs");
const path = require("path");
const os = require("os");
const gameMode = require("./game-mode");
const gameSensorMonitor = require("./game-sensors");
const spotify = require("./spotify-web");
const notifications = require("./notifications");
const calendar = require("./calendar");
const icons = require("./icons");
const dockPins = require("./dock-pins");
const startMenu = require("./start-menu");
const settingsPages = require("./settings-pages");
const bridge = require("./claude-bridge");
const lyrics = require("./lyrics");
const weather = require("./weather");
const usage = require("./usage");
const pomodoro = require("./pomodoro");
const focusLog = require("./focus-log");
const { clipHistory } = require("./clip-history");
const clipActions = require("./clip-actions");
const { loadNotes, saveNotes } = require("./notes");
const windowGuard = require("./window-guard");
const { projectToOpen } = require("./open-project");
const universalSearch = require("./search");
const searchMemory = require("./search-memory");
const quickSettings = require("./quick-settings");
const lidAwake = require("./lid-awake");
const downloads = require("./downloads");
const screenshots = require("./screenshots");
const devices = require("./devices");
const btConnect = require("./bt-connect");
const agentUpdates = require("./agent-updates");
const volumeHud = require("./volume-hud");
const { readShelf } = require("./shelf-file");
const fileActions = require("./file-actions");
const { helperLifecycle } = require("./helper-lifecycle");
const { captureTarget, levelForwarder } = require("./audio-target");
const { needsWelcome, finishWelcome } = require("./welcome");
const { loadLinks, saveLinks } = require("./links");
const phoneDrop = require("./phone-drop");
const { missedLog } = require("./missed");
const { shapeRect, sameRect } = require("./shape");
const { isCursorInsideNotch } = require("./notch-watch");
const QRCode = require("qrcode");
const petPack = require("./pet-pack");
const petsDir = () => path.join(app.getPath("userData"), "pets");
// pets that ship with Islet; one the user imported with the same id wins
const BUILTIN_PETS = path.join(__dirname, "..", "builtin-pets");
const loadPet = id => id ? petPack.loadPack(fs.existsSync(path.join(petsDir(), petPack.safeId(id))) ? petsDir() : BUILTIN_PETS, id) : null;

const BASE_W = 672, BASE_H = 270;
const SCALES = { compact: 0.85, normal: 1, large: 1.2 };
const scale = () => SCALES[config.size] || 1;
const PS = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"];
const MEDIA = [...PS, path.join(__dirname, "media.ps1")];
let win, tray, bottomPanel, bottomMenu;
let listedAudioDevices = new Set();
// sound devices and volume as last read: reading them starts PowerShell and compiles a helper,
// a second or more on a slow PC, so the audio menu shows these first
const audioCache = { devices: null, vol: null, bright: undefined }; // bright: null when this screen has no brightness control
let audioRead = null;
function readAudioDevices() {
  audioRead ??= runScript("audio-devices.ps1", ["list"]).finally(() => { audioRead = null; });
  return audioRead;
}
function warmAudioCache() {
  if (playing()) return;
  readAudioDevices().then(list => { if (Array.isArray(list)) audioCache.devices = list; });
  runScript("quickset.ps1", ["get"]).then(state => {
    if (Number.isFinite(state?.vol)) audioCache.vol = state.vol;
    if (state && "bright" in state) audioCache.bright = Number.isFinite(state.bright) ? state.bright : null;
  });
  setTimeout(() => { if (!playing()) refreshBackgroundApps(); }, 4000);
}
let backgroundApps = new Map();
let windowMenuTarget = null;
let bottomReady = false;
let bottomExpanded = false;
let dockWindows = null;
let iconPromises = new Map();
let dockWidth = 262, dockPreviewWidth = null;
app.setName('BayhanWinUİ');
app.setAppUserModelId('com.bayhan.winui');

// a second copy exits at once (quit() is async and would start helpers first)
if (!app.requestSingleInstanceLock()) app.exit(0);
// starting Islet again while it runs opens its settings
app.on("second-instance", () => (welcomePending ? openWelcome() : openSettings()));

// ---- settings (userData/config.json) ----
const { checkConfig, clock } = require("./config-check");
const devTools = require("./dev-tools");
const githubNotify = require("./github-notify");
const ghActivity = require("./gh-activity");
const mixer = require("./mixer");
const recording = require("./recording");
const studio = require("./theme-studio");
const configPath = () => path.join(app.getPath("userData"), "config.json");
const DEFAULTS = { bottomPanel: true, hideNativeTaskbar: true, taskbarSetup: 1, gameStrip: false, gameExecutables: "", dockMinWidth: 0, dockPins: [], startMenu: "bayhan", startPins: null, startRecentApps: [], winKeyStart: true, dockStyle: "glass", dockMagnify: true, dockButtonSearch: true, dockButtonFiles: true, dockButtonDisplay: true, dockButtonTray: true, dockButtonQuick: true, dockButtonAudio: true, dockButtonBrightness: true, topAlwaysOpen: false, bottomAlwaysOpen: false, bottomAutoHide: false, clockPanel: "both", showBattery: false, spotifyClientId: "", calendarIcsUrl: "", displayId: null, notifications: true, hideInFullscreen: true, lyrics: true, permissionWaitSeconds: 8, dnd: false, dndFrom: "", dndTo: "", dndSkipUntil: 0, clipboardHistory: true, volumeHud: true, focusDnd: true, universalSearch: true, weatherCity: "", weatherUnit: "C", downloadsFolder: "", size: "normal", accent: "album", idleHide: false, hideWindowsBanners: false, powerAnim: true, powerAnimStyle: "cinematic", themeBase: "bayhan", customTheme: { ...studio.CUSTOM_DEFAULT }, pillShape: "island", motion: "bouncy", pet: false, userName: "", customPet: "", screenshotShelf: true, agentUpdates: true };
let config = { ...DEFAULTS };
// only a missing file is created; one that can't be read or parsed (a hand edit in
// progress, a half-written save) is left alone and the current settings stay in use.
// The settings-file watcher reads it again when it changes.
function loadConfig() {
  let text;
  try { text = fs.readFileSync(configPath(), "utf8"); } catch (e) {
    if (e.code === "ENOENT") saveConfig();
    else console.warn("config: can't read, keeping current settings:", e.message);
    return;
  }
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
    const checked = checkConfig(v, DEFAULTS);
    config = checked.config;
    // up to 0.1.8 a new install kept the Windows taskbar, which then sat under our dock. Once, for
    // configs from then, it is hidden; a later choice in Settings stays as it is.
    if (!("taskbarSetup" in v)) {
      config.hideNativeTaskbar = true;
      config.taskbarSetup = 1;
      saveConfig();
    }
    if (checked.invalid.length) {
      console.warn("config: using defaults for invalid settings:", checked.invalid.join(", "));
      // the next save rewrites these, so keep what the user typed
      fs.writeFileSync(configPath() + ".invalid", text);
    }
  } catch (e) { console.warn("config: invalid JSON, keeping current settings and the file:", e.message); }
}
// written to a temp file first, so a crash mid-save never leaves half a file
function saveConfig() {
  const tmp = configPath() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
  fs.renameSync(tmp, configPath());
}
// a helper line or timer can land after the window is gone during quit; sending then would throw
const send = (ch, d) => { if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(ch, d); };

// ---- window, on the chosen monitor ----
function targetDisplay() {
  return screen.getAllDisplays().find(d => d.id === config.displayId) || screen.getPrimaryDisplay();
}
function placeWindow(force = false) {
  const { bounds } = targetDisplay();
  const zoom = scale();
  const W = Math.round(BASE_W * zoom), H = Math.round(BASE_H * zoom);
  const next = { x: Math.round(bounds.x + (bounds.width - W) / 2), y: bounds.y, width: W, height: H };
  const current = win.getBounds?.();
  const changed = force || !current || Object.keys(next).some(key => next[key] !== current[key]);
  if (changed) win.setBounds(next);
  if (win.webContents.getZoomFactor?.() !== zoom) win.webContents.setZoomFactor(zoom);
  placeBottomPanel();
  if (notificationDrawer?.isVisible()) placeNotificationDrawer();
  if (changed) appliedShape = null;
  applyShape();
}
function createWindow() {
  if (win && !win.isDestroyed()) return;
  win = new BrowserWindow({
    width: BASE_W, height: BASE_H,
    frame: false, transparent: true, resizable: false, movable: false,
    skipTaskbar: true, hasShadow: false, focusable: true, show: false,
    webPreferences: { preload: path.join(__dirname, "preload.js") },
  });
  placeWindow();
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true);
  // click-through until the page reports the notch's box; then the window takes the notch's shape (applyShape)
  win.setIgnoreMouseEvents(true, { forward: true });
  const notchPage = path.join(__dirname, "..", "renderer", "index.html");
  windowGuard.guard(win, notchPage);
  win.loadFile(notchPage);
  win.once("ready-to-show", applyVisibility);
  // Alt+F4 would destroy the notch while the app keeps running; only the tray's Quit closes it
  win.on("close", e => { if (!app.isQuitting) e.preventDefault(); });
}

// ---- window shape: only the notch itself takes the mouse (shape.js) ----
// Once shaped, the window never needs click-through again, so files can be dropped on the pill straight away.
// If setShape fails, the old way stays: click-through, taking the mouse only while it is over the notch.
let notchBox = null, appliedShape = null, shaped = false;
function applyShape() {
  if (!win || win.isDestroyed() || !notchBox) return;
  const [width, height] = win.getSize();
  const r = shapeRect(notchBox, scale(), { width, height });
  if (!r || sameRect(r, appliedShape)) return;
  try {
    win.setShape([r]);
    appliedShape = r;
    if (!shaped) { shaped = true; win.setIgnoreMouseEvents(false); }
  } catch (e) { console.warn("shape", e.message); }
}
ipcMain.on("notchBox", (event, r) => {
  if (event.sender !== win?.webContents) return;
  const wasVisible = notchBox?.width > 0;
  notchBox = r;
  applyShape();
  if (wasVisible !== (notchBox?.width > 0)) captureFor();
});
let notchIsOpen = false, notchOutsideSince = 0, notchWatch = null;
function stopNotchWatch() {
  clearInterval(notchWatch);
  notchWatch = null;
  notchOutsideSince = 0;
}
function syncNotchWatch() {
  if (!notchIsOpen || !win || win.isDestroyed() || !win.isVisible()) {
    stopNotchWatch();
    return;
  }
  if (notchWatch) return;
  notchWatch = setInterval(() => {
    if (!notchIsOpen || !win || win.isDestroyed() || !win.isVisible()) {
      stopNotchWatch();
      return;
    }
    const drawerBounds = notificationDrawer && !notificationDrawer.isDestroyed() && notificationDrawer.isVisible()
      ? notificationDrawer.getBounds() : null;
    if (isCursorInsideNotch(screen.getCursorScreenPoint(), win.getBounds(), appliedShape, drawerBounds, drawerHovered)) {
      notchOutsideSince = 0;
      return;
    }
    const now = Date.now();
    if (!notchOutsideSince) { notchOutsideSince = now; return; }
    if (now - notchOutsideSince >= 360) {
      notchOutsideSince = now;
      drawerHovered = false;
      send("notchLeave");
    }
  }, 120);
  notchWatch.unref?.();
}
ipcMain.on("notchOpen", (event, open) => {
  if (event.sender !== win?.webContents) return;
  notchIsOpen = !!open;
  notchOutsideSince = 0;
  syncNotchWatch();
});
// ---- Spotify via Windows media session ----
function lines(stream, fn) {
  // one decoder for the whole stream: a character split across chunks stays whole
  const decoder = new StringDecoder("utf8");
  let buf = "";
  stream.on("data", d => {
    buf += decoder.write(d);
    const parts = buf.split("\n");
    buf = parts.pop();
    for (const l of parts) if (l.trim()) fn(l.trim());
  });
}
let lastTitle = "", iconFor = null; // player whose logo the page has
// lyrics follow both the song and the "lyrics" setting, so turning the setting on or off
// applies to the current song
let lastMedia = null, lastSongKey = null;
const SONG_CARD_MS = 3500;
let songPopup, songPopupReady = false, pendingSong, songExit, songHide;

function showSongChange() {
  if (!songPopupReady || !pendingSong || app.isQuitting) return;
  const popup = songPopup;
  const display = fullscreen && Array.isArray(lastSystem?.fgCenter) && lastSystem.fgCenter.length === 2
    ? screen.getDisplayNearestPoint(screen.screenToDipPoint({ x: lastSystem.fgCenter[0], y: lastSystem.fgCenter[1] }))
    : targetDisplay();
  const { x, y, width, height } = display.bounds;
  const cardWidth = Math.min(340, width);
  // over a game or a fullscreen video nothing else is up there: the card sits right at the top.
  // Only a notch that is showing pushes it below itself
  const offset = display.id === targetDisplay().id && win?.isVisible() && !fullscreen && !gameBlocksNotch() && notchBox?.width
    ? Math.round(notchBox.height * scale()) + 8
    : 8;
  popup.setBounds({ x: Math.round(x + (width - cardWidth) / 2), y: y + Math.min(offset, Math.max(0, height - 72)), width: cardWidth, height: 72 });
  const motion = config.motion !== "off";
  popup.webContents.send("song-change", { ...pendingSong, motion });
  if (!popup.isVisible()) popup.showInactive();
  clearTimeout(songExit);
  clearTimeout(songHide);
  songExit = setTimeout(() => {
    if (popup.isDestroyed()) return;
    popup.webContents.send("song-exit");
    songHide = setTimeout(() => {
      pendingSong = null;
      if (!popup.isDestroyed()) popup.close();
    }, motion ? 200 : 0);
  }, SONG_CARD_MS);
}

const mediaTitle = title => title.replace(/^\s*\(\d+\+?\)\s*/, "");
const songFields = track => ({
  title: String(track.title || "").slice(0, 160),
  artist: typeof track.artist === "string" ? track.artist.slice(0, 160) : "",
  art: typeof track.art === "string" && /^data:image\/jpeg;base64,/.test(track.art) ? track.art : "",
});
// prev: the song that was playing, so the card can turn its cover over to the new one
function announceSong(track, prev) {
  pendingSong = { ...songFields(track), ...(prev?.title && { from: songFields(prev) }) };
  if (songPopup && !songPopup.isDestroyed()) { showSongChange(); return; }
  songPopupReady = false;
  const popup = songPopup = new BrowserWindow({
    width: 340, height: 72, title: "BayhanWinUİ | Şarkı geçişi", frame: false,
    transparent: true, focusable: false, resizable: false, skipTaskbar: true, hasShadow: false, show: false,
    webPreferences: { sandbox: true, preload: path.join(__dirname, "song-change-preload.js") },
  });
  popup.setAlwaysOnTop(true, "screen-saver");
  popup.setIgnoreMouseEvents(true);
  const page = path.join(__dirname, "..", "renderer", "song-change.html");
  windowGuard.guard(popup, page);
  popup.once("ready-to-show", () => { songPopupReady = true; showSongChange(); });
  popup.once("closed", () => { if (songPopup === popup) { songPopup = null; songPopupReady = false; } });
  popup.loadFile(page).catch(error => {
    console.warn("song-change", error.message);
    if (!popup.isDestroyed()) popup.destroy();
  });
}
// players give the new title a moment before the new cover, and for that moment the old cover is
// still there: the card waits for the new one (a couple of seconds at most), and a card already up
// takes a cover that comes late
let coverWait = null;
function cardFor(track, key, prev) {
  clearTimeout(coverWait?.timer);
  coverWait = null;
  if (!prev?.art || track.art !== prev.art) { announceSong(track, prev); return; }
  const wait = coverWait = { key, prev, timer: setTimeout(() => {
    if (coverWait !== wait) return;
    coverWait = null;
    if (lastSongKey === key && lastMedia?.active) announceSong(lastMedia, prev);
  }, 2500) };
}
function coverArrived(track, key) {
  if (coverWait) {
    if (coverWait.key !== key) { clearTimeout(coverWait.timer); coverWait = null; }
    else if (track.art !== coverWait.prev.art) {
      const { prev, timer } = coverWait;
      clearTimeout(timer);
      coverWait = null;
      announceSong(track, prev);
    }
    return;
  }
  const art = songFields(track).art;
  if (pendingSong && art && art !== pendingSong.art && JSON.stringify([pendingSong.title, pendingSong.artist]) === key) {
    pendingSong = { ...pendingSong, art };
    if (songPopup && !songPopup.isDestroyed() && songPopupReady) showSongChange();
  }
}
const lyricsNow = lyrics.follower(l => send("lyrics", l));
function updateLyrics() {
  const d = lastMedia;
  lyricsNow.update(d?.active && config.lyrics && d.title && d.duration > 30 ? d : null);
}
let lastMediaLine = "", capturing = null, waveLevels;
function wantedCapture() {
  return captureTarget(lastMedia, !!(win && !win.isDestroyed() && win.isVisible() && notchBox?.width > 0));
}
function captureFor(child = helpers.current()) {
  if (!child) return;
  const name = wantedCapture();
  if (name === capturing) return;
  capturing = name;
  waveLevels?.reset();
  child.stdin.write("target " + name + "\n");
}
// ---- Albüm theme: the colour of the playing song's cover ----
let albumNow = null, albumArt = "", albumIdle = null;
function coverColor(art) {
  try {
    const image = nativeImage.createFromDataURL(art);
    if (image.isEmpty()) return null;
    const bitmap = image.resize({ width: 24, height: 24, quality: "good" }).toBitmap(); // BGRA
    const pixels = new Uint8Array(bitmap.length);
    for (let i = 0; i + 3 < bitmap.length; i += 4) {
      pixels[i] = bitmap[i + 2]; pixels[i + 1] = bitmap[i + 1]; pixels[i + 2] = bitmap[i]; pixels[i + 3] = bitmap[i + 3];
    }
    return studio.albumColor(pixels);
  } catch { return null; }
}
function setAlbumColor(color) {
  if (color === albumNow) return;
  albumNow = color;
  if (config.themeBase !== "album") return;
  sendTheme();
  sendBottomAppearance(startWindow);
}
function albumFrom(d) {
  const art = d?.active && typeof d.art === "string" && d.art.startsWith("data:image/") ? d.art : "";
  // a line without its cover while the song plays keeps the colour; nothing playing for a few
  // seconds puts the theme back on its calm grey (a short gap between songs doesn't flash it)
  if (d?.active && !art) return;
  clearTimeout(albumIdle);
  if (!art) { albumArt = ""; albumIdle = setTimeout(() => setAlbumColor(null), 4000); return; }
  if (art === albumArt) return;
  albumArt = art;
  setAlbumColor(coverColor(art));
}
function onMediaLine(l) {
  // a paused player or an empty session repeats itself, and each line can carry the whole cover
  if (l === lastMediaLine && !l.includes('"playing":true')) return;
  lastMediaLine = l;
  let d; try { d = JSON.parse(l); } catch { return; }
  // logo of whichever player is shown (Spotify, a browser, VLC...)
  if (d.active && d.source && d.source !== iconFor) {
    const src = iconFor = d.source;
    (/spotify/i.test(src) ? icons.forSpotify() : icons.forNotification(src))
      .then(icon => send("spotifyIcon", icon || null));
  }
  // a browser tab gives its page title as the song: X, Gmail and others put an unread count in
  // front of it, "(1) …", which changes with every notification and isn't a new song
  if (typeof d.title === "string") d.title = mediaTitle(d.title);
  if (d.active && typeof d.title === "string" && d.title.trim()) {
    const key = JSON.stringify([d.title, d.artist]);
    const changed = lastSongKey !== null && key !== lastSongKey;
    lastSongKey = key;
    // a video page (a match on X, a clip) has no artist: it isn't a song, so nothing is announced
    const song = changed && typeof d.artist === "string" && !!d.artist.trim();
    // the notch shows a new song itself; the card is for when it is hidden (a game, a fullscreen video),
    // and then the notch stays quiet so the two never show together
    const card = song && (!win || !win.isVisible() || fullscreen || gameBlocksNotch());
    d.announce = song && !card;
    if (card) cardFor(d, key, lastMedia?.active ? lastMedia : null);
    else coverArrived(d, key);
  }
  send("media", d);
  albumFrom(d);
  if (d.active && !mediaServer) mediaCommand(); // ready before the first press
  const wasPlaying = lastMedia?.playing;
  const wasActive = lastMedia?.active;
  lastMedia = d;
  if (d.active !== wasActive || d.playing !== wasPlaying) sendBottomMedia();
  captureFor();
  const key = d.active ? `${d.title}|${d.artist}` : "";
  if (key !== lastTitle) { lastTitle = key; refreshSpotifyExtras(); }
  updateLyrics();
}
// a media command that fails to launch is logged, not an uncaught crash
const media = (...args) => spawn("powershell.exe", [...MEDIA, ...args], { windowsHide: true }).on("error", e => console.warn("media", e.message));
// Buttons go to one media.ps1 that stays running ("serve"): a PowerShell start per press took
// most of a second. Each line names the player the notch shows, so a paused browser video isn't
// mistaken for a paused Spotify. It starts with the app, waits on stdin and costs nothing idle.
let mediaServer = null;
function mediaCommand(cmd, sec = 0) {
  if (!mediaServer || mediaServer.exitCode !== null || mediaServer.stdin.writableEnded) {
    mediaServer = spawn("powershell.exe", [...MEDIA, "serve"], { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
    mediaServer.on("error", e => { console.warn("media", e.message); mediaServer = null; });
    mediaServer.stdin.on("error", () => {});
  }
  if (!cmd) return;
  const source = typeof lastMedia?.source === "string" && /^[^s]{1,200}$/.test(lastMedia.source) ? lastMedia.source : "";
  mediaServer.stdin.write(`${cmd} ${Number(sec).toFixed(2)} ${source}
`);
}
ipcMain.on("control", (_, cmd) => {
  if (["toggle", "next", "prev"].includes(cmd)) mediaCommand(cmd);
});
ipcMain.on("seek", (_, sec) => {
  if (Number.isFinite(sec)) mediaCommand("seek", Math.max(0, sec));
});

// ---- mic / camera / screen capture in use + fullscreen apps ----
let fullscreen = false, lastSystem = null; // the helper only reports changes: a reloaded page gets the last one
// the dock helper says at once whether the window just switched to fills the screen; the system
// watcher reads once a second and waits for two equal readings, so alt-tab out of a game or a
// video brought the bars back a second or two late. Its readings for that window give way for a
// moment, until its own debounce has caught up.
let frontHint = null;
const FRONT_HINT_MS = 2500;
function withFrontHint(d) {
  if (!frontHint || Date.now() > frontHint.until || d.fgPid !== frontHint.pid || d.fullscreen === frontHint.fills) return d;
  return frontHint.fills ? { ...d, fullscreen: true } : { ...d, fullscreen: false, exclusiveFullscreen: false, gameFullscreen: false, fgCenter: null };
}
function frontSwitched(fills, pid) {
  if (!Number.isInteger(pid) || pid < 1) return;
  frontHint = { fills, pid, until: Date.now() + FRONT_HINT_MS };
  if (!lastSystem || fullscreen === fills) return;
  // a game's name and path come with the watcher's next reading; until then the screen-filling state is enough
  onSystemLine(JSON.stringify({ ...lastSystem, fgPid: pid, app: "", fgPath: "", fullscreen: fills }));
}
function onSystemLine(l) {
  let d; try { d = withFrontHint(JSON.parse(l)); } catch { return; }
  const foreground = lastSystem?.fgPid;
  lastSystem = d;
  send("system", d);
  if (!activeWindow && foreground !== d.fgPid) sendDockWindows();
  fullscreen = d.fullscreen;
  applyVisibility();
  if (d.net !== lastNetwork) { lastNetwork = d.net; sendBottomNetwork(); }
}
let lastNetwork = null;
function sendBottomNetwork() {
  if (bottomPanel && !bottomPanel.isDestroyed() && lastNetwork) bottomPanel.webContents.send("bottom-network", lastNetwork);
}
// ---- system volume / brightness HUD ----
let hudPrev = null;
// the taskbar's sound button shows the system volume next to its icon
let barVolume = null;
function sendBottomVolume() {
  if (bottomPanel && !bottomPanel.isDestroyed() && barVolume) bottomPanel.webContents.send("bottom-volume", barVolume);
}
function onVolumeHudLine(line) {
  const next = volumeHud.parse(line);
  if (!next) return;
  const shown = volumeHud.change(hudPrev, next);
  hudPrev = next;
  if (!barVolume || barVolume.vol !== next.vol || barVolume.mute !== next.mute) { barVolume = { vol: next.vol, mute: next.mute }; sendBottomVolume(); }
  if (shown && config.volumeHud) send("volumeHud", shown);
  if (typeof next.caps === "boolean" && next.caps !== capsLock) { capsLock = next.caps; send("caps", capsLock); }
}
// Caps Lock: only an icon in the closed notch while it is on; the page gets it again when it reloads
let capsLock = false;
// ---- media, system and the shown player's audio share one PowerShell (helpers.ps1) ----
function startHelpers() {
  const helpers = spawn("powershell.exe", [...PS, path.join(__dirname, "helpers.ps1"), "-ParentPid", String(process.pid)], { windowsHide: true });
  helpers.stdin.on("error", e => console.warn("helpers", e.message)); // a write as it stops
  lastMediaLine = ""; capturing = null; // the page gets the current state from the new helper's first line
  const forward = waveLevels = levelForwarder(() => !!capturing && capturing === wantedCapture(), values => send("levels", values));
  helpers.once("spawn", () => captureFor(helpers));
  lines(helpers.stdout, l => {
    if (l.startsWith("M ")) onMediaLine(l.slice(2));
    else if (l.startsWith("W ")) updateDockWindows(l.slice(2));
    else if (l.startsWith("S ")) onSystemLine(l.slice(2));
    else if (l.startsWith("H ")) onVolumeHudLine(l.slice(2));
    else if (l.startsWith("VOL ")) send("volume", Number(l.slice(4)));
    else forward.push(l);
  });
  helpers.on("exit", () => forward.reset());
  helpers.on("error", () => forward.reset());
  return helpers;
}
const helpers = helperLifecycle(startHelpers);
function gameBlocksNotch() {
  return lastSystem?.exclusiveFullscreen || !!gameMode.detectGame(lastSystem, config, true);
}
function toggleNotch() {
  if (!gameBlocksNotch()) send("toggle");
}
// A game that changes the screen's resolution while the notch is hidden can leave its page drawn
// at an old, small size in the corner of the window (the notch then sits left of the middle).
// Showing it again sets the window's size once more, one pixel off and back, so the page is laid
// out at the window's real size.
function refreshNotchSize() {
  if (!win || win.isDestroyed()) return;
  placeWindow(true);
  const bounds = win.getBounds();
  win.setBounds({ ...bounds, width: bounds.width + 1 });
  win.setBounds(bounds);
  appliedShape = null;
  applyShape();
}
function applyVisibility() {
  if (!win || win.isDestroyed()) return;
  const game = gameMode.detectGame(lastSystem, config);
  syncGameMode(config.gameStrip ? game : null);
  const hide = gameBlocksNotch() || gameMode.hideNotch(game, fullscreen, config, lastSystem?.app);
  if (hide && win.isVisible()) {
    win.hide();
    notchIsOpen = false;
    stopNotchWatch();
    send("notchLeave");
    drawerHovered = false;
    syncNotificationDrawer(false);
    if (Date.now() >= drawerNotificationUntil) notificationDrawer?.close();
  }
  else if (!hide && !win.isVisible()) { win.showInactive(); refreshNotchSize(); syncNotchWatch(); }
  captureFor();
  syncBottomPanel();
}

ipcMain.on("volume",(_, delta) => {
  if (Number.isFinite(delta)) helpers.current()?.stdin.write(`vol ${delta}\n`);
});

// ---- Spotify Web API: like + up next ----
async function refreshSpotifyExtras() {
  if (!spotify.connected()) return send("spotifyExtras", { connected: false });
  try {
    const extras = await spotify.extras();
    if (extras) send("spotifyExtras", { connected: true, ...extras });
  }
  catch (e) { console.warn("spotify web", e.message); }
}
ipcMain.on("like", async () => {
  // Web API needs a Premium developer account; without it, use Spotify's own shortcut
  if (!spotify.connected()) return media("like");
  try { await spotify.toggleLike(); refreshSpotifyExtras(); } catch (e) { console.warn("like", e.message); }
});

// ---- Claude Code: every session active in the last 30 min ----
const projectsDir = path.join(os.homedir(), ".claude", "projects");
const RECENT_MS = 30 * 60 * 1000, FULL_SCAN_MS = 30 * 1000;
// paths active in the last 30 min, from the last full walk; between walks only these are re-stat'd
let transcriptCandidates = new Set(), lastFullScan = 0;
async function statTranscript(p) {
  try { const s = await fs.promises.stat(p); return { p, m: s.mtimeMs, size: s.size, ino: s.ino }; } catch { return null; } // deleted or locked
}
async function recentTranscripts(full) {
  if (full || Date.now() - lastFullScan > FULL_SCAN_MS) {
    lastFullScan = Date.now();
    const files = [];
    const walk = async dir => {
      let entries = [];
      try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) await walk(p);
        else if (e.name.endsWith(".jsonl")) files.push(p);
      }
    };
    await walk(projectsDir);
    transcriptCandidates = new Set(files);
  }
  const found = [];
  const list = [...transcriptCandidates];
  for (let i = 0; i < list.length; i += 64) { // bounded concurrency, yields between batches
    for (const t of await Promise.all(list.slice(i, i + 64).map(statTranscript))) {
      if (t && Date.now() - t.m < RECENT_MS) found.push(t);
    }
  }
  // keep only recent files as candidates until the next full walk picks up older ones again
  transcriptCandidates = new Set(found.map(t => t.p));
  return found.sort((a, b) => b.m - a.m);
}
// parsed tail per transcript, reused while its identity, size and mtime are unchanged
const sessionCache = new Map();
async function transcriptEntries(t) {
  const hit = sessionCache.get(t.p);
  if (hit && hit.m === t.m && hit.size === t.size && hit.ino === t.ino) return hit.entries;
  let text;
  try {
    const len = Math.min(t.size, 256 * 1024), b = Buffer.alloc(len);
    const fh = await fs.promises.open(t.p, "r");
    try { await fh.read(b, 0, len, t.size - len); } finally { await fh.close(); }
    text = b.toString("utf8");
  } catch { sessionCache.delete(t.p); return null; }
  const entries = [];
  for (const l of text.split("\n").reverse()) {
    try { const e = JSON.parse(l); if (e.type === "assistant" || e.type === "user") entries.push(e); } catch {}
  }
  sessionCache.set(t.p, { m: t.m, size: t.size, ino: t.ino, entries });
  return entries;
}
function describe(block) {
  const i = typeof block.input === "string" ? { command: block.input } : block.input || {};
  const short = value => String(value || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const file = i.file_path ? path.basename(i.file_path) : "";
  switch (block.name) {
    case "Edit": case "MultiEdit": return `Edited ${file}`;
    case "Write": return `Wrote ${file}`;
    case "Read": return `Read ${file}`;
    // Codex hooks canonicalize shell tools to Bash; accept raw tool names too.
    case "Bash": case "PowerShell": case "exec_command": case "shell": case "shell_command":
      return short(i.description) || `Ran ${short(Array.isArray(i.command) ? i.command.join(" ") : i.command || i.cmd) || "shell command"}`;
    case "Grep": case "Glob": return `Searched for ${i.pattern}`;
    case "WebSearch": return `Searched the web for ${i.query}`;
    case "WebFetch": return `Fetched ${i.url}`;
    case "Agent": case "Task": return `Started agent: ${i.description || ""}`;
    case "spawn_agent": return `Started agent: ${short(i.description || i.message) || "task"}`;
    case "update_plan": return "Updated plan";
    case "apply_patch": {
      // Hooks send the patch in command; include deletions and rename targets.
      const files = [...String(i.command || i.input || "").matchAll(/^\*\*\* (?:Update File|Add File|Delete File|Move to): (.+)$/gm)].map(m => path.basename(m[1].trim()));
      return files.length ? `Edited ${[...new Set(files)].join(", ")}` : "Edited files";
    }
    default: return `Used ${block.name}`;
  }
}
// status is worked out on every call from cached entries, so time-based waiting/done still change
function readSession(t, entries) {
  if (!entries?.length) return null;
  const sessionId = path.basename(t.p, ".jsonl");
  // status from the very last entry + how long the transcript has been quiet:
  // a tool call nobody answered for a while usually means a permission prompt
  const last = entries[0];
  const idle = Date.now() - t.m;
  let status = "working";
  if (last.type === "assistant" && Array.isArray(last.message?.content)) {
    const tool = last.message.content.find(b => b.type === "tool_use");
    const hasTool = !!tool;
    // shell commands can legitimately run a while; give them longer before assuming a prompt
    const wait = ["Bash", "PowerShell"].includes(tool?.name) ? 30000 : 6000;
    if (hasTool && idle > wait) status = "waiting";
    else if (!hasTool && idle > 4000) status = "done";
  }
  // exact status from Claude Code hooks beats the guess
  const hooked = bridge.status.get(sessionId);
  if (hooked) {
    if (hooked.status === "ended") return null;
    status = hooked.status;
  }
  const actions = [];
  let cwd = "";
  for (const e of entries) {
    cwd ||= e.cwd || "";
    if (e.type !== "assistant" || !Array.isArray(e.message?.content)) continue;
    const blocks = e.message.content;
    const tool = [...blocks].reverse().find(b => b.type === "tool_use");
    const txt = blocks.find(b => b.type === "text" && b.text.trim());
    const action = tool ? describe(tool) : txt ? txt.text.replace(/\s+/g, " ").slice(0, 120) : null;
    if (action && actions[actions.length - 1]?.action !== action) actions.push({ action, time: Date.parse(e.timestamp) || t.m });
    if (actions.length === 3) break;
  }
  if (!actions.length) return null;
  return { id: t.p, agent: "claude", project: cwd ? path.basename(cwd) : "Claude", cwd, status, actions, time: actions[0].time, context: usage.contextOf(entries) };
}
// ---- plan limits and usage for the AI coding panel ----
// Codex: the limits it logs itself. Claude: tokens from local transcripts over the plan windows.
const turnCache = new Map(); // path -> { m, turns }
async function claudeUsage() {
  if (!transcriptCandidates.size) await recentTranscripts(true);
  const all = [];
  for (const p of transcriptCandidates) {
    const t = await statTranscript(p);
    if (!t || Date.now() - t.m > 7 * 864e5) { turnCache.delete(p); continue; }
    let c = turnCache.get(p);
    if (!c || c.m !== t.m) {
      try { c = { m: t.m, turns: usage.claudeTurns(await fs.promises.readFile(p, "utf8")) }; } catch { continue; }
      turnCache.set(p, c);
    }
    all.push(...c.turns);
  }
  return usage.tally(all);
}
async function codexLimits() {
  const root = path.join(os.homedir(), ".codex", "sessions");
  const newest = async dir => (await fs.promises.readdir(dir).catch(() => [])).sort().reverse();
  // sessions/YYYY/MM/DD/rollout-*.jsonl: newest few days, newest log that has limits
  let checked = 0;
  for (const y of await newest(root)) for (const mo of await newest(path.join(root, y))) for (const d of await newest(path.join(root, y, mo))) {
    const dir = path.join(root, y, mo, d);
    const files = await Promise.all((await newest(dir)).filter(f => f.endsWith(".jsonl")).map(f => statTranscript(path.join(dir, f))));
    for (const f of files.filter(Boolean).sort((a, b) => b.m - a.m)) {
      if (++checked > 20) return null;
      const l = usage.codexLimits(await fs.promises.readFile(f.p, "utf8").catch(() => ""));
      if (l) return l;
    }
  }
  return null;
}
// Uses the login Claude Code already keeps; the token only ever goes to api.anthropic.com.
// Never refreshed here: an expired token just means no percentages until Claude Code renews it.
let planCache = { at: 0, v: null };
async function claudePlan() {
  if (Date.now() - planCache.at < 60000) return planCache.v;
  planCache.at = Date.now();
  try {
    const c = JSON.parse(await fs.promises.readFile(path.join(os.homedir(), ".claude", ".credentials.json"), "utf8")).claudeAiOauth;
    if (!c?.accessToken || (c.expiresAt && c.expiresAt < Date.now())) return (planCache.v = null);
    const r = await fetch("https://api.anthropic.com/api/oauth/usage", { headers: { Authorization: `Bearer ${c.accessToken}`, "anthropic-beta": "oauth-2025-04-20" }, signal: AbortSignal.timeout(8000) });
    planCache.v = r.ok ? usage.claudeLimits(await r.json()) : null;
  } catch { planCache.v = null; }
  return planCache.v;
}
ipcMain.handle("aiLimits", async () => {
  const [claude, codex, claudePlanNow] = await Promise.all([claudeUsage().catch(() => null), codexLimits().catch(() => null), claudePlan()]);
  return { claude, codex, claudePlan: claudePlanNow };
});
// Codex sessions come straight from its hooks (claude-bridge.js)
function codexSessions() {
  const out = [];
  for (const [id, s] of bridge.codex) {
    if (Date.now() - s.at > 30 * 60 * 1000) { bridge.codex.delete(id); continue; }
    const actions = s.actions.map(a => ({ action: a.text ? a.text.replace(/\s+/g, " ").slice(0, 120) : describe({ name: a.tool, input: a.toolInput || {} }), time: a.time }));
    if (!actions.length) actions.push({ action: "Started", time: s.at });
    out.push({ id, agent: "codex", project: s.cwd ? path.basename(s.cwd) : "Codex", cwd: s.cwd, status: s.status, actions, time: s.at });
  }
  return out;
}
let lastClaude = "", knownCwds = new Set();
// one refresh at a time: calls during a run (hook bursts, the 2 s poll) fold into a single rerun
let claudeRun = null, claudeAgain = null;
function readClaude({ force = false, full = false } = {}) {
  if (claudeRun) {
    claudeAgain = { force: force || !!claudeAgain?.force, full: full || !!claudeAgain?.full };
    return claudeRun;
  }
  claudeRun = (async () => {
    const recent = (await recentTranscripts(full)).slice(0, 12);
    for (const p of sessionCache.keys()) if (!recent.some(t => t.p === p)) sessionCache.delete(p);
    const claude = await Promise.all(recent.map(async t => readSession(t, await transcriptEntries(t))));
    const sessions = bridge.pickSessions([...claude, ...codexSessions()].filter(Boolean));
    const key = JSON.stringify(sessions);
    knownCwds = new Set(sessions.map(s => s.cwd).filter(Boolean));
    if (force || key !== lastClaude) { lastClaude = key; send("claude", sessions); }
  })().catch(e => console.warn("claude sessions", e.message)).finally(() => {
    claudeRun = null;
    const again = claudeAgain; claudeAgain = null;
    if (again) readClaude(again);
  });
  return claudeRun;
}
ipcMain.on("permissionAnswer", (_, id, decision) => bridge.answer(id, decision, gone => send("permissionGone", gone)));
function startBridge() {
  const started = bridge.start({
    // a session we don't know yet (new or resumed transcript) needs a full walk to be found
    onStatus: session => readClaude({ force: true, full: !bridge.codex.has(session) && ![...transcriptCandidates].some(p => path.basename(p, ".jsonl") === session) }),
    onPermission: p => send("permission", p),
    onPermissionGone: id => send("permissionGone", id),
    onBuild: b => send("build", b),
    permissionWait: () => Number(config.permissionWaitSeconds ?? 8) * 1000,
  });
  if (!started) { console.warn("hook bridge disabled: couldn't secure its authentication token"); return; }
  if (welcomePending) return; // the welcome window asks first
  // hooks are installed once automatically; the tray item can remove them
  const flag = path.join(app.getPath("userData"), "hooks-set");
  if (!fs.existsSync(flag)) {
    // the flag is only set once it worked, so a broken settings file is retried next start
    try { bridge.install(); fs.writeFileSync(flag, "1"); } catch (e) { console.warn("hook install", e.message); }
  }
  // Codex support came later: add its hooks once for people who already had Claude's
  const codexFlag = path.join(app.getPath("userData"), "codex-hooks-set");
  if (!fs.existsSync(codexFlag) && bridge.installed()) {
    try { bridge.install(); fs.writeFileSync(codexFlag, "1"); } catch (e) { console.warn("codex hook install", e.message); }
  }
  // hooks from before 2.3.2 gave permission requests only 5 s; raise Islet's own to 30 s
  bridge.fixPermissionTimeouts();
  // test/build status came later still: add the PreToolUse hook for people who kept the others
  const buildFlag = path.join(app.getPath("userData"), "build-hooks-set");
  if (!fs.existsSync(buildFlag) && bridge.installedBefore()) {
    try { bridge.install(); fs.writeFileSync(buildFlag, "1"); } catch (e) { console.warn("build hook install", e.message); }
  }
}
// clicked notification: open its link, or bring up the app that sent it
const notifTargets = new Map();
let notifCount = 0;
// a meeting link comes from calendar text, so it is checked again here before anything is opened
ipcMain.on("joinMeeting", (_, url) => { if (typeof url === "string" && calendar.isMeetingUrl(url)) shell.openExternal(url); });
// Dismiss: also remove it from the Windows notification centre
function dismissNotification(id) {
  const w = notifTargets.get(id)?.win;
  if (!w?.tag || !w.aumid) return;
  execFile("powershell.exe", [...PS, path.join(__dirname, "notif-dismiss.ps1")],
    { windowsHide: true, timeout: 15000, env: { ...process.env, ISLET_TAG: w.tag, ISLET_GROUP: w.group || "", ISLET_AUMID: w.aumid } },
    (err, out) => { if (err || String(out).trim() !== "ok") console.warn("dismiss notification", err?.message || String(out).trim()); });
}
ipcMain.on("dismissNotification", (_, id) => dismissNotification(id));
function openNotification(id) {
  const t = notifTargets.get(id);
  if (!t) return;
  if (t.file) shell.showItemInFolder(t.file);
  else if (t.url && /^(https?|ms-[\w-]+|whatsapp|tg|slack|discord|msteams|mailto):/i.test(t.url)) shell.openExternal(t.url);
  // a web site's notification from Firefox: that site in Firefox (Firefox itself when the site is unknown)
  else if (t.site?.program === "firefox") {
    const firefox = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
      .filter(Boolean).map(dir => path.join(dir, "Mozilla Firefox", "firefox.exe")).find(file => fs.existsSync(file));
    if (firefox) spawn(firefox, t.site.url ? [t.site.url] : [], { detached: true }).on("error", e => console.warn("open", e.message)).unref();
    else if (t.site.url) shell.openExternal(t.site.url);
  }
  // an app id Windows has no app for: the Apps folder would open in File Explorer instead, so nothing
  else if (t.aumid && !/[\\!]/.test(t.aumid) && appIndex.length && !appIndex.some(a => a.appId === t.aumid)) return;
  // AUMIDs (Store apps and Start Menu apps) open through the Apps folder
  else if (t.aumid && !/\\/.test(t.aumid)) spawn("explorer.exe", [`shell:AppsFolder\\${t.aumid}`], { detached: true }).on("error", e => console.warn("open", e.message));
  else if (t.aumid) spawn(t.aumid.replace(/^\{[^}]+\}\\/, process.env.WINDIR + "\\System32\\"), [], { detached: true }).on("error", e => console.warn("open", e.message));
}
ipcMain.on("openNotification", (_, id) => openNotification(id));
// only folders a session reported (knownCwds, filled by readClaude) are opened
ipcMain.on("openProject", (_, cwd) => { const dir = projectToOpen(cwd, knownCwds); if (dir) shell.openPath(dir); });

// ---- Do Not Disturb: manual switch, or a daily window like 22:00 -> 07:00 ----
// the daily window: when it is on right now, the time it ends (ms), else 0
function dndWindowEnd(d = new Date()) {
  const mins = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const from = mins(config.dndFrom), to = mins(config.dndTo);
  if (from === null || to === null || from === to) return 0;
  const now = d.getHours() * 60 + d.getMinutes();
  const inside = from < to ? now >= from && now < to : now >= from || now < to; // window may cross midnight
  if (!inside) return 0;
  const end = new Date(d); end.setHours(Math.floor(to / 60), to % 60, 0, 0);
  if (end <= d) end.setDate(end.getDate() + 1);
  return end.getTime();
}
let focusDnd = false; // Pomodoro focus phase; not saved, ends with the phase
function dndActive(d = new Date()) {
  if (focusDnd || config.dnd) return true;
  const end = dndWindowEnd(d);
  return !!end && !(config.dndSkipUntil >= end); // turned off for this window by hand
}
// the button and tray item: turn whatever is on off (manual and today's window), or turn it on
function toggleDnd() {
  if (dndActive()) {
    focusDnd = false;
    config.dnd = false;
    config.dndSkipUntil = dndWindowEnd() || config.dndSkipUntil;
  }
  else { config.dnd = true; config.dndSkipUntil = 0; }
  saveConfig(); sendDnd(); buildMenu();
}
let lastDnd = null;
const missed = missedLog();
function sendDnd(force) {
  const on = dndActive();
  if (force || on !== lastDnd) {
    // turning off: one line about what came in meanwhile
    if (lastDnd && !on) { const m = missed.take(); if (m) send("dndSummary", m); }
    lastDnd = on; send("dnd", on); if (tray) buildMenu();
  }
}
ipcMain.on("toggleDnd", toggleDnd);

// ---- clipboard history: last 20 copied texts in memory, plus pinned ones kept in userData/clip-pins.json ----
// lastClip starts unset: what was already on the clipboard at launch isn't a new copy
const clipPinsPath = () => path.join(app.getPath("userData"), "clip-pins.json");
let clips = null, lastClip = null;
const clipStore = () => clips || (clips = clipHistory({
  pins: (() => { try { const p = JSON.parse(fs.readFileSync(clipPinsPath(), "utf8")); return Array.isArray(p) ? p.filter(t => typeof t === "string") : []; } catch { return []; } })(),
  save: pins => fs.writeFile(clipPinsPath(), JSON.stringify(pins), e => e && console.warn("clip pins", e.message)),
}));
const sendClips = () => send("clipboard", clipStore().view());
async function pollClipboard() {
  if (!config.clipboardHistory) { if (clipStore().size()) { clipStore().wipe(); sendClips(); } return; }
  const t = await clipboard.readText();
  if (lastClip === null || !t || t === lastClip || t.length > 20000) { lastClip = t; return; }
  lastClip = t;
  clipStore().add(t);
  sendClips();
}
ipcMain.on("copyClip", (_, i) => { const t = clipStore().text(i); if (t !== undefined) { lastClip = t; clipboard.writeText(t).catch(e => console.warn("clipboard", e.message)); } });
ipcMain.on("pinClip", (_, i) => { clipStore().togglePin(i); sendClips(); });
// saves answer { ok, value } or { ok: false, error } so the panel can say when an edit wasn't stored
const saveResult = (what, fn) => { try { return { ok: true, value: fn() }; } catch (e) { console.warn(what, e.message); return { ok: false, error: e.code || e.message }; } };
ipcMain.handle("saveNotes", (_, text) => saveResult("notes", () => saveNotes(app.getPath("userData"), text)));
// Clipboard Actions: offer and run transforms on the full text of an item (the view is cut to 160 chars)
ipcMain.handle("clipActions", (_, i) => clipActions.available(clipStore().text(i)));
ipcMain.handle("runClipAction", async (_, i, id) => {
  const r = clipActions.run(id, clipStore().text(i));
  if (r === null || r.length > 20000) return false;
  lastClip = r;
  await clipboard.writeText(r);
  clipStore().add(r); sendClips();
  return true;
});
ipcMain.on("clearClips", () => { clipStore().clear(); sendClips(); });

// ---- universal search: Alt+Space finds apps, Wi-Fi / Bluetooth, clipboard items and notes ----
let appIndex = [], appIndexAt = 0, searchResults = new Map();
function refreshApps() {
  appIndexAt = Date.now();
  const menu = ["Microsoft", "Windows", "Start Menu", "Programs"];
  const shortcuts = universalSearch.scanStartMenu([path.join(process.env.ProgramData || "C:\\ProgramData", ...menu), path.join(app.getPath("appData"), ...menu)]);
  if (!appIndex.length) appIndex = shortcuts;
  execFile("powershell.exe", ["-NoProfile", "-Command", "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress"], { windowsHide: true, timeout: 20000, maxBuffer: 4e6 }, (err, out) => {
    if (err) return console.warn("Get-StartApps", err.message);
    try {
      const files = new Map(shortcuts.map(entry => [entry.name.toLowerCase(), entry]));
      const apps = universalSearch.appsFromStartApps(JSON.parse(out));
      for (const entry of apps) {
        const key = entry.name.toLowerCase();
        files.set(key, { ...files.get(key), ...entry });
      }
      if (files.size) appIndex = [...files.values()];
    } catch (e) { console.warn("Get-StartApps", e.message); }
  });
}
let fileIndex = [], fileIndexAt = 0, fileScan = null;
function refreshFiles() {
  const names = ["desktop", "documents", "downloads", "pictures", "videos", "music"];
  fileScan ||= universalSearch.scanFiles([...new Set(names.map(n => { try { return app.getPath(n); } catch { return null; } }).filter(Boolean))])
    .then(list => { fileIndex = list; fileIndexAt = Date.now(); })
    .finally(() => { fileScan = null; });
  return fileScan;
}
// A scan takes well under a second, so a search rescans an index older than 20 s first:
// a screenshot taken a moment ago is found. Nothing is scanned in the background while a game runs.
async function freshFiles() {
  if (Date.now() - fileIndexAt > 20000) await refreshFiles().catch(error => console.warn("files", error.message));
}
function playing() {
  return !!lastSystem?.exclusiveFullscreen || !!gameMode.detectGame(lastSystem, config, true) || !!lastSystem?.fullscreen;
}
// "resim", "foto", "png"…: the newest pictures, by the time they were saved
async function newestPictures(limit) {
  const pictures = fileIndex.filter(item => universalSearch.PICTURE.test(item.path)).slice(0, 3000);
  const dated = await Promise.all(pictures.map(item => fs.promises.stat(item.path).then(stat => ({ item, at: stat.mtimeMs }), () => null)));
  return dated.filter(Boolean).sort((a, b) => b.at - a.at).slice(0, limit).map(({ item }) => item);
}
const oneLine = s => s.replace(/\s+/g, " ").trim().slice(0, 120);
ipcMain.handle("search", async (_, q) => {
  if (typeof q !== "string" || !q.trim()) { searchResults = new Map(); return []; }
  await freshFiles();
  if (Date.now() - appIndexAt > 600000) refreshApps();
  const notes = loadNotes(app.getPath("userData")).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const items = [
    ...appIndex.map(a => ({ id: "app:" + (a.appId || a.file), title: a.name, sub: "App", kind: "app", file: a.file, appId: a.appId })),
    ...universalSearch.COMMANDS.map(c => ({ ...c, kind: "command" })),
    ...universalSearch.TOOLS.map(c => ({ ...c, kind: "tool" })),
    ...devTools.loadSnippets(app.getPath("userData")).map((sn, i) => ({ id: "snip:" + i, title: sn.name, sub: "Snippet: copy", kind: "snip", text: sn.text })),
    ...(config.clipboardHistory ? clipStore().view().map((c, i) => ({ id: "clip:" + i, title: oneLine(c.text), sub: "Clipboard: copy again", kind: "clip", text: clipStore().text(i) })) : []),
    ...notes.map((l, i) => ({ id: "note:" + i, title: oneLine(l), sub: "Note: copy line", kind: "note", text: l })),
  ];
  const pictures = universalSearch.wantsPictures(q);
  const files = pictures ? await newestPictures(5) : universalSearch.rank(q, fileIndex, 3, 60); // files must contain what was typed
  const top = universalSearch.withFiles(universalSearch.rank(q, items, 8), files, 8, pictures ? 5 : 3);
  searchResults = new Map(top.map(r => [r.id, r]));
  return top.map(({ id, title, sub, kind }) => ({ id, title, sub, kind }));
});
// recent searches and the most opened results, shown while the search box is still empty
const searchMemoryFile = () => path.join(app.getPath("userData"), "search-memory.json");
let searchMemoryCache = null;
function searchMemoryStore() {
  if (!searchMemoryCache) {
    try { searchMemoryCache = searchMemory.valid(JSON.parse(fs.readFileSync(searchMemoryFile(), "utf8"))); } catch { searchMemoryCache = searchMemory.empty(); }
  }
  return searchMemoryCache;
}
function rememberSearch(query, result) {
  searchMemoryCache = searchMemory.record(searchMemoryStore(), query, result);
  fs.promises.writeFile(searchMemoryFile(), JSON.stringify(searchMemoryCache)).catch(e => console.warn("search memory", e.message));
}
ipcMain.handle("search-home", () => {
  // a file that was moved or deleted since is not offered again
  const frequent = searchMemory.frequent(searchMemoryStore(), 5, r => r.kind !== "file" || fs.existsSync(r.path));
  searchResults = new Map(frequent.map(r => [r.id, r]));
  return { queries: searchMemoryStore().queries, frequent: frequent.map(({ id, title, sub, kind }) => ({ id, title, sub, kind })) };
});
ipcMain.handle("search-icons", async (event, ids) => {
  if (event.sender !== win?.webContents || !Array.isArray(ids)) return [];
  const hits = ids.slice(0, 8).map(id => searchResults.get(id)).filter(result => result?.kind === "app" || result?.kind === "file");
  return Promise.all(hits.map(async ({ id, kind, appId, file, path: target }) => {
    if (kind === "file") return { id, ...await icons.forFile(target) };
    const icon = (file && await icons.forNotification(file)) || (appId && await icons.forNotification(appId)) || "";
    return { id, icon, thumb: false };
  }));
});
function toggleRadio(kind) {
  const name = kind === "wifi" ? "Wi-Fi" : "Bluetooth";
  const p = spawn("powershell.exe", [...PS, path.join(__dirname, "radios.ps1"), "toggle", kind], { windowsHide: true });
  let out = "";
  p.stdout.on("data", d => { out += d; });
  p.on("error", e => send("searchDone", `Couldn't change ${name}: ${e.message}`));
  p.on("exit", () => {
    let r = null;
    try { r = JSON.parse(out.trim()); } catch {}
    send("searchDone", r?.[kind] ? `${name} turned ${String(r[kind]).toLowerCase()}` : `No ${name} found on this PC`);
  });
}
// ---- quick settings panel: radio tiles, volume and brightness sliders ----
function runScript(file, args, signal) {
  return new Promise(resolve => {
    execFile("powershell.exe", [...PS, path.join(__dirname, file), ...args], { windowsHide: true, timeout: 15000, signal }, (err, out) => {
      if (err) { if (err.name !== "AbortError") console.warn(file, err.message); return resolve(null); }
      try { resolve(JSON.parse(out.trim())); } catch { resolve(null); }
    });
  });
}
// "Kapak kapalıyken çalış" (manual): plugged-in lid close does nothing, and the system is kept from sleeping, so agents keep running
let lid = null, lidBlock = null;
const lidCtl = () => lid || (lid = lidAwake.create(app.getPath("userData")));
const lidHold = on => {
  if (on && lidBlock === null) lidBlock = powerSaveBlocker.start("prevent-app-suspension");
  if (!on && lidBlock !== null) { powerSaveBlocker.stop(lidBlock); lidBlock = null; }
};
app.whenReady().then(() => lidCtl().turnOff()); // a crash or power loss may have left it on: start with it off
app.on("will-quit", () => { lidHold(false); lid?.turnOffSync(); });
const quickState = async () => quickSettings.state(...await Promise.all([runScript("radios.ps1", ["get"]), runScript("quickset.ps1", ["get"]), lidCtl().isOn()]));
ipcMain.handle("quickGet", quickState);
// per-app volume (#223)
// one helper stays up while the mixer is used (a fresh PowerShell per call took ~2 s), and
// quits after a minute without requests
let mixerProc = null, mixerIdle = null, mixerChain = Promise.resolve();
function mixerAsk(cmd) {
  const ask = () => new Promise(resolve => {
    if (!mixerProc) {
      mixerProc = spawn("powershell.exe", [...PS, path.join(__dirname, "mixer.ps1"), "serve"], { windowsHide: true });
      mixerProc.stdout.setEncoding("utf8");
      const me = mixerProc;
      me.on("exit", () => { if (mixerProc === me) mixerProc = null; });
      me.on("error", e => { console.warn("mixer", e.message); if (mixerProc === me) mixerProc = null; });
      me.stdin.on("error", () => {});
    }
    const p = mixerProc;
    let buf = "", settled = false;
    // one way out: a reply, the helper exiting or failing, or the timeout (#233)
    const done = v => {
      if (settled) return; settled = true;
      clearTimeout(t); p.stdout.off("data", onData); p.off("exit", onGone); p.off("error", onGone); p.stdin.off("error", onGone);
      resolve(v);
    };
    const onGone = () => { if (mixerProc === p) mixerProc = null; done(null); };
    const onData = d => { buf += d; const i = buf.indexOf("\n"); if (i >= 0) { try { done(JSON.parse(buf.slice(0, i))); } catch { done(null); } } };
    const t = setTimeout(() => { if (mixerProc === p) mixerProc = null; p.kill(); done(null); }, 15000);
    p.stdout.on("data", onData);
    p.once("exit", onGone); p.once("error", onGone); p.stdin.once("error", onGone);
    if (p.exitCode !== null) return onGone();
    try { p.stdin.write(cmd.join("\t") + "\n"); } catch { onGone(); }
  });
  mixerChain = mixerChain.then(ask, ask); // one question at a time
  clearTimeout(mixerIdle);
  mixerIdle = setTimeout(() => { mixerProc?.stdin.end(); }, 60000);
  return mixerChain;
}
app.on("will-quit", () => mixerProc?.kill());
app.on("will-quit", () => mediaServer?.kill());

// ---- screen recording (#224): OBS through its WebSocket server, "Show" for any recorder ----
const OBS_WS = path.join(process.env.APPDATA || "", "obs-studio", "plugin_config", "obs-websocket", "config.json");
const obs = recording.obsClient(() => { try { return JSON.parse(fs.readFileSync(OBS_WS, "utf8")); } catch { return null; } },
  (s, connected) => send("obsRec", { connected, state: s ?? null, at: Date.now() }));
app.on("will-quit", () => obs.stop());
ipcMain.handle("obsRec", () => obs.snapshot());
ipcMain.handle("recControl", (_, action, proc) => {
  if (action === "show") {
    if (!mixer.validApp(proc)) return false;
    // bring the recorder's window forward; the name goes in through the environment, never the command
    execFile("powershell.exe", ["-NoProfile", "-Command", "$p = Get-Process -Name $env:ISLET_PROC -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1; if ($p) { (New-Object -ComObject WScript.Shell).AppActivate($p.Id) | Out-Null }"],
      { windowsHide: true, timeout: 10000, env: { ...process.env, ISLET_PROC: proc } }, () => {});
    return true;
  }
  return obs.control(action);
});
ipcMain.handle("mixerGet", async () => mixer.rows(await mixerAsk(["list"])));
ipcMain.handle("mixerSet", async (_, app, kind, value) => mixer.rows(await mixerAsk(mixer.args(app, kind, value) || ["list"])));
ipcMain.handle("quickSet", async (_, kind, value) => {
  const a = quickSettings.action(kind, value);
  if (!a) return quickState();
  if (a.uri) { shell.openExternal(a.uri); return quickState(); }
  if (a.kind === "wifi" || a.kind === "bluetooth") await runScript("radios.ps1", ["toggle", a.kind]);
  else if (a.kind === "airplane") await runScript("radios.ps1", ["set", "all", a.radios]);
  else if (a.kind === "lid") lidHold(await (await lidCtl().isOn() ? lidCtl().turnOff() : lidCtl().turnOn()));
  else if (a.kind === "captions") await runScript("quickset.ps1", ["captions"]);
  else if (a.kind === "vol") await runScript("quickset.ps1", ["vol", String(a.value)]);
  else if (a.kind === "mute") await runScript("quickset.ps1", ["mute", a.on ? "on" : "off"]);
  else if (a.kind === "bright") await runScript("quickset.ps1", ["bright", String(a.value)]);
  return quickState();
});
function launchIndexedApp(entry) {
  if (entry.appId) spawn("explorer.exe", ["shell:AppsFolder" + String.fromCharCode(92) + entry.appId], { detached: true, windowsHide: true }).on("error", e => console.warn("open app", e.message)).unref();
  else shell.openPath(entry.file).then(err => err && console.warn("open app", err));
}
ipcMain.on("searchRun", (_, id, query, onlyRemember) => {
  const r = typeof id === "string" ? searchResults.get(id) : null;
  if (!r) return;
  rememberSearch(query, r);
  if (onlyRemember === true) return; // one of the notch's own panels, already opened there
  if (r.kind === "file") shell.openPath(r.path).then(err => err && console.warn("open file", err));
  else if (r.kind === "app") { launchIndexedApp(r); rememberApp(r.id); }
  else if (r.text !== undefined) { lastClip = r.text; clipboard.writeText(r.text).catch(e => console.warn("clipboard", e.message)); send("searchDone", "Kopyalandı"); }
  else if (r.uri) shell.openExternal(r.uri);
  else if (r.panel) send("openPanel", r.panel);
  else if (r.islet) openSettings();
  else if (r.radio) toggleRadio(r.radio);
});
// the notch only takes keys when its window has focus, and is click-through until the pointer is over it
function openSearch() {
  if (!win || gameBlocksNotch()) return;
  win.setIgnoreMouseEvents(false);
  win.show();
  win.focus();
  send("search");
}
let searchKey = false;
function applySearchHotkey() {
  if (config.universalSearch && !searchKey) {
    searchKey = globalShortcut.register("Alt+Space", openSearch);
    if (!searchKey) console.warn("Alt+Space is already taken by another app");
  } else if (!config.universalSearch && searchKey) { globalShortcut.unregister("Alt+Space"); searchKey = false; }
  syncWindowsKey();
}

// ---- file shelf: hold files here, drag them out anywhere ----
const shelfPath = () => path.join(app.getPath("userData"), "shelf.json");
let shelf = []; // [{ path, name, icon: dataURL }]
const dragIcons = new Map();
// paths whose icon is still loading: a second add of the same file waits its turn,
// and removing it meanwhile cancels the add
const shelfPending = new Set();
async function shelfAdd(paths) {
  for (const p of paths) {
    if (!p || shelf.some(f => f.path === p) || shelfPending.has(p) || !fs.existsSync(p)) continue;
    shelfPending.add(p);
    let img = null;
    try { img = await app.getFileIcon(p, { size: "normal" }); } catch {}
    if (!shelfPending.delete(p) || shelf.some(f => f.path === p)) continue;
    dragIcons.set(p, img);
    shelf.push({ path: p, name: path.basename(p), icon: img?.toDataURL() || null });
  }
  saveShelf();
}
function saveShelf() {
  shelf = shelf.filter(f => fs.existsSync(f.path)).slice(-12);
  // icons live exactly as long as their file is on the shelf (removed, evicted or deleted on disk)
  const live = new Set(shelf.map(f => f.path));
  for (const p of dragIcons.keys()) if (!live.has(p)) dragIcons.delete(p);
  fs.writeFileSync(shelfPath(), JSON.stringify(shelf.map(f => f.path)));
  send("shelf", shelf);
}
async function loadShelf() {
  shelf = [];
  const paths = readShelf(shelfPath());
  // nothing usable: shelf.json stays as it is until the shelf next changes
  if (paths.length) await shelfAdd(paths);
}
ipcMain.on("shelfAdd", (_, paths) => shelfAdd(Array.isArray(paths) ? paths : []));
ipcMain.on("shelfPick", async () => {
  const r = await dialog.showOpenDialog({ title: "BayhanWinUİ rafına dosya ekle", properties: ["openFile", "multiSelections"] });
  if (!r.canceled) shelfAdd(r.filePaths);
});
ipcMain.on("shelfRemove", (_, p) => { shelfPending.delete(p); shelf = shelf.filter(f => f.path !== p); saveShelf(); });
ipcMain.on("shelfOpen", (_, p) => { if (shelf.some(f => f.path === p)) shell.showItemInFolder(p); });
ipcMain.on("shelfDrag", (e, p) => {
  if (!shelf.some(f => f.path === p)) return;
  const icon = dragIcons.get(p);
  e.sender.startDrag({ file: p, icon: icon && !icon.isEmpty() ? icon : nativeImage.createFromDataURL(EMPTY_PNG) });
});
// smart file actions: right-click a shelf file to resize, convert or compress it;
// the result lands next to the original and on the shelf
ipcMain.on("shelfMenu", (e, p) => {
  if (!shelf.some(f => f.path === p)) return;
  let dir = false;
  try { dir = fs.statSync(p).isDirectory(); } catch { return; }
  const items = fileActions.actionsFor(p, dir).map(a => ({ label: a.label, click: async () => {
    try {
      const out = await fileActions.run(p, a.id);
      await shelfAdd([out]);
      send("shelfAction", { ok: true, label: a.label, name: path.basename(out) });
    } catch (err) { send("shelfAction", { ok: false, label: a.label, error: err.message }); }
  } }));
  items.push({ type: "separator" }, { label: "Klasörde göster", click: () => shell.showItemInFolder(p) });
  Menu.buildFromTemplate(items).popup({ window: BrowserWindow.fromWebContents(e.sender) });
});
// ---- phone drop: a phone on the same network sends files to the shelf and takes shelf files back ----
ipcMain.handle("phoneStart", async () => {
  try {
    const url = await phoneDrop.start({ dir: path.join(app.getPath("downloads"), "Islet drop"), shelf: () => shelf, onFile: p => shelfAdd([p]) });
    return { url, qr: await QRCode.toDataURL(url, { margin: 1, width: 240, color: { dark: "#000000", light: "#ffffff" } }) };
  } catch (e) { return { error: e.message }; }
});
ipcMain.on("phoneStop", () => phoneDrop.stop());

// ---- links: saved sites, and web searches opened in the browser ----
ipcMain.handle("linksGet", () => loadLinks(app.getPath("userData")));
ipcMain.handle("linksSave", (_, list) => saveResult("links", () => saveLinks(app.getPath("userData"), list)));
ipcMain.on("copyText", (_, t) => { if (typeof t === "string" && t.length <= 100) clipboard.writeText(t); });
// ---- dev panel: git, local ports, snippets, clipboard decoding (dev-tools.js) ----
const runOut = (cmd, args, opts = {}) => new Promise(resolve => execFile(cmd, args, { windowsHide: true, timeout: 8000, maxBuffer: 4e6, ...opts }, (err, out) => resolve(err ? null : String(out))));
ipcMain.handle("devGit", async (_, cwd) => {
  if (typeof cwd !== "string" || !cwd || !path.isAbsolute(cwd)) return null;
  try { if (!fs.statSync(cwd).isDirectory()) return null; } catch { return null; }
  const out = await runOut("git", ["status", "--porcelain=v2", "--branch"], { cwd });
  if (out === null) return null;
  return { ...devTools.parseGit(out), repo: path.basename(cwd), cwd };
});
let devPorts = [];
ipcMain.handle("devPorts", async () => {
  const [net, tasks] = await Promise.all([runOut("netstat", ["-ano", "-p", "tcp"]), runOut("tasklist", ["/fo", "csv", "/nh"])]);
  const names = devTools.parseTasklist(tasks);
  devPorts = devTools.parseNetstat(net).map(p => ({ ...p, name: names.get(p.pid) || "" })).filter(p => !devTools.SYSTEM_PROCESS.test(p.name));
  return devPorts;
});
// only a process the panel just listed can be stopped, and never Islet itself
ipcMain.handle("devKill", async (_, pid) => {
  if (!devPorts.some(p => p.pid === pid) || pid === process.pid) return false;
  return (await runOut("taskkill", ["/pid", String(pid), "/t", "/f"])) !== null;
});
ipcMain.on("devOpenPort", (_, port) => { if (Number.isInteger(port) && port > 0 && port < 65536) shell.openExternal(`http://localhost:${port}`); });
ipcMain.handle("snippetsGet", () => devTools.loadSnippets(app.getPath("userData")));
// snippet saves answer like notes: { ok, value } or { ok: false, error }, and a failed add sends back
// the list it meant to store, so the panel keeps the edit and can retry it (#256)
ipcMain.handle("snippetsSave", (_, list) => saveResult("snippets", () => devTools.saveSnippets(app.getPath("userData"), list)));
ipcMain.on("copySnippet", (_, t) => { if (typeof t === "string" && t.length <= 4000) { lastClip = t; clipboard.writeText(t).catch(e => console.warn("clipboard", e.message)); } });
ipcMain.handle("devDecode", async () => devTools.decode(await clipboard.readText()));
ipcMain.handle("snippetFromClipboard", async () => {
  const dir = app.getPath("userData"), text = String(await clipboard.readText()).trim();
  if (!text) return { ok: true, value: devTools.loadSnippets(dir) };
  const wanted = devTools.cleanSnippets([{ name: text.split(/\r?\n/)[0].slice(0, 60), text }, ...devTools.loadSnippets(dir)]);
  const r = saveResult("snippets", () => devTools.saveSnippets(dir, wanted));
  return r.ok ? r : { ...r, value: wanted };
});
const notchShortcuts = new Map([
  ["chatgpt", "https://chatgpt.com/"],
  ["claude", "https://claude.ai/"],
  ["wifi", "ms-settings:network-wifi"],
  ["bluetooth", "ms-settings:bluetooth"],
  ["privacy", "ms-settings:privacy-microphone"],
]);
ipcMain.on("notchShortcut", (_, id) => {
  const target = notchShortcuts.get(id);
  if (target) shell.openExternal(target).catch(() => {});
});
ipcMain.on("openLink", (_, url) => { try { if (/^https?:$/.test(new URL(url).protocol)) shell.openExternal(url); } catch {} });

// ---- timer tool: the same timers as the tray menu ----
ipcMain.on("timerStart", (_, min) => { if (min === "pomodoro") startPomodoro(); else if (Number.isFinite(min) && min >= 0 && min <= 600) setTimer(min); });
ipcMain.on("stopwatchToggle", () => toggleStopwatch());
ipcMain.on("openSettings", () => openSettings());

// ---- system tool: CPU (since the last call), memory, disk and uptime ----
let lastCpu = os.cpus();
ipcMain.handle("sysStats", () => {
  const now = os.cpus();
  let idle = 0, total = 0;
  now.forEach((c, i) => {
    const was = lastCpu[i]?.times || c.times;
    for (const k of Object.keys(c.times)) total += c.times[k] - was[k];
    idle += c.times.idle - was.idle;
  });
  lastCpu = now;
  let disk = null;
  try { const s = fs.statfsSync(path.parse(os.homedir()).root); disk = { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch {}
  return { cpu: total ? Math.round(100 * (1 - idle / total)) : 0, cpuName: now[0]?.model.trim() || "", cores: now.length, mem: { free: os.freemem(), total: os.totalmem() }, disk, uptime: os.uptime() };
});

// 1x1 transparent fallback: startDrag needs some icon
const EMPTY_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

// ---- settings window ----
let settingsWin = null;
const APP_ICON = path.join(__dirname, "..", "assets", "logo-apple", "icon.ico");
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  const dialogWindow = settingsWin = new BrowserWindow({
    width: 780, height: 620, title: "BayhanWinUİ ayarları", icon: APP_ICON, backgroundColor: "#0b0b0c", autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "..", "settings", "preload.js") },
  });
  const settingsPage = path.join(__dirname, "..", "settings", "settings.html");
  dialogWindow.once("closed", () => { if (settingsWin === dialogWindow) settingsWin = null; });
  dialogWindow.webContents.once("render-process-gone", () => {
    if (!dialogWindow.isDestroyed()) dialogWindow.destroy();
  });
  windowGuard.guard(dialogWindow, settingsPage);
  dialogWindow.loadFile(settingsPage).catch(error => {
    if (dialogWindow.isDestroyed()) return;
    console.warn("settings", error.message);
    dialogWindow.destroy();
  });
}
ipcMain.on("settings:quit", event => {
  if (event.sender === settingsWin?.webContents) app.quit();
});
const settingsView = () => ({ ...config, ...customFields(), hooks: bridge.installed(), login: login(), petName: loadPet(config.customPet)?.name || "" });
// the theme editor's form fields, from the saved custom theme
function customFields() {
  const c = studio.cleanCustom(config.customTheme);
  return { customBg: c.bg, customText: c.text, customAccent: c.accent, customOpacity: c.opacity, customFont: c.font, customCorners: c.corners };
}
ipcMain.handle("settings:themePresets", () => studio.CUSTOM_PRESETS);
// custom pet: pick a Codex Pets pack (.zip or pet.json) the user downloaded; it is checked and copied into userData/pets
ipcMain.handle("settings:pickPet", async () => {
  const r = await dialog.showOpenDialog(settingsWin, { title: "Choose a pet", properties: ["openFile"], filters: [{ name: "Pet (zip or pet.json)", extensions: ["zip", "json"] }] });
  if (r.canceled || !r.filePaths[0]) return settingsView();
  const pet = await petPack.importPack(r.filePaths[0], petsDir()); // unpacks off the main thread (#203); a bad pack throws and the window shows the message
  config = { ...config, customPet: pet.id, pet: true };
  saveConfig(); sendTheme();
  return settingsView();
});
ipcMain.handle("settings:useBuiltinPet", (_, id) => {
  if (!loadPet(id)) throw new Error("That pet isn't available.");
  config = { ...config, customPet: petPack.safeId(id), pet: true };
  saveConfig(); sendTheme();
  return settingsView();
});
ipcMain.handle("settings:clearPet", () => { config = { ...config, customPet: "" }; saveConfig(); sendTheme(); return settingsView(); });
ipcMain.handle("settings:load", () => settingsView());
// Theme Studio presets (#222): the current look as a code, or a pasted code applied
ipcMain.handle("settings:themeCode", () => studio.encode(config));
ipcMain.handle("settings:themeApply", (_, code) => {
  const t = studio.decode(code);
  if (!t) throw new Error("not a theme code");
  config = { ...config, ...t };
  saveConfig(); // the settings-file watcher sends the new theme
  sendTheme();
  return settingsView();
});
ipcMain.handle("settings:save", (_, v) => {
  // only known keys, each checked; the form can't write anything else
  const str = (x, max = 2000) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  const time = x => (clock(x) ? x : "");
  const next = {
    ...config,
    size: ["compact", "normal", "large"].includes(v.size) ? v.size : "normal",
    accent: /^#[0-9a-f]{6}$/i.test(v.accent) ? v.accent : "album",
    gameStrip: !!v.gameStrip, gameExecutables: str(v.gameExecutables, 500),
    bottomPanel: !!v.bottomPanel, hideNativeTaskbar: !!v.hideNativeTaskbar, startMenu: v.startMenu === "windows" ? "windows" : "bayhan", winKeyStart: !!v.winKeyStart, dockStyle: v.dockStyle === "flat" ? "flat" : "glass", dockMagnify: !!v.dockMagnify, dockButtonSearch: !!v.dockButtonSearch, dockButtonFiles: !!v.dockButtonFiles, dockButtonDisplay: !!v.dockButtonDisplay, dockButtonTray: !!v.dockButtonTray, dockButtonQuick: !!v.dockButtonQuick, dockButtonAudio: !!v.dockButtonAudio, dockButtonBrightness: !!v.dockButtonBrightness, topAlwaysOpen: !!v.topAlwaysOpen, bottomAlwaysOpen: !!v.bottomAlwaysOpen, bottomAutoHide: !!v.bottomAutoHide, clockPanel: ["top", "bottom", "both"].includes(v.clockPanel) ? v.clockPanel : "both", showBattery: !!v.showBattery, idleHide: !!v.idleHide, hideInFullscreen: !!v.hideInFullscreen,
    powerAnim: !!v.powerAnim, powerAnimStyle: v.powerAnimStyle === "subtle" ? "subtle" : "cinematic", pet: !!v.pet, userName: str(v.userName, 40),
    ...studio.clean(v),
    // the theme editor's fields, used when the theme is "Özel"
    customTheme: studio.cleanCustom({ bg: v.customBg, text: v.customText, accent: v.customAccent, opacity: v.customOpacity, font: v.customFont, corners: v.customCorners }),
    notifications: !!v.notifications, hideWindowsBanners: !!v.hideWindowsBanners, dnd: !!v.dnd, dndFrom: time(v.dndFrom), dndTo: time(v.dndTo),
    permissionWaitSeconds: Math.min(24, Math.max(0, Math.round(Number(v.permissionWaitSeconds) || 0))),
    lyrics: !!v.lyrics, spotifyClientId: str(v.spotifyClientId, 100),
    weatherCity: str(v.weatherCity, 100), weatherUnit: v.weatherUnit === "F" ? "F" : "C",
    calendarIcsUrl: /^(https?|webcal):\/\//i.test(str(v.calendarIcsUrl)) ? str(v.calendarIcsUrl).replace(/^webcal:/i, "https:") : "",
    downloadsFolder: str(v.downloadsFolder, 500), clipboardHistory: !!v.clipboardHistory, volumeHud: !!v.volumeHud, focusDnd: !!v.focusDnd, universalSearch: !!v.universalSearch,
    screenshotShelf: !!v.screenshotShelf, agentUpdates: !!v.agentUpdates,
  };
  config = next;
  updateLyrics();
  applyVisibility();
  placeBottomPanel();
  sendTheme();
  saveConfig(); // the settings-file watcher applies the rest
  applyServices();
  if (!!v.login !== login()) setLogin(!!v.login);
  // a hooks file Islet can't read is reported in the settings window ("Couldn't save: …")
  if (!!v.hooks !== bridge.installed()) { try { v.hooks ? bridge.install() : bridge.uninstall(); } finally { buildMenu(); } }
  buildMenu();
  return settingsView();
});

// ---- welcome window: first run changes nothing on the PC until Continue ----
let welcomePending = false, welcomeWin = null;
function openWelcome() {
  if (welcomeWin && !welcomeWin.isDestroyed()) return welcomeWin.focus();
  welcomeWin = new BrowserWindow({
    width: 560, height: 720, title: "BayhanWinUİ", icon: APP_ICON, backgroundColor: "#0b0b0c", autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "..", "settings", "welcome-preload.js") },
  });
  const welcomePage = path.join(__dirname, "..", "settings", "welcome.html");
  windowGuard.guard(welcomeWin, welcomePage);
  welcomeWin.loadFile(welcomePage);
}
ipcMain.handle("welcome:load", () => ({
  showBattery: config.showBattery,
  agents: [".claude", ".codex"].some(d => fs.existsSync(path.join(os.homedir(), d))),
  node: spawnSync("where.exe", ["node"], { windowsHide: true }).status === 0,
}));
ipcMain.handle("welcome:finish", (_, v) => {
  if (!welcomePending) return;
  if (v.hooks) bridge.install(); // first: if it throws, nothing else has changed and the window says so
  setLogin(!!v.login);
  config.notifications = !!v.notifications;
  config.showBattery = !!v.showBattery;
  config.hideWindowsBanners = false;
  saveConfig();
  finishWelcome(app.getPath("userData"));
  welcomePending = false;
  sendTheme();
  applyBanners();
  buildMenu();
  welcomeWin?.close();
});

// ---- look: size, accent colour, hide when idle ----
// a tiny copy of the desktop wallpaper: with album colours on and nothing playing, the
// notch takes its accent from the wallpaper instead of plain grey
function wallpaperThumb() {
  try {
    const file = path.join(app.getPath("appData"), "Microsoft", "Windows", "Themes", "TranscodedWallpaper");
    const img = nativeImage.createFromBuffer(fs.readFileSync(file));
    return img.isEmpty() ? "" : img.resize({ width: 24, height: 24 }).toDataURL();
  } catch { return ""; }
}
function sendTheme() {
  if (win && !win.isDestroyed() && win.webContents.getZoomFactor() !== scale()) win.webContents.setZoomFactor(scale());
  sendBottomAppearance(bottomPanel);
  sendBottomAppearance(bottomMenu);
  if (notificationDrawer?.isVisible()) sendDrawerData();
  syncNotchWatch();
  send("theme", { topAlwaysOpen: config.topAlwaysOpen, clockPanel: config.clockPanel, showBattery: config.showBattery, wallpaper: config.accent === "album" ? wallpaperThumb() : "", accent: /^#[0-9a-f]{6}$/i.test(config.accent) ? config.accent : "album", idleHide: !!config.idleHide, pet: false, powerAnim: config.powerAnim !== false, powerAnimStyle: config.powerAnimStyle === "subtle" ? "subtle" : "cinematic", name: displayName(), petPack: null, studio: studio.forNotch(config, albumNow) });
}
// the name the pet and the dashboard greet you by: the one from settings, else the Windows account name
function displayName() {
  // a non-string name (a config changed while running) or a failing account lookup must not break the theme (#200)
  let account = "";
  try { account = os.userInfo().username; } catch {}
  const name = typeof config.userName === "string" && config.userName.trim() ? config.userName : account;
  const n = String(name || "").trim().split(/[\s._-]/)[0];
  return n ? n[0].toUpperCase() + n.slice(1) : "";
}

// ---- Windows banners: off while Islet shows notifications itself ----
const bannersPath = () => path.join(app.getPath("userData"), "banners.json");
let bannersSaved = null, bannersMissed = 0, locked = false;
const saveBannersJournal = v => notifications.saveJournal(bannersPath(), v);
function applyBanners(newIds) {
  if (!bannersSaved) { try { bannersSaved = JSON.parse(fs.readFileSync(bannersPath(), "utf8")); } catch { bannersSaved = {}; } }
  // banners come back while locked: Islet can't draw over the lock screen, Windows can
  const want = config.notifications && config.hideWindowsBanners && !locked && !welcomePending;
  const before = Object.keys(bannersSaved).length;
  const missed = want ? notifications.hideBanners(bannersSaved, newIds, saveBannersJournal) : (notifications.restoreBanners(bannersSaved), 0);
  // a full pass tells whether Windows accepted the change; the tray shows it
  if (!newIds && missed !== bannersMissed) { bannersMissed = missed; buildMenu(); }
  // what restoring dropped; hiding has already saved what it added
  if (!want && Object.keys(bannersSaved).length !== before) { try { saveBannersJournal(bannersSaved); } catch (e) { console.warn("banners", e.message); } }
}

// ---- move to the next screen (tray menu or Ctrl+Alt+M) ----
function nextScreen() {
  const all = screen.getAllDisplays();
  if (all.length < 2) return;
  const i = all.findIndex(d => d.id === targetDisplay().id);
  config.displayId = all[(i + 1) % all.length].id;
  saveConfig(); placeWindow(); buildMenu();
}

// ---- weather + downloads ----
const weatherPath = () => path.join(app.getPath("userData"), "weather.json");
function startWeather() {
  const city = config.weatherCity.trim(), unit = config.weatherUnit;
  let text = "";
  try { text = fs.readFileSync(weatherPath(), "utf8"); } catch {}
  const cached = weather.fromCache(text, city, unit);
  if (cached) send("weather", cached);
  weather.poll(city, unit, w => {
    send("weather", w);
    if (w && !w.error) fs.writeFile(weatherPath(), weather.toCache(city, unit, w), e => e && console.warn("weather cache", e.message));
  });
}
// restart calendar, weather and downloads when their settings differ from what they run with.
// Compared with the last applied values, not the previous `config`: the settings window
// replaces `config` before the file watcher fires.
let applied = null;
function applyServices() {
  const now = { ics: config.calendarIcsUrl, wx: [config.weatherCity, config.weatherUnit].join("|"), dl: config.downloadsFolder, shots: config.screenshotShelf, agents: config.agentUpdates, focusDnd: config.focusDnd };
  if (!applied) { applied = now; return; } // first run: started by did-finish-load / startDownloads()
  if (now.ics !== applied.ics) calendar.poll(config.calendarIcsUrl, ev => send("calendar", ev));
  if (now.wx !== applied.wx) startWeather();
  if (now.dl !== applied.dl) startDownloads();
  if (now.shots !== applied.shots) startScreenshots();
  if (now.agents !== applied.agents) startAgentUpdates();
  // the Focus DND setting applies to the phase already running (#201); manual/scheduled DND is separate
  if (now.focusDnd !== applied.focusDnd) { focusDnd = pomodoro.wantsDnd(pomo, config.focusDnd && timerEnd > Date.now()); sendDnd(); }
  applied = now;
}
function startDownloads() {
  const dir = config.downloadsFolder || app.getPath("downloads");
  downloads.watch(dir, list => send("downloads", list), done => {
    const id = ++notifCount;
    notifTargets.set(id, { file: done.path });
    send("downloadDone", { id, name: done.name });
  });
}
// a toast when Claude Code or Codex publishes a new release
function startAgentUpdates() {
  if (!config.agentUpdates) return agentUpdates.stop();
  agentUpdates.start(app.getPath("userData"), u => send("agentUpdate", u));
}
// a new screenshot goes on the shelf, ready to drag into a chat or send with Phone drop
function startScreenshots() {
  if (!config.screenshotShelf) return screenshots.stop();
  screenshots.watch(path.join(app.getPath("pictures"), "Screenshots"), async p => {
    await shelfAdd([p]);
    const id = ++notifCount;
    notifTargets.set(id, { file: p });
    send("screenshot", { id, name: path.basename(p) });
  });
}

// ---- Bluetooth battery levels: shown in the System tool, with a toast when one runs low ----
let btDevices = [];
function startDevices() {
  devices.poll(list => { btDevices = list; send("devices", list); }, d => send("deviceLow", d));
  // connect / disconnect pop-ups, with the battery level once Windows reports it
  btConnect.start(ev => {
    send("btConnect", { ...ev, battery: btDevices.find(d => d.name === ev.name)?.battery ?? null });
    // a newly connected device reports its battery a few seconds later: read it then
    if (ev.type === "connected") setTimeout(() => devices.poll(list => {
      btDevices = list; send("devices", list);
      const b = list.find(d => d.name === ev.name)?.battery;
      if (b != null) send("btBattery", { name: ev.name, battery: b });
    }, d => send("deviceLow", d)), 8000);
  });
}

// ---- timer + pomodoro ----
let timerEnd = 0, timerDone, timerLabel = "Sayaç", pomo = null, phaseId = 0; // phaseId: each finished phase is announced once (#199)
// Focus Mode 2.0 (#226): what this Pomodoro session focused, and the daily log in userData/focus.json
let focusSession = null, phaseStart = 0;
const focusPath = () => path.join(app.getPath("userData"), "focus.json");
function readFocus() { try { return focusLog.clean(JSON.parse(fs.readFileSync(focusPath(), "utf8"))); } catch { return { days: {} }; } }
function logFocus(minutes, round) {
  if (minutes < 1 && !round) return;
  const log = focusLog.add(readFocus(), minutes, round);
  try { fs.writeFileSync(focusPath() + ".tmp", JSON.stringify(log)); fs.renameSync(focusPath() + ".tmp", focusPath()); } catch {}
  if (focusSession) { focusSession.min += Math.round(minutes); if (round) focusSession.rounds++; }
}
const focusStats = () => focusLog.statsLine(focusLog.stats(readFocus()));
// leaving a Pomodoro early: count the focus minutes done so far, then one line about the whole session
function endFocusSession() {
  if (!pomo) return;
  if (pomo.phase === "focus" && phaseStart) logFocus((Date.now() - phaseStart) / 60000, false);
  const line = focusLog.summary(focusSession);
  if (line) send("focusEvent", { kind: "summary", body: line, stats: focusStats() });
  focusSession = null;
}
function runTimer(min, label) {
  timerEnd = min ? Date.now() + min * 60000 : 0;
  phaseStart = min ? Date.now() : 0;
  timerLabel = label;
  focusDnd = pomodoro.wantsDnd(pomo, config.focusDnd && min);
  sendDnd();
  send("timerLabel", timerLabel); send("timer", timerEnd); buildMenu();
  clearTimeout(timerDone);
  if (!min) return;
  // main alone decides that a phase finished and says so once, with an id; the page never infers it from the deadline
  timerDone = setTimeout(() => {
    const id = ++phaseId;
    if (pomo) {
      const done = pomo;
      if (done.phase === "focus") logFocus(done.min, true);
      pomo = pomodoro.next(pomo);
      send("focusEvent", done.phase === "focus"
        ? { id, kind: "break", plant: true, title: `${done.label} tamamlandı`, body: `${pomo.label}, ${pomo.min} min. ${focusLog.breakTip(done.round)}`, stats: focusStats() }
        : { id, kind: "focus", title: "Mola bitti", body: `${pomo.label} başladı, ${pomo.min} dakika.`, stats: focusStats() });
      runTimer(pomo.min, pomo.label);
    }
    else { const label = timerLabel; timerEnd = 0; send("timer", 0); send("timerDone", { id, label }); buildMenu(); }
  }, min * 60000);
}
function setTimer(min) { endFocusSession(); pomo = null; runTimer(min, "Sayaç"); }
function startPomodoro() { endFocusSession(); focusSession = { rounds: 0, min: 0 }; pomo = pomodoro.next(null); runTimer(pomo.min, pomo.label); }
ipcMain.handle("focusStats", focusStats);

// ---- stopwatch ----
let stopwatchStart = 0;
function toggleStopwatch() {
  stopwatchStart = stopwatchStart ? 0 : Date.now();
  send("stopwatch", stopwatchStart); buildMenu();
}

// ---- login item ----
// unpackaged, electron.exe needs the app folder as an argument or it opens its default app
const loginOpts = { path: process.execPath, args: app.isPackaged ? [] : [path.resolve(__dirname, "..")] };
const login = () => app.getLoginItemSettings(loginOpts).openAtLogin;
const setLogin = on => app.setLoginItemSettings({ ...loginOpts, openAtLogin: on });
function enableLoginOnFirstRun() {
  const flag = path.join(app.getPath("userData"), app.isPackaged ? "login-set-installed" : "login-set");
  if (fs.existsSync(flag)) return;
  setLogin(true);
  fs.writeFileSync(flag, "1");
}

// ---- updates: the latest GitHub release is checked, downloaded and unpacked in the background, then
// copied over the app on restart (or quit) by apply-update.ps1; see updates.js ----
const UPDATE_EVERY = 3 * 60 * 60 * 1000;
const updates = require("./updates");
let updateReady = "", updateDir = "", updateBusy = false, updateApplied = false;
function startUpdates() {
  // a source copy updates with git, also when BayhanWinUI.exe runs it through a resourcesapp link
  if (!app.isPackaged || fs.existsSync(path.join(__dirname, "..", ".git"))) return;
  setTimeout(checkUpdates, 20000);
  setInterval(checkUpdates, UPDATE_EVERY);
}
async function checkUpdates() {
  if (updateBusy || updateReady) return;
  updateBusy = true;
  try {
    const { net } = require("electron");
    const res = await net.fetch(updates.LATEST, { headers: { "User-Agent": "BayhanWinUI", Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error("GitHub " + res.status);
    const found = updates.pick(await res.json(), app.getVersion());
    if (!found) return;
    const root = path.join(app.getPath("temp"), "BayhanWinUI-update");
    const zip = path.join(root, `${found.version}.zip`), dir = path.join(root, found.version);
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(root, { recursive: true });
    const file = await net.fetch(found.url, { headers: { "User-Agent": "BayhanWinUI" } });
    if (!file.ok) throw new Error("download " + file.status);
    const data = Buffer.from(await file.arrayBuffer());
    if (found.size && data.length !== found.size) throw new Error("download size");
    fs.writeFileSync(zip, data);
    await new Promise((resolve, reject) => execFile("powershell.exe", ["-NoProfile", "-Command",
      "Expand-Archive -LiteralPath $args[0] -DestinationPath $args[1] -Force", zip, dir], { windowsHide: true, timeout: 180000 },
      error => error ? reject(error) : resolve()));
    if (!fs.existsSync(path.join(dir, path.basename(process.execPath)))) throw new Error("zip without the app");
    fs.rmSync(zip, { force: true });
    updateDir = dir;
    updateReady = found.version;
    buildMenu();
    send("updateReady", found.version);
  } catch (e) {
    console.warn("update", e.message);
  } finally {
    updateBusy = false;
  }
}
// hands the unpacked release to apply-update.ps1, which waits for this app to exit first
function applyUpdate(relaunch) {
  if (!updateReady || updateApplied || !fs.existsSync(updateDir)) return false;
  updateApplied = true;
  spawn("powershell.exe", [...PS, path.join(__dirname, "apply-update.ps1"), String(process.pid), updateDir,
    path.dirname(process.execPath), path.basename(process.execPath), relaunch ? "1" : "0"], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  return true;
}
function installUpdate() {
  if (!applyUpdate(true)) return;
  app.isQuitting = true;
  app.quit();
}
app.on("will-quit", () => applyUpdate(false));
ipcMain.on("installUpdate", installUpdate);

// ---- tray ----
function buildMenu() {
  const displays = screen.getAllDisplays();
  const current = targetDisplay().id;
  tray.setContextMenu(Menu.buildFromTemplate([
    ...(updateReady ? [{ label: `Yeniden başlat ve ${updateReady} sürümüne güncelle`, click: installUpdate }, { type: "separator" }] : []),
    { label: "BayhanWinUİ göster / gizle  (Ctrl+Alt+N)", click: toggleNotch },
    {
      label: timerEnd ? "Sayaç (çalışıyor)" : "Sayaç", submenu: [
        ...[5, 15, 25, 50].map(m => ({ label: `${m} dakika`, click: () => setTimer(m) })),
        { label: "Pomodoro (25 / 5)", click: startPomodoro },
        { type: "separator" },
        { label: "Sayacı iptal et", enabled: !!timerEnd, click: () => setTimer(0) },
      ],
    },
    { label: stopwatchStart ? "Kronometreyi durdur" : "Kronometreyi başlat", click: toggleStopwatch },
    {
      label: "Ekranı seç (Ctrl+Alt+M ile sonraki)", enabled: displays.length > 1, submenu: displays.map((d, i) => ({
        label: `Ekran ${i + 1} (${d.size.width}×${d.size.height})`, type: "radio", checked: d.id === current,
        click: () => { config.displayId = d.id; saveConfig(); placeWindow(); },
      })),
    },
    { type: "separator" },
    spotify.connected()
      ? { label: "Spotify hesabının bağlantısını kes", click: () => { spotify.disconnect(); refreshSpotifyExtras(); buildMenu(); } }
      : {
        label: config.spotifyClientId ? "Spotify hesabını bağla…" : "Spotify hesabını bağla (Premium ve istemci kimliği gerekli)",
        enabled: !!config.spotifyClientId,
        click: async () => {
          try { await spotify.connect(config.spotifyClientId); } catch (e) { console.warn("spotify login", e.message); }
          refreshSpotifyExtras(); buildMenu();
        },
      },
    {
      label: "Claude Code ve Codex’e bağlan", type: "checkbox", checked: bridge.installed(),
      click: () => { try { bridge.installed() ? bridge.uninstall() : bridge.install(); } catch (e) { dialog.showErrorBox("BayhanWinUİ bağlantı ayarlarını değiştiremedi", e.message); } buildMenu(); },
    },
    { label: "Rahatsız Etmeyin", type: "checkbox", checked: dndActive(), click: toggleDnd },
    { label: "Bildirimleri göster", type: "checkbox", checked: config.notifications, click: () => { config.notifications = !config.notifications; saveConfig(); applyBanners(); } },
    ...(bannersMissed ? [{ label: `Windows banners still on for ${bannersMissed} apps (registry write blocked)`, enabled: false }] : []),
    { label: "Alt paneli göster", type: "checkbox", checked: config.bottomPanel, click: () => {
      config.bottomPanel = !config.bottomPanel;
      saveConfig();
      syncBottomPanel();
      buildMenu();
    } },
    { label: "Ayarlar…", click: openSettings },
    { label: "Ayar dosyasını aç", click: () => shell.openPath(configPath()) },
    // the guide ships beside app.asar (extraResources); from source it is at the repo root
    { label: "Kullanım kılavuzu", click: () => shell.openExternal("https://github.com/goprocker/Islet#usage") },
    { label: "Windows ile başlat", type: "checkbox", checked: login(), click: () => { setLogin(!login()); buildMenu(); } },
    { type: "separator" },
    { label: "Çıkış", click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}
function makeTray() {
  tray = new Tray(APP_ICON);
  tray.setToolTip("BayhanWinUİ");
  buildMenu();
}

app.whenReady().then(() => {
  loadConfig();
  spotify.init(app.getPath("userData"));
  ipcMain.on("hover", (_, over) => { if (!shaped) win.setIgnoreMouseEvents(!over, { forward: true }); });
  welcomePending = needsWelcome(app.getPath("userData"));

  createWindow();
  syncBottomPanel();
  startBridge();
  makeTray();
  if (config.bottomPanel) setTimeout(refreshBackgroundApps, 900).unref();
  if (welcomePending) openWelcome();

  helpers.start();
  startPerformanceLog();
  // AC/DC: powerMonitor rides on WM_POWERBROADCAST, so no polling. The renderer dedupes and debounces;
  // resume re-sends in case the charger changed while asleep
  const sendPower = () => send("power", { ac: !powerMonitor.isOnBatteryPower() });
  for (const ev of ["on-ac", "on-battery", "resume"]) powerMonitor.on(ev, sendPower);
  powerMonitor.on("lock-screen", () => { stopGameMode(); locked = true; applyBanners(); helpers.pause("locked"); });
  powerMonitor.on("unlock-screen", () => { locked = false; applyBanners(); helpers.resume("locked"); });
  powerMonitor.on("suspend", () => { stopGameMode(); helpers.pause("asleep"); devices.stop(); btConnect.stop(); });
  powerMonitor.on("resume", () => { helpers.resume("asleep"); startDevices(); });
  win.webContents.on("did-finish-load", () => {
    if (capsLock) send("caps", true);
    // the agents' own app icons for their "done" / "needs you" notices
    Promise.all([icons.forStartApp(["Claude"]), icons.forStartApp(["Codex", "ChatGPT"])])
      .then(([claude, codex]) => send("agentIcons", { claude, codex }));
    if (lastSystem) send("system", lastSystem);
    sendPower();
    iconFor = null; lastMediaLine = ""; readClaude({ force: true }); refreshSpotifyExtras(); send("timerLabel", timerLabel); send("timer", timerEnd); send("stopwatch", stopwatchStart); sendDnd(true); send("shelf", shelf); sendTheme(); lyricsNow.resend();
    sendClips();
    send("devices", btDevices);
    send("notes", loadNotes(app.getPath("userData")));
    calendar.poll(config.calendarIcsUrl, ev => send("calendar", ev));
    startWeather();
  });
  startDownloads();
  startScreenshots();
  startAgentUpdates();
  // GitHub notifications through the gh CLI; quiet when gh isn't installed or signed in
  if (config.githubNotify !== false) githubNotify.start(list => send("github", list));
  // Actions runs, PR checks and deployments in the repos the agents work in (#219)
  if (config.githubLive !== false) ghActivity.start(() => [...knownCwds], u => send("ghLive", u));
  startDevices();
  applyServices(); // remember what the services started with
  setInterval(readClaude, 4000);
  setInterval(refreshSpotifyExtras, 30000);
  setInterval(sendDnd, 30000); // schedule edges
  setInterval(() => pollClipboard().catch(e => console.warn("clipboard", e.message)), 1000);
  loadShelf().catch(e => console.warn("shelf", e.message));
  applyBanners();
  notifications.watch(async ({ aumid, xml, tag, group, ...n }) => {
    if (aumid && bannersSaved && !(aumid in bannersSaved)) applyBanners([aumid]); // an app seen for the first time
    if (!config.notifications || welcomePending) return;
    const quiet = dndActive();
    // what a click opens: the toast's own link when it has one, else the app
    const { link, reply, site } = notifications.actionsOf(xml);
    const id = ++notifCount;
    notifTargets.set(id, { ...(link ? { url: link } : site ? { site } : { aumid }), win: { aumid, tag, group } });
    if (notifTargets.size > 50) notifTargets.delete(notifTargets.keys().next().value);
    // the pop-up's buttons (#225): Open, Snooze, Dismiss (needs the tag to find it again), Reply in the app
    const item = { ...n, id, icon: await icons.forNotification(aumid, xml), actions: { dismiss: !!(tag && aumid), reply } };
    notificationHistory.unshift(item);
    notificationHistory.sort((a, b) => b.id - a.id);
    notificationHistory.length = Math.min(notificationHistory.length, 30);
    if (quiet) missed.add(n.app);
    else drawerNotificationUntil = Date.now() + 5500;
    if (!quiet || notchRequestsDrawer) syncNotificationDrawer(notchRequestsDrawer);
    else if (notificationDrawer?.isVisible()) sendDrawerData();
  });
  // reload settings when the file is edited by hand
  fs.watchFile(configPath(), { interval: 2000 }, () => {
    loadConfig(); refreshPinIcons(); buildMenu(); placeWindow(); applyVisibility(); sendDnd(); sendTheme(); applyBanners(); applyServices(); updateLyrics(); applySearchHotkey();
  });
  screen.on("display-added", () => { buildMenu(); placeWindow(); });
  screen.on("display-removed", () => { buildMenu(); placeWindow(); });
  // resolution, scale or primary monitor changed with nothing plugged in. Sizes here are
  // already device-independent, so the zoom stays the size setting and isn't scaled again
  screen.on("display-metrics-changed", () => { buildMenu(); if (win?.isVisible?.()) refreshNotchSize(); else placeWindow(true); });
  globalShortcut.register("Control+Alt+N", toggleNotch);
  globalShortcut.register("Control+Alt+M", nextScreen);
  applySearchHotkey();
  refreshApps(); // ready before the first search
  refreshFiles().catch(e => console.warn("files", e.message));
  setInterval(() => { if (!playing()) refreshFiles().catch(e => console.warn("files", e.message)); }, 600000);
});
app.on("window-all-closed", e => e.preventDefault());
app.on("before-quit", () => { app.isQuitting = true; stopGameMode(); syncDockWorkArea(); });
app.on("will-quit", () => {
  phoneDrop.stop();
  btConnect.stop();
  globalShortcut.unregisterAll();
  // keeps what failed for the next start
  if (bannersSaved) { notifications.restoreBanners(bannersSaved); try { saveBannersJournal(bannersSaved); } catch (e) { console.warn("banners", e.message); } }
  helpers.quit();
});

// BayhanWinUİ web drawer. Remote pages run in their own sandbox and session.
let webDrawer;
function httpUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
ipcMain.on("bayhan:web", (event, value) => {
  if (event.sender !== win?.webContents) return;
  const url = httpUrl(value);
  if (!url) return;
  if (!webDrawer || webDrawer.isDestroyed()) {
    const { x, y, width, height } = targetDisplay().workArea;
    const drawerWidth = Math.min(width, 800);
    webDrawer = new BrowserWindow({
      x: x + Math.round((width - drawerWidth) / 2), y: y + 48,
      width: drawerWidth, height: Math.min(height - 48, 610), alwaysOnTop: true,
      title: "BayhanWinUİ · Web", backgroundColor: "#101323", autoHideMenuBar: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: "bayhan-web" },
    });
    webDrawer.webContents.session.setPermissionCheckHandler(() => false);
    webDrawer.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    webDrawer.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    for (const name of ["will-navigate", "will-redirect"]) {
      webDrawer.webContents.on(name, (event, next) => { if (!httpUrl(typeof next === "string" ? next : next?.url)) event.preventDefault(); });
    }
  }
  webDrawer.loadURL(url).catch(error => console.warn("web drawer", error.message));
  webDrawer.focus();
});

// Reminders persist across restarts. Overdue reminders stay visible until acknowledged.
const reminderPath = () => path.join(app.getPath("userData"), "bayhan-reminders.json");
let reminders = [];
let shownReminders = new Set();
function publishReminders() {
  send("bayhan:reminders", reminders);
  for (const item of reminders) {
    if (item.due > Date.now() || shownReminders.has(item.id)) continue;
    shownReminders.add(item.id);
    send("timerDone", { id: item.id, label: item.title, reminder: true });
  }
}
ipcMain.handle("bayhan:reminders", (event, change) => {
  if (event.sender !== win?.webContents) return [];
  if (!change) return reminders;
  let next = reminders;
  if (change.action === "add") {
    const title = String(change.title ?? "").trim().slice(0, 100);
    const due = Number(change.due);
    if (!title || !Number.isFinite(due) || due <= Date.now() || reminders.length >= 50) {
      throw new Error("Geçerli bir ad ve gelecekteki bir saat gir.");
    }
    const id = require("node:crypto").randomUUID();
    next = [...reminders, { id, due, title }];
  } else if (change.action === "done") {
    next = reminders.filter(item => item.id !== change.id);
  } else if (change.action === "snooze") {
    next = reminders.map(item => item.id === change.id ? { ...item, due: Date.now() + 300000 } : item);
  } else return reminders;
  next.sort((a, b) => a.due - b.due);
  fs.writeFileSync(reminderPath() + ".tmp", JSON.stringify(next), "utf8");
  fs.renameSync(reminderPath() + ".tmp", reminderPath());
  reminders = next;
  if (change.id) shownReminders.delete(change.id);
  publishReminders();
  return reminders;
});
app.whenReady().then(() => {
  try {
    const data = JSON.parse(fs.readFileSync(reminderPath(), "utf8"));
    if (Array.isArray(data)) reminders = data;
  } catch (error) { if (error.code !== "ENOENT") console.warn("reminders", error.message); }
  win.webContents.once("did-finish-load", publishReminders);
  setInterval(publishReminders, 15000).unref();
});
// ---- BayhanWinUİ bottom task panel ----
function placeBottomPanel() {
  if (!bottomPanel || bottomPanel.isDestroyed()) return;
  const { x, y, width, height } = targetDisplay().bounds;
  const panelWidth = Math.min(Math.max(dockWidth, dockPreviewWidth ?? config.dockMinWidth), width - 12);
  const panelHeight = 54;
  bottomPanel.setBounds({
    x: Math.round(x + (width - panelWidth) / 2), y: y + height - panelHeight,
    width: panelWidth, height: panelHeight,
  });
  const collapsed = bottomAutoHides() && !bottomExpanded;
  bottomPanel.setShape?.(collapsed ? [{ x: 0, y: panelHeight - 7, width: panelWidth, height: 7 }] : []);
  sendBottomAppearance(bottomPanel);
}
function bottomAutoHides() {
  return config.bottomAutoHide && !config.bottomAlwaysOpen;
}
let dockWorkAreaHelper, dockWorkAreaFlags = 0, dockWindowsKey = null, dockGaming = null, dockAltSpace = null;
// Win alone opens our Start menu when it is the chosen one; during a game the helper drops its
// keyboard and window hooks so nothing sits between the game and its input
function syncWindowsKey() {
  if (!dockWorkAreaHelper || dockWorkAreaHelper.stdin.writableEnded) return;
  const take = config.startMenu !== "windows" && !!config.winKeyStart;
  if (dockWindowsKey !== take) {
    dockWindowsKey = take;
    dockWorkAreaHelper.stdin.write(`winkey:${take ? 1 : 0}\n`);
  }
  // Alt+Space for the search goes through the helper's keyboard hook, ahead of Windows' window menu
  const altSpace = !!config.universalSearch;
  if (dockAltSpace !== altSpace) {
    dockAltSpace = altSpace;
    dockWorkAreaHelper.stdin.write(`altspace:${altSpace ? 1 : 0}\n`);
  }
  const game = playing();
  if (dockGaming !== game) {
    dockGaming = game;
    dockWorkAreaHelper.stdin.write(`game:${game ? 1 : 0}\n`);
  }
}
function desktopBarFlags() {
  if (process.platform !== "win32" || app.isQuitting || !config.bottomPanel ||
      !bottomReady || !bottomPanel || bottomPanel.isDestroyed()) return 0;
  return (config.hideNativeTaskbar ? 1 : 0) | (!bottomAutoHides() ? 2 : 0);
}
let helperRestarts = 0;
function helperLog(text) {
  try {
    const file = path.join(app.getPath("userData"), "helper.log");
    const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8").slice(-20000) : "";
    fs.writeFileSync(file, `${old}[${new Date().toISOString()}] dock-work-area ${text}\n`);
  } catch {}
}
function syncDockWorkArea() {
  const flags = desktopBarFlags();
  if (!flags) {
    if (dockWorkAreaHelper && !dockWorkAreaHelper.stdin.writableEnded) dockWorkAreaHelper.stdin.end();
    return;
  }
  if (dockWorkAreaHelper) {
    if (!dockWorkAreaHelper.stdin.writableEnded && dockWorkAreaFlags !== flags) {
      dockWorkAreaFlags = flags;
      dockWorkAreaHelper.stdin.write(String(flags) + "\n");
    }
    syncWindowsKey();
    return;
  }
  const handle = bottomPanel.getNativeWindowHandle();
  const hwnd = handle.length === 8 ? handle.readBigUInt64LE().toString() : String(handle.readUInt32LE());
  const helper = spawn("powershell.exe", [...PS, path.join(__dirname, "dock-work-area.ps1"), String(process.pid), hwnd, String(flags)], {
    windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
  });
  dockWorkAreaHelper = helper;
  const startedAt = Date.now();
  let errors = "";
  helper.stderr.on("data", chunk => { if (errors.length < 8000) errors += chunk; });
  setTimeout(pushDockRects, 500); // a restarted helper starts with none
  dockWorkAreaFlags = flags;
  dockWindowsKey = dockGaming = dockAltSpace = null;
  helper.stdin.on("error", () => {});
  // the helper prints "start" when Win was pressed and released alone
  lines(helper.stdout, line => {
    const [kind, value, fills, pid] = line.trim().split(" ");
    if (kind === "start") startFromWindowsKey();
    else if (kind === "search") openSearch();
    else if (kind === "done") windowRequestDone(value, fills === "1");
    else if (kind === "click") clickedAt(Number(value), Number(fills));
    else if (kind === "active" || kind === "flash") windowEvent(kind, value);
    if (kind === "active" && (fills === "0" || fills === "1")) frontSwitched(fills === "1", Number(pid));
  });
  syncWindowsKey();
  helper.once("error", error => { errors += error.message; console.warn("dock-work-area", error.message); });
  helper.once("close", code => {
    dockWorkAreaHelper = null;
    activeWindow = null;
    flashingWindows.clear();
    const asked = helper.stdin.writableEnded;
    // it died on its own: an antivirus that blocks the PowerShell, a failed compile. What it said
    // goes to helper.log (to see why the Windows taskbar stayed), and it is tried again a few times
    if (!asked) {
      helperLog(`exit ${code} after ${Math.round((Date.now() - startedAt) / 1000)} s\n${errors.trim()}`);
      if (helperRestarts < 3 && desktopBarFlags()) setTimeout(syncDockWorkArea, 5000 * ++helperRestarts);
    } else if (code === 0 && desktopBarFlags()) syncDockWorkArea();
  });
}
function syncBottomPanel() {
  syncDockWorkArea();
  if (!config.bottomPanel) {
    bottomMenu?.close();
    bottomReady = false;
    if (bottomPanel && !bottomPanel.isDestroyed()) bottomPanel.destroy();
    bottomPanel = null;
    return;
  }
  if (fullscreen || lastSystem?.exclusiveFullscreen) {
    bottomMenu?.close();
    if (bottomPanel?.isVisible()) bottomPanel.hide();
    return;
  }
  if (bottomPanel && !bottomPanel.isDestroyed()) {
    if (!bottomPanel.isVisible() && bottomReady) bottomPanel.showInactive();
    return;
  }
  bottomPanel = new BrowserWindow({
    frame: false, transparent: true, resizable: false, movable: false, focusable: false,
    skipTaskbar: true, hasShadow: false, show: false, title: "BayhanWinUİ | Alt panel",
    webPreferences: { preload: path.join(__dirname, "bottom-preload.js"), sandbox: true },
  });
  bottomPanel.setAlwaysOnTop(true, "screen-saver");
  placeBottomPanel();
  const page = path.join(__dirname, "..", "renderer", "bottom.html");
  windowGuard.guard(bottomPanel, page);
  bottomReady = false;
  bottomPanel.webContents.on("did-finish-load", () => {
    sendBottomAppearance(bottomPanel);
    sendBottomMedia();
    sendBottomNetwork();
    sendBottomVolume();
    sendDockWindows();
    refreshPinIcons();
  });
  bottomPanel.on("move", () => { clearTimeout(pushDockRects.timer); pushDockRects.timer = setTimeout(pushDockRects, 300); });
  bottomPanel.once("ready-to-show", () => { bottomReady = true; syncBottomPanel(); setTimeout(warmAudioCache, 8000); });
  bottomPanel.loadFile(page);
}
// a Windows tool started on its own; a missing one (no Windows Terminal) tries the fallback
function launchTool(file, args, fallback) {
  spawn(file, args, { detached: true, stdio: "ignore" })
    .on("error", error => { if (fallback) fallback(); else console.warn(file, error.message); }).unref();
  return true;
}
// Start and the taskbar's menus fall back into the bar before the window goes (see "drop-down" in
// start-menu.css); with motion off, or a window not on screen, they just close
const closing = new WeakSet();
function closeWithMotion(popup, ms = 260) {
  if (!popup || popup.isDestroyed() || closing.has(popup)) return;
  closing.add(popup);
  if (config.motion === "off" || !popup.isVisible()) { popup.close(); return; }
  popup.setIgnoreMouseEvents(true);
  popup.webContents.send("menu-exit");
  setTimeout(() => { if (!popup.isDestroyed()) popup.close(); }, ms);
}
function openBottomMenu(view, anchor, target = null) {
  bottomMenu?.close();
  const panel = bottomPanel.getBounds();
  const work = targetDisplay().workArea;
  const width = Math.min(view === "application" ? 248 : view === "context" ? 266 : view === "display" ? 300 : view === "brightness" ? 280 : 320, work.width);
  const height = view === "application" ? (target?.pinKey ? 155 : 125) : view === "tray" ? 146 : view === "audio" ? 268 : view === "display" ? 236 : view === "brightness" ? 150 : view === "context" ? 455 : 292;
  const cursor = screen.getCursorScreenPoint();
  const left = Number.isFinite(anchor) ? panel.x + Math.min(panel.width, Math.max(0, anchor)) - width / 2 : cursor.x - 20;
  const x = Math.round(Math.max(work.x, Math.min(left, work.x + work.width - width)));
  const y = Math.max(work.y, panel.y - height - 8);
  const popup = new BrowserWindow({
    x, y, width, height, frame: false, transparent: true, resizable: false,
    skipTaskbar: true, hasShadow: false, show: false,
    webPreferences: { preload: path.join(__dirname, "bottom-preload.js"), sandbox: true },
  });
  bottomMenu = popup;
  windowMenuTarget = target;
  listedAudioDevices = new Set();
  backgroundApps = new Map();
  const page = path.join(__dirname, "..", "renderer", "bottom-menu.html");
  windowGuard.guard(popup, page);
  popup.setAlwaysOnTop(true, "floating");
  popup.webContents.on("did-finish-load", () => sendBottomAppearance(popup));
  popup.once("ready-to-show", () => popup.show());
  popup.on("blur", () => closeWithMotion(popup, 240));
  popup.on("closed", () => {
    if (bottomMenu !== popup) return;
    bottomMenu = null;
    if (!bottomAutoHides() || !bottomPanel || bottomPanel.isDestroyed()) return;
    const bounds = bottomPanel.getBounds();
    const { x, y } = screen.getCursorScreenPoint();
    if (x < bounds.x || x >= bounds.x + bounds.width || y < bounds.y || y >= bounds.y + bounds.height) {
      bottomExpanded = false;
      placeBottomPanel();
    }
  });
  popup.loadFile(page, { query: { view, ...(target && { title: target.title.slice(0, 150), pinned: String(!!target.pinKey), running: String(!!target.handle) }) } });
}

// ---- BayhanWinUİ Start menu ----
// Windows shortcuts go through the dock helper, which is already running with the key code
// compiled: a PowerShell start per click took a second or two, and a second click shut Start again.
// bring up or close a window from the dock: the dock helper answers in a few milliseconds; without
// it (an auto-hidden dock next to the Windows taskbar) bottom-panel.ps1 starts for the one request
const windowRequests = new Map();
// each dock button's spot in screen pixels, so a minimizing window shrinks toward its icon
let dockRects = [];
function pushDockRects() {
  const helper = dockWorkAreaHelper;
  if (!helper || helper.stdin.writableEnded || !bottomPanel || bottomPanel.isDestroyed()) return false;
  const area = bottomPanel.getContentBounds();
  const out = [];
  for (const entry of dockRects) {
    if (!entry || !Array.isArray(entry.handles) || ![entry.x, entry.y, entry.w, entry.h].every(Number.isFinite) || entry.w <= 0 || entry.h <= 0) continue;
    const r = screen.dipToScreenRect(bottomPanel, { x: Math.round(area.x + entry.x), y: Math.round(area.y + entry.y), width: Math.round(entry.w), height: Math.round(entry.h) });
    for (const handle of entry.handles.slice(0, 50)) {
      if (/^\d+$/.test(String(handle))) out.push(`${handle},${r.x},${r.y},${r.x + r.width},${r.y + r.height}`);
    }
  }
  helper.stdin.write(`rects:${out.join(";")}\n`);
  return true;
}
function windowRequestDone(handle, done) {
  const waiting = windowRequests.get(handle);
  if (!waiting) return;
  windowRequests.delete(handle);
  clearTimeout(waiting.timer);
  waiting.resolve(done);
}
function windowRequest(kind, id, handle) {
  const helper = dockWorkAreaHelper;
  if (!helper || helper.stdin.writableEnded || !/^\d+$/.test(handle) || !Number.isInteger(id)) {
    return runScript("bottom-panel.ps1", [kind === "toggle" ? "activate" : kind, String(id), handle]);
  }
  windowRequestDone(handle, false); // an older request for the same window gives way
  return new Promise(resolve => {
    const timer = setTimeout(() => { windowRequests.delete(handle); resolve(runScript("bottom-panel.ps1", [kind === "toggle" ? "activate" : kind, String(id), handle])); }, 1500);
    windowRequests.set(handle, { resolve, timer });
    helper.stdin.write(`${kind}:${id}:${handle}\n`);
  });
}
function pressWindowsKey(action) {
  if (dockWorkAreaHelper && !dockWorkAreaHelper.stdin.writableEnded) {
    dockWorkAreaHelper.stdin.write(`key:${action}\n`);
    return Promise.resolve(true);
  }
  return runScript("bottom-panel.ps1", [action]);
}
let startWindow = null, startClosedAt = 0;
let startEntries = new Map(), startAliases = new Map();
function indexStartApps() {
  startEntries = new Map();
  startAliases = new Map();
  for (const entry of appIndex) {
    const id = startMenu.appId(entry);
    if (!startEntries.has(id)) startEntries.set(id, entry);
    // a pin saved before Get-StartApps answered carries the shortcut path
    for (const alias of [entry.file && "app:" + entry.file, entry.appId && "app:" + entry.appId]) {
      if (alias && !startAliases.has(alias)) startAliases.set(alias, id);
    }
  }
}
function startPinsNow(installedOnly) {
  const saved = config.startPins ?? startMenu.suggestedPins(startMenu.appList(appIndex));
  const pins = [];
  for (const id of saved) {
    const now = startAliases.get(id) || id;
    if (!pins.includes(now) && (!installedOnly || startEntries.has(now))) pins.push(now);
  }
  return pins;
}
// files the Start menu may open or draw: recent files and search hits, by the id the page has
let startFiles = new Map();
function recentFiles(limit = 8) {
  const out = [];
  for (const { file: link, time } of startMenu.recentLinks(path.join(app.getPath("appData"), "Microsoft", "Windows", "Recent"))) {
    let target = "";
    try { target = shell.readShortcutLink(link).target; } catch { continue; }
    try { if (!target || !fs.statSync(target).isFile()) continue; } catch { continue; }
    if (out.some(item => startFiles.get(item.id) === target)) continue;
    const id = "recent:" + out.length;
    startFiles.set(id, target);
    out.push(fileItem(id, target, time));
    if (out.length >= limit) break;
  }
  return out;
}
function fileItem(id, file, at = 0) {
  return { id, name: path.basename(file), folder: path.basename(path.dirname(file)) || path.dirname(file), kind: "file", at, preview: icons.PREVIEW.test(file) };
}
function rememberApp(id) {
  const next = startMenu.recordApp(config.startRecentApps, id);
  if (next === config.startRecentApps) return;
  config.startRecentApps = next;
  saveConfig();
}
// Start's app icons are kept in start-icons.json: Start is a new window each time it opens, and
// reading an icon from Windows can take a moment, so a search showed letters first and logos later.
// A few seconds after launch the missing ones are read in the background, one at a time.
// "-2": the first file held shortcut icons Windows gave as its plain arrow, read again now
const startIconFile = () => path.join(app.getPath("userData"), "start-icons-2.json");
let startIconCache = null, startIconSave = null, startIconWarm = null;
function startIconStore() {
  if (!startIconCache) {
    startIconCache = new Map();
    fs.rm(path.join(app.getPath("userData"), "start-icons.json"), { force: true }, () => {});
    try {
      const saved = JSON.parse(fs.readFileSync(startIconFile(), "utf8"));
      for (const [key, icon] of Object.entries(saved)) if (typeof icon === "string" && icon.startsWith("data:image/")) startIconCache.set(key, icon);
    } catch {}
  }
  return startIconCache;
}
async function startAppIcon(entry) {
  const key = entry.file || entry.appId;
  if (!key) return "";
  const store = startIconStore();
  if (store.has(key)) return store.get(key);
  const icon = (entry.file && await icons.forNotification(entry.file)) || (entry.appId && await icons.forNotification(entry.appId)) || "";
  if (icon) {
    store.set(key, icon);
    clearTimeout(startIconSave);
    startIconSave = setTimeout(() => fs.promises.writeFile(startIconFile(), JSON.stringify(Object.fromEntries(store))).catch(() => {}), 2000);
  }
  return icon;
}
function warmStartIcons() {
  if (startIconWarm || config.startMenu === "windows") return;
  startIconWarm = (async () => {
    for (const entry of [...appIndex]) {
      if (app.isQuitting) return;
      await startAppIcon(entry).catch(() => "");
      await new Promise(done => setTimeout(done, 15)); // gently, between the other work
    }
  })().finally(() => { startIconWarm = null; });
}
app.whenReady().then(() => setTimeout(warmStartIcons, 6000));
function startData() {
  warmStartIcons();
  if (Date.now() - appIndexAt > 600000) refreshApps();
  indexStartApps();
  startFiles = new Map();
  const apps = startMenu.appList(appIndex).map(item => ({ ...item, file: !!startEntries.get(item.id)?.file }));
  const byId = new Map(apps.map(item => [item.id, item]));
  const openedApps = [];
  for (const { id, at } of config.startRecentApps) {
    const item = byId.get(startAliases.get(id) || id);
    if (item && !openedApps.some(other => other.id === item.id)) openedApps.push({ id: item.id, name: item.name, folder: "Uygulama", kind: "app", at });
  }
  const name = displayName();
  return {
    apps, pins: startPinsNow(true), recent: startMenu.mergeRecent(openedApps, recentFiles()),
    user: { name, initial: name.charAt(0).toLocaleUpperCase("tr-TR") }, updatePending,
  };
}
// Windows Update waiting for a restart: the power bubbles then offer "Güncelleştir ve kapat"
let updatePending = false, updateCheckedAt = 0;
function checkUpdatePending() {
  if (Date.now() - updateCheckedAt < 60000) return;
  updateCheckedAt = Date.now();
  execFile("powershell.exe", [...PS, path.join(__dirname, "power-update.ps1"), "check"], { windowsHide: true }, (error, out) => {
    const next = String(out || "").trim() === "1";
    if (error || next === updatePending) return;
    updatePending = next;
    if (startWindow && !startWindow.isDestroyed()) startWindow.webContents.send("start-update", updatePending);
  });
}
app.whenReady().then(() => setTimeout(checkUpdatePending, 8000));
function openStartMenu() {
  if (startWindow && !startWindow.isDestroyed()) { closeWithMotion(startWindow); return; }
  checkUpdatePending();
  if (Date.now() - startClosedAt < 300) return; // the click that closed it by taking focus away
  bottomMenu?.close();
  const work = targetDisplay().workArea;
  const dock = bottomPanel && !bottomPanel.isDestroyed() && bottomPanel.isVisible() ? bottomPanel.getBounds() : null;
  const popup = new BrowserWindow({
    ...startMenu.placement(work, dock, 640, 690), frame: false, transparent: true, resizable: false,
    movable: false, minimizable: false, maximizable: false, skipTaskbar: true, hasShadow: false, show: false,
    title: "BayhanWinUİ | Başlat",
    webPreferences: { preload: path.join(__dirname, "bottom-preload.js"), sandbox: true },
  });
  startWindow = popup;
  const page = path.join(__dirname, "..", "renderer", "start-menu.html");
  windowGuard.guard(popup, page);
  popup.setAlwaysOnTop(true, "pop-up-menu");
  popup.webContents.on("did-finish-load", () => sendBottomAppearance(popup));
  popup.once("ready-to-show", () => {
    popup.show();
    popup.focus();
    watchClicks(true);
    // opened from the Win key the focus can be refused: the dock helper hands it over
    setTimeout(() => {
      if (popup.isDestroyed() || popup.isFocused() || !dockWorkAreaHelper || dockWorkAreaHelper.stdin.writableEnded) return;
      const handle = popup.getNativeWindowHandle();
      dockWorkAreaHelper.stdin.write(`focus:${handle.length === 8 ? handle.readBigUInt64LE() : handle.readUInt32LE()}\n`);
    }, 60);
  });
  popup.on("blur", () => closeWithMotion(popup));
  popup.on("closed", () => {
    if (startWindow === popup) { startWindow = null; watchClicks(false); }
    startClosedAt = Date.now();
  });
  popup.loadFile(page).catch(error => console.warn("start menu", error.message));
}
// a mouse press anywhere while Start is open: outside it, Start closes, whether or not it ever got focus
function clickedAt(x, y) {
  const popup = startWindow;
  if (!popup || popup.isDestroyed() || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const point = screen.screenToDipPoint({ x, y }), b = popup.getBounds();
  if (point.x < b.x || point.y < b.y || point.x >= b.x + b.width || point.y >= b.y + b.height) closeWithMotion(popup);
}
function watchClicks(on) {
  if (dockWorkAreaHelper && !dockWorkAreaHelper.stdin.writableEnded) dockWorkAreaHelper.stdin.write(`clicks:${on ? 1 : 0}\n`);
}
function startFromWindowsKey() {
  // over an exclusive fullscreen game our window can't show: let Windows have it
  if (lastSystem?.exclusiveFullscreen) { pressWindowsKey("start"); return; }
  openStartMenu();
}
ipcMain.handle("start-menu", async (event, action, value) => {
  const popup = startWindow;
  if (!popup || popup.isDestroyed() || event.sender !== popup.webContents) return false;
  const entry = typeof value === "string" ? startEntries.get(startAliases.get(value) || value) : null;
  const close = () => closeWithMotion(popup);
  switch (action) {
    case "data": return startData();
    case "icons": {
      if (!Array.isArray(value)) return [];
      return Promise.all(value.slice(0, 24).filter(id => typeof id === "string").map(async id => {
        const app = startEntries.get(id), file = startFiles.get(id);
        if (file) return { id, ...await icons.forFile(file) };
        return { id, icon: app ? await startAppIcon(app) : "", thumb: false };
      }));
    }
    case "launch":
      if (!entry) return false;
      launchIndexedApp(entry);
      rememberApp(startMenu.appId(entry));
      close();
      return true;
    case "search": {
      // files by name, like the notch search; the page lists the apps itself
      if (typeof value !== "string" || !value.trim()) return [];
      await freshFiles();
      if (universalSearch.wantsPictures(value)) {
        return (await newestPictures(12)).map(hit => { startFiles.set(hit.id, hit.path); return fileItem(hit.id, hit.path); });
      }
      const known = new Set(startFiles.values());
      const recent = [...startFiles].filter(([id, file]) => id.startsWith("recent:") && universalSearch.score(value, path.basename(file)) > 0)
        .map(([id, file]) => fileItem(id, file));
      const found = universalSearch.rank(value, fileIndex, 10, 60).filter(hit => !known.has(hit.path)).map(hit => {
        startFiles.set(hit.id, hit.path);
        return fileItem(hit.id, hit.path);
      });
      return [...recent, ...found].slice(0, 8);
    }
    case "settings-search": return typeof value === "string" ? settingsPages.match(value) : [];
    case "settings-open": {
      const uri = typeof value === "string" && settingsPages.uri(value);
      if (!uri) return false;
      close();
      shell.openExternal(uri);
      return true;
    }
    case "open-recent": {
      const file = startFiles.get(value);
      if (!file) return false;
      close();
      return (await shell.openPath(file)) === "";
    }
    case "toggle-pin":
      if (!entry) return false;
      config.startPins = startMenu.togglePin(startPinsNow(false), startMenu.appId(entry));
      saveConfig();
      return startPinsNow(true);
    case "move-pin": {
      if (typeof value?.id !== "string" || typeof value.anchor !== "string" || typeof value.after !== "boolean") return false;
      config.startPins = startMenu.movePin(startPinsNow(false), value.id, value.anchor, value.after);
      saveConfig();
      return startPinsNow(true);
    }
    case "pin-dock": {
      const pin = entry?.file && dockPins.makePin(entry.file, file => shell.readShortcutLink(file));
      if (!pin) return false;
      if (!config.dockPins.some(item => item.key === pin.key)) {
        if (config.dockPins.length >= 32) return false;
        config.dockPins = [...config.dockPins, pin];
        saveConfig();
        sendDockWindows();
        refreshPinIcons();
      }
      return true;
    }
    case "location":
      if (!entry?.file) return false;
      shell.showItemInFolder(entry.file);
      close();
      return true;
    case "power": {
      const command = startMenu.POWER[value];
      if (!command) return false;
      close();
      spawn(command[0], command[1], { detached: true, windowsHide: true })
        .on("error", error => console.warn("power", error.message)).unref();
      return true;
    }
    case "windows-start":
      close();
      return pressWindowsKey("start");
    case "files":
      close();
      spawn("explorer.exe", [], { detached: true, windowsHide: true })
        .on("error", error => console.warn("Dosya Gezgini", error.message)).unref();
      return true;
    case "settings": close(); openSettings(); return true;
    case "close": close(); return true;
    default: return false;
  }
});

ipcMain.handle("bottom-panel", async (event, action, id) => {
  const fromMenu = event.sender === bottomMenu?.webContents;
  if (!fromMenu && event.sender !== bottomPanel?.webContents) return false;
  // the menu draws the last known devices and volume at once and swaps in fresh ones when they come
  if (fromMenu && action === "audio-cached") {
    if (audioCache.devices) listedAudioDevices = new Set(audioCache.devices.map(device => device.id));
    return audioCache;
  }
  if (fromMenu && ["audio-list", "audio-select"].includes(action)) {
    if (action === "audio-select" && (typeof id !== "string" || !listedAudioDevices.has(id))) return null;
    const menu = bottomMenu;
    const list = await (action === "audio-select" ? runScript("audio-devices.ps1", ["select", id]) : readAudioDevices());
    if (Array.isArray(list)) audioCache.devices = list;
    if (bottomMenu === menu && Array.isArray(list)) listedAudioDevices = new Set(list.map(device => device.id));
    return list;
  }
  if (fromMenu && action === "audio-volume") {
    if (id !== undefined && (!Number.isInteger(id) || id < 0 || id > 100)) return null;
    const state = await runScript("quickset.ps1", id === undefined ? ["get", "", "-VolumeOnly"] : ["vol", String(id / 100), "-VolumeOnly"]);
    if (Number.isFinite(state?.vol)) audioCache.vol = state.vol;
    return state;
  }
  // the taskbar's brightness menu: the last known level at once, then a fresh one; a number sets it
  if (fromMenu && action === "bright-cached") return audioCache.bright;
  if (fromMenu && action === "bright-level") {
    if (id !== undefined && (!Number.isInteger(id) || id < 0 || id > 100)) return null;
    const state = await runScript("quickset.ps1", id === undefined ? ["get"] : ["bright", String(id)]);
    if (state && "bright" in state) audioCache.bright = Number.isFinite(state.bright) ? state.bright : null;
    return state ? { bright: audioCache.bright } : null;
  }
  if (fromMenu && action === "background-list") {
    const popup = bottomMenu;
    const data = await refreshBackgroundApps();
    if (popup !== bottomMenu) return [];
    backgroundApps = new Map(data.rows.map(row => [row.id, row]));
    return data.entries;
  }
  if (fromMenu && (action === "background-open" || action === "background-location")) {
    const entry = backgroundApps.get(id);
    if (!entry) return false;
    bottomMenu.close();
    if (action === "background-location") { shell.showItemInFolder(entry.path); return true; }
    if (await runScript("bottom-panel.ps1", ["activate", String(entry.id)])) return true;
    return (await shell.openPath(entry.path)) === "";
  }
  if (fromMenu && action === "unpin") {
    const key = windowMenuTarget?.pinKey;
    if (!key || !config.dockPins.some(pin => pin.key === key)) return false;
    config.dockPins = config.dockPins.filter(pin => pin.key !== key);
    saveConfig();
    sendDockWindows();
    bottomMenu.close();
    return true;
  }
  if (fromMenu && (action === "window-close" || action === "window-focus")) {
    const popup = bottomMenu;
    const target = windowMenuTarget;
    if (!target?.handle) return false;
    const done = await windowRequest(action === "window-close" ? "close" : "activate", target.id, target.handle);
    if (done && bottomMenu === popup) popup.close();
    return done === true;
  }
  if (fromMenu && action === "background-close") {
    const entry = backgroundApps.get(id?.id);
    if (!entry || !Number.isInteger(entry.id) || entry.id === process.pid) return "gone";
    const alive = () => { try { process.kill(entry.id, 0); return true; } catch { return false; } };
    // the list can be a little old: make sure this pid is still that app, not a reused number
    const image = await new Promise(done => execFile("tasklist.exe", ["/FI", `PID eq ${entry.id}`, "/FO", "CSV", "/NH"],
      { windowsHide: true, timeout: 5000 }, (err, out) => done(err ? "" : String(out).split(",")[0].replace(/"/g, "").trim())));
    if (image.toLowerCase() !== path.basename(entry.path || "").toLowerCase()) { cachedBackgroundApps = null; return "gone"; }
    const args = ["/PID", String(entry.id), ...(id.force ? ["/F"] : [])];
    await new Promise(done => execFile("taskkill.exe", args, { windowsHide: true, timeout: 8000 }, () => done()));
    for (let i = 0; i < 15 && alive(); i++) await new Promise(r => setTimeout(r, 100));
    cachedBackgroundApps = null;
    if (alive()) return "running";
    backgroundApps.delete(entry.id);
    return "closed";
  }
  if (fromMenu && action === "display-state") {
    // Windows reports a cloned pair as one display, so only "extend" can be told apart here
    const count = screen.getAllDisplays().length;
    return { count, mode: count > 1 ? "extend" : null };
  }
  if (fromMenu && action === "project") {
    if (!["internal", "clone", "extend", "external"].includes(id)) return false;
    const done = await new Promise(resolve => execFile(path.join(process.env.SystemRoot || "C:/Windows", "System32", "DisplaySwitch.exe"), ["/" + id], { windowsHide: true, timeout: 8000 }, error => resolve(!error)));
    if (done && bottomMenu && !bottomMenu.isDestroyed()) bottomMenu.close();
    return done;
  }
  if (fromMenu && action === "tray-size") {
    if (!Number.isInteger(id) || id < 80 || id > 280) return false;
    const bounds = bottomMenu.getBounds();
    if (bounds.height !== id) bottomMenu.setBounds({ ...bounds, height: id, y: bounds.y + bounds.height - id });
    return true;
  }
  // the menu asks this as it opens, to show or hide its widgets item: answering must not close it
  if (action === "capabilities") return { widgets: Number(os.release().split(".")[2]) >= 22000 };
  if (fromMenu) closeWithMotion(bottomMenu, 240);
  switch (action) {
    case "audio": openBottomMenu("audio", id); return true;
    case "display": openBottomMenu("display", id); return true;
    case "brightness": openBottomMenu("brightness", id); return true;
    case "display-settings": return shell.openExternal("ms-settings:display");
    case "context-menu": openBottomMenu("context"); return true;
    case "window-menu": {
      const target = dockEntries().find(item => id?.pinKey ? item.pinKey === id.pinKey : item.id === id?.id && item.handle === id.handle);
      if (!target || fromMenu) return false;
      openBottomMenu("application", id.anchor, target);
      return true;
    }
    case "close-menu": return true;
    case "sound-settings": return shell.openExternal("ms-settings:sound");
    case "windows-taskbar": return shell.openExternal("ms-settings:taskbar");
    case "task-manager":
      spawn("taskmgr.exe", [], { detached: true, windowsHide: true })
        .on("error", error => console.warn("Görev Yöneticisi", error.message)).unref();
      return true;
    // the rest of Windows' own Win+X list
    case "this-pc": return launchTool("explorer.exe", ["shell:MyComputerFolder"]);
    case "windows-settings": return shell.openExternal("ms-settings:");
    case "device-manager": return launchTool("mmc.exe", ["devmgmt.msc"]);
    case "terminal": return launchTool("wt.exe", [], () => launchTool("powershell.exe", []));
    case "run": return launchTool("explorer.exe", ["shell:::{2559a1f3-21d7-11d4-bdaf-00c04f60b9f0}"]);
    case "hide-bottom":
      config.bottomPanel = false;
      saveConfig();
      syncBottomPanel();
      buildMenu();
      return true;
    case "pin-files": {
      if (fromMenu || !Array.isArray(id)) return false;
      const pins = new Map(config.dockPins.map(pin => [pin.key, pin]));
      const count = pins.size;
      for (const file of id.slice(0, 32)) {
        const pin = dockPins.makePin(file, file => shell.readShortcutLink(file));
        if (pin && pins.size < 32 && !pins.has(pin.key)) pins.set(pin.key, pin);
      }
      if (pins.size === count) return false;
      config.dockPins = [...pins.values()];
      saveConfig();
      sendDockWindows();
      refreshPinIcons();
      return true;
    }
    case "move-pin": {
      if (fromMenu || typeof id?.after !== "boolean") return false;
      const order = dockPins.movePin(config.dockPins, id.key, id.anchor, id.after);
      if (order === config.dockPins) return false;
      config.dockPins = order;
      saveConfig();
      sendDockWindows();
      return true;
    }
    case "launch-pin": {
      if (fromMenu) return false;
      const pin = config.dockPins.find(pin => pin.key === id);
      if (!pin) return false;
      const item = dockEntries().find(entry => entry.pinKey === id);
      // running: brought up, or minimized when it is already in front, like an unpinned app
      if (item?.handle) {
        const focused = await windowRequest("toggle", item.id, item.handle);
        return focused === true;
      }
      if (pin.link && await shell.openPath(pin.link) === "") return true;
      return !!pin.target && await shell.openPath(pin.target) === "";
    }
    case "list": {
      if (dockWindows) return dockEntries();
      const rows = await runScript("bottom-panel.ps1", ["list"]);
      if (!dockWindows && rows) await updateDockWindows(JSON.stringify(rows));
      return dockEntries();
    }
    case "dock-rects":
      if (!Array.isArray(id)) return false;
      dockRects = id.slice(0, 200);
      return pushDockRects();
    case "measure":
      if (Number.isInteger(id) && id > 0 && id <= 3000 && dockWidth !== id) {
        dockWidth = id;
        placeBottomPanel();
      }
      return true;
    case "play":
      if (lastMedia?.active) mediaCommand("toggle");
      return true;
    case "tray": refreshBackgroundApps(); openBottomMenu("tray", id); return true;
    case "native-tray": bottomMenu?.close(); return runScript("tray-overflow.ps1", []);
    case "activate": {
      const target = dockWindows?.find(item => item.id === id?.id && item.handle === id.handle && /^\d+$/.test(item.handle));
      // toggle: a second click on the window already in front minimizes it, like the Windows taskbar
      return target ? windowRequest(id.toggle === true ? "toggle" : "activate", target.id, target.handle) : false;
    }
    case "new-instance": {
      // middle click: another window of the app, like the Windows taskbar
      const target = dockEntries().find(item => id?.pinKey ? item.pinKey === id.pinKey : item.id === id?.id && item.handle === id.handle);
      const pin = target?.pinKey && config.dockPins.find(item => item.key === target.pinKey);
      const file = pin ? pin.link || pin.target : target?.path;
      return !!file && (await shell.openPath(file)) === "";
    }
    case "dock-width": {
      if (fromMenu || !["preview", "save", "reset", "cancel"].includes(id?.mode)) return false;
      if (id.mode === "cancel") {
        dockPreviewWidth = null;
      } else if (id.mode === "reset") {
        dockPreviewWidth = null;
        config.dockMinWidth = 0;
        saveConfig();
      } else {
        if (!Number.isFinite(id.width)) return false;
        const width = Math.max(0, Math.min(Math.round(id.width), targetDisplay().bounds.width - 12));
        dockPreviewWidth = width;
        if (id.mode === "save") {
          config.dockMinWidth = width;
          dockPreviewWidth = null;
          saveConfig();
        }
      }
      placeBottomPanel();
      return true;
    }
    case "dock-hover":
      if (!bottomAutoHides() || typeof id !== "boolean" || (!id && bottomMenu)) return false;
      if (bottomExpanded !== id) { bottomExpanded = id; placeBottomPanel(); }
      return true;
    case "start":
      if (config.startMenu === "windows") return pressWindowsKey("start");
      openStartMenu();
      return true;
    case "taskview":
    case "desktop":
    case "widgets":
    case "quick":
    case "notifications":
      return pressWindowsKey(action);
    case "capabilities": return { widgets: Number(os.release().split(".")[2]) >= 22000 };
    case "search": openSearch(); return true;
    case "settings": openSettings(); return true;
    case "files":
      spawn("explorer.exe", [], { detached: true, windowsHide: true })
        .on("error", error => console.warn("Dosya Gezgini", error.message)).unref();
      return true;
    default: return false;
  }
});

function sendBottomAppearance(target) {
  if (target && !target.isDestroyed()) {
    target.webContents.send("bottom-appearance", { theme: config.themeBase, tone: studio.isLight(config) ? "light" : "dark", custom: studio.forBar(config, albumNow), motion: config.motion, clockPanel: config.clockPanel, dockStyle: config.dockStyle, magnify: !!config.dockMagnify, buttons: { search: config.dockButtonSearch, files: config.dockButtonFiles, display: config.dockButtonDisplay, tray: config.dockButtonTray, quick: config.dockButtonQuick, audio: config.dockButtonAudio, brightness: config.dockButtonBrightness }, collapsed: target === bottomPanel && bottomAutoHides() && !bottomExpanded });
  }
}
function sendBottomMedia() {
  if (bottomPanel && !bottomPanel.isDestroyed()) {
    bottomPanel.webContents.send("bottom-media", { active: !!lastMedia?.active, playing: !!lastMedia?.playing });
  }
}
const pinIcons = new Map();
// the window in front and the ones flashing for attention, from the dock helper's shell hook
let activeWindow = null;
const flashingWindows = new Set();
function windowEvent(kind, handle) {
  if (!/^\d+$/.test(handle || "")) return;
  if (kind === "active") {
    activeWindow = handle;
    flashingWindows.delete(handle);
  } else if (handle !== activeWindow) flashingWindows.add(handle);
  sendDockWindows();
}
function dockEntries() {
  const open = new Set((dockWindows || []).map(item => item.handle));
  for (const handle of flashingWindows) if (!open.has(handle)) flashingWindows.delete(handle);
  // without the helper (auto-hidden dock, Windows taskbar kept) the system watcher's foreground process stands in
  const active = window => activeWindow ? window.handle === activeWindow : window.id === lastSystem?.fgPid;
  return dockPins.group(dockPins.combine(config.dockPins, dockWindows || [], pinIcons)).map(item => ({
    ...item, active: item.windows.some(active), attention: item.windows.some(window => flashingWindows.has(window.handle)),
  }));
}
function sendDockWindows() {
  if (bottomPanel && !bottomPanel.isDestroyed()) bottomPanel.webContents.send("bottom-windows", dockEntries());
}
// Icons found once are kept on disk by program path, so the dock draws them at once after a restart
// instead of a letter while PowerShell reads them again. A program updated with a new icon gets it
// the next time its icon is read fresh.
const ICON_STORE_MAX = 150;
let iconStore = null, iconStoreSave;
function storedIcons() {
  if (iconStore) return iconStore;
  iconStore = new Map();
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "dock-icons.json"), "utf8"));
    for (const [file, icon] of Object.entries(saved)) if (typeof icon === "string" && icon.startsWith("data:image/")) iconStore.set(file, icon);
  } catch {}
  return iconStore;
}
function storeIcon(file, icon) {
  if (!file || !icon) return;
  const store = storedIcons(), key = file.toLowerCase();
  if (store.get(key) === icon) return;
  store.delete(key);
  store.set(key, icon);
  while (store.size > ICON_STORE_MAX) store.delete(store.keys().next().value);
  clearTimeout(iconStoreSave);
  iconStoreSave = setTimeout(() => fs.promises.writeFile(path.join(app.getPath("userData"), "dock-icons.json"),
    JSON.stringify(Object.fromEntries(store))).catch(error => console.warn("icon store", error.message)), 2000);
}
const storedIcon = file => (file && storedIcons().get(file.toLowerCase())) || "";
// a pin whose icon could not be read tries again a few times instead of keeping its letter
const pinIconTries = new Map();
function refreshPinIcons() {
  const keys = new Set(config.dockPins.map(pin => pin.key));
  for (const key of pinIcons.keys()) if (!keys.has(key)) pinIcons.delete(key);
  for (const pin of config.dockPins) {
    if (pinIcons.has(pin.key)) continue;
    const file = pin.target || pin.link;
    pinIcons.set(pin.key, storedIcon(file));
    // the program itself, then the shortcut (it can carry its own icon, and is all a Store app has)
    icons.forExecutable(file).then(icon => icon || (pin.link && pin.link !== file ? icons.forExecutable(pin.link) : null)).then(icon => {
      if (!pinIcons.has(pin.key)) return;
      if (icon) {
        pinIconTries.delete(pin.key);
        storeIcon(file, icon);
        if (pinIcons.get(pin.key) !== icon) { pinIcons.set(pin.key, icon); sendDockWindows(); }
        return;
      }
      const tries = (pinIconTries.get(pin.key) || 0) + 1;
      pinIconTries.set(pin.key, tries);
      if (tries < 4 && !pinIcons.get(pin.key)) setTimeout(() => { pinIcons.delete(pin.key); refreshPinIcons(); }, tries * 4000);
    }).catch(() => {});
  }
}
let dockUpdate = 0;
async function decorateWindows(list) {
  if (!Array.isArray(list)) return [];
  const icons = iconPromises;
  const keyFor = item => item.path || `window:${item.id}:${item.handle}`;
  const requests = list.filter(item => !icons.has(keyFor(item)) && /^\d+$/.test(item.handle) && item.handle !== "0").slice(0, 32);
  const windowIcons = requests.length ? runScript("window-icons.ps1", [requests.map(({ id, handle }) => `${id}:${handle}`).join(",")]) : null;
  for (const item of list) {
    const key = keyFor(item);
    if (icons.has(key)) continue;
    if (icons.size >= 128) icons.delete(icons.keys().next().value);
    const promise = Promise.resolve(windowIcons).then(result => bestDockIcon(result?.[item.id], item.path))
      .catch(() => null).then(icon => { storeIcon(item.path, icon); return icon || storedIcon(item.path) || null; });
    icons.set(key, promise);
    promise.then(icon => { if (!icon && icons.get(key) === promise) icons.delete(key); });
  }
  return Promise.all(list.map(async item => ({ id: item.id, title: item.title, handle: item.handle, path: item.path, name: item.name, icon: await icons.get(keyFor(item)) || storedIcon(item.path) })));
}
let dockIconRetry;
async function updateDockWindows(line, retry = 0) {
  let list;
  try { list = JSON.parse(line); } catch { return; }
  if (!Array.isArray(list)) return;
  const seq = ++dockUpdate;
  const existingIcons = new Map(dockWindows?.map(item => [item.id + ":" + item.handle, item.icon]));
  const publish = entries => {
    dockWindows = entries;
    sendDockWindows();
  };
  publish(list.map(({ id, title, handle, path, name }) => ({ id, title, handle, path, name, icon: existingIcons.get(id + ":" + handle) || storedIcon(path) })));
  if (!list.length) return;
  try {
    const entries = await decorateWindows(list);
    if (seq !== dockUpdate) return;
    publish(entries);
    // a window that came up without an icon (still starting, PowerShell slow): ask again a little later
    if (entries.some(item => !item.icon) && retry < 3) {
      clearTimeout(dockIconRetry);
      dockIconRetry = setTimeout(() => { if (seq === dockUpdate) updateDockWindows(line, retry + 1); }, 2500 * (retry + 1));
    }
  } catch (error) { console.warn("dock icons", error.message); }
}

async function bestDockIcon(windowIcon, file) {
  const size = data => {
    if (!data) return 0;
    const { width, height } = nativeImage.createFromDataURL(data).getSize();
    return Math.min(width, height);
  };
  if (!file || size(windowIcon) >= 48) return windowIcon;
  const fileIcon = await icons.forExecutable(file).catch(() => null);
  return size(fileIcon) > size(windowIcon) ? fileIcon : windowIcon;
}
let cachedBackgroundApps = null, backgroundCheckedAt = 0, backgroundRequest = null;
// a list older than 15 s is still shown at once while a fresh one is read for the next opening
function refreshBackgroundApps() {
  const fresh = cachedBackgroundApps && Date.now() - backgroundCheckedAt < 15000;
  if (!fresh && !backgroundRequest) {
    backgroundRequest = runScript("background-apps.ps1", []).then(async rows => {
      if (Array.isArray(rows)) {
        cachedBackgroundApps = { rows, entries: await decorateWindows(rows) };
        backgroundCheckedAt = Date.now();
      }
      return cachedBackgroundApps ?? { rows: [], entries: [] };
    }).finally(() => { backgroundRequest = null; });
  }
  return cachedBackgroundApps ? Promise.resolve(cachedBackgroundApps) : backgroundRequest;
}

// Recent local Windows notifications, shown in a separate shaped window beside the notch.
const notificationHistory = [];
let notificationDrawer = null, drawerHideTimer;
let notchRequestsDrawer = false, drawerHovered = false, drawerNotificationUntil = 0;
function placeNotificationDrawer() {
  const work = targetDisplay().workArea;
  const width = Math.max(1, Math.min(320, work.width - 12));
  const height = Math.max(1, Math.min(310, work.height - 12));
  const x = work.x + work.width - width - 6;
  const y = work.y + Math.round((work.height - height) / 2);
  notificationDrawer.setBounds({ x, y, width, height });
}
function sendDrawerData() {
  if (!notificationDrawer || notificationDrawer.isDestroyed()) return;
  notificationDrawer.webContents.send("drawer-theme", studio.forNotch(config, albumNow).tokens);
  notificationDrawer.webContents.send("drawer-items", notificationHistory);
}
function syncNotificationDrawer(active) {
  notchRequestsDrawer = active;
  clearTimeout(drawerHideTimer);
  const remaining = drawerNotificationUntil - Date.now();
  if (!active) {
    drawerHideTimer = setTimeout(() => {
      if (!notchRequestsDrawer && !drawerHovered && Date.now() >= drawerNotificationUntil && notificationDrawer?.isVisible()) notificationDrawer.close();
    }, Math.max(1000, remaining));
    if (remaining <= 0) return;
  }
  if ((!win?.isVisible() && remaining <= 0) || !notificationHistory.length) return;
  if (notificationDrawer && !notificationDrawer.isDestroyed()) {
    placeNotificationDrawer();
    if (!notificationDrawer.webContents.isLoading()) {
      sendDrawerData();
      notificationDrawer.showInactive();
    }
    return;
  }
  const drawerWindow = new BrowserWindow({
    title: "BayhanWinUİ | Bildirimler", frame: false, transparent: true, resizable: false,
    movable: false, skipTaskbar: true, show: false, hasShadow: false,
    webPreferences: { sandbox: true, preload: path.join(__dirname, "notification-drawer-preload.js") },
  });
  notificationDrawer = drawerWindow;
  drawerWindow.setAlwaysOnTop(true, "floating");
  placeNotificationDrawer();
  const page = path.join(__dirname, "..", "renderer", "notification-drawer.html");
  windowGuard.guard(drawerWindow, page);
  drawerWindow.on("ready-to-show", () => {
    if ((notchRequestsDrawer && win?.isVisible()) || Date.now() < drawerNotificationUntil) {
      sendDrawerData();
      drawerWindow.showInactive();
    } else drawerWindow.close();
  });
  drawerWindow.on("closed", () => { if (notificationDrawer === drawerWindow) { notificationDrawer = null; drawerHovered = false; } });
  drawerWindow.loadFile(page);
}
ipcMain.on("notch-drawer-visible", (event, active) => {
  if (event.sender === win?.webContents && typeof active === "boolean") syncNotificationDrawer(active);
});
ipcMain.on("drawer-hover", (event, active) => {
  if (event.sender !== notificationDrawer?.webContents) return;
  drawerHovered = !!active;
  if (!drawerHovered && !notchRequestsDrawer) syncNotificationDrawer(false);
});
// the ✕ puts the panel away at once, also the one a new notification just brought up mid-game
ipcMain.on("drawer-close", event => {
  if (event.sender !== notificationDrawer?.webContents) return;
  drawerNotificationUntil = 0;
  drawerHovered = false;
  clearTimeout(drawerHideTimer);
  notificationDrawer.close();
});
ipcMain.on("drawer-open", (event, id) => {
  if (event.sender === notificationDrawer?.webContents && notificationHistory.some(item => item.id === id)) openNotification(id);
});
ipcMain.on("drawer-action", (event, action, id) => {
  if (event.sender !== notificationDrawer?.webContents) return;
  const index = notificationHistory.findIndex(item => item.id === id);
  if (index < 0) return;
  const item = notificationHistory[index];
  if (action === "dismiss" && item.actions?.dismiss) dismissNotification(id);
  else if (action === "snooze") {
    setTimeout(() => {
      if (!config.notifications || !notifTargets.has(id)) return;
      notificationHistory.unshift(item);
      if (notificationHistory.length > 30) notificationHistory.pop();
      if (!dndActive()) {
        drawerNotificationUntil = Date.now() + 5500;
        syncNotificationDrawer(notchRequestsDrawer);
      } else if (notificationDrawer?.isVisible()) sendDrawerData();
    }, 10 * 60000).unref();
  } else return;
  notificationHistory.splice(index, 1);
  sendDrawerData();
  if (!notificationHistory.length && notificationDrawer?.isVisible()) {
    drawerHovered = false;
    notificationDrawer.close();
  }
});

let activeGame = null, gameWindow = null, gameTimer, stopFrames, gameSensors;
function stopGameMode() {
  activeGame = null;
  clearInterval(gameTimer);
  gameSensors?.stop();
  gameSensors = null;
  stopFrames?.();
  stopFrames = null;
  if (gameWindow && !gameWindow.isDestroyed()) gameWindow.close();
  gameWindow = null;
}
function gameStripY(display) {
  return display.bounds.y + (config.topAlwaysOpen ? Math.max(0, display.bounds.height - 100) : 0);
}
function syncGameMode(next) {
  if (next?.pid === activeGame?.pid) {
    if (gameWindow && !gameWindow.isDestroyed()) {
      const bounds = gameWindow.getBounds();
      const y = gameStripY(screen.getDisplayMatching(bounds));
      if (bounds.y !== y) gameWindow.setPosition(bounds.x, y);
    }
    return;
  }
  stopGameMode();
  if (!next) return;
  activeGame = next;
  const sensors = gameSensors = gameSensorMonitor.start({
    spawn, script: path.join(__dirname, "game-sensors.ps1"), warn: message => console.warn("Oyun sensörleri", message),
  });
  let display = targetDisplay();
  if (Array.isArray(lastSystem.fgCenter) && lastSystem.fgCenter.length === 2) {
    const [x, y] = lastSystem.fgCenter;
    display = screen.getDisplayNearestPoint(screen.screenToDipPoint({ x, y }));
  }
  const width = Math.min(440, display.bounds.width);
  const overlay = new BrowserWindow({
    width, height: 34, x: display.bounds.x + Math.round((display.bounds.width - width) / 2), y: gameStripY(display),
    title: "BayhanWinUİ | Oyun şeridi", frame: false, transparent: true, resizable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, show: false,
    webPreferences: { sandbox: true, preload: path.join(__dirname, "game-strip-preload.js") },
  });
  gameWindow = overlay;
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.setIgnoreMouseEvents(true);
  const page = path.join(__dirname, "..", "renderer", "game-strip.html");
  windowGuard.guard(overlay, page);
  overlay.once("ready-to-show", () => { if (gameWindow === overlay) overlay.showInactive(); });
  overlay.loadFile(page);
  const sampler = gameMode.frameSampler();
  const vendor = path.join(__dirname, "..", "vendor", "presentmon");
  stopFrames = gameMode.capture(spawn, vendor, next.pid, sampler, message => {
    if (activeGame === next) console.warn("Oyun FPS", message);
  });
  const cpu = () => os.cpus().reduce((sum, core) => ({
    idle: sum.idle + core.times.idle,
    total: sum.total + Object.values(core.times).reduce((a, b) => a + b, 0),
  }), { idle: 0, total: 0 });
  let previous = cpu();
  gameTimer = setInterval(() => {
    if (gameWindow !== overlay || overlay.isDestroyed()) return;
    const current = cpu();
    const delta = current.total - previous.total;
    const temps = sensors.sample();
    overlay.webContents.send("game-strip", {
      fps: sampler.take(), cpu: delta > 0 ? Math.round(100 * (1 - (current.idle - previous.idle) / delta)) : null,
      cpuTemp: temps?.cpu, gpuTemp: temps?.gpu, gpuLoad: temps?.gpuLoad, ram: Math.round(100 * (1 - os.freemem() / os.totalmem())),
    });
    previous = current;
  }, 1000);
}

function startPerformanceLog() {
  if (!app.commandLine.hasSwitch("bayhan-metrics")) return;
  const log = path.join(app.getPath("userData"), "bayhan-metrics.jsonl");
  const write = () => fs.appendFile(log, JSON.stringify({
    at: new Date().toISOString(), acceleration: app.isHardwareAccelerationEnabled(),
    processes: app.getAppMetrics().map(p => ({ type: p.type, pid: p.pid, cpu: p.cpu, memory: p.memory })),
  }) + "\n", error => { if (error) console.warn("metrics", error.message); });
  write();
  setInterval(write, 5000).unref();
}
