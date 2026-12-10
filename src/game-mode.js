const { createInterface } = require("node:readline");
const path = require("node:path");
const BROWSER = /^(chrome|msedge|firefox|brave|opera|vivaldi|iexplore|browser|waterfox|librewolf|floorp|zen|arc|msedgewebview2)$/i;
function detectGame(state, config, includeWindowed = false) {
  if (!Number.isInteger(state?.fgPid) || state.fgPid < 1) return null;
  const fillsScreen = state.gameFullscreen ?? state.fullscreen;
  if (!fillsScreen && !includeWindowed) return null;
  const name = String(state.app || "").replace(/\.exe$/i, "");
  if (!name || BROWSER.test(name)) return null;
  const file = String(state.fgPath || "").toLowerCase();
  const tracked = String(config.gameExecutables || "").split(/[;,\n]/).some(v => v.trim().toLowerCase().replace(/\.exe$/, "") === name.toLowerCase());
  const library = /[\\/](?:steamapps[\\/]common|epic games|xboxgames|gog games|riot games|ea games|ubisoft game launcher[\\/]games)[\\/]/i;
  const leagueMatch = /^league of legends$/i.test(name);
  // a game from a store library counts even in a borderless window that misses the screen edges
  // by a pixel or keeps its caption, when the caller asks for windowed games too
  if (!tracked && !leagueMatch && !((fillsScreen || includeWindowed) && library.test(file))) return null;
  return { pid: state.fgPid, name };
}
// a full-screen browser or video player: the pinned notch may stay over it (a song, a notification)
const WATCHING = /^(vlc|mpc-hc(64)?|mpc-be(64)?|potplayer(mini)?(64)?|mpv|wmplayer|video\.ui|microsoft\.media\.player|spotify)$/i;
// app: the foreground program's name. Over a full-screen game or any other full-screen program the
// notch goes away, also when it is pinned open; only a browser or a video player keeps a pinned one
function hideNotch(game, fullscreen, config, app = "") {
  if (game) return true;
  if (!fullscreen || !config.hideInFullscreen) return false;
  const name = String(app || "").replace(/\.exe$/i, "");
  return !config.topAlwaysOpen || !(BROWSER.test(name) || WATCHING.test(name));
}
function frameSampler() {
  let header, chains = new Map();
  return {
    line(line) {
      const cells = line.trim().replace(/^\uFEFF/, "").split(",");
      if (/msbetweendisplaychange|msbetweenpresents/i.test(line)) { header = cells.map(c => c.trim().toLowerCase()); return; }
      if (!header) return;
      const displayed = Number(cells[header.indexOf("msbetweendisplaychange")]);
      const delta = displayed > 0 ? displayed : Number(cells[header.indexOf("msbetweenpresents")]);
      const key = cells[header.indexOf("swapchainaddress")] || "";
      if (!(delta > 0 && delta < 5000)) return;
      const chain = chains.get(key) || { count: 0, total: 0 };
      chain.count++; chain.total += delta;
      chains.set(key, chain);
    },
    take() {
      const peak = [...chains.values()].sort((a, b) => b.count - a.count)[0];
      chains = new Map();
      return peak ? Math.round(1000 * peak.count / peak.total) : null;
    },
  };
}
function capture(spawn, resource, pid, sampler, warn) {
  const exe = path.join(resource, "PresentMon.exe");
  const session = "BayhanWinUI-" + process.pid + "-" + Date.now();
  const proc = spawn(exe, [
    "--process_id", String(pid), "--output_stdout", "--no_console_stats",
    "--v1_metrics", "--exclude_dropped", "--no_track_input", "--no_track_gpu",
    "--session_name", session, "--terminate_on_proc_exit",
  ], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const lines = createInterface({ input: proc.stdout });
  lines.on("line", sampler.line);
  proc.stderr.resume();
  proc.on("error", error => warn(error.message));
  proc.on("exit", code => { if (code) warn("PresentMon çıkış kodu " + code); });
  return () => {
    lines.close();
    if (proc.exitCode !== null || !proc.pid) return;
    const cleanup = spawn(exe, ["--session_name", session, "--terminate_existing_session"], { windowsHide: true, stdio: "ignore" });
    cleanup.on("error", () => {});
    setTimeout(() => proc.kill(), 600).unref();
  };
}
module.exports = { detectGame, hideNotch, frameSampler, capture };
