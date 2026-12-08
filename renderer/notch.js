const $ = id => document.getElementById(id);
const notch = $("notch");
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const ago = ms => { const s = Math.round(ms / 1000); return s < 5 ? "now" : s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`; };
const PLAY = '<path d="M8 5v14l11-7z"/>', PAUSE = '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>';

let track = null, lastArt = null, extras = { connected: false };
let sessions = [], pinned = null;       // Claude projects; pinned = project the user picked
let timerEnd = 0, timerLabel = "Sayaç", stopwatchStart = 0, event = null, volShownUntil = 0, volume = null;
let wx = null, dls = [];             // weather, downloads in progress
let theme = { accent: "album", idleHide: false };
// set from the system line further down, read by the first render() while the page loads
let fgApp = "";
// when things happened that the pet reacts to for a moment
let likedAt = 0, doneAt = 0, plugAt = 0, openedAt = 0, dndOn = false;

// ---- open / close; window is click-through except over the notch ----
let holdUntil = 0, holdTimer;
function holdOpen(ms) {
  holdUntil = Date.now() + ms;
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => {
    holdUntil = 0;
    if (!hovering && !perms.length) setOpen(false);
  }, ms);
}
function setOpen(o, explicit = false) {
  if (!o && !explicit && Date.now() < holdUntil) return;
  const was = notch.classList.contains("open");
  if (o && !was) { openedAt = Date.now(); prefetchQuick(); notch.classList.add("hopin"); setTimeout(() => notch.classList.remove("hopin"), 700); }
  if (!o && was) setTimeout(() => { if (pillClosed() && !notch.classList.contains("showtime")) petScene("jumpout"); }, 450); // once the pill has shrunk back
  notch.classList.toggle("open", o); notch.setAttribute("aria-expanded", o);
  if (was !== o) {
    window.bridge.drawerVisible(o && hovering);
    window.bridge.notchOpen?.(o);
    if (!o) schedulePillFit();
  }
}
// Home's tiles and sliders come from PowerShell (~0.7 s): start reading as the notch opens, so the
// values are there by the time Home shows, and wake the mixer's helper so "Uygulamalar" opens at once
let quickAt = 0;
function prefetchQuick() {
  if (Date.now() - quickAt < 5000) return;
  quickAt = Date.now();
  refreshQuick();
  window.bridge.mixerGet();
}
// the cat talks in the closed pill: a hello when Islet starts (by time of day on the first one each day),
// a line when its mood changes, and now and then while idle; the pill widens for the text, then shrinks back
const SAY_MS = 6000, CHAT_EVERY = 10 * 60000;
let lastSaid = 0, saidMood = "", sayTimer;
function petSay(mood, hello) {
  if (theme.pet === false) return;
  const today = new Date().toDateString(), firstToday = hello && localStorage.getItem("petHello") !== today;
  if (firstToday) localStorage.setItem("petHello", today);
  $("pillSay").textContent = window.Pet.line({ hour: new Date().getHours(), name: theme.name, mood: hello ? "" : mood, firstToday });
  lastSaid = Date.now();
  notch.classList.add("talking");
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { notch.classList.remove("talking"); render(); }, SAY_MS);
  render();
}
notch.addEventListener("keydown", e => {
  if (e.key === "Escape") setOpen(false, true);
  if (e.target === notch && (e.key === "Enter" || e.key === " ")) setOpen(!notch.classList.contains("open"));
});
// hover opens; short delays stop it flickering when the pointer just passes by
let hoverTimer, hovering = false;
notch.addEventListener("mouseenter", () => {
  hovering = true;
  window.bridge.hover(true);
  clearTimeout(hoverTimer);
  // over a pop-up: keep it readable and clickable instead of expanding
  if (notch.classList.contains("toast")) return;
  if (notch.classList.contains("open")) window.bridge.drawerVisible(true);
  hoverTimer = setTimeout(() => { if (!notch.classList.contains("toast")) setOpen(true); }, 120);
});
notch.addEventListener("mouseleave", () => {
  hovering = false;
  window.bridge.hover(false);
  window.bridge.drawerVisible(false);
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => { if (!hovering) setOpen(false); }, 400);
});
// clicking anywhere outside takes focus from the window: shrink back to the pill
window.addEventListener("blur", () => {
  if (!notch.matches(":hover")) hovering = false;
  window.bridge.hover(hovering); // the hotkey made the window take mouse clicks; back to click-through unless the pointer is on it
  clearTimeout(hoverTimer);
  // a click elsewhere is a clear "done": it closes even while the search keeps the notch held open
  // (holdOpen), and the notch shrinks back to the pill with its usual animation
  if (perms.length) return;
  // Windows can take focus away for an instant while the window is still coming up: close only
  // if it stayed away
  setTimeout(() => {
    if (document.hasFocus() || perms.length) return;
    holdUntil = 0;
    clearTimeout(holdTimer);
    setOpen(false, true);
  }, 120);
});
window.bridge.onNotchLeave?.(() => {
  hovering = false;
  window.bridge.hover(false);
  window.bridge.drawerVisible(false);
  clearTimeout(hoverTimer);
  setOpen(false);
});
window.bridge.onToggle(() => {
  if (theme.topAlwaysOpen) { setOpen(!notch.classList.contains("open"), true); return; }
  // hotkey cycles: pill -> open -> hidden -> pill
  if (notch.classList.contains("hidden")) { notch.classList.remove("hidden"); if (!toastBusy) nextToast(); } // pop-ups held back while hidden
  else if (notch.classList.contains("open")) { setOpen(false, true); window.BlackHole.cancel(notch); notch.classList.add("hidden"); }
  else setOpen(true);
});

// agent and build news show as a pop-up the size of the news, like a notification; clicking it
// opens the whole notch. Only a permission question opens it fully by itself.
const AGENT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1"/></svg>';
// Claude and Codex notices wear the installed app's own icon; the drawn mark is only for when it isn't installed
let agentIcons = {};
window.bridge.onAgentIcons?.(icons => { agentIcons = icons || {}; });
function notice(app, title, body, color = "#c96f4a") {
  if (notch.classList.contains("open")) return; // already in view
  const icon = agentIcons[String(app).toLowerCase()];
  toast({ app, title, body, ...(icon ? { icon } : { svg: AGENT_SVG, color }), expand: true, ms: 4500 });
}

// ---- toasts: notifications, battery, timer; one at a time ----
// while hidden they wait for the notch to come back; only the latest few are kept for then
const HIDDEN_BACKLOG = 5;
const toasts = [];
let toastBusy = false;
let lastToastAt = 0, quietSince = 0;
function toast(t) {
  if (!t.hud && !t.song) lastToastAt = Date.now();
  if (t.hud || t.song) {
    // the HUD follows the key presses and the song card the player: queued ones are stale,
    // and one already on screen is redrawn in place
    const kind = t.hud ? "hud" : "song";
    for (let i = toasts.length - 1; i >= 0; i--) if (toasts[i][kind]) toasts.splice(i, 1);
    if (current?.[kind]) { toasts.unshift(t); clearTimeout(toastTimer); nextToast(); return; }
  }
  toasts.push(t);
  if (notch.classList.contains("hidden") && toasts.length > HIDDEN_BACKLOG) toasts.shift();
  if (!toastBusy) nextToast();
}
function nextToast() {
  if (!toasts.length || notch.classList.contains("hidden")) { toastBusy = false; notch.classList.remove("toast"); return; }
  const t = toasts.shift();
  toastBusy = true;
  // real app logo when we have one, else a coloured letter / emoji badge
  const badge = $("tBadge");
  if (t.svg) { // our own inline icon, never message text
    badge.innerHTML = t.svg;
    badge.style.background = t.color || "";
  } else if (t.icon && t.song && badge.firstElementChild?.tagName === "IMG" && current?.song) {
    swapCover(badge.firstElementChild, t.icon, t.dir || 0); // the next song while the card is up
  } else if (t.icon) {
    // a new song starts on the last cover and turns it over once the card is open
    const img = Object.assign(document.createElement("img"), { src: t.from || t.icon, alt: "" });
    badge.replaceChildren(img);
    badge.style.background = "transparent";
    if (t.from) setTimeout(() => swapCover(img, t.icon, t.dir || 0), 160);
  } else {
    badge.textContent = t.badge || (t.app || "?")[0].toUpperCase();
    badge.style.background = t.color || "";
  }
  $("tApp").textContent = t.app || "";
  $("tTitle").textContent = t.title || "";
  $("tBody").textContent = t.body || "";
  $("tBar").hidden = t.bar == null; // volume / brightness HUD level
  // Windows notifications get buttons (#225)
  $("tActs").hidden = !t.actions;
  if (t.actions) {
    $("tActs").querySelector('[data-act="reply"]').hidden = !t.actions.reply;
    $("tActs").querySelector('[data-act="dismiss"]').hidden = !t.actions.dismiss;
  }
  if (t.bar != null) $("tFill").style.width = Math.round(t.bar * 100) + "%";
  const copy = $("tCopy");
  copy.scrollTop = 0;
  // The copy area caps its own height. The footer always fits below it.
  notch.style.setProperty("--toast-h", Math.max(62, notch.querySelector(".tmeta").scrollHeight + 20) + "px");
  copy.tabIndex = copy.scrollHeight > copy.clientHeight ? 0 : -1;
  notch.classList.toggle("song-toast", !!t.song);
  notch.classList.toggle("trans-toast", !!t.transport);
  $("tTrans").hidden = !t.transport;
  if (t.transport) {
    notch.style.setProperty("--toast-h", "52px");
    $("tTrans").setAttribute("aria-label", `${t.app}: ${t.title}`); // the words stay for screen readers only
    playTransport(t.transport);
  }
  notch.classList.add("toast");
  current = t;
  const end = () => {
    // hovered pop-ups wait for the pointer to leave
    if ((hovering || document.activeElement?.closest(".toastv")) && !notch.classList.contains("open")) { toastTimer = setTimeout(end, 500); return; }
    endToast();
  };
  toastTimer = setTimeout(end, t.ms || Math.min(12000, 4500 + 40 * (t.body || "").length)); // longer text stays longer
}
// ⏮ and ⏭ come out from the middle one after the other, then ▶ spins away into ⏸ (■ when the music stopped)
function playTransport(kind) {
  const box = $("tTrans"), pick = name => box.querySelector(name);
  const end = pick(kind === "stopped" ? ".tstop" : ".tpause");
  for (const el of box.querySelectorAll("svg")) { el.getAnimations().forEach(a => a.cancel()); el.style.opacity = ""; }
  if (motionOff()) { end.style.opacity = "1"; return; }
  const spring = "cubic-bezier(.2,.9,.3,1.15)", timing = (duration, delay = 0) => ({ duration, delay, easing: spring, fill: "both" });
  pick(".tprev").animate([{ opacity: 0, transform: "translateX(12px) scale(.5)" }, { opacity: .55, transform: "none" }], timing(340, 80));
  pick(".tnext").animate([{ opacity: 0, transform: "translateX(-12px) scale(.5)" }, { opacity: .55, transform: "none" }], timing(340, 150));
  pick(".tplay").animate([
    { opacity: 0, transform: "scale(.5)" },
    { opacity: 1, transform: "none", offset: .3 },
    { opacity: 1, transform: "none", offset: .58 },
    { opacity: 0, transform: "rotate(90deg) scale(.35)", offset: .8 },
    { opacity: 0, transform: "rotate(90deg) scale(.35)" },
  ], { duration: 1000, easing: "ease-in-out", fill: "both" });
  end.animate([
    { opacity: 0, transform: "rotate(-90deg) scale(.35)" },
    { opacity: 0, transform: "rotate(-90deg) scale(.35)", offset: .62 },
    { opacity: 1, transform: "scale(1.15)", offset: .86 },
    { opacity: 1, transform: "none" },
  ], { duration: 1000, easing: "ease-out", fill: "both" });
}
let current = null, toastTimer;
function endToast() {
  clearTimeout(toastTimer);
  current = null;
  notch.classList.remove("toast");
  setTimeout(nextToast, 450);
}
$("notch").querySelector(".toastv").addEventListener("click", event => {
  const copy = event.target.closest(".tcopy");
  if (copy && (copy.scrollHeight > copy.clientHeight || window.getSelection()?.toString())) return;
  if (current?.expand) { endToast(); setOpen(true); holdOpen(4000); return; }
  if (current?.update) window.bridge.installUpdate();
  else if (current?.link) window.bridge.joinMeeting(current.link);
  else if (current?.open) window.bridge.openLink(current.open);
  else if (current?.id) window.bridge.openNotification(current.id);
  endToast();
});
// notification buttons: Open / Reply in app open it (the reply happens in the app), Snooze brings
// the pop-up back in 10 minutes, Dismiss also clears it from the Windows notification centre
const SNOOZE_MS = 10 * 60000;
$("tActs").addEventListener("click", e => {
  const b = e.target.closest("button[data-act]"), t = current;
  if (!b || !t) return;
  e.stopPropagation();
  const act = b.dataset.act;
  if (act === "open" || act === "reply") window.bridge.openNotification(t.id);
  else if (act === "snooze") setTimeout(() => toast({ ...t, app: `${t.app.replace(/ · snoozed$/, "")} · snoozed` }), SNOOZE_MS);
  else if (act === "dismiss") window.bridge.dismissNotification(t.id);
  endToast();
});
const APP_COLORS = { WhatsApp: "#25d366", Discord: "#5865f2", Telegram: "#2aabee", Teams: "#5b5fc7", Outlook: "#0f6cbd", Slack: "#611f69", Chrome: "#4285f4", Edge: "#0c88d8", "Phone Link": "#0067c0" };
// volume / brightness HUD: the notch takes over from the Windows overlay
const HUD_SPEAKER = '<path class="fill" d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/>';
const hudSvg = body => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
// line icons for Islet's own notifications (Lucide shapes), instead of letters and emoji
const NOTE_ICONS = {
  github: hudSvg('<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>'),
  run: hudSvg('<circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4z"/>'),
  pr: hudSvg('<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7M6 9v12M15.5 3.5 13 6l2.5 2.5"/>'),
  deploy: hudSvg('<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/>'),
  batteryLow: hudSvg('<rect x="1.5" y="6" width="17" height="12" rx="2.5"/><path d="M22 10.5v3M10 9v3.5M10 15.2h.01"/>'),
  timer: hudSvg('<path d="M10 2h4M12 14l3-3"/><circle cx="12" cy="14" r="8"/>'),
  calendar: hudSvg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
  camera: hudSvg('<path d="m16 13 5.22 3.48a.5.5 0 0 0 .78-.42V7.87a.5.5 0 0 0-.75-.43L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>'),
  moon: hudSvg('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'),
  update: hudSvg('<circle cx="12" cy="12" r="10"/><path d="m16 12-4-4-4 4M12 16V8"/>'),
  download: hudSvg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>'),
  image: hudSvg('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>'),
  bluetooth: hudSvg('<path d="m7 7 10 10-5 5V2l5 5L7 17"/>'),
  headphones: hudSvg('<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>'),
  mouse: hudSvg('<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 6v4"/>'),
  alert: hudSvg('<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>'),
  passed: hudSvg('<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>'),
  failed: hudSvg('<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>'),
  keyboard: hudSvg('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h1M10 8h1M14 8h1M17 8h1M8 12h1M12 12h1M16 12h1M7 16h10"/>'),
};
const HUD_ICONS = {
  low: hudSvg(HUD_SPEAKER + '<path d="M15.2 9.6a3.4 3.4 0 0 1 0 4.8"/>'),
  high: hudSvg(HUD_SPEAKER + '<path d="M15.2 9.6a3.4 3.4 0 0 1 0 4.8M17.8 7a7 7 0 0 1 0 10"/>'),
  mute: hudSvg(HUD_SPEAKER + '<path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  mic: hudSvg('<rect class="fill" x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M6 11.5a6 6 0 0 0 12 0M12 17.5v3"/>'),
  micOff: hudSvg('<rect class="fill" x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M6 11.5a6 6 0 0 0 12 0M12 17.5v3M4 4l16 16"/>'),
  brightness: hudSvg('<circle cx="12" cy="12" r="3.6"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M6 18l1.4-1.4M16.6 7.4L18 6"/>'),
};
window.bridge.onVolumeHud(h => {
  if (notch.classList.contains("hidden")) return;
  const pct = Math.round(h.level * 100);
  if (h.kind === "mic") { // no level bar: it is only on or off
    toast({ hud: "mic", app: "Microphone", svg: h.muted ? HUD_ICONS.micOff : HUD_ICONS.mic, color: h.muted ? "#5c2323" : "#3a3a3c", title: h.muted ? "Microphone muted" : "Microphone on", ms: 1600 });
    return;
  }
  const icon = h.kind === "brightness" ? HUD_ICONS.brightness : h.muted || pct === 0 ? HUD_ICONS.mute : pct < 40 ? HUD_ICONS.low : HUD_ICONS.high;
  const title = h.kind === "mute" ? (h.muted ? "Muted" : "Unmuted") : h.kind === "brightness" ? `Brightness ${pct}%` : h.muted ? "Muted" : `Volume ${pct}%`;
  toast({ hud: h.kind === "brightness" ? "brightness" : "volume", app: h.kind === "brightness" ? "Display" : "Sound", svg: icon, color: "#3a3a3c", title, bar: h.muted ? 0 : h.level, ms: 1600 });
});
window.bridge.onNotification(n => toast({ ...n, color: APP_COLORS[n.app] }));

// Caps Lock: while it is on, a small arrow sits in the closed pill. It springs in as the pill widens
// to make room, and on the way out it shrinks away first and the pill closes up after it.
let capsOut = null;
window.bridge.onCaps(on => {
  const icon = $("pillCaps");
  capsOut?.cancel();
  capsOut = null;
  if (on) {
    // an SVG has no .hidden property of its own: the attribute is what counts
    const fresh = icon.hasAttribute("hidden");
    icon.removeAttribute("hidden");
    schedulePillFit();
    if (fresh && !motionOff() && !document.hidden) icon.animate([
      { opacity: 0, transform: "translateY(-6px) scale(.3)" },
      { opacity: 1, transform: "translateY(1px) scale(1.18)", offset: .6 },
      { opacity: 1, transform: "none" },
    ], { duration: 460, easing: "cubic-bezier(.2,.9,.3,1.1)" });
  } else if (!icon.hasAttribute("hidden")) {
    const done = () => { icon.setAttribute("hidden", ""); schedulePillFit(); };
    if (motionOff() || document.hidden) { done(); return; } // a hidden page runs animations late
    const out = capsOut = icon.animate([
      { opacity: 1, transform: "none" },
      { opacity: 0, transform: "translateY(5px) scale(.4)" },
    ], { duration: 220, easing: "cubic-bezier(.5,0,.75,.2)", fill: "forwards" });
    out.finished.then(() => { if (capsOut === out) { capsOut = null; done(); out.cancel(); } }, () => {});
  }
});

// battery: tell when the charger goes in or out, and once when it gets low
function battIcon(level, charging) {
  const w = Math.max(1, Math.round(14 * level));
  return `<svg viewBox="0 0 20 10" aria-hidden="true"><rect class="shell" x=".5" y=".5" width="16" height="9" rx="2.5"/><rect class="cap" x="17.5" y="3" width="1.5" height="4" rx=".7"/><rect class="lvl" x="1.5" y="1.5" width="${w}" height="7" rx="1.5"/>${charging ? '<path class="bolt" d="M10.2 .4 5.4 5.8h2.9L7.2 9.6 12 4.2H9.1z"/>' : ""}</svg>`;
}
let battery = null, batteryAvailable = false;
let updateBattery = () => {};
// plug in / unplug: black hole. Only real transitions play (first report just sets the state),
// flaky connectors are debounced, and a new event interrupts whatever is playing
let ac = null, acTimer;
window.bridge.onPower(({ ac: now }) => {
  clearTimeout(acTimer);
  acTimer = setTimeout(() => {
    if (ac === null || now === ac) { ac = now; return; }
    ac = now;
    if (now) plugAt = Date.now();
    if (!batteryAvailable || theme?.powerAnim === false) return;
    if (!theme.topAlwaysOpen && !notch.classList.contains("hidden")) window.BlackHole.play(notch, now ? "on" : "off", battery?.level, { subtle: theme?.powerAnimStyle === "subtle" });
  }, 200);
});
navigator.getBattery?.().then(b => {
  battery = b;
  const show = updateBattery = () => {
    const visible = batteryAvailable && theme.showBattery === true;
    $("batt").hidden = !visible;
    $("pillBatt").hidden = !visible;
    if (!visible) { $("power").textContent = ""; return; }
    const pct = Math.round(b.level * 100);
    for (const el of [$("batt"), $("pillBatt")]) {
      // rebuilt only when it changes: a new icon restarts its glow, and Windows sends time updates often
      const html = `${battIcon(b.level, b.charging)}${pct}%`;
      if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
      el.classList.toggle("charging", b.charging);
      el.classList.toggle("low", !b.charging && b.level <= 0.2);
      el.title = b.charging ? `Charging, ${pct}%` : `Battery ${pct}%`;
    }
    // Windows' own estimate, once it has one (Infinity until then)
    const left = s => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
    const est = b.charging ? b.chargingTime : b.dischargingTime, known = Number.isFinite(est) && est > 0;
    $("power").textContent = b.charging ? (b.level >= 1 ? "Fully charged" : known ? `Full in ${left(est)}` : "Charging") : known ? `${left(est)} left` : "On battery";
  };
  show();
  b.addEventListener("chargingchange", show);
  b.addEventListener("levelchange", show);
  b.addEventListener("chargingtimechange", show);
  b.addEventListener("dischargingtimechange", show);
  // one short pop on plug-in, no loop
  let popTimer;
  b.addEventListener("chargingchange", () => {
    if (!batteryAvailable || !theme.showBattery || !b.charging) return;
    for (const el of [$("batt"), $("pillBatt")]) el.classList.add("plugged");
    clearTimeout(popTimer);
    popTimer = setTimeout(() => { for (const el of [$("batt"), $("pillBatt")]) el.classList.remove("plugged"); }, 700);
  });
  let warned = false;
  const pct = () => `${Math.round(b.level * 100)}%`;
  b.addEventListener("levelchange", () => {
    if (batteryAvailable && theme.showBattery && !b.charging && b.level <= 0.2 && !warned) { warned = true; toast({ app: "Battery", svg: NOTE_ICONS.batteryLow, color: "#d1453b", title: "Battery low", body: `${pct()} left. Plug in soon.` }); }
    if (b.level > 0.25) warned = false;
  });
});

// ---- timer + calendar ----
let timerTotal = 0; // length of the running timer, for the focus bar
window.bridge.onTimer(end => { timerTotal = end ? Math.max(0, end - Date.now()) : 0; timerEnd = end; render(); });
// a Pomodoro focus round is running: results stay in the pill instead of opening the notch
const focusing = (now = Date.now()) => timerEnd > now && /focus/i.test(timerLabel);
// a focus phase that ends (Pomodoro moves on to a break, or a focus timer runs out) grows the pet's plant
let plantUntil = 0, plantedEnd = 0; // plantedEnd: the timer that already grew one
const PLANT_MS = 10000;
// key: the finished phase's id from main, so each focus round grows exactly one (#199)
function growPlant(key) {
  if (key === plantedEnd) return;
  plantedEnd = key;
  const today = new Date().toDateString();
  let n = 0;
  try { const p = JSON.parse(localStorage.getItem("petPlant") || "{}"); n = p.day === today ? p.n : 0; } catch {}
  n = Math.min(n + 1, 4);
  try { localStorage.setItem("petPlant", JSON.stringify({ day: today, n })); } catch {}
  for (const p of [$("pillPet"), $("fullPet")]) p.dataset.plant = n;
  plantUntil = Date.now() + PLANT_MS;
  render();
}
window.bridge.onTimerLabel(l => { timerLabel = l || "Sayaç"; });
window.bridge.onStopwatch(t => { stopwatchStart = t || 0; render(); });
let sideLink = null; // the meeting the right-hand text would join
$("side").onclick = () => { if (sideLink) window.bridge.joinMeeting(sideLink); };
window.bridge.onCalendar(ev => { event = ev; render(); });
let eventPeeked = null;

// ---- music ----
$("seekArea").onclick = e => {
  if (!track?.duration) return;
  const r = $("seekArea").getBoundingClientRect();
  const sec = (e.clientX - r.left) / r.width * track.duration;
  window.bridge.seek(sec);
  Object.assign(track, { position: sec, updated: Date.now() });
  render();
};
// ---- keyboard sliders: same bridge calls as the mouse ----
const shownPos = (now = Date.now()) => {
  let pos = track.position;
  if (track.playing) pos += (now - (track.updated || track.at)) / 1000; // Spotify only reports it now and then
  return Math.min(Math.max(pos, 0), track.duration || 0);
};
const canChangeVolume = () => /spotify/i.test(track?.source || ""); // volume is Spotify's own
let seekSend;
$("seekArea").onkeydown = e => {
  if (!track?.duration) return;
  const delta = window.Sliders.sliderDelta(e.key, 5, 30, track.duration);
  if (delta === null) return;
  e.preventDefault();
  const sec = Math.min(Math.max(shownPos() + delta, 0), track.duration);
  Object.assign(track, { position: sec, updated: Date.now() });
  render();
  // each seek starts a PowerShell, so a held key sends only where it ends
  clearTimeout(seekSend);
  seekSend = setTimeout(() => window.bridge.seek(sec), 200);
};
$("volArea").onkeydown = e => {
  if (!canChangeVolume()) return;
  const delta = window.Sliders.sliderDelta(e.key, 0.05, 0.2, 1);
  if (delta === null) return;
  e.preventDefault();
  window.bridge.volume(delta); // the helper keeps it within 0..1
};
$("volArea").onfocus = () => { if (canChangeVolume()) window.bridge.volume(0); }; // reads the current level
$("play").onclick = () => { window.bridge.control("toggle"); if (track) { track.playing = !track.playing; render(); } };
// which way the user skipped, for a few seconds: the cover and title move that way
let skip = { dir: 0, at: 0 };
function skipTo(dir) {
  skip = { dir, at: Date.now() };
  window.bridge.control(dir > 0 ? "next" : "prev");
  if (!motionOff()) $(dir > 0 ? "next" : "prev").querySelector("svg").animate(
    [{ transform: "translateX(0)" }, { transform: `translateX(${dir * 5}px)` }, { transform: "translateX(0)" }],
    { duration: 260, easing: "cubic-bezier(.3,.7,.4,1)" });
}
$("next").onclick = () => skipTo(1);
$("prev").onclick = () => skipTo(-1);
let likeFlashUntil = 0;
$("like").onclick = () => {
  if (!(extras.connected && extras.liked)) likedAt = Date.now(); // liking, not unliking
  if (extras.connected) extras.liked = !extras.liked;
  else likeFlashUntil = Date.now() + 1200; // shortcut mode can't read liked state: just confirm the press
  render();
  window.bridge.like();
};
// scroll over the music side: Spotify's own volume, not the system's
$("music").addEventListener("wheel", e => {
  e.preventDefault();
  if (canChangeVolume()) window.bridge.volume(e.deltaY < 0 ? 0.05 : -0.05);
}, { passive: false });
window.bridge.onVolume(v => { volume = v; volShownUntil = Date.now() + 1500; render(); });
window.bridge.onSpotifyIcon(src => { src ? ($("spIcon").src = src) : $("spIcon").removeAttribute("src"); });
window.bridge.onSpotifyExtras(d => { extras = d; render(); });

let lastSongKey = null, mediaGraceUntil = 0, wasPlaying = null, stopTimer;
window.bridge.onMedia(d => {
  const hadTrack = !!track;
  if (!d.playing || track?.source !== d.source) clearWave();
  track = d.active ? { ...d, at: Date.now() } : null;
  const songKey = track?.title ? JSON.stringify([track.title, track.artist]) : null;
  const changed = songKey && lastSongKey && songKey !== lastSongKey;
  if (songKey) lastSongKey = songKey;
  if (changed || (hadTrack && !track)) mediaGraceUntil = Date.now() + 8000;
  // music that stops says so in the closed notch, once it has stayed stopped for a moment
  // (players report "paused" for an instant between songs)
  if (wasPlaying && (!track || (!track.playing && !changed))) {
    const cover = lastArt, name = wasPlaying;
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => {
      if (track?.playing || notch.classList.contains("open") || notch.classList.contains("hidden")) return;
      toast({ song: true, transport: track ? "paused" : "stopped", icon: cover || undefined, svg: cover ? undefined : MUSIC_SVG, color: "#3a3a3c",
        app: track ? "Duraklatıldı" : "Müzik durdu", title: name.title, body: name.artist || "", ms: 2600, expand: !!track });
    }, 1200);
  }
  if (track?.playing) clearTimeout(stopTimer);
  wasPlaying = track?.playing ? { title: track.title, artist: track.artist } : null;
  // a single browser video has no next / previous track: the buttons skip 10 s in it instead
  // and with neither (Firefox gives no timeline at times) they are switched off
  const label = (id, can, track, seconds) => {
    const b = $(id);
    b.disabled = !!d.active && !can && d.canSeek === false;
    b.title = b.disabled ? "Bu oynatıcı atlamaya izin vermiyor" : can ? track : seconds;
    b.setAttribute("aria-label", b.title);
  };
  label("next", d.canNext !== false, "Sonraki parça", "10 sn ileri");
  label("prev", d.canPrev !== false, "Önceki parça", "10 sn geri");
  const art = track?.art || null;
  const dir = Date.now() - skip.at < 4000 ? skip.dir : 0;
  if (changed) {
    if (dir && !motionOff()) for (const el of [$("title"), $("artist")]) el.animate(
      [{ opacity: 0, transform: `translateX(${dir * 14}px)` }, { opacity: 1, transform: "none" }],
      { duration: 280, easing: "cubic-bezier(.2,.8,.3,1)" });
    // the closed notch grows just enough for the song, like a notification; the whole panel stays shut
    if (d.announce !== false && !notch.classList.contains("open") && !notch.classList.contains("hidden") && document.visibilityState === "visible") {
      toast({ song: true, icon: art || undefined, svg: art ? undefined : MUSIC_SVG, color: "#3a3a3c", app: track.source ? playerName(track.source) : "Şimdi çalıyor",
        title: track.title, body: track.artist || "", ms: 3200, expand: true, dir, from: lastArt && lastArt !== art ? lastArt : undefined });
    }
  }
  if (art !== lastArt) {
    // a song or player without a cover, or nothing playing: don't keep the last cover
    const had = lastArt;
    lastArt = art;
    document.querySelectorAll(".art").forEach(a => {
      if (!art) a.removeAttribute("src");
      else if (had && !a.classList.contains("bg")) swapCover(a, art, dir);
      else a.src = art;
    });
    if (art) accentFrom(art);
    else {
      accentRequest++; // the cover still loading no longer applies
      if (theme.accent === "album") noArtAccent();
    }
  }
  render();
});

const MUSIC_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l11-2v12M9 9l11-2"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>';
function motionOff() {
  return document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;
}
function playerName(source) {
  const s = String(source);
  return /spotify/i.test(s) ? "Spotify" : /chrome/i.test(s) ? "Chrome" : /edge/i.test(s) ? "Edge" : /firefox/i.test(s) ? "Firefox" : "Şimdi çalıyor";
}
// a cover changes like a card being turned: the old one folds away and the new one unfolds.
// Skipping turns it sideways in the direction of the skip; a song that just ended flips it over.
function swapCover(img, src, dir) {
  if (motionOff() || !img.isConnected || img.offsetParent === null) { img.src = src; return; }
  const token = img.dataset.swap = String(Number(img.dataset.swap || 0) + 1);
  img.getAnimations().forEach(a => a.cancel());
  const away = dir ? `perspective(300px) translateX(${-dir * 35}%) rotateY(${dir * 75}deg) scale(.8)` : "perspective(300px) rotateX(-88deg) scale(.9)";
  const back = dir ? `perspective(300px) translateX(${dir * 35}%) rotateY(${-dir * 75}deg) scale(.8)` : "perspective(300px) rotateX(88deg) scale(.9)";
  img.animate([{ transform: "none", opacity: 1 }, { transform: away, opacity: .2 }], { duration: 170, easing: "cubic-bezier(.5,0,.9,.5)", fill: "forwards" })
    .finished.then(async () => {
      if (img.dataset.swap !== token) return;
      img.src = src;
      await img.decode().catch(() => {});
      if (img.dataset.swap !== token) return;
      img.getAnimations().forEach(a => a.cancel());
      img.animate([{ transform: back, opacity: .2 }, { transform: "none", opacity: 1 }], { duration: 300, easing: "cubic-bezier(.2,.9,.3,1.18)" });
    }, () => {});
}

// ---- Tests and builds an agent runs ----
// "running" shows until the result arrives (or 10 minutes pass); a result shows for 8 seconds
const BUILD_SHOW_MS = 8000, BUILD_STALE_MS = 10 * 60000;
let build = null;
window.bridge.onBuild(b => {
  build = { ...b, at: Date.now() };
  if (b.state === "pass") doneAt = Date.now(); // the pet cheers
  if (b.state === "fail") lastToastAt = Date.now(); // the pet startles
  petCue({ running: "testing", pass: "pass", fail: "fail" }[b.state]);
  if (b.state !== "running" && !focusing()) notice(b.project || "Test", b.label, b.state === "pass" ? "Başarılı" : "Başarısız", b.state === "pass" ? "#2f9e5b" : "#c0392b");
  renderBuild(Date.now());
});
function renderBuild(now) {
  const el = $("pillBuild");
  const age = build ? now - build.at : Infinity;
  const on = !!build && age < (build.state === "running" ? BUILD_STALE_MS : BUILD_SHOW_MS);
  // nothing from the agent: a GitHub run, PR check or deploy that's still going takes the spot
  const b = on ? build : ghLive[0] && { state: "running", label: ghLive[0].label, project: ghLive[0].repo };
  el.hidden = !b;
  if (!b) return false;
  el.dataset.state = b.state;
  setText(el.querySelector("b"), b.label);
  el.title = `${b.label}${b.project ? ` in ${b.project}` : ""}`;
  return true;
}

// ---- screen recording (#224): Windows' capture records plus OBS's own status ----
let captures = [], obsRec; // obsRec: undefined = not connected to OBS, null = connected, not recording
let obsAt = 0; // when OBS's duration was read, so the timer keeps running between reads
// connected:false -> back to undefined so Windows capture records show OBS again (#231)
const takeObs = ({ connected, state, at }) => { obsRec = !connected ? undefined : state ? { ...state } : null; obsAt = at || Date.now(); render(); };
window.bridge.onObsRec(takeObs);
const REC_WORD = { rec: "Recording", share: "Sharing", capture: "Capturing" };
function recNow(now) {
  const obsLive = obsRec && { ...obsRec, duration: obsRec.duration + (obsRec.paused ? 0 : now - obsAt) };
  return window.Rec.current(captures, obsRec === undefined ? undefined : obsLive, now);
}
function renderRec(now) {
  const r = recNow(now), pill = $("pillRec"), card = $("recCard");
  pill.hidden = card.hidden = !r;
  if (!r) return false;
  const time = window.Rec.clock(now - r.start), what = `${r.paused ? "Paused" : REC_WORD[r.mode]} · ${r.name}`;
  for (const el of [pill, card]) { el.dataset.mode = r.mode; el.classList.toggle("paused", r.paused); }
  setText(pill.querySelector("b"), time);
  pill.title = what;
  setText($("recTime"), time);
  setText($("recWhat"), r.name);
  card.title = what;
  card.dataset.proc = r.proc;
  $("recPause").hidden = $("recStop").hidden = !r.obs;
  const word = r.paused ? "Resume recording" : "Kaydı duraklat";
  if ($("recPause").title !== word) {
    $("recPause").title = word; $("recPause").setAttribute("aria-label", word);
    $("recPause").querySelector("svg").innerHTML = r.paused ? '<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10-6.5a1 1 0 0 0 0-1.72l-10-6.5A1 1 0 0 0 8 5.5z"/>' : '<rect x="7" y="5" width="3" height="14" rx="1"/><rect x="14" y="5" width="3" height="14" rx="1"/>';
  }
  return true;
}
$("recShow").onclick = e => { e.stopPropagation(); window.bridge.recControl("show", $("recCard").dataset.proc); };
$("recPause").onclick = e => { e.stopPropagation(); window.bridge.recControl(obsRec?.paused ? "resume" : "pause"); };
$("recStop").onclick = e => { e.stopPropagation(); window.bridge.recControl("stop"); };
window.bridge.obsRec().then(r => { if (r && obsRec === undefined) takeObs(r); }); // current state after a reload (#232)

// ---- developer live activities: GitHub Actions runs, PR checks, deployments (#219) ----
let ghLive = [];
const GH_ICON = { run: NOTE_ICONS.run, pr: NOTE_ICONS.pr, deploy: NOTE_ICONS.deploy };
const GH_WORD = { pass: "passed", fail: "failed", cancel: "cancelled", skip: "skipped" };
window.bridge.onGhLive(({ live, finished }) => {
  ghLive = live;
  if (!dndOn && !focusing()) for (const a of finished.filter(x => x.state !== "skip").slice(0, 3)) {
    const ok = a.state === "pass";
    toast({ app: "GitHub", svg: a.kind === "run" && ok ? NOTE_ICONS.passed : a.kind === "run" && a.state === "fail" ? NOTE_ICONS.failed : GH_ICON[a.kind] || NOTE_ICONS.github, color: ok ? "#1f883d" : a.state === "fail" ? "#cf222e" : "#57606a",
      title: a.kind === "pr" ? a.label : `${a.label} ${GH_WORD[a.state]}`, body: `${a.detail ? a.detail + " · " : ""}${a.repo}`, open: a.url, ms: 7000 });
    if (ok) doneAt = Date.now(); else if (a.state === "fail") lastToastAt = Date.now();
    if (ok && (a.kind === "pr" || a.kind === "run")) petCue("ship"); else if (a.state === "fail") petCue("bughunt");
  }
  render();
});

// ---- what an agent is doing right now, in the closed pill ----
// working: its latest action while it's fresh; waiting: "Yanıt bekliyor", and the notch peeks again
// every 90 seconds (3 times at most) until someone answers
const AGENT_FRESH_MS = 60000, NUDGE_MS = 90000, NUDGES = 3;
let nudge = { key: "", at: 0, count: 0 };
function renderAgentNow(now, busy) {
  const el = $("pillAgent");
  const s = sessions.find(x => x.status === "waiting") || sessions.find(x => x.status === "working" && now - x.time < AGENT_FRESH_MS);
  if (s?.status === "waiting") {
    if (nudge.key !== s.key) nudge = { key: s.key, at: now, count: 0 };
    else if (now - nudge.at > NUDGE_MS && nudge.count < NUDGES && !perms.length) {
      nudge.at = now; nudge.count++;
      notice(s.agent === "codex" ? "Codex" : "Claude", s.project, "Yanıt bekliyor");
    }
  } else nudge.key = "";
  el.hidden = !s || busy;
  if (el.hidden) return false;
  const who = s.agent === "codex" ? "Codex" : "Claude";
  el.dataset.status = s.status;
  el.textContent = s.status === "waiting" ? `${who} needs you` : s.actions[0]?.action || `${who} is working`;
  el.title = `${who} · ${s.project}`;
  return true;
}

// ---- Claude ----
const STATUS = { working: "Çalışıyor", waiting: "Yanıt bekliyor", done: "Tamamlandı" };
const keyOf = s => s.key; // agent + full project folder, set in main.js
const shown = () => sessions.find(s => keyOf(s) === pinned)
  // nothing picked: whoever needs you, else the most recent
  || sessions.find(s => s.status === "waiting") || sessions[0];
let prevStatus = {}, prevAction = "";
window.bridge.onClaude(list => {
  for (const s of list) {
    const was = prevStatus[keyOf(s)];
    if (was && was !== s.status && (s.status === "waiting" || s.status === "done")) {
      if (pinned && pinned !== keyOf(s) && s.status === "waiting") pinned = null; // jump to the one asking
      notice(s.agent === "codex" ? "Codex" : "Claude", s.project, STATUS[s.status]);
      if (s.status === "done") doneAt = Date.now();
    }
    if (was && was !== "working" && s.status === "working") petCue("typing"); // an agent picked up a task
    prevStatus[keyOf(s)] = s.status;
  }
  sessions = list;
  renderClaude();
});
function renderClaude() {
  const s = shown();
  notch.dataset.claude = s?.status || "";
  $("cProject").textContent = s ? s.project : "Claude";
  $("cProject").disabled = !s?.cwd;
  // name the agent once both are around (or always for Codex)
  const named = s && sessions.some(x => x.agent === "codex");
  $("cStatus").textContent = s ? `${named ? (s.agent === "codex" ? "Codex · " : "Claude · ") : ""}${STATUS[s.status]}` : "";
  const ol = $("cActions");
  const first = s?.actions[0]?.action || "Henüz etkinlik yok";
  ol.replaceChildren(...(s ? s.actions : [{ action: first }]).map(a => Object.assign(document.createElement("li"), { textContent: a.action })));
  if (first !== prevAction) { prevAction = first; ol.firstChild.classList.add("new"); }
  const box = $("cSessions");
  box.replaceChildren(...(sessions.length > 1 ? sessions : []).map(x => {
    const b = document.createElement("button");
    b.dataset.status = x.status;
    b.setAttribute("aria-pressed", x === s);
    b.dataset.agent = x.agent;
    b.title = `${x.agent === "codex" ? "Codex" : "Claude"} · ${x.cwd || x.project}: ${STATUS[x.status]}`;
    b.append(document.createElement("i"), x.project);
    // first click picks the project, clicking the picked one opens its folder
    b.onclick = () => { if (x === shown() && x.cwd) window.bridge.openProject(x.cwd); else { pinned = keyOf(x); renderClaude(); } };
    return b;
  }));
  $("cSessions").closest(".claude").classList.toggle("multi", sessions.length > 1);
  render();
}
// ---- permission requests from Claude Code hooks: Allow / Deny right here ----
const perms = [];
function showPerm() {
  const p = perms[0];
  notch.classList.toggle("has-perm", !!p);
  $("perm").hidden = !p;
  if (!p) { if (!hovering) setOpen(false); return; }
  pinned = null;
  const agent = p.agent === "codex" ? "Codex" : "Claude";
  $("permTool").textContent = `Allow ${agent} ${p.tool}${p.project ? ` in ${p.project}` : ""}?`;
  $("permDetail").textContent = p.detail;
  $("permDetail").parentElement.scrollTop = 0;
  clearTimeout(hoverTimer);
  if (!notch.classList.contains("hidden")) setOpen(true); // stays open until answered
}
function answerPerm(decision) {
  const p = perms.shift();
  if (p) window.bridge.answerPermission(p.id, decision);
  showPerm();
}
$("permAllow").onclick = () => answerPerm("allow");
$("permDeny").onclick = () => answerPerm("deny");
window.bridge.onPermission(p => { perms.push(p); showPerm(); });
window.bridge.onPermissionGone(id => {
  const i = perms.findIndex(p => p.id === id);
  if (i >= 0) { perms.splice(i, 1); showPerm(); }
});

$("cProject").onclick =() => { const s = shown(); if (s?.cwd) window.bridge.openProject(s.cwd); };

// nothing playing: the wallpaper's colour, else the default grey
function noArtAccent() {
  if (theme.wallpaper) accentFrom(theme.wallpaper);
  else document.documentElement.style.removeProperty("--accent");
}
// tint the notch with the album art's dominant colour
let waveAccent = "#a1a1aa";
function setAccent(value) {
  waveAccent = value || "#a1a1aa";
  if (value) document.documentElement.style.setProperty("--accent", value);
  else document.documentElement.style.removeProperty("--accent");
  wakeWave();
}
let accentRequest = 0; // only the newest cover may set it
function accentFrom(src) {
  const mine = ++accentRequest;
  if (theme.accent !== "album") return; // a fixed accent from settings wins
  const img = new Image();
  img.onload = () => {
    if (mine !== accentRequest || theme.accent !== "album") return; // changed while it loaded
    const c = document.createElement("canvas"); c.width = c.height = 16;
    const x = c.getContext("2d"); x.drawImage(img, 0, 0, 16, 16);
    const d = x.getImageData(0, 0, 16, 16).data;
    let best = [200, 200, 200], score = -1;
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const s = (mx - mn) * (mx / 255);
      if (s > score) { score = s; best = [r, g, b]; }
    }
    const k = 200 / Math.max(...best, 1);
    const [r, g, b] = best.map(v => Math.min(255, Math.round(v * Math.max(1, k))));
    setAccent(`rgb(${r},${g},${b})`);
  };
  img.src = src;
}

let lyricLines = null, lyricNow = "";
window.bridge.onLyrics(l => { lyricLines = l; lyricNow = ""; render(); });

// sets text only when it differs, so a twice-a-second refresh doesn't relayout an idle notch
const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };
function rendererVisible() { return !document.hidden && !notch.classList.contains("hidden"); }
function render() {
  if (!rendererVisible()) return;
  const now = Date.now();
  // time column: clock, and under it the date, or the volume right after a scroll
  const d = new Date(), date = $("date");
  const showVol = now < volShownUntil && volume !== null;
  setText($("clock"), d.toLocaleTimeString("tr-TR", { hour: "numeric", minute: "2-digit" }));
  setText($("rowTime"), $("clock").textContent); // stands in for the music bars while no song plays
  setText($("pillTime"), $("clock").textContent);
  if (notch.classList.contains("open")) drawOverview();
  setText(date, showVol ? `Ses %${Math.round(volume * 100)}` : d.toLocaleDateString("tr-TR", { weekday: "short", day: "numeric", month: "short" }));
  date.classList.toggle("vol", showVol);

  if (track) {
    setText($("title"), track.title || "Unknown");
    setText($("artist"), track.artist || "");
    const pos = shownPos(now);
    setText($("pos"), fmt(pos)); setText($("dur"), fmt(track.duration || 0));
    $("prog").style.width = (track.duration ? pos / track.duration * 100 : 0) + "%";
    // current lyric line (slightly early so it lands with the singing)
    if (lyricLines) {
      let cur = null;
      for (const l of lyricLines) { if (l.t <= pos + 0.3) cur = l; else break; }
      lyricNow = cur ? (cur.line || "♪") : "";
    }
  } else {
    setText($("title"), "Şu anda müzik çalmıyor");
    setText($("artist"), "Müziği burada görmek için Spotify’da veya tarayıcıda bir parça aç");
    setText($("pos"), "0:00"); setText($("dur"), "0:00");
    $("prog").style.width = "0";
  }
  window.Sliders.syncSeek($("seekArea"), track ? shownPos(now) : 0, track?.duration || 0);
  window.Sliders.syncVolume($("volArea"), volume, canChangeVolume());
  const playing = !!track?.playing;
  $("playIcon").innerHTML = playing ? PAUSE : PLAY;
  $("play").setAttribute("aria-label", playing ? "Duraklat" : "Oynat");

  // like only works for Spotify (its shortcut or Web API)
  $("like").hidden = !track || !/spotify/i.test(track.source || "");
  const likedNow = extras.connected ? !!extras.liked : now < likeFlashUntil;
  $("like").setAttribute("aria-pressed", likedNow);
  $("like").setAttribute("aria-label", extras.connected ? (extras.liked ? "Remove from Liked Songs" : "Beğenilen Şarkılar’a ekle") : "Like or unlike in Spotify");
  $("like").title = extras.connected ? "" : "Like / unlike (sends Alt+Shift+B to Spotify)";
  // lyrics win over "up next" when the song has them; a song without any says so once the lookup is done
  const lyricShown = !!(lyricLines && track), noLyrics = lyricLines === false && !!track && !extras.next;
  setText($("upnext"), lyricShown ? lyricNow : extras.next ? `Up next: ${extras.next.title} · ${extras.next.artist}` : noLyrics ? "No synced lyrics for this song" : "");
  $("upnext").classList.toggle("lyric", lyricShown);
  $("upnext").classList.toggle("none", noLyrics);

  // right of the controls + pill chip: running timer beats the next meeting
  let side = "", chip = "", soon = false, joinable = null;
  if (timerEnd > now) {
    side = chip = `${timerLabel} ${fmt((timerEnd - now) / 1000)}`;
    soon = true;
  } else if (timerEnd && timerEnd <= now) {
    timerEnd = 0; // only the display; main announces the finish (timerDone / focusEvent)
  }
  // a running stopwatch counts up when no timer is on
  if (!side && stopwatchStart) {
    side = chip = `⏱ ${fmt((now - stopwatchStart) / 1000)}`;
    soon = true;
  }
  // then a download in progress
  if (!side && dls.length) {
    const d = dls[0], mb = d.bytes / 1048576;
    side = `↓ ${d.name} ${mb >= 1 ? mb.toFixed(1) + " MB" : Math.round(d.bytes / 1024) + " KB"}${dls.length > 1 ? ` +${dls.length - 1}` : ""}`;
    chip = `↓ ${mb.toFixed(0)} MB`;
    soon = true;
  }
  if (!side && event) {
    const mins = Math.round((event.start - now) / 60000);
    if (mins < -5) event = null;
    else {
      const when = mins <= 0 ? "now" : mins < 60 ? `in ${mins}m` : new Date(event.start).toLocaleTimeString("tr-TR", { hour: "numeric", minute: "2-digit" });
      side = `${event.title} ${when}`;
      if (event.link && mins <= 10) { joinable = event.link; side = `Join ${when}`; } // the Join link appears 10 minutes ahead
      soon = mins <= 15;
      if (soon) chip = `${event.title} ${when}`;
      if (mins <= 5 && eventPeeked !== event.start) { eventPeeked = event.start; toast({ app: "Calendar", svg: NOTE_ICONS.calendar, color: "#e8453c", title: event.title, body: mins <= 0 ? "Starting now" : `Starts in ${mins} min`, link: event.link && mins <= 10 ? event.link : undefined }); }
    }
  }
  // nothing else to say: the weather
  if (!side && wx) side = wx.error ? "" : `${wx.icon} ${wx.temp}°${wx.unit}`;
  setText($("side"), side);
  $("side").title = joinable ? `Join ${event.title}` : wx && !wx.error ? `${wx.label}, ${wx.temp}°${wx.unit} in ${wx.place}` : wx?.error || "";
  $("side").classList.toggle("soon", soon);
  $("side").classList.toggle("join", !!joinable);
  sideLink = joinable;
  setText($("pillChip"), chip);
  // focus round: a thin bar along the bottom of the pill fills up as the round goes
  notch.classList.toggle("focusing", focusing(now));
  if (focusing(now) && timerTotal) notch.style.setProperty("--focus-p", `${Math.min(100, 100 * (1 - (timerEnd - now) / timerTotal)).toFixed(2)}%`);
  const recOn = renderRec(now), building = renderBuild(now), agentNow = renderAgentNow(now, !!chip || building || recOn);
  notch.classList.toggle("wide", !!chip || building || agentNow || recOn);

  const s = shown();
  if (s) {
    setText($("cAgo"), ago(now - s.time));
    notch.classList.toggle("live", now - s.time < 60000);
  }

  // idle: nothing playing, Claude quiet, nothing to show -> a thin line (if enabled)
  const busy = notch.dataset.clock !== "bottom" || !$("pillBatt").hidden || track?.playing || chip || (s && (now - s.time < 60000 || s.status === "waiting"))
    || notch.classList.contains("talking") || notch.classList.contains("bh") || $("pillPriv").childElementCount || !$("pillMoon").hasAttribute("hidden");
  notch.classList.toggle("quiet", !busy); // plain black pill, just the dot
  notch.classList.toggle("playing", !!track?.playing);
  notch.classList.toggle("eq", !!track?.playing && now - loudAt < 3000); // the little equalizer shows only while sound comes out
  notch.classList.toggle("idle", !theme.topAlwaysOpen && theme.idleHide && !busy && now >= mediaGraceUntil);
  updatePet(now, busy);
  schedulePillFit();
}
// the pet: its mood follows music, the focus timer, pop-ups, a low battery, and how long nothing has happened
function updatePet(now, busy) {
  const pets = [$("pillPet"), $("fullPet")];
  for (const p of pets) p.hidden = theme.pet === false;
  if (theme.pet === false) return;
  if (busy) quietSince = 0; else if (!quietSince) quietSince = now;
  // agents: one asking for you beats one working; a "working" session that went quiet over 2 minutes ago doesn't count
  const agent = sessions.some(x => x.status === "waiting") ? "waiting" : sessions.some(x => x.status === "working" && now - x.time < 120000) ? "working" : "";
  const mood = window.Pet.pick({ now, battery, toastAt: lastToastAt, timerEnd, timerLabel, playing: !!track?.playing, quietSince, agent, plantUntil, app: fgApp,
    likedAt, doneAt, plugAt, openedAt, meetingAt: event?.start || 0, dnd: dndOn, hour: new Date(now).getHours(),
    tempC: wx && !wx.error ? (wx.unit === "F" ? (wx.temp - 32) * 5 / 9 : wx.temp) : NaN });
  window.Pet.paint(pets, mood, theme.petPack);
  petShow(now, mood, busy);
  // hello once the name has arrived; then a word on each new mood (not the 4-second pop-up startle), or a chat after a quiet spell
  if (!saidMood) { if (theme.name !== undefined) { saidMood = mood; petSay(mood, true); } }
  else if (mood !== saidMood && mood !== "alert" && mood !== "hello") { saidMood = mood; petSay(mood); } // a startle or a hello on opening is too brief for words
  else if (now - lastSaid > CHAT_EVERY && !notch.classList.contains("open")) petSay(mood);
}
// ---- Clawd's stage shows: the closed pill grows into a stage (CSS .showtime, 340x78) and a big sprite-sheet pet acts a scene ----
// Each scene builds keyframes with k(t, x, y, opts): t 0..1, x/y = the sprite's top-left in the stage; opts: f facing (sticks
// until changed), sq "land" / "lift" squash-stretch, e easing into the next key. Moods pick the sprite row (pet.js MOOD_ROW):
// code = running, dance = jumping, alert = waving, sick = failed. fx: [t, kind, count] particles (spark, dust, zz, drop).
const SW = 56, SH = 60, STAGE_W = 340, STAGE_H = 78;
const FLOOR = STAGE_H - SH - 2, BELOW = STAGE_H + 4, C = STAGE_W / 2 - SW / 2, OUT_L = -SW - 8, OUT_R = STAGE_W + 8;
const SQ = { land: [1.2, .8], lift: [.86, 1.14], crouch: [1.12, .86], settle: [.96, 1.04], flat: [1.5, .12] };
const k = (t, x, y, o = {}) => ({ t, x, y, ...o });
// a jump: crouch (anticipation), stretch up, hang, squash on landing, overshoot and settle
const hop = (t, x, h, gap = .04) => [k(t - gap * 1.6, x, FLOOR, { e: "ease-out" }), k(t - gap * 1.1, x, FLOOR, { sq: "crouch", e: "cubic-bezier(.3,.6,.5,1)" }), k(t - gap * .6, x, FLOOR - h * .5, { sq: "lift", e: "cubic-bezier(.2,.6,.4,1)" }),
  k(t, x, FLOOR - h, { e: "cubic-bezier(.6,0,.8,.5)" }), k(t + gap, x, FLOOR, { sq: "land", e: "ease-out" }), k(t + gap * 1.4, x, FLOOR, { sq: "settle" }), k(t + gap * 1.8, x, FLOOR)];
const SCENES = {
  // runs in, skids to a stop, one happy hop, runs off
  run: () => ({ ms: 4600, path: [k(0, OUT_L, FLOOR, { f: 1 }), k(.34, C, FLOOR, { e: "cubic-bezier(.2,.7,.3,1)" }), k(.38, C, FLOOR, { sq: "land" }), k(.42, C, FLOOR), ...hop(.52, C, 16), k(.64, C, FLOOR, { e: "ease-in" }), k(1, OUT_R, FLOOR)],
    moods: [[0, "code"], [.36, "idle"], [.46, "dance"], [.64, "code"]], fx: [[.36, "dust", 6], [.56, "dust", 5]] }),
  // rises out of the bottom edge at the right, looks left, looks right, ducks back down
  peek: () => ({ ms: 5200, path: [k(0, STAGE_W * .66, BELOW, { f: 1, e: "cubic-bezier(.2,.9,.3,1.2)" }), k(.14, STAGE_W * .66, FLOOR + 22), k(.3, STAGE_W * .66, FLOOR + 22, { f: -1 }), k(.32, STAGE_W * .66, FLOOR + 20),
    k(.5, STAGE_W * .66, FLOOR + 20, { f: 1 }), k(.52, STAGE_W * .66, FLOOR + 22), k(.62, STAGE_W * .66, FLOOR + 6, { sq: "lift" }), k(.7, STAGE_W * .66, FLOOR + 6), k(.82, STAGE_W * .66, FLOOR + 8, { e: "ease-in" }), k(1, STAGE_W * .66, BELOW)],
    moods: [[0, "idle"], [.6, "alert"], [.8, "idle"]] }),
  // agent finished: runs in, two big jumps with sparkles, runs off
  victory: () => ({ ms: 5600, path: [k(0, OUT_L, FLOOR, { f: 1 }), k(.26, C, FLOOR, { e: "cubic-bezier(.2,.7,.3,1)" }), k(.29, C, FLOOR, { sq: "land" }), ...hop(.38, C, 22, .05), ...hop(.56, C, 22, .05), k(.7, C, FLOOR, { e: "ease-in" }), k(1, OUT_R, FLOOR)],
    moods: [[0, "code"], [.29, "happy"], [.7, "code"]], fx: [[.28, "dust", 6], [.38, "spark", 14], [.43, "dust", 5], [.56, "spark", 14], [.61, "dust", 5]] }),
  // agent needs you: pops up in the middle and waves
  wave: () => ({ ms: 5200, path: [k(0, C, BELOW, { f: 1, e: "cubic-bezier(.2,.9,.3,1.3)" }), k(.12, C, FLOOR), k(.15, C, FLOOR, { sq: "land" }), k(.18, C, FLOOR), k(.86, C, FLOOR, { sq: "lift", e: "ease-in" }), k(1, C, BELOW)],
    moods: [[0, "alert"]] }),
  // music: shuffles left and right with hops, then leaves
  dance: () => ({ ms: 7000, path: [k(0, OUT_L, FLOOR, { f: 1 }), k(.14, STAGE_W * .2, FLOOR), ...hop(.22, STAGE_W * .2, 10), k(.34, STAGE_W * .55, FLOOR, { f: 1 }), ...hop(.42, STAGE_W * .55, 10),
    k(.5, STAGE_W * .55, FLOOR, { f: -1 }), k(.58, STAGE_W * .3, FLOOR), ...hop(.66, STAGE_W * .3, 12), k(.74, STAGE_W * .3, FLOOR, { f: 1 }), k(1, OUT_R, FLOOR)],
    moods: [[0, "code"], [.14, "dance"], [.74, "code"]], fx: [[.26, "dust", 4], [.46, "dust", 4], [.7, "dust", 4]] }),
  // late night: plods to the middle, settles down, sleeps with drifting z's, sinks away
  sleep: () => ({ ms: 9000, path: [k(0, OUT_L, FLOOR, { f: 1 }), k(.3, C, FLOOR, { e: "ease-out" }), k(.36, C, FLOOR + 4, { sq: "land" }), k(.4, C, FLOOR + 6), k(.86, C, FLOOR + 6, { e: "ease-in" }), k(1, C, BELOW)],
    moods: [[0, "idle"], [.36, "sleep"]], fx: [[.42, "zz", 1], [.52, "zz", 1], [.62, "zz", 1], [.72, "zz", 1]] }),
  // low battery: drags itself across, sagging, with a sweat drop
  tired: () => ({ ms: 8000, path: [k(0, OUT_L, FLOOR + 4, { f: 1 }), k(.2, STAGE_W * .25, FLOOR + 6, { sq: "land" }), k(.3, STAGE_W * .32, FLOOR + 4), k(.45, STAGE_W * .5, FLOOR + 7, { sq: "land" }),
    k(.55, STAGE_W * .55, FLOOR + 4), k(.72, STAGE_W * .75, FLOOR + 7, { sq: "land" }), k(.8, STAGE_W * .78, FLOOR + 4), k(1, OUT_R, FLOOR + 5)],
    moods: [[0, "sick"]], fx: [[.25, "drop", 1], [.6, "drop", 1]] }),
  // plugged in: zooms across leaving a green streak
  zoom: () => ({ ms: 1500, path: [k(0, OUT_L - 60, FLOOR, { f: 1, sq: "lift" }), k(1, OUT_R + 60, FLOOR, { sq: "lift" })], moods: [[0, "code"]], cls: "trail", fx: [[.45, "dust", 8]] }),
  // focus done: carries the plant in, shows it off, carries it off
  carry: () => ({ ms: 6000, path: [k(0, OUT_L - 10, FLOOR, { f: 1 }), k(.38, C, FLOOR, { e: "cubic-bezier(.2,.7,.3,1)" }), k(.41, C, FLOOR, { sq: "land" }), ...hop(.52, C, 12), k(.66, C, FLOOR, { e: "ease-in" }), k(1, OUT_R + 10, FLOOR)],
    moods: [[0, "code"], [.41, "plant"], [.66, "code"]], cls: "carry", fx: [[.52, "spark", 10], [.56, "dust", 5]] }),
  // notch closed: springs up from below and leaps out through the top
  jumpout: () => ({ ms: 1500, path: [k(0, C, BELOW, { f: 1, e: "cubic-bezier(.2,.9,.3,1)" }), k(.3, C, FLOOR), k(.38, C, FLOOR + 4, { sq: "land" }), k(.46, C, FLOOR + 2, { sq: "lift", e: "cubic-bezier(.3,.7,.6,1)" }), k(1, C, -SH - 10, { sq: "lift" })],
    moods: [[0, "dance"]], fx: [[.44, "dust", 6]] }),
};
// ---- coding scenes: played by agent and build events (petCue), not by moods ----
const shake = (t, x, n = 6, w = 4, step = .015) => Array.from({ length: n }, (_, i) => k(t + i * step, x + (i % 2 ? w : -w), FLOOR));
Object.assign(SCENES, {
  // an agent starts working: Clawd sits down at a laptop and types, code flying up
  typing: () => ({ ms: 6500, path: [k(0, C, FLOOR, { f: 1, sq: "lift" }), k(.06, C, FLOOR, { sq: "land" }), k(.1, C, FLOOR), k(.9, C, FLOOR), k(1, C, FLOOR, { sq: "lift" })],
    moods: [[0, "work"]], cls: "laptop", fx: [.12, .22, .32, .42, .52, .62, .72, .82].map(t => [t, "code", 1]) }),
  // the agent is still busy: Clawd paces, stops to think, paces back
  thinking: () => ({ ms: 7000, path: [k(0, STAGE_W * .25, FLOOR, { f: 1 }), k(.25, STAGE_W * .6, FLOOR, { e: "ease-in-out" }), k(.3, STAGE_W * .6, FLOOR), k(.55, STAGE_W * .6, FLOOR, { f: -1 }),
    k(.8, STAGE_W * .25, FLOOR, { e: "ease-in-out" }), k(.85, STAGE_W * .25, FLOOR, { f: 1 }), k(1, STAGE_W * .25, FLOOR)],
    moods: [[0, "code"], [.27, "ask"], [.55, "code"], [.82, "idle"]], fx: [[.32, "dots", 1], [.42, "dots", 1], [.86, "bulb", 1]] }),
  // tests running: running in place, faster and faster, a progress trail of dots
  testing: () => ({ ms: 5000, path: [k(0, C, FLOOR, { f: 1 }), ...Array.from({ length: 10 }, (_, i) => k(.08 + i * .09, C + (i % 2 ? 6 : -6), FLOOR - (i % 2 ? 4 : 0), { e: "ease-in-out" })), k(1, C, FLOOR)],
    moods: [[0, "code"]], fx: [.1, .25, .4, .55, .7, .85].map(t => [t, "dust", 3]) }),
  // tests passed: a big green tick, a jump, green confetti
  pass: () => ({ ms: 4800, path: [k(0, C, FLOOR, { f: 1 }), k(.15, C, FLOOR + 4, { sq: "land" }), ...hop(.3, C, 24, .06), ...hop(.55, C, 14, .05), k(.75, C, FLOOR), k(1, C, FLOOR)],
    moods: [[0, "idle"], [.18, "happy"]], fx: [[.2, "check", 1], [.3, "confetti", 16], [.55, "confetti", 10], [.36, "dust", 5]] }),
  // tests failed: a red cross, Clawd flinches, shakes and slumps, a puff of smoke
  fail: () => ({ ms: 5200, path: [k(0, C, FLOOR, { f: 1 }), k(.12, C, FLOOR, { sq: "lift" }), k(.16, C - 10, FLOOR, { sq: "land" }), ...shake(.2, C - 10, 8, 4),
    k(.36, C - 10, FLOOR), k(.5, C - 10, FLOOR + 6, { sq: "land" }), k(.9, C - 10, FLOOR + 6), k(1, C - 10, FLOOR)],
    moods: [[0, "alert"], [.16, "sick"]], fx: [[.14, "cross", 1], [.3, "smoke", 5], [.55, "smoke", 3]] }),
  // a CI run failed on GitHub: a bug crawls across, Clawd chases it and stomps it
  bughunt: () => ({ ms: 6500, path: [k(0, STAGE_W * .02, FLOOR, { f: 1 }), k(.15, STAGE_W * .1, FLOOR), k(.6, STAGE_W * .66, FLOOR, { e: "ease-in" }), ...hop(.68, STAGE_W * .72, 18, .05), k(.78, STAGE_W * .72, FLOOR + 4, { sq: "land" }),
    k(.85, STAGE_W * .72, FLOOR), ...hop(.92, STAGE_W * .72, 10, .03)],
    moods: [[0, "alert"], [.15, "code"], [.74, "happy"]], fx: [[0, "bug", 1], [.73, "smoke", 6], [.75, "spark", 10]] }),
  // a pull request merged or a CI run passed: a rocket launches, Clawd waves it off
  ship: () => ({ ms: 5500, path: [k(0, OUT_L, FLOOR, { f: 1 }), k(.25, STAGE_W * .3, FLOOR, { e: "cubic-bezier(.2,.7,.3,1)" }), k(.28, STAGE_W * .3, FLOOR, { sq: "land" }), k(.32, STAGE_W * .3, FLOOR),
    ...hop(.75, STAGE_W * .3, 16), k(.85, STAGE_W * .3, FLOOR), k(1, STAGE_W * .3, FLOOR)],
    moods: [[0, "code"], [.28, "alert"], [.7, "happy"]], fx: [[.3, "rocket", 1], [.32, "smoke", 6], [.7, "confetti", 12]] }),
});
// coding events wait for the pill to close (a peek or a toast often shows first), up to 15 s, then play
let cueTimer = 0;
function petCue(name, tries = 30) {
  clearTimeout(cueTimer);
  if (pillClosed() && !notch.classList.contains("showtime")) { if (petScene(name)) showAt = Date.now(); return; }
  if (tries > 0) cueTimer = setTimeout(() => petCue(name, tries - 1), 500);
}
// which scene a new mood plays; any other lively mood gets the plain run
// ---- more scenes: melting in and out of the notch, weather, feelings, and small idle moments ----
const melt = (t, x) => [k(t, x, FLOOR + 30, { f: 1, sq: "flat" }), k(t + .1, x, FLOOR + 8, { sq: "crouch", e: "cubic-bezier(.3,1.4,.5,1)" }), k(t + .16, x, FLOOR, { sq: "lift" }), k(t + .2, x, FLOOR, { sq: "settle" }), k(t + .23, x, FLOOR)];
const sink = (t, x) => [k(t, x, FLOOR, { sq: "settle" }), k(t + .06, x, FLOOR + 2, { sq: "land" }), k(t + .16, x, FLOOR + 30, { sq: "flat", e: "ease-in" })];
Object.assign(SCENES, {
  // oozes up out of the notch's floor like ink, looks around, then melts back into it
  ooze: () => ({ ms: 5000, path: [...melt(0, C), k(.5, C, FLOOR, { f: -1 }), k(.62, C, FLOOR, { f: 1 }), ...sink(.8, C)],
    moods: [[0, "idle"], [.3, "alert"], [.6, "idle"]], fx: [[0, "puddle", 1], [.8, "puddle", 1]] }),
  // cold: shivers in the middle while snow falls
  shiver: () => ({ ms: 6000, path: [...melt(0, C), ...shake(.3, C, 14, 2, .02), ...shake(.6, C, 10, 2, .02), ...sink(.82, C)],
    moods: [[0, "cold"]], fx: [.05, .15, .25, .35, .45, .55, .65, .75].map(t => [t, "snow", 3]) }),
  // hot: drags along under a sun, wiping sweat, sinks into the cool notch
  heat: () => ({ ms: 6500, path: [k(0, OUT_L, FLOOR + 3, { f: 1 }), k(.55, STAGE_W * .5, FLOOR + 3, { e: "ease-out" }), k(.62, STAGE_W * .5, FLOOR + 5, { sq: "land" }), ...sink(.8, STAGE_W * .5)],
    moods: [[0, "hot"]], fx: [[.05, "sun", 1], [.3, "drop", 1], [.5, "drop", 1], [.7, "drop", 1], [.8, "puddle", 1]] }),
  // a meeting soon: rushes back and forth with an alarm clock ringing
  rush: () => ({ ms: 5000, path: [k(0, OUT_L, FLOOR, { f: 1 }), k(.2, STAGE_W * .7, FLOOR), k(.25, STAGE_W * .7, FLOOR, { f: -1, sq: "land" }), k(.45, STAGE_W * .2, FLOOR), k(.5, STAGE_W * .2, FLOOR, { f: 1, sq: "land" }),
    ...shake(.52, STAGE_W * .2, 8, 3), k(.7, STAGE_W * .2, FLOOR), k(1, OUT_R, FLOOR)],
    moods: [[0, "rush"]], fx: [[.05, "alarm", 1], [.5, "alarm", 1]] }),
  // a song you liked: hops with floating hearts
  hearts: () => ({ ms: 5500, path: [...melt(0, C), ...hop(.4, C, 12), ...hop(.6, C, 12), ...sink(.8, C)],
    moods: [[0, "love"]], fx: [[.3, "heart", 3], [.45, "heart", 3], [.65, "heart", 4]] }),
  // focus mode: floats up slowly, glowing, then drifts down
  meditate: () => ({ ms: 8000, path: [...melt(0, C), k(.35, C, FLOOR, { e: "ease-in-out" }), k(.55, C, FLOOR - 10, { e: "ease-in-out" }), k(.75, C, FLOOR), ...sink(.82, C)],
    moods: [[0, "zen"]], cls: "glow", fx: [[.4, "star", 3], [.6, "star", 3]] }),
  // the first open of the day: walks in with a coffee, sips, waves
  morning: () => ({ ms: 6000, path: [k(0, OUT_L, FLOOR, { f: 1 }), k(.35, C, FLOOR, { e: "ease-out" }), k(.4, C, FLOOR, { sq: "settle" }), ...hop(.7, C, 8), k(.8, C, FLOOR), k(1, OUT_R, FLOOR)],
    moods: [[0, "code"], [.36, "hello"], [.8, "code"]], cls: "coffee", fx: [[.45, "steam", 3], [.55, "steam", 3]] }),
  // music: a jam with notes flying out
  jam: () => ({ ms: 6500, path: [...melt(0, STAGE_W * .4), ...hop(.3, STAGE_W * .4, 8, .03), k(.4, STAGE_W * .55, FLOOR, { f: 1 }), ...hop(.5, STAGE_W * .55, 8, .03), k(.6, STAGE_W * .4, FLOOR, { f: -1 }), ...hop(.68, STAGE_W * .4, 8, .03), ...sink(.8, STAGE_W * .4)],
    moods: [[0, "dance"]], fx: [.2, .3, .4, .5, .6, .7].map(t => [t, "note", 2]) }),
  // idle moments: short, quiet, and frequent
  stretch: () => ({ ms: 2600, path: [...melt(0, STAGE_W * .3), k(.3, STAGE_W * .3, FLOOR, { sq: "lift", e: "ease-in-out" }), k(.5, STAGE_W * .3, FLOOR, { sq: "lift" }), k(.6, STAGE_W * .3, FLOOR, { sq: "settle" }), ...sink(.8, STAGE_W * .3)],
    moods: [[0, "idle"]] }),
  lookabout: () => ({ ms: 3200, path: [...melt(0, STAGE_W * .75), k(.3, STAGE_W * .75, FLOOR, { f: -1 }), k(.5, STAGE_W * .75, FLOOR, { f: 1 }), k(.62, STAGE_W * .75, FLOOR, { f: -1 }), ...sink(.8, STAGE_W * .75)],
    moods: [[0, "idle"], [.45, "alert"], [.7, "idle"]] }),
  yawn: () => ({ ms: 3500, path: [...melt(0, STAGE_W * .2), k(.3, STAGE_W * .2, FLOOR, { sq: "lift", e: "ease-in-out" }), k(.55, STAGE_W * .2, FLOOR + 3, { sq: "land" }), ...sink(.8, STAGE_W * .2)],
    moods: [[0, "sleepy"]], fx: [[.4, "zz", 1]] }),
});
// the pill's pet turns to face the cursor while it is over the notch, and back when it leaves
notch.addEventListener("mousemove", e => {
  const pet = $("pillPet"), stage = $("stagePet");
  for (const el of [pet, stage]) if (el && !el.hidden) {
    const r = el.getBoundingClientRect();
    el.style.scale = e.clientX < r.left + r.width / 2 - 4 ? "-1 1" : "";
  }
});
notch.addEventListener("mouseleave", () => { $("pillPet").style.scale = ""; $("stagePet").style.scale = ""; });
// a landing (a "land" squash on the floor) makes the notch itself wobble
function wobble() {
  notch.animate([{ scale: "1 1" }, { scale: "1.015 .94" }, { scale: ".995 1.02" }, { scale: "1 1" }], { duration: 380, easing: "ease-out" });
}
const MOOD_SCENE = { happy: "victory", ask: "wave", dance: "jam", sleep: "sleep", sleepy: "yawn", sick: "tired", charge: "zoom", plant: "carry",
  alert: "ooze", hello: "morning", love: "hearts", cold: "shiver", hot: "heat", rush: "rush", zen: "meditate" };
const IDLE_SCENES = ["stretch", "lookabout", "yawn", "ooze", "peek", "run"], IDLE_EVERY = 30000;
const SHOW_EVERY = 90000, ASK_EVERY = 20000, THINK_EVERY = 45000;
let showAt = Date.now() - SHOW_EVERY + 6000, showMood = "", showTimers = [], showAnim = null, shadowAnim = null;
const pillClosed = () => !["open", "toast", "hidden"].some(c => notch.classList.contains(c));
function petScene(name) {
  const make = SCENES[name], stage = $("stagePet"), fx = $("stageFx");
  if (!make || !theme.petPack || theme.pet === false || matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  showTimers.forEach(clearTimeout); showTimers = []; showAnim?.cancel(); shadowAnim?.cancel(); fx.textContent = "";
  const s = make(), shadow = $("stageShadow");
  stage.dataset.mood = ""; // className below drops the mood class, so paint() must set it again
  stage.className = "pet stage custom" + (s.cls ? " " + s.cls : ""); // keep "custom": paint() adds it only when the pet kind changes
  window.Pet.paint([stage], s.moods[0][1], theme.petPack);
  stage.style.opacity = "0";
  notch.classList.add("showtime"); // the notch keeps its size: only the pill's content fades out
  const GROW = 200;
  // scenes are authored on a 340x78 stage with a 56x60 sprite; map them onto the real pill (its width, 30px tall, 26x28 sprite)
  // Clawd never leaves the notch: positions are clamped inside it, and where a scene went off an edge it fades / shrinks instead
  const PW = 22, PH = 24, W = notch.clientWidth, H = notch.clientHeight, PAD = 8;
  const sx0 = (W - PW - 2 * PAD) / (STAGE_W - SW), u = 9 / 22; // a 22px jump in the scene = 9px here, which still fits under the top
  const ground = H - PH - 1;
  const outside = p => p.x < 0 || p.x > STAGE_W - SW || p.y > FLOOR + 30 || p.y < -SH / 2;
  const mx = x => PAD + Math.min(W - PW - 2 * PAD, Math.max(0, x * sx0)), my = y => Math.max(0, Math.min(ground, ground + (y - FLOOR) * u));
  // walking: on every stretch where Clawd moves along the floor, add a step bob (up on each stride) every ~140 ms
  const path = [];
  s.path.forEach((p, i) => {
    path.push(p);
    const n = s.path[i + 1];
    if (!n || p.y !== n.y || Math.abs(n.x - p.x) < 20) return;
    const steps = Math.floor((n.t - p.t) * s.ms / 140);
    for (let j = 1; j < steps; j++) { const f = j / steps; path.push({ t: p.t + (n.t - p.t) * f, x: p.x + (n.x - p.x) * f, y: p.y - (j % 2 ? 5 : 0), sq: j % 2 ? "settle" : "", bob: true }); }
  });
  // lean: tilt toward where Clawd is heading, harder the faster it goes; lean back when it brakes
  const speed = i => { const a = path[i], b = path[i + 1]; return a && b && b.t > a.t ? (b.x - a.x) / ((b.t - a.t) * s.ms) : 0; }; // virtual px per ms
  let face = 1;
  const keys = path.map((p, i) => { if (p.f) face = p.f; const [sx, sy] = SQ[p.sq] || [1, 1], out = outside(p);
    const v = speed(i), braking = Math.abs(v) < Math.abs(speed(i - 1) || 0) * .4;
    const lean = Math.max(-10, Math.min(10, (braking ? -(speed(i - 1) || 0) * 15 : v * 30)));
    return { offset: Math.min(1, Math.max(0, p.t)), easing: p.bob ? "ease-in-out" : p.e || "linear", opacity: out ? 0 : 1,
      transform: `translate(${mx(p.x)}px, ${my(p.y)}px) rotate(${lean}deg) scale(${face * sx * (out ? .6 : 1)}, ${sy * (out ? .6 : 1)})` }; });
  keys.sort((a, b) => a.offset - b.offset);
  // the shadow stays on the floor under Clawd, smaller and fainter the higher it is; gone when Clawd is below the edge
  const shadowKeys = s.path.map(p => { const lift = Math.max(0, FLOOR - p.y), gone = p.y > FLOOR + 12 || p.y < -SH / 2;
    return { offset: Math.min(1, Math.max(0, p.t)), easing: p.e || "linear", transform: `translateX(${mx(p.x) + PW / 2 - 9}px) scaleX(${Math.max(.4, 1 - lift / 30)})`, opacity: gone || outside(p) ? 0 : Math.max(.15, .55 - lift / 50) }; });
  shadowKeys.sort((a, b) => a.offset - b.offset);
  showTimers.push(setTimeout(() => {
    stage.style.opacity = "";
    showAnim = stage.animate(keys, { duration: s.ms, fill: "forwards" });
    shadowAnim = shadow.animate(shadowKeys, { duration: s.ms, fill: "forwards" });
    for (const [t, mood] of s.moods.slice(1)) showTimers.push(setTimeout(() => window.Pet.paint([stage], mood, theme.petPack), s.ms * t));
    for (const [t, kind, n] of s.fx || []) showTimers.push(setTimeout(() => burst(kind, n), s.ms * t));
    for (const p of s.path) if (p.sq === "land" && p.y >= FLOOR) showTimers.push(setTimeout(wobble, s.ms * p.t));
    showTimers.push(setTimeout(() => { notch.classList.remove("showtime"); showAnim?.cancel(); shadowAnim?.cancel(); stage.className = "pet stage custom"; fx.textContent = ""; }, s.ms));
  }, GROW));
  return true;
}
// particles at Clawd's current spot
function burst(kind, n) {
  const stage = $("stagePet"), fx = $("stageFx"), r = stage.getBoundingClientRect(), b = notch.getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i");
    p.className = kind;
    p.textContent = { zz: "z", drop: "💧", code: ["{ }", "</>", ";", "=>", "()", "#", "[ ]", "fn"][Math.floor(Math.random() * 8)], dots: "…", bulb: "💡", check: "✓", cross: "✕", rocket: "🚀", bug: "🐛",
      snow: "❄", sun: "☀", alarm: "⏰", heart: "♥", star: "✦", steam: "~", note: ["♪", "♫", "♩"][i % 3] }[kind] || "";
    if (kind === "snow") { p.style.left = `${Math.random() * notch.clientWidth}px`; p.style.top = "-6px"; fx.append(p); setTimeout(() => p.remove(), 2600); continue; }
    if (kind === "sun") { p.style.left = `${notch.clientWidth - 30}px`; p.style.top = "2px"; fx.append(p); setTimeout(() => p.remove(), 6000); continue; }
    if (kind === "confetti") p.style.background = ["#63d47a", "#ffd60a", "#7cc4ff", "#ff6b8b", "#c9b8ff"][i % 5];
    if (kind === "bug") { // crawls ahead of Clawd and gets caught near the right
      const W = notch.clientWidth;
      p.style.left = "0px"; p.style.top = `${notch.clientHeight - 13}px`;
      p.animate([{ transform: `translateX(${W * .12}px)` }, { transform: `translateX(${W * .45}px)`, offset: .4 }, { transform: `translateX(${W * .7}px)`, offset: .7 }, { transform: `translateX(${W * .7}px) scale(1.3, .2)`, opacity: 0 }],
        { duration: 6500 * .78, fill: "forwards" });
      fx.append(p); setTimeout(() => p.remove(), 6000); continue;
    }
    const cx = r.left - b.left + r.width / 2;
    p.style.left = `${["zz", "drop", "dots", "bulb", "check", "cross", "alarm", "steam"].includes(kind) ? cx + 7 : kind === "code" ? cx - 6 + Math.random() * 12 : cx - 2}px`;
    if (kind === "puddle") { p.style.left = `${cx - 13}px`; p.style.top = `${notch.clientHeight - 5}px`; fx.append(p); setTimeout(() => p.remove(), 1600); continue; }
    p.style.top = `${kind === "dust" || kind === "smoke" ? r.bottom - b.top - 5 : kind === "spark" || kind === "confetti" ? r.top - b.top + r.height * .4 : kind === "rocket" ? notch.clientHeight - 14 : Math.max(1, r.top - b.top)}px`;
    if (kind === "rocket") p.style.left = `${notch.clientWidth * .62}px`;
    if (kind === "dust") p.style.setProperty("--dx", `${(i % 2 ? 1 : -1) * (4 + Math.random() * 8)}px`);
    const a = Math.random() * Math.PI * 2, d = 10 + Math.random() * 14;
    if (kind !== "dust") p.style.setProperty("--dx", `${Math.cos(a) * d}px`); p.style.setProperty("--dy", `${Math.sin(a) * d * .6}px`);
    fx.append(p);
    setTimeout(() => p.remove(), 2000);
  }
}
function petShow(now, mood, busy) {
  if (notch.classList.contains("showtime")) return; // a mood change mid-scene waits for the next tick
  const changed = mood !== showMood; showMood = mood;
  if (!pillClosed()) return;
  let scene = changed ? MOOD_SCENE[mood] : "";
  if (!scene && mood === "ask" && now - showAt > ASK_EVERY) scene = "wave"; // keeps waving until you look
  if (!scene && mood === "code" && now - showAt > THINK_EVERY) scene = "thinking"; // an agent is busy: Clawd thinks along
  if (!scene && now - showAt > (busy ? SHOW_EVERY : IDLE_EVERY)) scene = IDLE_SCENES[Math.floor(Math.random() * IDLE_SCENES.length)];
  if (scene && petScene(scene)) showAt = now;
}
window.bridge.onPetScene?.(name => { if (pillClosed() && petScene(name)) showAt = Date.now(); });
// closed pill: as wide as what it shows, no empty black on either side
let fittedPillWidth = 0, fitPending = false;
function schedulePillFit() {
  if (fitPending || !rendererVisible() || notch.classList.contains("open")) return;
  fitPending = true;
  requestAnimationFrame(() => { fitPending = false; if (rendererVisible()) fitPill(); });
}
function fitPill() {
  const pill = document.querySelector(".pill"), ps = getComputedStyle(pill);
  const items = [...pill.children].filter(el => getComputedStyle(el).display !== "none");
  let w = parseFloat(ps.paddingLeft) + parseFloat(ps.paddingRight) + parseFloat(ps.columnGap) * Math.max(0, items.length - 1);
  for (const el of items) {
    const styles = el.computedStyleMap();
    w += el.offsetWidth ?? (parseFloat(getComputedStyle(el).width) || 0); // an SVG (the moon, Caps Lock) has no offsetWidth
    for (const side of ["margin-left", "margin-right"]) {
      const margin = styles.get(side);
      if (margin?.unit === "px") w += margin.value;
    }
  }
  const next = Math.max(90, Math.ceil(w));
  if (next !== fittedPillWidth) {
    fittedPillWidth = next;
    notch.style.setProperty("--pill-w", `${next}px`);
  }
}
setInterval(() => { if (rendererVisible()) render(); }, 1000);
document.addEventListener("visibilitychange", () => { if (rendererVisible()) { render(); renderAlbum(); wakeWave(); } });
render();

// ---- wave from Spotify's own audio: 24 frequency bands from spotify-audio.ps1 ----
const bars = new Array(24).fill(0);
let levels = null, loudAt = 0; // loudAt: when the audio last moved, so a silent "playing" player shows no bars
function clearWave() { levels = null; loudAt = 0; }
window.bridge.onLevels(l => {
  if (!rendererVisible() || !track?.playing) return;
  levels = l;
  if (l.some(v => v > 8)) loudAt = Date.now();
  wakeWave();
});
document.addEventListener("visibilitychange", () => { if (document.hidden) clearWave(); });

function drawWave(cv, n, gap, accent) {
  const x = cv.getContext("2d"), w = cv.width, h = cv.height, bw = (w - gap * (n - 1)) / n;
  x.clearRect(0, 0, w, h);
  x.fillStyle = accent;
  for (let k = 0; k < n; k++) {
    // average the bands that fall under this bar
    const a = Math.floor(k * bars.length / n), b = Math.floor((k + 1) * bars.length / n);
    let v = 0;
    for (let j = a; j < b; j++) v += bars[j];
    const bh = Math.max(0.1, v / (b - a)) * h;
    x.beginPath(); x.roundRect(k * (bw + gap), (h - bh) / 2, bw, bh, bw / 2); x.fill();
  }
}
// runs only while the bars move; once they settle it stops, and render() / new levels
// start it again. Each canvas is redrawn only when shown and out of date.
const waves = [[$("mini"), 6], [$("wave"), 7]];
let waveRunning = false, waveVersion = 0;
function wakeWave() {
  if (rendererVisible() && !waveRunning) { waveRunning = true; requestAnimationFrame(frame); }
}
let lastWaveFrame = -Infinity;
function frame(now) {
  if (!rendererVisible()) { waveRunning = false; return; }
  if (now - lastWaveFrame < 33) { requestAnimationFrame(frame); return; }
  lastWaveFrame = now;
  const live = !!track?.playing && !!levels;
  let moved = false;
  for (let k = 0; k < bars.length; k++) {
    const target = live ? Math.pow(levels[k] / 255, 1.4) : 0;
    const next = Math.abs(target - bars[k]) < 1e-3 ? target : bars[k] + (target - bars[k]) * 0.35;
    if (next !== bars[k]) { bars[k] = next; moved = true; }
  }
  if (moved) waveVersion++;
  if (!notch.classList.contains("hidden")) {
    const accent = waveAccent;
    for (const [cv, n] of waves) {
      if (cv.drawn === waveVersion && cv.accent === accent) continue;
      if (!cv.offsetWidth) continue;
      drawWave(cv, n, 3, accent);
      cv.drawn = waveVersion; cv.accent = accent;
    }
  }
  if (moved) requestAnimationFrame(frame);
  else waveRunning = false;
}
wakeWave();

new MutationObserver(() => { if (rendererVisible()) wakeWave(); else clearWave(); }).observe(notch, { attributes: true, attributeFilter: ["class"] }); // open / closed / hidden

// ---- right-side shortcuts and device activity ----
const shortcutPages = [
  { title: "Yapay zekâ", actions: [["ChatGPT", "chatgpt"], ["Claude", "claude"]] },
  { title: "Bağlantılar", actions: [["Wi-Fi", "wifi"], ["Bluetooth", "bluetooth"]] },
  { title: "Gizlilik", actions: [["Ayarları aç", "privacy"]] },
];
let shortcutPage = 0, shortcutWheelAt = -Infinity, privacySummary = "";
function drawShortcuts() {
  const page = shortcutPages[shortcutPage];
  setText($("shortcutTitle"), page.title);
  [$("shortcutFirst"), $("shortcutSecond")].forEach((button, index) => {
    const action = page.actions[index];
    button.hidden = !action;
    if (!action) return;
    setText(button.querySelector("span"), action[0]);
    const icon = button.querySelector("img");
    const src = "shortcut-icons/" + action[1] + ".svg";
    if (icon.getAttribute("src") !== src) icon.src = src;
    button.dataset.shortcut = action[1];
    button.onclick = () => window.bridge.notchShortcut(action[1]);
  });
  const info = $("shortcutPrivacy");
  info.hidden = shortcutPage !== 2;
  if (!info.hidden) {
    setText(info, privacySummary || "Etkin kullanım yok");
    info.title = privacySummary;
  }
}
function animateCardSwitch(card, direction) {
  if (document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  card.getAnimations().forEach(animation => animation.cancel());
  card.animate([{ opacity: 0, transform: "translateY(" + direction * 8 + "px)" }, { opacity: 1, transform: "translateY(0)" }],
    { duration: 220, easing: "cubic-bezier(.18,.76,.32,1)" });
}
function stepShortcut(direction) {
  shortcutPage = (shortcutPage + direction + shortcutPages.length) % shortcutPages.length;
  drawShortcuts();
  animateCardSwitch($("notchShortcuts"), direction);
}
$("notchShortcuts").addEventListener("wheel", event => {
  if (!event.deltaY || event.ctrlKey || event.altKey) return;
  event.preventDefault();
  const now = performance.now();
  if (now - shortcutWheelAt < 260) return;
  shortcutWheelAt = now;
  stepShortcut(Math.sign(event.deltaY));
}, { passive: false });
$("notchShortcuts").addEventListener("keydown", event => {
  if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  stepShortcut(event.key === "ArrowRight" ? 1 : -1);
  $("shortcutFirst").focus();
});
drawShortcuts();
// a maximized browser in front: the closed notch gets smaller and drops to the address bar's height,
// so the tab strip under the top edge stays free (not in F11 fullscreen, where the notch hides)
const BROWSERS = /^(chrome|msedge|firefox|brave|opera|vivaldi|waterfox|librewolf|floorp|zen|arc|browser)$/i;
window.bridge.onSystem(d => {
  const inBrowser = BROWSERS.test(d.app || "") && !!d.maxed && !d.fullscreen;
  if (notch.classList.contains("in-browser") !== inBrowser) { notch.classList.toggle("in-browser", inBrowser); sendBox(); }
  if (batteryAvailable !== (d.hasBattery === true)) { batteryAvailable = d.hasBattery === true; updateBattery(); }
  fgApp = d.app || "";
  captures = Array.isArray(d.capture) ? d.capture : [];
  const active = [["mic", "Mikrofon", d.mic], ["cam", "Kamera", d.cam], ["screen", "Ekran kaydı", d.screen]]
    .filter(([, , apps]) => apps?.length);
  const summary = active.map(([, label, apps]) => label + ": " + apps.join(", ")).join(" · ");
  if (summary === privacySummary) return;
  privacySummary = summary;
  $("pillPriv").replaceChildren(...active.map(([cls, label, apps]) => {
    const dot = document.createElement("i");
    dot.className = cls;
    dot.title = label + ": " + apps.join(", ");
    return dot;
  }));
  if (shortcutPage === 2) drawShortcuts();
});
window.bridge.onDndSummary(m => toast({ app: "Rahatsız Etmeyin", svg: NOTE_ICONS.moon, color: "#5e5ce6", title: "While you were away", body: m.text }));

// ---- album view ----
$("artBtn").addEventListener("click", () => { if (track?.art) { $("albumv").hidden = false; renderAlbum(); } });
$("albumv").addEventListener("click", () => { $("albumv").hidden = true; });
// closes with the notch so it doesn't reappear on next hover
new MutationObserver(() => { if (!notch.classList.contains("open")) $("albumv").hidden = true; })
  .observe(notch, { attributes: true, attributeFilter: ["class"] });
function renderAlbum() {
  if ($("albumv").hidden || !track) return;
  $("albumv").querySelectorAll("img").forEach(i => { if (i.src !== track.art) i.src = track.art; });
  setText($("aTitle"), track.title || "");
  setText($("aArtist"), track.artist || "");
  setText($("aLyric"), lyricLines ? lyricNow : lyricLines === false ? "No synced lyrics" : "");
  // Spotify's queue, when the account is connected
  const q = extras.queue || [];
  $("aQueue").hidden = !q.length;
  $("aQueue").replaceChildren(...(q.length ? [Object.assign(document.createElement("small"), { textContent: "Sıradaki parçalar" })] : []),
    ...q.map(s => Object.assign(document.createElement("li"), { textContent: `${s.title} · ${s.artist}` })));
}

// ---- Do Not Disturb ----
window.bridge.onDnd(on => {
  dndOn = !!on;
  $("dndBtn").setAttribute("aria-pressed", on);
  $("dndBtn").title = on ? "Rahatsız Etmeyin açık. Kapatmak için tıkla." : "Rahatsız Etmeyin moduyla bildirim pencerelerini duraklat";
  $("pillMoon").toggleAttribute("hidden", !on); // svg has no .hidden property
});
$("dndBtn").onclick = () => window.bridge.toggleDnd();
function drawHello() {
  const h = new Date().getHours(), part = h < 5 ? "İyi geceler" : h < 12 ? "Günaydın" : h < 17 ? "İyi günler" : "İyi akşamlar";
  $("dashHello").textContent = theme.name ? `${part}, ${theme.name}` : part;
  $("dashDate").textContent = new Date().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" });
}

// ---- tools: one panel at a time, in the tall view with the dock under it ----
let lastWheelChange = -Infinity, overviewIndex = 0;
const overviewCards = () => [
  ["Saat", $("clock").textContent, new Date().toLocaleDateString("tr-TR", { day: "numeric", month: "long" })],
  ["Pil", !$("batt").hidden ? $("batt").textContent : "—", "Güç durumu"],
  ["Müzik", track?.title || "Çalmıyor", track?.artist || "Medya"],
];
function drawOverview() {
  const [title, value, hint] = overviewCards()[overviewIndex];
  $("notchOverview").dataset.card = ["clock", "battery", "media"][overviewIndex];
  setText($("overviewTitle"), title);
  setText($("overviewValue"), value || "—");
  setText($("overviewHint"), hint);
}
notch.addEventListener("wheel", event => {
  if (!notch.classList.contains("open") || !event.deltaY || event.ctrlKey || event.altKey) return;
  if (event.target.closest("input, textarea, select, [contenteditable]")) return;
  if (event.target.closest("#qMixer")) {
    event.preventDefault();
    const items = [...$("qMixer").querySelectorAll("li[data-app]")];
    if (!items.length) return;
    const row = event.target.closest("li[data-app]");
    const current = $("qMixer").querySelector(".wheel-selected") || row;
    const index = Math.max(0, items.indexOf(current));
    const next = items[Math.max(0, Math.min(items.length - 1, index + Math.sign(event.deltaY)))];
    current?.classList.remove("wheel-selected");
    next.classList.add("wheel-selected");
    next.scrollIntoView({ block: "nearest" });
    return;
  }
  const left = event.target.closest("#notchOverview");
  if (!left && !event.target.closest("#music, #dock")) return;
  for (let node = event.target; node && node !== notch; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(node).overflowY)) {
      event.stopPropagation();
      return;
    }
  }
  event.preventDefault();
  event.stopPropagation();
  const now = performance.now();
  if (now - lastWheelChange < 260) return;
  lastWheelChange = now;
  if (left) {
    overviewIndex = (overviewIndex + Math.sign(event.deltaY) + 3) % 3;
    drawOverview();
    animateCardSwitch(left, Math.sign(event.deltaY));
    return;
  }
  const tools = [null, ...[...$("dock").querySelectorAll("[data-panel]")].map(button => button.dataset.panel)];
  const next = (Math.max(0, tools.indexOf(openPanel)) + Math.sign(event.deltaY) + tools.length) % tools.length;
  showPanel(tools[next], false);
}, { capture: true, passive: false });
const PANELS = [...document.querySelectorAll(".panel")].map(p => p.id);
const OPENED = { dashPanel: () => { prefetchQuick(); drawHello(); closeMixer(); }, phonePanel: startPhone, linksPanel: loadLinks, clockPanel: drawClocks, timerPanel: () => { drawTimer(); drawFocusStats(); }, remindPanel: () => window.bridge.reminders().then(drawReminders), colorPanel: drawColors, sysPanel: drawSys, aiPanel: () => { drawAi(); drawLimits(true); }, devPanel: drawDev };
let openPanel = null;
// toggle: a second click on the button that opened it closes it (the dock only switches)
function showPanel(id, toggle = true) {
  if (toggle && id === openPanel) id = null;
  if (openPanel === "phonePanel" && id !== "phonePanel") window.bridge.phoneStop();
  const was = openPanel;
  openPanel = id;
  for (const p of PANELS) { $(p).hidden = p !== id; $(p).classList.remove("leaving"); }
  // tool to tool: the old panel stays a moment and fades out under the new one
  if (was && id && was !== id && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const old = $(was);
    old.hidden = false;
    old.classList.add("leaving");
    setTimeout(() => { if (openPanel !== was) { old.classList.remove("leaving"); old.hidden = true; } }, 150);
  }
  for (const b of document.querySelectorAll("[data-panel]")) b.setAttribute("aria-pressed", b.dataset.panel === id);
  notch.classList.toggle("dash", !!id);
  if (id) OPENED[id]?.();
}

// ---- quick settings: tiles and sliders read from the system when the panel opens ----
let quickBusy = false;
function drawQuick(s) {
  if (!s) return;
  for (const t of $("qTiles").querySelectorAll("[data-q]")) {
    const v = s[t.dataset.q];
    t.disabled = v === null;
    if (v !== undefined) t.setAttribute("aria-pressed", String(!!v));
  }
  const b = $("qBright"), v = $("qVol");
  b.disabled = s.bright === null; if (s.bright !== null && document.activeElement !== b) b.value = s.bright;
  $("qBrightN").textContent = s.bright === null ? "" : Math.round(s.bright);
  v.disabled = s.vol === null; if (s.vol !== null && document.activeElement !== v) v.value = Math.round(s.vol * 100);
  $("qVolN").textContent = s.vol === null ? "" : Math.round(s.vol * 100);
}
const refreshQuick = () => window.bridge.quickGet().then(drawQuick);
const quickDo = (kind, value) => window.bridge.quickSet(kind, value).then(drawQuick);
$("qTiles").onclick = e => {
  const t = e.target.closest("[data-q]");
  if (!t || t.disabled || quickBusy) return;
  const kind = t.dataset.q;
  quickBusy = true;
  quickDo(kind, kind === "airplane" ? t.getAttribute("aria-pressed") !== "true" : undefined).finally(() => { quickBusy = false; });
};
for (const [id, kind, scale] of [["qBright", "bright", 1], ["qVol", "vol", 100]]) {
  let quickTimer;
  $(id).oninput = () => { $(id + "N").textContent = $(id).value; clearTimeout(quickTimer); quickTimer = setTimeout(() => quickDo(kind, $(id).value / scale), 120); };
}
// ---- per-app volume (#223): one row per app with sound, under the volume slider ----
const SPEAKER = '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/>';
const SPEAKER_ON = SPEAKER + '<path d="M16 9a5 5 0 0 1 0 6"/>', SPEAKER_OFF = SPEAKER + '<path d="m22 9-6 6"/><path d="m16 9 6 6"/>';
let mixerSeq = 0;
function drawMixer(list) {
  const ul = $("qMixer");
  if (!list.length) { ul.replaceChildren(Object.assign(document.createElement("li"), { className: "empty", textContent: "Hoparlörü kullanan uygulama yok" })); return; }
  // rows being dragged keep their slider; everything else is rebuilt
  const held = document.activeElement?.closest?.(".qmixer li")?.dataset.app;
  ul.replaceChildren(...list.map(r => {
    if (r.app === held) return ul.querySelector(`li[data-app="${CSS.escape(held)}"]`);
    const li = document.createElement("li"), mute = document.createElement("button"), range = document.createElement("input"), out = document.createElement("output");
    li.dataset.app = r.app;
    li.classList.toggle("active", r.active);
    li.classList.toggle("muted", r.mute);
    mute.type = "button";
    mute.title = r.mute ? `${r.name} sesini aç` : `${r.name} sesini kapat`;
    mute.setAttribute("aria-pressed", r.mute);
    mute.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${r.mute ? SPEAKER_OFF : SPEAKER_ON}</svg>`;
    mute.onclick = () => mixerDo(r.app, "mute", !r.mute);
    Object.assign(range, { type: "range", min: 0, max: 100, value: Math.round(r.vol * 100) });
    range.setAttribute("aria-label", `${r.name} volume`);
    out.textContent = range.value;
    let t;
    range.oninput = () => { out.textContent = range.value; clearTimeout(t); t = setTimeout(() => mixerDo(r.app, "vol", range.value / 100), 120); };
    li.append(Object.assign(document.createElement("b"), { textContent: r.name, title: r.active ? `${r.name} · playing` : r.name }), mute, range, out);
    return li;
  }));
}
function mixerDo(app, kind, value) {
  const seq = ++mixerSeq;
  return (kind ? window.bridge.mixerSet(app, kind, value) : window.bridge.mixerGet()).then(list => { if (seq === mixerSeq) drawMixer(list); });
}
function closeMixer() { $("qMixer").hidden = true; $("qTiles").hidden = false; $("qMixBtn").setAttribute("aria-expanded", false); }
function toggleApplicationMixer() {
  const open = openPanel !== "dashPanel" || $("qMixer").hidden;
  if (openPanel !== "dashPanel") showPanel("dashPanel", false);
  $("qMixer").hidden = !open;
  $("qMixBtn").setAttribute("aria-expanded", open);
  $("qTiles").hidden = open;
  if (open) mixerDo();
}
const appsGrip = $("appsGrip");
let gripStart = null;
appsGrip.onpointerdown = event => {
  if (event.button !== 0) return;
  gripStart = event.screenY;
  appsGrip.setPointerCapture(event.pointerId);
};
appsGrip.onpointermove = event => {
  if (gripStart === null || Math.abs(event.screenY - gripStart) < 14) return;
  gripStart = null;
  toggleApplicationMixer();
};
appsGrip.onpointerup = appsGrip.onpointercancel = () => { gripStart = null; };
appsGrip.onclick = event => { if (event.detail === 0) toggleApplicationMixer(); };
// while it's open, apps that start or stop playing show up within a few seconds
for (const b of document.querySelectorAll("[data-panel]")) b.onclick = () => showPanel(b.dataset.panel, !b.closest(".dock"));
$("dockMore").onclick = () => window.bridge.openSettings();
// panels close with the notch
new MutationObserver(() => { if (!notch.classList.contains("open")) showPanel(null); })
  .observe(notch, { attributes: true, attributeFilter: ["class"] });

// ---- search: Alt+Space opens it; apps, Wi-Fi / Bluetooth, clipboard items and notes ----
let searchHits = [], searchPick = 0, searchSeq = 0;
const SEARCH_GROUPS = { frequent: "Sık kullanılanlar", recent: "Son aramalar" };
const RECENT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
function drawSearch() {
  const typed = $("searchInput").value.trim() !== "";
  $("searchEmpty").hidden = searchHits.length > 0;
  $("searchEmpty").textContent = typed ? "Sonuç bulunamadı" : "Aramak için yaz. Enter açar, ok tuşlarıyla gezinirsin, Esc kapatır.";
  $("searchList").replaceChildren(...searchHits.flatMap((h, i) => {
    // before anything is typed the list has two parts, each with a small heading
    const head = h.group && h.group !== searchHits[i - 1]?.group ? [Object.assign(document.createElement("li"), { className: "search-head", textContent: SEARCH_GROUPS[h.group] })] : [];
    const li = document.createElement("li"), b = document.createElement("button");
    b.className = i === searchPick ? "sel" : "";
    b.setAttribute("role", "option");
    b.setAttribute("aria-selected", i === searchPick);
    if (h.kind === "app" || (h.kind === "file" && h.icon)) {
      const icon = document.createElement("span");
      icon.className = "search-app-icon" + (h.thumb ? " thumb" : "");
      icon.setAttribute("aria-hidden", "true");
      if (h.icon) {
        const image = document.createElement("img");
        image.src = h.icon;
        image.alt = "";
        icon.append(image);
      } else icon.textContent = h.title.trim().slice(0, 1).toLocaleUpperCase("tr-TR");
      b.append(icon);
    } else if (h.kind === "query") {
      const icon = document.createElement("span");
      icon.className = "search-app-icon recent";
      icon.innerHTML = RECENT_SVG;
      b.append(icon);
    }
    const title = document.createElement("span");
    title.className = "search-result-title";
    title.textContent = h.title;
    b.append(title, Object.assign(document.createElement("small"), { textContent: h.sub }));
    b.onclick = () => chooseSearch(i);
    li.append(b);
    return [...head, li];
  }));
}
// the empty box: results opened most often, then the last few searches (a click searches again)
async function searchHome() {
  const home = await window.bridge.searchHome().catch(() => null);
  return [
    ...(home?.frequent || []).map(hit => ({ ...hit, group: "frequent" })),
    ...(home?.queries || []).map(q => ({ id: "query:" + q, title: q, sub: "", kind: "query", group: "recent" })),
  ];
}
async function runSearch() {
  const q = $("searchInput").value, seq = ++searchSeq;
  const hits = q.trim() ? await window.bridge.search(q) : await searchHome();
  if (seq !== searchSeq) return; // a newer keystroke is already searching
  searchHits = hits; searchPick = 0; drawSearch();
  // app logos, and pictures of what is inside for images, videos and PDFs
  const apps = hits.filter(hit => hit.kind === "app" || hit.kind === "file");
  if (!apps.length) return;
  const resolved = await window.bridge.searchIcons(apps.map(hit => hit.id)).catch(() => []);
  if (seq !== searchSeq || openPanel !== "searchPanel") return;
  const logos = new Map(resolved.map(item => [item.id, item]));
  for (const hit of apps) { hit.icon = logos.get(hit.id)?.icon; hit.thumb = !!logos.get(hit.id)?.thumb; }
  if (resolved.some(({ icon }) => icon)) drawSearch();
}
function chooseSearch(i) {
  const h = searchHits[i];
  if (!h) return;
  // one of Islet's own tools: switch to it right here, the notch stays open
  if (h.kind === "query") { $("searchInput").value = h.title; $("searchInput").focus(); runSearch(); return; }
  if (h.id.startsWith("tool:") && PANELS.includes(h.id.slice(5))) {
    window.bridge.searchRun(h.id, $("searchInput").value.trim(), true);
    return showPanel(h.id.slice(5), false);
  }
  window.bridge.searchRun(h.id, $("searchInput").value.trim());
  showPanel(null); setOpen(false, true);
}
$("searchInput").oninput = () => { holdOpen(5000); runSearch(); };
$("searchInput").onkeydown = e => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (searchHits.length) searchPick = (searchPick + (e.key === "ArrowDown" ? 1 : searchHits.length - 1)) % searchHits.length;
    drawSearch();
  } else if (e.key === "Enter") { e.preventDefault(); chooseSearch(searchPick); }
};
window.bridge.onSearch(() => {
  notch.classList.remove("hidden");
  holdOpen(5000);
  setOpen(true);
  if ($("searchPanel").hidden) showPanel("searchPanel");
  $("searchInput").value = ""; searchHits = []; drawSearch(); runSearch();
  $("searchInput").focus();
});
OPENED.searchPanel = () => { holdOpen(5000); $("searchInput").value = ""; searchHits = []; drawSearch(); runSearch(); $("searchInput").focus(); };
window.bridge.onSearchDone(msg => toast({ hud: "search", app: "Ara", svg: hudSvg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), color: "#3a3a3c", title: msg, ms: 1800 }));

let clipItems = [];
function drawClips() {
  const q = $("clipSearch").value.trim().toLowerCase();
  const shown = clipItems.map((c, i) => ({ ...c, i })).filter(c => !q || c.text.toLowerCase().includes(q));
  $("clipEmpty").hidden = clipItems.length > 0;
  $("clipList").replaceChildren(...shown.map(({ text, pin, i }) => {
    const li = document.createElement("li"), b = document.createElement("button");
    const label = (pin ? "📌 " : "") + text;
    b.textContent = label;
    b.title = "Copy again · right-click to " + (pin ? "unpin" : "pin");
    b.onclick = () => { window.bridge.copyClip(i); b.textContent = "Kopyalandı"; setTimeout(() => (b.textContent = label), 900); };
    b.oncontextmenu = e => { e.preventDefault(); window.bridge.pinClip(i); };
    const more = document.createElement("button");
    more.className = "lx clipMore"; more.title = "İşlemler: temizle, dönüştür, biçimlendir"; more.setAttribute("aria-label", "İşlemler");
    more.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3"/><path d="M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9"/></svg>';
    more.onclick = () => toggleClipActs(li, i);
    li.className = "clipRow";
    li.append(b, more);
    return li;
  }));
}
// Clipboard Actions: the wand shows chips for the transforms that fit this item; a chip copies the result
async function toggleClipActs(li, i) {
  const open = li.querySelector(".clipActs");
  document.querySelectorAll("#clipList .clipActs").forEach(x => x.remove());
  if (open) return;
  const acts = await window.bridge.clipActions(i), box = document.createElement("div");
  box.className = "clipActs";
  if (!acts.length) box.append(Object.assign(document.createElement("span"), { textContent: "Uygulanabilecek işlem yok" }));
  box.append(...acts.map(a => {
    const c = document.createElement("button");
    c.textContent = a.label;
    c.onclick = async () => {
      const ok = await window.bridge.runClipAction(i, a.id);
      toast({ hud: "clip", app: "Pano", svg: hudSvg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), color: "#3a3a3c", title: ok ? a.label + ": copied" : "Couldn't " + a.label.toLowerCase(), ms: 1600 });
    };
    return c;
  }));
  li.append(box);
}
window.bridge.onClipboard(list => { clipItems = list; drawClips(); });
$("clipSearch").oninput = drawClips;
$("clipClear").onclick = () => window.bridge.clearClips();

// ---- notes: saved half a second after typing stops ----
let notesSave;
window.bridge.onNotes(t => { if (document.activeElement !== $("notesText")) $("notesText").value = t; });
// a failed save says so and keeps the text in the box; the next edit (or a click on the message) tries again
const saveError = (id, r) => { $(id).hidden = r.ok; if (!r.ok) $(id).textContent = `Kaydedilemedi (${r.error})`; return r.ok; };
async function saveNotesNow() {
  clearTimeout(notesSave);
  saveError("notesErr", await window.bridge.saveNotes($("notesText").value));
}
$("notesText").oninput = () => { clearTimeout(notesSave); notesSave = setTimeout(saveNotesNow, 500); };
$("notesErr").onclick = saveNotesNow;
$("notesClear").onclick = () => { $("notesText").value = ""; saveNotesNow(); };

window.bridge.onShelf(files => {
  $("shelfEmpty").hidden = files.length > 0;
  $("shelfList").replaceChildren(...files.map(f => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.className = "file";
    b.draggable = true;
    b.title = `${f.name}\nDrag out to use it, double-click to show in folder, right-click to resize, convert or compress`;
    if (f.icon) b.append(Object.assign(document.createElement("img"), { src: f.icon, alt: "" }));
    b.append(Object.assign(document.createElement("span"), { textContent: f.name }));
    b.ondragstart = e => { e.preventDefault(); window.bridge.shelfDrag(f.path); };
    b.ondblclick = () => window.bridge.shelfOpen(f.path);
    b.oncontextmenu = e => { e.preventDefault(); window.bridge.shelfMenu(f.path); };
    const x = Object.assign(document.createElement("button"), { className: "x", textContent: "✕", title: `Remove ${f.name} from shelf` });
    x.onclick = () => window.bridge.shelfRemove(f.path);
    li.append(b, x);
    return li;
  }));
});
window.bridge.onShelfAction(d => toast(d.ok
  ? { id: "shelf-" + d.name, app: "Dosya rafı", svg: NOTE_ICONS.image, color: "#30d158", title: d.name, body: `${d.label} done. It's on the shelf, next to the original.` }
  : { id: "shelf-err", app: "Dosya rafı", svg: NOTE_ICONS.alert, color: "#ff453a", title: d.label, body: `Couldn't do that: ${d.error}` }));
$("shelfAddBtn").onclick = () => window.bridge.shelfPick();
// dropping files anywhere on the notch opens it on the shelf and adds them
notch.addEventListener("dragover", e => {
  if (![...e.dataTransfer.types].includes("Files")) return;
  e.preventDefault();
  if (!notch.classList.contains("open")) setOpen(true);
  if ($("shelfPanel").hidden) showPanel("shelfPanel");
  $("shelfPanel").classList.add("dropping");
});
notch.addEventListener("dragleave", e => {
  if (e.relatedTarget && notch.contains(e.relatedTarget)) return;
  $("shelfPanel").classList.remove("dropping");
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => { if (!hovering && !perms.length) setOpen(false); }, 350);
});
notch.addEventListener("drop", e => {
  e.preventDefault();
  $("shelfPanel").classList.remove("dropping");
  if (e.dataTransfer.files.length) window.bridge.shelfAddFiles(e.dataTransfer.files);
});

// ---- weather + downloads ----
window.bridge.onWeather(w => { wx = w; render(); });
window.bridge.onDownloads(list => { dls = list; render(); });
window.bridge.onUpdateReady(v => toast({ update: true, app: "Islet", svg: NOTE_ICONS.update, color: "#30d158", title: `Islet ${v} is ready`, body: "Click to restart and update, or it installs when you quit.", ms: 10000 }));
window.bridge.onDownloadDone(d => toast({ id: d.id, app: "İndirilenler", svg: NOTE_ICONS.download, color: "#0a84ff", title: d.name, body: "İndirildi. Klasörde göstermek için tıkla." }));
window.bridge.onScreenshot(d => toast({ id: d.id, app: "Ekran görüntüsü", svg: NOTE_ICONS.image, color: "#30d158", title: d.name, body: "Rafa eklendi. Sürükleyip çıkarabilir veya klasörde göstermek için tıklayabilirsin." }));

// ---- look ----
let shapeFrame = 0;
window.bridge.onTheme(t => {
  const wasPinnedOpen = theme.topAlwaysOpen;
  theme = t;
  if (theme.topAlwaysOpen && !wasPinnedOpen) {
    window.BlackHole.cancel(notch);
    notch.classList.remove("hidden");
    if (!hovering) setOpen(false, true);
  }
  notch.dataset.clock = t.clockPanel;
  updateBattery();
  // Theme Studio (#222): colour tokens, shape and motion
  if (t.studio) {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(t.studio.tokens)) root.style.setProperty(`--${k}`, v);
    if (notch.dataset.shape !== t.studio.pillShape) {
      window.BlackHole.cancel(notch);
      notch.classList.add("shape-changing");
      notch.dataset.shape = t.studio.pillShape;
      cancelAnimationFrame(shapeFrame);
      shapeFrame = requestAnimationFrame(() => {
        shapeFrame = requestAnimationFrame(() => notch.classList.remove("shape-changing"));
      });
    }
    root.dataset.motion = t.studio.motion;
  }
  if (t.accent !== "album") setAccent(t.accent);
  else if (track?.art) accentFrom(track.art);
  else noArtAccent();
  render();
});

// ---- phone drop ----
async function startPhone() {
  $("phoneMsg").textContent = "Başlatılıyor…"; $("phoneUrl").textContent = ""; $("phoneQr").hidden = true;
  const r = await window.bridge.phoneStart();
  if (openPanel !== "phonePanel") return window.bridge.phoneStop();
  if (r.error) { $("phoneMsg").textContent = r.error; return; }
  $("phoneMsg").textContent = "Bağlanmak için kodu okut";
  $("phoneUrl").textContent = r.url;
  $("phoneQr").src = r.qr; $("phoneQr").hidden = false;
}

// ---- links: saved sites and a web search box ----
let links = [];
const favicon = url => { try { return new URL(url).hostname.replace(/^www\./, "")[0].toUpperCase(); } catch { return "?"; } };
async function loadLinks() { links = await window.bridge.linksGet(); drawLinks(); }
function drawLinks() {
  $("linkList").replaceChildren(...links.map((l, i) => {
    const li = document.createElement("li"), b = document.createElement("button"), x = document.createElement("button");
    b.className = "lk"; b.title = l.url;
    b.append(Object.assign(document.createElement("i"), { textContent: favicon(l.url) }), Object.assign(document.createElement("span"), { textContent: l.title }));
    b.onclick = () => window.bridge.openWebDrawer(l.url);
    x.className = "lx"; x.textContent = "×"; x.title = "Kaldır"; x.setAttribute("aria-label", `${l.title} bağlantısını kaldır`);
    x.onclick = () => saveLinksNow(links.filter((_, k) => k !== i));
    li.append(b, x);
    return li;
  }));
}
$("linkSearch").onsubmit = e => { e.preventDefault(); const q = $("linkQ").value.trim(); if (q) { window.bridge.openLink($("linkEngine").value + encodeURIComponent(q)); $("linkQ").value = ""; } };
// the list and the input change only once the save is on disk
async function saveLinksNow(next) {
  const r = await window.bridge.linksSave(next);
  if (!saveError("linksErr", r)) return false;
  links = r.value; drawLinks(); return true;
}
$("linkAdd").onsubmit = async e => { e.preventDefault(); const url = $("linkUrl").value.trim(); if (!url) return; if (await saveLinksNow([...links, { url }])) $("linkUrl").value = ""; };

// ---- world clock: your time and the cities you add (kept in this window's storage) ----
const CITIES = { "Chennai": "Asia/Kolkata", "Dubai": "Asia/Dubai", "Singapore": "Asia/Singapore", "Tokyo": "Asia/Tokyo", "Sydney": "Australia/Sydney", "London": "Europe/London", "Berlin": "Europe/Berlin", "New York": "America/New_York", "Chicago": "America/Chicago", "San Francisco": "America/Los_Angeles", "São Paulo": "America/Sao_Paulo" };
const loadCities = () => { try { const c = JSON.parse(localStorage.getItem("clocks")); return Array.isArray(c) ? c.filter(n => n in CITIES) : ["London", "New York"]; } catch { return ["London", "New York"]; } };
let cities = loadCities();
const saveCities = () => { try { localStorage.setItem("clocks", JSON.stringify(cities)); } catch {} };
function drawClocks() {
  const now = new Date(), mine = now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  const sel = $("clockAdd");
  if (sel.options.length === 1) sel.append(...Object.keys(CITIES).map(c => new Option(c, c)));
  const offset = tz => { const d = new Date(now.toLocaleString("en-US", { timeZone: tz })), h = Math.round((d - new Date(now.toLocaleString("en-US"))) / 36e5 * 2) / 2; return h === 0 ? "Aynı saat" : `${h > 0 ? "+" : ""}${h}h`; };
  const row = (name, time, sub, tz) => {
    const li = document.createElement("li");
    li.append(Object.assign(document.createElement("b"), { textContent: name }), Object.assign(document.createElement("small"), { textContent: sub }), Object.assign(document.createElement("strong"), { textContent: time }));
    if (tz) { const x = Object.assign(document.createElement("button"), { className: "lx", textContent: "×", title: `Remove ${name}` }); x.onclick = () => { cities = cities.filter(c => c !== name); saveCities(); drawClocks(); }; li.append(x); }
    return li;
  };
  $("clockList").replaceChildren(row("Yerel saat", mine, now.toLocaleDateString("tr-TR", { weekday: "short", day: "numeric", month: "short" })),
    ...cities.map(c => row(c, now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: CITIES[c] }), offset(CITIES[c]), CITIES[c])));
}
$("clockAdd").onchange = e => { const c = e.target.value; if (c && !cities.includes(c)) { cities.push(c); saveCities(); } e.target.value = ""; drawClocks(); };

// ---- timer and focus: the same timers as the tray, plus the stopwatch ----
function drawTimer() {
  const now = Date.now(), left = Math.max(0, (timerEnd - now) / 1000);
  if (timerEnd > now) { $("timerBig").textContent = fmt(left); $("timerWhat").textContent = timerLabel; }
  else if (stopwatchStart) { $("timerBig").textContent = fmt((now - stopwatchStart) / 1000); $("timerWhat").textContent = "Kronometre"; }
  else { $("timerBig").textContent = "0:00"; $("timerWhat").textContent = "Çalışan sayaç yok"; }
  $("timerSub").textContent = timerEnd > now ? "Çalışıyor" : "Süre seç";
  $("swBtn").textContent = stopwatchStart ? "Kronometreyi durdur" : "Kronometre";
}
$("timerChips").onclick = e => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.id === "swBtn") window.bridge.stopwatchToggle();
  else window.bridge.timerStart(b.dataset.min === "pomodoro" ? "pomodoro" : Number(b.dataset.min));
};

// Focus Mode 2.0 (#226): break reminders, the session summary and today's focus time
function drawFocusStats(line) {
  if (line) $("focusStats").textContent = line;
  else window.bridge.focusStats().then(l => { $("focusStats").textContent = l; });
}
let lastPhaseDone = 0;
window.bridge.onTimerDone(e => {
  if (!e || e.id === lastPhaseDone) return;
  lastPhaseDone = e.id;
  if (e.reminder) { toast({ app: "BayhanWinUİ", svg: NOTE_ICONS.timer, color: "#7765ff", title: "Hatırlatıcı", body: e.label }); return; }
  toast({ app: "Sayaç", svg: NOTE_ICONS.timer, color: "#5e5ce6", title: "Süre doldu", body: `${e.label} tamamlandı.` });
});
window.bridge.onFocusEvent(e => {
  if (e.id) { if (e.id === lastPhaseDone) return; lastPhaseDone = e.id; }
  if (e.plant) growPlant(e.id);
  drawFocusStats(e.stats);
  const svg = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/></svg>';
  if (e.kind === "summary") toast({ id: "focus", app: "Odak", svg, color: "#5e5ce6", title: "Odak oturumu tamamlandı", body: `${e.body} ${e.stats}.` });
  else toast({ id: "focus", app: "Odak", svg, color: e.kind === "break" ? "#30d158" : "#5e5ce6", title: e.title, body: e.body });
});

// Dev panel tabs: one section at a time; the last one opens next time
function devTab(name) {
  for (const b of $("devTabs").children) b.setAttribute("aria-selected", b.dataset.tab === name);
  for (const sct of document.querySelectorAll("#devPanel .dsec")) sct.hidden = sct.dataset.tab !== name;
  try { localStorage.setItem("devTab", name); } catch {}
}
$("devTabs").onclick = e => { const b = e.target.closest("button"); if (b) devTab(b.dataset.tab); };
let savedDevTab = "git";
try { savedDevTab = localStorage.getItem("devTab") || "git"; } catch {}
devTab(savedDevTab);

// ---- colour picker: Chromium's EyeDropper samples any pixel on screen ----
let colors = [];
try { colors = window.Colors.addRecent(JSON.parse(localStorage.colors || "[]")); } catch {}
function drawColors() {
  const f = window.Colors.formats(colors[0]);
  $("colorSwatch").style.setProperty("--c", f?.hex || "");
  $("colorCodes").replaceChildren(...(f ? Object.values(f) : []).map(code => {
    const b = Object.assign(document.createElement("button"), { textContent: code, title: "Kopyala" });
    b.onclick = () => { window.bridge.copyText(code); b.textContent = "Kopyalandı"; setTimeout(() => { b.textContent = code; }, 900); };
    return b;
  }));
  $("colorRecent").replaceChildren(...colors.slice(1).map(hex => {
    const b = Object.assign(document.createElement("button"), { title: hex, ariaLabel: hex });
    b.style.setProperty("--c", hex);
    b.onclick = () => pickedColor(hex, false);
    return b;
  }));
}
function pickedColor(hex, copy = true) {
  colors = window.Colors.addRecent(colors, hex);
  try { localStorage.colors = JSON.stringify(colors); } catch {}
  if (copy) window.bridge.copyText(colors[0]);
  drawColors();
}
$("colorPick").hidden = !("EyeDropper" in window);
if ($("colorPick").hidden) $("colorHint").textContent = "Bu sürümde ekrandan renk seçilemiyor.";
$("colorPick").onclick = async () => {
  try { pickedColor((await new EyeDropper().open()).sRGBHex); } catch {} // Esc cancels
};

// ---- system: CPU, memory, disk, battery, Bluetooth batteries, uptime ----
let btDevices = [];
window.bridge.onDevices(list => { btDevices = list || []; });
window.bridge.onDeviceLow(d => toast({ app: "Bluetooth", svg: NOTE_ICONS.batteryLow, color: "#d1453b", title: `${d.name} battery low`, body: `${d.battery}% left. Charge it soon.` }));
// Bluetooth device island: a pop-up when a device connects or disconnects
const btIcon = n => /bud|pod|ear|head|phone|airdopes|buzz|sound|audio|speaker|jbl|sony|wh-|wf-/i.test(n) ? NOTE_ICONS.headphones : /mouse/i.test(n) ? NOTE_ICONS.mouse : /keyboard|keys/i.test(n) ? NOTE_ICONS.keyboard : NOTE_ICONS.bluetooth;
const btBody = b => b == null ? "Connected" : `Connected · ${b}% battery`;
window.bridge.onBtConnect(e => toast(e.type === "connected"
  ? { id: "bt-" + e.name, app: "Bluetooth", svg: btIcon(e.name), color: "#0a84ff", title: e.name, body: btBody(e.battery), ms: 4000 }
  : { id: "bt-" + e.name, app: "Bluetooth", svg: btIcon(e.name), color: "#636366", title: e.name, body: "Bağlantı kesildi", ms: 3000 }));
window.bridge.onBtBattery(d => toast({ id: "bt-" + d.name, app: "Bluetooth", svg: btIcon(d.name), color: "#0a84ff", title: d.name, body: btBody(d.battery), ms: 4000 }));
window.bridge.onAgentUpdate(u => toast({ app: u.name, svg: NOTE_ICONS.update, color: "#6b5bd6", title: `${u.name} ${u.version} is out`, body: `Update with: ${u.update}`, ms: 7000 }));
const gb = n => `${(n / 1024 ** 3).toFixed(1)} GB`;
async function drawSys() {
  const s = await window.bridge.sysStats();
  $("sysCpuName").textContent = `${s.cpuName} · ${s.cores} iş parçacığı`;
  const used = s.mem.total - s.mem.free, up = Math.floor(s.uptime / 3600);
  const m = [["CPU", s.cpu, `${s.cpu}%`], ["Memory", Math.round(100 * used / s.mem.total), `${gb(used)} of ${gb(s.mem.total)}`]];
  if (s.disk) m.push(["Disk", Math.round(100 * (1 - s.disk.free / s.disk.total)), `${gb(s.disk.free)} free`]);
  if (battery) m.push(["Battery", Math.round(battery.level * 100), battery.charging ? "Charging" : "On battery"]);
  for (const d of btDevices) m.push([d.name, d.battery, "Bluetooth"]);
  m.push(["Uptime", null, up >= 24 ? `${Math.floor(up / 24)}d ${up % 24}h` : `${up}h ${Math.floor(s.uptime % 3600 / 60)}m`]);
  $("sysMeters").replaceChildren(...m.map(([name, pct, text]) => {
    const d = document.createElement("div");
    d.append(Object.assign(document.createElement("small"), { textContent: name, title: name }), Object.assign(document.createElement("strong"), { textContent: pct == null ? text : `${pct}%` }));
    if (pct != null) { const bar = document.createElement("i"); bar.style.setProperty("--p", `${pct}%`); d.append(bar, Object.assign(document.createElement("span"), { textContent: text })); }
    return d;
  }));
}

// ---- Dev: git for the project an agent works in, local servers, snippets, clipboard decoding ----
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
function drawDev() { drawGit(); drawPorts(); drawSnippets(); drawDecode(); }
async function drawGit() {
  // the project of the session shown in the pill, else the newest one with a folder
  const s = [shown(), ...sessions].find(x => x?.cwd);
  const g = s ? await window.bridge.devGit(s.cwd) : null;
  $("gitRepo").textContent = g ? g.repo : "";
  if (!g) {
    $("gitLine").textContent = s ? "Git deposu bulunamadı" : "Git durumunu görmek için projede Claude Code’u veya Codex’i başlat";
    $("gitFiles").replaceChildren(); $("tabGitN").textContent = "";
    return;
  }
  const sync = [g.ahead ? `↑${g.ahead}` : "", g.behind ? `↓${g.behind}` : ""].filter(Boolean).join(" ") || "in sync";
  $("gitLine").replaceChildren(el("b", { textContent: g.branch }), el("span", { textContent: ` · ${sync} · ${g.files.length ? `${g.files.length} changed` : "clean"}` }));
  $("tabGitN").textContent = g.files.length || "";
  $("gitFiles").replaceChildren(...g.files.slice(0, 30).map(f => el("li", { title: f.file }, el("i", { textContent: f.code, className: `c${f.code === "?" ? "N" : f.code}` }), el("span", { textContent: f.file }))));
}
async function drawPorts() {
  const list = await window.bridge.devPorts();
  $("tabPortsN").textContent = list.length || "";
  $("portsList").replaceChildren(...(list.length ? list.map(p => {
    const open = el("button", { className: "link", textContent: "Aç", title: `Open localhost:${p.port}`, onclick: () => window.bridge.devOpenPort(p.port) });
    const kill = el("button", { className: "link stop", textContent: "Durdur", title: `End ${p.name || "process"} (${p.pid})` });
    kill.onclick = async () => { kill.disabled = true; await window.bridge.devKill(p.pid); drawPorts(); };
    return el("li", {}, el("b", { textContent: `:${p.port}` }), el("span", { textContent: p.name.replace(/\.exe$/i, "") || `pid ${p.pid}` }), open, kill);
  }) : [el("li", { className: "none", textContent: "Çalışan geliştirme sunucusu yok" })]));
}
$("portsRefresh").onclick = drawPorts;
// a failed save (#256) keeps the edit on screen as snipPending and says "Not saved"; clicking the
// message tries the same list again, and only a successful save goes back to the stored list
let snippets = [], snipPending = null;
async function drawSnippets() {
  if (!snipPending) snippets = await window.bridge.snippetsGet();
  $("snipList").replaceChildren(...snippets.map((sn, i) => {
    const copy = el("button", { className: "snip", title: sn.text }, el("b", { textContent: sn.name }), el("code", { textContent: sn.text }));
    copy.onclick = () => { window.bridge.copySnippet(sn.text); copy.classList.add("copied"); setTimeout(() => copy.classList.remove("copied"), 900); };
    const del = el("button", { className: "link", textContent: "×", title: "Kaldır" });
    del.onclick = () => saveSnips(snippets.filter((_, j) => j !== i));
    return el("li", {}, copy, del);
  }));
}
function snipSaved(r, list) {
  saveError("snipErr", r);
  snipPending = r.ok ? null : list;
  if (!r.ok) snippets = list;
  drawSnippets();
}
async function saveSnips(list) { snipSaved(await window.bridge.snippetsSave(list), list); }
$("snipAdd").onclick = async () => { const r = await window.bridge.snippetFromClipboard(); snipSaved(r, r.value); };
$("snipErr").onclick = () => { if (snipPending) saveSnips(snipPending); };
async function drawDecode() {
  const d = await window.bridge.devDecode();
  $("decTitle").textContent = d ? d.title : "";
  $("decText").textContent = d ? d.text : "Çözmek için JSON, JWT, Base64, zaman damgası veya URL kodlu metin kopyala.";
  $("decText").classList.toggle("none", !d);
}
// dock: a tool's name appears above it after a short hover
for (const b of document.querySelectorAll(".dock button")) {
  let t = 0;
  b.addEventListener("mouseenter", () => { clearTimeout(t); t = setTimeout(() => b.classList.add("tip"), 350); });
  b.addEventListener("mouseleave", () => { clearTimeout(t); b.classList.remove("tip"); });
  b.addEventListener("click", () => { clearTimeout(t); b.classList.remove("tip"); });
}
// the search palette picked one of Islet's tools
window.bridge.onOpenPanel(id => { if (PANELS.includes(id)) { setOpen(true); showPanel(id, false); } });
window.bridge.onGithub(list => {
  if (dndOn || focusing()) return; // Do Not Disturb and focus rounds keep GitHub quiet
  for (const n of list.slice(0, 3)) toast({ app: "GitHub", svg: NOTE_ICONS.github, color: "#24292f", title: n.title, body: `${n.reason} · ${n.repo}`, open: n.url, ms: 7000 });
});

// ---- AI coding: every Claude Code and Codex session with its last actions ----
function drawAi() {
  $("aiEmpty").hidden = sessions.length > 0;
  $("aiList").replaceChildren(...sessions.map(s => {
    const li = document.createElement("li"), head = document.createElement("button");
    li.dataset.status = s.status;
    head.append(Object.assign(document.createElement("i"), {}), Object.assign(document.createElement("b"), { textContent: s.project }), Object.assign(document.createElement("small"), { textContent: `${s.agent === "codex" ? "Codex" : "Claude"} · ${STATUS[s.status]} · ${ago(Date.now() - s.time)}` }));
    head.title = s.cwd ? "Proje klasörünü aç" : "";
    head.onclick = () => s.cwd && window.bridge.openProject(s.cwd);
    li.append(head, Object.assign(document.createElement("p"), { textContent: s.actions.map(a => a.action).join(" · ") || "Henüz etkinlik yok" }));
    if (s.context) {
      const c = s.context, m = document.createElement("div");
      m.className = "ctx"; m.dataset.level = c.pct >= 85 ? "high" : c.pct >= 65 ? "mid" : "ok";
      m.title = `Context window: ${c.tokens.toLocaleString()} of ${c.limit.toLocaleString()} tokens`;
      m.append(Object.assign(document.createElement("i"), {}), Object.assign(document.createElement("small"), { textContent: `Context ${c.pct}%` }));
      m.firstChild.style.width = c.pct + "%";
      li.append(m);
    }
    return li;
  }));
}
window.bridge.onClaude(() => { if (openPanel === "aiPanel") { drawAi(); drawLimits(); } });
// plan limits (Codex logs them, Claude's come from its usage endpoint) and tracked usage; at most every 30 s
let limitsAt = 0;
const SVGNS = "http://www.w3.org/2000/svg";
async function drawLimits(force) {
  if (!force && Date.now() - limitsAt < 30000) return;
  limitsAt = Date.now();
  const r = await window.bridge.aiLimits().catch(() => null), now = Date.now(), cards = [];
  const until = t => { const m = Math.max(0, Math.round((t - now) / 60000)); return m >= 1440 ? `${Math.round(m / 1440)}d ${Math.round((m % 1440) / 60)}h` : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
  // a ring with rounded ends that fills to pct; null draws an empty track with a number in it
  const ring = (label, pct, center, sub, title) => {
    const box = el("div", { className: "lring", title }), C = 2 * Math.PI * 22;
    box.dataset.level = pct == null ? "none" : pct >= 85 ? "high" : pct >= 65 ? "mid" : "ok";
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 52 52");
    for (const cls of ["track", "fill"]) {
      const c = document.createElementNS(SVGNS, "circle");
      for (const [k, v] of Object.entries({ cx: 26, cy: 26, r: 22, class: cls })) c.setAttribute(k, v);
      if (cls === "fill") { c.style.strokeDasharray = C; c.style.strokeDashoffset = C; requestAnimationFrame(() => requestAnimationFrame(() => { c.style.strokeDashoffset = C * (1 - (pct || 0) / 100); })); }
      svg.append(c);
    }
    const mid = el("div", { className: "lmid" }, el("b", { textContent: center }));
    if (pct != null) mid.firstChild.append(el("small", { textContent: "%" }));
    box.append(el("div", { className: "ldial" }, svg, mid), el("div", { className: "ltxt" }, el("b", { textContent: label }), el("small", { textContent: sub })));
    return box;
  };
  const card = (tool, name, note, rings, foot) => {
    const c = el("div", { className: "lcard" }, el("header", {}, el("i"), el("b", { textContent: name }), el("small", { textContent: note })), el("div", { className: "lrings" }, ...rings));
    c.dataset.tool = tool;
    if (foot) c.append(el("p", { textContent: foot }));
    cards.push(c);
  };
  const LBL = { session: "5-hour", week: "Weekly" };
  // Claude: plan percentages when the usage call works, otherwise the tokens counted locally
  const cp = r?.claudePlan, cu = r?.claude;
  if (cp || cu) {
    const rings = ["session", "week"].map(k => {
      const p = cp?.[k], w = cu?.[k];
      return p ? ring(LBL[k], p.pct, String(p.pct), p.resetsAt ? `${until(p.resetsAt)} left` : "used", `Claude ${LBL[k].toLowerCase()} limit`)
        : ring(LBL[k], null, w ? short(w.tokens) : "—", "tokens", `Claude Code tokens in the last ${k === "session" ? "5 hours" : "7 days"}, from local transcripts`);
    });
    const s = cu?.session;
    card("claude", "Claude", cp ? "Plan limits" : "Tracked locally", rings, s && cp ? `${short(s.tokens)} tokens · ${s.turns} replies in the last 5 h` : "");
  }
  const cx = r?.codex;
  if (cx) {
    const rings = ["session", "week"].filter(k => cx[k]).map(k => {
      const w = cx[k], fresh = w.resetsAt && w.resetsAt <= now; // the window rolled over since Codex last ran
      return ring(LBL[k], fresh ? 0 : w.pct, String(fresh ? 0 : w.pct), fresh ? "fresh" : w.resetsAt ? `${until(w.resetsAt)} left` : "used", `Codex ${LBL[k].toLowerCase()} limit, as Codex last reported it`);
    });
    card("codex", "Codex", cx.at ? `Updated ${now - cx.at >= 864e5 ? `${Math.round((now - cx.at) / 864e5)}d ago` : ago(now - cx.at) === "now" ? "now" : `${ago(now - cx.at)} ago`}` : "Plan limits", rings);
  }
  $("aiLimits").replaceChildren(...cards);
  $("aiLimits").hidden = !cards.length;
}
function short(n) { return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n); }

let clockTick = null, petTick = null, mixerAt = 0;
function drawVisiblePanel() {
  render();
  if (!notch.classList.contains("open")) return;
  renderAlbum();
  if (openPanel === "clockPanel") drawClocks();
  else if (openPanel === "timerPanel") drawTimer();
  else if (openPanel === "sysPanel") drawSys();
  else if (openPanel === "dashPanel" && !$("qMixer").hidden && Date.now() - mixerAt >= 4000) {
    mixerAt = Date.now();
    mixerDo();
  }
}
function syncRenderTimers() {
  const visible = rendererVisible();
  if (visible && clockTick === null) {
    drawVisiblePanel();
    wakeWave();
    clockTick = setInterval(drawVisiblePanel, 1000);
  } else if (!visible && clockTick !== null) {
    clearInterval(clockTick);
    clockTick = null;
  }
  const animate = visible && theme.petPack && theme.pet !== false;
  if (animate && petTick === null) petTick = setInterval(() => {
    const node = notch.classList.contains("open") ? (notch.classList.contains("dash") ? null : $("fullPet")) :
      notch.classList.contains("showtime") ? $("stagePet") : $("pillPet");
    if (node) window.Pet.tick([node], Date.now());
  }, 125);
  else if (!animate && petTick !== null) { clearInterval(petTick); petTick = null; }
}
document.addEventListener("visibilitychange", syncRenderTimers);
new MutationObserver(syncRenderTimers).observe(notch, { attributes: true, attributeFilter: ["class"] });
syncRenderTimers();

// ---- the window's shape follows the notch (shape.js in main): only the notch takes the mouse, so a file
// dragged onto the pill lands without hovering first. Sent on every size change, also mid-animation ----
let boxSent = "", dripUntil = 0;
// open, toast and in-browser decide what of the notch can be clicked: send the box when they change
new MutationObserver(() => sendBox()).observe(notch, { attributes: true, attributeFilter: ["class"] });
function sendBox() {
  // a drop on its way down or up needs the strip between the screen edge and the notch on screen
  if (Date.now() < dripUntil) {
    const r = notch.getBoundingClientRect(), mid = r.left + r.width / 2, half = Math.max(r.width / 2, 40) + 24;
    const box = { x: Math.max(0, Math.round(mid - half)), width: Math.round(half * 2), height: Math.round(Math.max(r.bottom, 140) + 24) };
    const key = `${box.x},${box.width},${box.height},0`;
    if (key !== boxSent) { boxSent = key; window.bridge.notchBox(box); }
    return;
  }
  // over a maximized browser the notch is invisible between songs and notifications: nothing to click
  if (notch.classList.contains("in-browser") && !notch.classList.contains("open") && !notch.classList.contains("toast")) {
    const key = "0,0,0,0";
    if (key !== boxSent) { boxSent = key; window.bridge.notchBox({ x: 0, width: 0, height: 0 }); }
    return;
  }
  const r = notch.getBoundingClientRect();
  // height is the bottom edge; y is the top only when the notch sits lower, over a browser's tabs
  const box = { x: Math.max(0, Math.round(r.left)), width: Math.round(r.width), height: Math.round(r.bottom) };
  if (notch.classList.contains("in-browser")) box.y = Math.max(0, Math.round(r.top));
  const key = `${box.x},${box.width},${box.height},${box.y ?? 0}`;
  if (key !== boxSent) { boxSent = key; window.bridge.notchBox(box); }
}
new ResizeObserver(sendBox).observe(notch);

// ---- over a maximized browser the notch moves like a drop of water: it hangs from the screen edge,
// stretches as it falls, a thin thread snaps and pulls back up, and it squashes and wobbles where it
// lands. Leaving, it is drawn back up the same way. Keyframes are relative to where CSS puts it ----
const drip = $("drip");
const DROP = {
  // a song or notification arrives: a drop forms at the top edge and falls to the address bar
  in: { ms: 820, notch: [
    { offset: 0, transform: "translateX(-50%) translateY(-44px) scale(.18,.25)", borderRadius: "999px", opacity: 1, easing: "ease-in" },
    { offset: .3, transform: "translateX(-50%) translateY(-31px) scale(.32,.62)", borderRadius: "999px", easing: "cubic-bezier(.5,0,.9,.6)" },
    { offset: .5, transform: "translateX(-50%) translateY(-8px) scale(.55,1.18)", borderRadius: "999px", easing: "ease-out" },
    { offset: .63, transform: "translateX(-50%) translateY(3px) scale(1.13,.8)", easing: "ease-in-out" },
    { offset: .77, transform: "translateX(-50%) translateY(-2px) scale(.96,1.06)", easing: "ease-in-out" },
    { offset: .89, transform: "translateX(-50%) translateY(0) scale(1.02,.98)" },
    { offset: 1, transform: "translateX(-50%) translateY(0) scale(1,1)", opacity: 1 },
  ], thread: [
    { offset: 0, height: "0px", width: "30px", opacity: 1 },
    { offset: .3, height: "22px", width: "18px", opacity: 1 },
    { offset: .48, height: "42px", width: "6px", opacity: 1, easing: "cubic-bezier(.2,.9,.3,1.3)" },
    { offset: .56, height: "12px", width: "12px", opacity: 1 },
    { offset: .7, height: "5px", width: "18px", opacity: 1 },
    { offset: .84, height: "2px", width: "22px", opacity: 1 },
    { offset: 1, height: "0px", width: "24px", opacity: 1 },
  ] },
  // the card is done: pulled back up into the edge
  out: { ms: 560, notch: [
    { offset: 0, transform: "translateX(-50%) translateY(0) scale(1,1)", opacity: 1 },
    { offset: .3, transform: "translateX(-50%) translateY(2px) scale(1.05,.9)", opacity: 1, easing: "ease-in" },
    { offset: .65, transform: "translateX(-50%) translateY(-22px) scale(.42,.95)", borderRadius: "999px", opacity: 1, easing: "ease-in" },
    { offset: 1, transform: "translateX(-50%) translateY(-46px) scale(.14,.2)", borderRadius: "999px", opacity: 1 },
  ], thread: [
    { offset: 0, height: "0px", width: "24px", opacity: 1 },
    { offset: .45, height: "20px", width: "10px", opacity: 1 },
    { offset: .7, height: "16px", width: "14px", opacity: 1 },
    { offset: 1, height: "0px", width: "26px", opacity: 1 },
  ] },
  // the browser comes up: the notch at the top drips off the edge and falls away
  away: { ms: 760, notch: [
    { offset: 0, transform: "translateX(-50%) translateY(-40px) scale(1,1)", opacity: 1, easing: "ease-in-out" },
    { offset: .28, transform: "translateX(-50%) translateY(-36px) scale(.78,1.22)", borderRadius: "999px", opacity: 1, easing: "ease-in" },
    { offset: .5, transform: "translateX(-50%) translateY(-18px) scale(.4,1.1)", borderRadius: "999px", opacity: 1, easing: "ease-in" },
    { offset: .75, transform: "translateX(-50%) translateY(14px) scale(.26,.5)", borderRadius: "999px", opacity: .85, easing: "ease-in" },
    { offset: 1, transform: "translateX(-50%) translateY(46px) scale(.12,.16)", borderRadius: "999px", opacity: 0 },
  ], thread: [
    { offset: 0, height: "6px", width: "36px", opacity: 1 },
    { offset: .28, height: "18px", width: "20px", opacity: 1 },
    { offset: .5, height: "34px", width: "6px", opacity: 1, easing: "cubic-bezier(.2,.9,.3,1.3)" },
    { offset: .6, height: "9px", width: "12px", opacity: 1 },
    { offset: .8, height: "3px", width: "20px", opacity: 1 },
    { offset: 1, height: "0px", width: "24px", opacity: 1 },
  ] },
  // the browser is gone: the notch wells up from the edge again and settles
  back: { ms: 620, notch: [
    { offset: 0, transform: "translateX(-50%) translateY(-14px) scale(.3,.3)", borderRadius: "999px", opacity: 1, easing: "ease-out" },
    { offset: .45, transform: "translateX(-50%) translateY(2px) scale(1.1,.86)", easing: "ease-in-out" },
    { offset: .7, transform: "translateX(-50%) translateY(-1px) scale(.97,1.04)", easing: "ease-in-out" },
    { offset: 1, transform: "translateX(-50%) translateY(0) scale(1,1)", opacity: 1 },
  ] },
};
let dropRun = [], dropState = { inBrowser: false, toast: false, open: false };
function dropMotion(kind) {
  for (const run of dropRun) run.cancel();
  const plan = DROP[kind];
  notch.classList.add("dripping");
  dripUntil = Date.now() + plan.ms + 50;
  sendBox();
  dropRun = [notch.animate(plan.notch, { duration: plan.ms }), ...(plan.thread ? [drip.animate(plan.thread, { duration: plan.ms })] : [])];
  const mine = dropRun;
  mine[0].finished.catch(() => {}).then(() => {
    if (dropRun !== mine) return;
    dropRun = [];
    notch.classList.remove("dripping");
    dripUntil = 0;
    sendBox();
  });
}
new MutationObserver(() => {
  const now = { inBrowser: notch.classList.contains("in-browser"), toast: notch.classList.contains("toast"), open: notch.classList.contains("open") };
  const was = dropState;
  dropState = now;
  if (now.open || was.open || notch.classList.contains("hidden") || motionOff() || document.visibilityState !== "visible") return;
  if (now.inBrowser && !was.inBrowser) dropMotion(now.toast ? "in" : "away");
  else if (!now.inBrowser && was.inBrowser) { if (!was.toast) dropMotion("back"); }
  else if (now.inBrowser && now.toast && !was.toast) dropMotion("in");
  else if (now.inBrowser && !now.toast && was.toast) dropMotion("out");
}).observe(notch, { attributes: true, attributeFilter: ["class"] });
// moving down over a browser and the scale change don't resize the box: send it once they settle
notch.addEventListener("transitionend", event => { if (event.target === notch) sendBox(); });
sendBox();

function drawReminders(items) {
  const list = $("remindList");
  list.replaceChildren();
  for (const item of items) {
    const row = document.createElement("li");
    const info = document.createElement("span");
    info.textContent = item.title + " · " + new Date(item.due).toLocaleString("tr-TR");
    row.append(info);
    for (const [action, label] of [["snooze", "+5 dk"], ["done", "Tamam"]]) {
      const button = document.createElement("button");
      button.textContent = label;
      button.onclick = () => window.bridge.reminders({ action, id: item.id }).then(drawReminders).catch(showReminderError);
      row.append(button);
    }
    list.append(row);
  }
}
function showReminderError() {
  $("remindError").textContent = "Kaydedilemedi. Saatin gelecekte olduğundan emin ol.";
}
$("remindForm").onsubmit = async event => {
  event.preventDefault();
  $("remindError").textContent = "";
  try {
    const items = await window.bridge.reminders({
      action: "add", title: $("remindTitle").value, due: new Date($("remindWhen").value).getTime(),
    });
    event.target.reset();
    drawReminders(items);
  } catch { showReminderError(); }
};
window.bridge.onReminders(items => { if (openPanel === "remindPanel") drawReminders(items); });