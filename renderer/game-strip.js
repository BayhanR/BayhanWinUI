window.gameStrip.onSample(metrics => {
  const fmt = (n, unit) => n == null ? "—" : n + unit;
  document.getElementById("fps").textContent = fmt(metrics.fps, "");
  document.getElementById("cpu").textContent = [fmt(metrics.cpu, "%"), fmt(metrics.cpuTemp, " °C")].join(" · ");
  document.getElementById("gpu").textContent = [fmt(metrics.gpuLoad, "%"), fmt(metrics.gpuTemp, " °C")].join(" · ");
  document.getElementById("ram").textContent = fmt(metrics.ram, "%");
});
