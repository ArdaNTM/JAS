import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DUCKING_LENGTH_MS, simulateLocalDucking } from "../src/voice/duckingPreview.ts";
const at = (simulation, time) => simulation.samples.find(p => p.timeMs === time).gain;

test("ramps down over 150 ms, holds through speech and restores over 450 ms", () => {
  const simulated = simulateLocalDucking("single", "normal");
  assert.equal(at(simulated, 400), 1);
  assert.equal(at(simulated, 450), 0.8);
  assert.equal(at(simulated, 550), 0.4);
  assert.equal(at(simulated, 1400), 0.4);
  assert.equal(at(simulated, 1450), 0.4667);
  assert.equal(at(simulated, 1850), 1);
  assert.equal(simulated.samples.at(-1).timeMs, DUCKING_LENGTH_MS);
});

test("re-entry during release smoothly transitions from the current level", () => {
  const simulated = simulateLocalDucking("repeated", "normal");
  assert.ok(at(simulated, 1200) > simulated.floor && at(simulated, 1200) < 1);
  assert.ok(at(simulated, 1250) < at(simulated, 1200));
  assert.equal(at(simulated, 1350), simulated.floor);
  assert.equal(at(simulated, 2250), 1);
});

test("presets produce only bounded simulation steps and reject unsupported input", () => {
  for (const [mode, floor] of [["light", 0.65], ["normal", 0.4], ["strong", 0.2]]) {
    const simulation = simulateLocalDucking("repeated", mode);
    assert.equal(simulation.samples.length, 49);
    assert.equal(Math.min(...simulation.samples.map(p => p.gain)), floor);
    assert.equal(Math.max(...simulation.samples.map(p => p.gain)), 1);
  }
  assert.throws(() => simulateLocalDucking("constructor", "normal"));
  assert.throws(() => simulateLocalDucking("single", "__proto__"));
});

test("HUD exposes the explicit simulation but has no audio or system effect", () => {
  const ui = readFileSync(new URL("../src/components/DuckingPreview.tsx", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/voice/duckingPreview.ts", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<DuckingPreview \/>/);
  assert.match(ui, /onClick=\{\(\) => setPreview\(simulateLocalDucking\(scenario, strength\)\)\}/);
  assert.doesNotMatch(ui + source, /AudioContext|getUserMedia|fetch\(|localStorage|ipcRenderer|setInterval|setTimeout/);
});
