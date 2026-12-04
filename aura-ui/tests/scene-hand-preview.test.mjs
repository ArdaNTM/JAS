import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reviewHandFrames, sceneHandExample } from "../src/spatial/sceneHandPreview.ts";
const frame = (distance = .03, confidence = .95) => ({
  confidence, thumb: { x: .5, y: .5 }, index: { x: .5 + distance, y: .5 },
});
test("gates the demo and debounces pinches before applying selection or motion", () => {
  const off = { selection: null, yaw: 0, pitch: 0, lost: false };
  assert.deepEqual(reviewHandFrames(sceneHandExample(false), false), off);
  assert.deepEqual(reviewHandFrames([frame(), frame(), frame(.12), frame()], true), off);
  const completed = reviewHandFrames(sceneHandExample(false), true);
  assert.deepEqual(completed.selection, {x: .5, y: .5});
  assert.ok(completed.yaw > .3 && completed.pitch > .19);
  assert.equal(completed.lost, false);
});
test("loss releases the grab and ignores movement until a new qualified pinch", () => {
  const valid = sceneHandExample(true);
  const loss = reviewHandFrames(valid, true);
  const before = reviewHandFrames(valid.slice(0, 5), true);
  assert.equal(loss.lost, true);
  assert.equal(loss.yaw, before.yaw);
  assert.equal(loss.pitch, before.pitch);
  assert.equal(reviewHandFrames([frame(), frame(), frame(.04, NaN), frame()], true).selection, null);
  const hysteresis = reviewHandFrames([frame(), frame(), frame(), frame(.07), frame(.1), frame(.07)], true);
  assert.ok(hysteresis.yaw > 0);
  assert.throws(() => reviewHandFrames(Array(49).fill(frame()), true));
});
test("HUD scopes fixture gestures to the mounted scene and retains pointer support", () => {
  const ui = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  const input = readFileSync(new URL("../src/spatial/sceneHandPreview.ts", import.meta.url), "utf8");
  assert.match(ui, /setHandModeFor\(null\).*\[sceneKey\]/);
  assert.match(ui, /reviewHandFrames\(sceneHandExample\(lost\), handMode\)/);
  assert.match(ui, /Kamera kapalı/);
  assert.match(ui, /addEventListener\("pointerdown"/);
  assert.doesNotMatch(ui + input, /getUserMedia|fetch\(|localStorage|ipcRenderer/);
});
