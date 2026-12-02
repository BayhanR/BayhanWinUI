const fs = require("node:fs");
const path = require("node:path");
const { createInterface } = require("node:readline");

const fields = ["cpu", "gpu", "gpuLoad"];
const empty = () => ({ cpu: null, gpu: null, gpuLoad: null });
const numeric = value => Number.isFinite(value) ? value : null;

function parseNvidia(line) {
  const parts = line.split(",").map(value => value.trim());
  if (parts.length !== 2 || parts.some(value => !/^(?:[0-9]+|N\/A|\[Not Supported\])$/i.test(value))) return null;
  const [gpu, gpuLoad] = parts.map(value => /^[0-9]+$/.test(value) ? Number(value) : null);
  return { gpu, gpuLoad };
}

function findNvidia(env = process.env) {
  const directories = [
    ...(env.PATH || "").split(path.delimiter).filter(Boolean).map(dir => dir.replace(/^"|"$/g, "")),
    env.WINDIR && path.join(env.WINDIR, "System32"),
    env.ProgramFiles && path.join(env.ProgramFiles, "NVIDIA Corporation", "NVSMI"),
  ];
  return directories.filter(Boolean).map(dir => path.join(dir, "nvidia-smi.exe")).find(file => {
    try { return fs.statSync(file).isFile(); } catch { return false; }
  });
}

function start({ spawn, script, nvidia = findNvidia, warn = () => {} }) {
  let hardware = empty(), video = {}, fallbackStarted = false, stopped = false, discoveryTimer;
  const running = new Set();
  function watch(file, args, onLine, onEnd) {
    const child = spawn(file, args, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    const reader = createInterface({ input: child.stdout });
    const stop = () => { reader.close(); if (child.exitCode === null) child.kill(); };
    running.add(stop);
    reader.on("line", value => { if (!stopped && running.has(stop)) onLine(value, stop); });
    function finish(error) {
      if (!running.delete(stop)) return;
      reader.close();
      if (stopped) return;
      if (error) warn(error.message);
      onEnd();
    }
    child.once("error", finish);
    child.once("close", () => finish());
    return stop;
  }
  function fallback() {
    if (fallbackStarted || stopped) return;
    fallbackStarted = true;
    const file = nvidia();
    if (!file) return;
    let hasReading = false;
    watch(file, ["--query-gpu=temperature.gpu,utilization.gpu", "--format=csv,noheader,nounits", "--id=0", "-l", "5"],
      (line, stop) => {
        const sample = parseNvidia(line);
        if (!sample) return;
        if (!hasReading && sample.gpu === null && sample.gpuLoad === null) { stop(); return; }
        hasReading = true;
        video = sample;
      },
      () => { video = {}; });
  }
  const stopDiscovery = watch("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-ParentPid", String(process.pid)], value => {
    let sample;
    try { sample = JSON.parse(value); } catch { return; }
    if (!sample || sample.ready !== true) return;
    clearTimeout(discoveryTimer);
    hardware = Object.fromEntries(fields.map(key => [key, numeric(sample[key])]));
    if (hardware.gpu === null || hardware.gpuLoad === null) fallback();
  }, () => {
    clearTimeout(discoveryTimer);
    hardware = empty();
    fallback();
  });
  discoveryTimer = setTimeout(() => { stopDiscovery(); fallback(); }, 12000);
  discoveryTimer.unref();

  return {
    sample() {
      return { cpu: hardware.cpu, gpu: hardware.gpu ?? video.gpu ?? null, gpuLoad: hardware.gpuLoad ?? video.gpuLoad ?? null };
    },
    stop() {
      stopped = true;
      clearTimeout(discoveryTimer);
      for (const end of running) end();
      running.clear();
    },
  };
}

module.exports = { start, parseNvidia };
