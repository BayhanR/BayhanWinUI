window.gameStrip.onSample(metrics => {
  const fmt = (n, unit) => n == null ? "—" : n + unit;
  document.getElementById("fps").textContent = fmt(metrics.fps, "");
  const sensorText = (load, temp) => [load == null ? null : fmt(load, "%"), temp == null ? null : fmt(temp, " °C")].filter(Boolean).join(" · ") || "—";
  document.getElementById("cpu").textContent = sensorText(metrics.cpu, metrics.cpuTemp);
  document.getElementById("gpu").textContent = sensorText(metrics.gpuLoad, metrics.gpuTemp);
  document.getElementById("ram").textContent = fmt(metrics.ram, "%");
});
