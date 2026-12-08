import assert from "node:assert/strict";
import test from "node:test";
import { drawAstralDial } from "../src/components/astralDialCanvas.ts";

const frame = { width:280, mode:"idle", stationary:true, elapsed:0, energy:0, spectrum:null };
const gradient = { addColorStop() {} };
function paint(override = {}) {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (_target, key) => key === "createRadialGradient" ? () => gradient
      : (...args) => { calls.push([key, ...args.map(n => typeof n === "number" ? Math.round(n * 1e5) / 1e5 : n)]); },
    set: (_target, key, value) => (calls.push([key,value]), true),
  });
  drawAstralDial(ctx, { ...frame, ...override });
  return calls;
}

test("idle, wake and approval states remain stationary, unique and batched", () => {
  const moods = ["idle","wake","awaiting_approval","offline","error"];
  for (const mode of moods) {
    const first = paint({mode});
    assert.deepEqual(first, paint({mode,elapsed:100}));
    assert.ok(first.filter(([op]) => op === "stroke").length < 12);
    assert.ok(!first.some(([op]) => op === "fillText"));
  }
  assert.notDeepEqual(paint({mode:"wake"}), paint({mode:"awaiting_approval"}));
});

test("working sweeps move only when allowed; low motion preserves distinctive fixed accents", () => {
  const base = { mode:"processing", stationary:false };
  assert.notDeepEqual(paint(base), paint({ ...base, elapsed:2 }));
  assert.deepEqual(paint({mode:"processing"}), paint({mode:"processing",elapsed:2}));
  assert.notDeepEqual(paint({mode:"processing"}), paint({mode:"responding"}));
});

test("live waveform uses supplied nonzero samples only, and is suppressed under reduced motion", () => {
  const live = { mode:"listening", stationary:false };
  const lineCount = paints => paints.filter(([op]) => op === "lineTo").length;
  const empty = lineCount(paint(live));
  assert.equal(lineCount(paint({ ...live, spectrum:new Float32Array(64) })), empty);
  const recorded = new Float32Array(64);
  recorded[5] = .7; recorded[32] = .4; recorded[42] = .9;
  assert.equal(lineCount(paint({ ...live, spectrum:recorded })), empty + 3);
  assert.equal(lineCount(paint({ ...live, spectrum:recorded, stationary:true })), empty);
});
