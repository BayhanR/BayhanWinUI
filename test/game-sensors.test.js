const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { start, parseNvidia } = require("../src/game-sensors");

function setup(nvidia = () => "nvidia-smi.exe") {
  const children = [];
  const session = start({ script: "game-sensors.ps1", nvidia, spawn(file, args) {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(), file, args, exitCode: null, killed: false,
      line(value) { this.stdout.write(value + "\n"); },
      finish() { this.exitCode = 0; this.emit("close", 0); },
      kill() { this.killed = true; this.finish(); },
    });
    children.push(child);
    return child;
  } });
  return { session, children, hardware: children[0] };
}

test("keeps one hardware worker and only starts NVIDIA for missing GPU values", () => {
  const { session, children, hardware } = setup();
  try {
    hardware.line('{"ready":true,"cpu":55,"gpu":42,"gpuLoad":0}');
    hardware.line('{"ready":true,"cpu":56,"gpu":43,"gpuLoad":1}');
    assert.equal(children.length, 1);
    assert.deepEqual(session.sample(), { cpu: 56, gpu: 43, gpuLoad: 1 });
    hardware.line('{"ready":true,"cpu":58,"gpu":43,"gpuLoad":null}');
    assert.equal(children.length, 2);
    assert.deepEqual(children[1].args.slice(-3), ["--id=0", "-l", "5"]);
    children[1].line("49, 20");
    assert.deepEqual(session.sample(), { cpu: 58, gpu: 43, gpuLoad: 20 });
    hardware.line('{"ready":true,"cpu":57,"gpu":null,"gpuLoad":null}');
    assert.equal(children.length, 2);
    assert.deepEqual(session.sample(), { cpu: 57, gpu: 49, gpuLoad: 20 });
  } finally { session.stop(); }
  assert.ok(children.every(child => child.killed));
});

test("no hardware source causes one NVIDIA attempt and no rediscovery on exit", () => {
  let lookups = 0;
  const { session, children, hardware } = setup(() => { lookups++; return undefined; });
  try {
    hardware.line('{"ready":true,"cpu":null,"gpu":null,"gpuLoad":null}');
    hardware.finish();
    assert.equal(lookups, 1);
    assert.equal(children.length, 1);
    assert.deepEqual(session.sample(), { cpu: null, gpu: null, gpuLoad: null });
  } finally { session.stop(); }
});

test("NVIDIA parser tolerates unsupported readings without inventing measurements", () => {
  assert.deepEqual(parseNvidia("55, 0"), { gpu: 55, gpuLoad: 0 });
  assert.deepEqual(parseNvidia("[Not Supported], N/A"), { gpu: null, gpuLoad: null });
  assert.equal(parseNvidia("driver notice"), null);
});

test("stopping during discovery never starts NVIDIA", () => {
  let lookups = 0;
  const { session, children, hardware } = setup(() => { lookups++; return "nvidia-smi.exe"; });
  session.stop();
  assert.equal(children.length, 1);
  assert.equal(lookups, 0);
  assert.ok(hardware.killed);
});

test("game strip keeps load but omits unavailable temperature text", () => {
  const vm = require("node:vm");
  const fs = require("node:fs");
  const path = require("node:path");
  const elements = Object.fromEntries(["cpu", "gpu", "fps", "ram"].map(id => [id, {}]));
  let show;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../renderer/game-strip.js"), "utf8"), {
    window: { gameStrip: { onSample: callback => { show = callback; } } },
    document: { getElementById: id => elements[id] },
  });
  show({ cpu: 21, gpuLoad: 0, cpuTemp: null, gpuTemp: 54 });
  assert.equal(elements.cpu.textContent, "21%");
  assert.equal(elements.gpu.textContent, "0% · 54 °C");
  show({ cpu: 21 });
  assert.equal(elements.gpu.textContent, "—");
});

test("an unsupported NVIDIA device stops without restarting the sampler", () => {
  const { session, children, hardware } = setup();
  try {
    hardware.finish();
    const nvidia = children[1];
    nvidia.line("N/A, [Not Supported]");
    assert.equal(nvidia.killed, true);
    assert.equal(children.length, 2);
    assert.deepEqual(session.sample(), { cpu: null, gpu: null, gpuLoad: null });
  } finally { session.stop(); }
});
