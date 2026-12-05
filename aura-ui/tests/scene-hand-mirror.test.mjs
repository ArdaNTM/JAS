import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLiveSceneGrab } from "../src/spatial/liveSceneHand.ts";

const h = (x, y) => ({ confidence: .95, thumb: { x, y }, index: { x: x + .02, y } });
function session(mirror) {
  const events = [], cursors = [];
  const control = createLiveSceneGrab(out => events.push(out), out => cursors.push(out), mirror);
  return { control, events, cursors };
}
const close = (a, b) => Math.abs(a - b) < 1e-8;

test("reflects selection, pointer and horizontal motion together without changing pitch or pinch state", () => {
  const plain = session(false), mirrored = session(true);
  for (const { control } of [plain, mirrored]) {
    assert.equal(control.consume([h(.25, .6)]), "hand");
    assert.equal(control.consume([h(.25, .6)]), "hand");
    assert.equal(control.consume([h(.25, .6)]), "holding");
    assert.equal(control.consume([h(.275, .62)]), "action");
    assert.equal(control.consume([]), "searching");
  }
  assert.ok(close(mirrored.events[0].selection.x, 1 - plain.events[0].selection.x));
  assert.equal(mirrored.events[0].selection.y, plain.events[0].selection.y);
  assert.ok(close(mirrored.events[1].yaw, -plain.events[1].yaw));
  assert.ok(close(mirrored.events[1].pitch, plain.events[1].pitch));
  assert.ok(close(mirrored.cursors[3].x, 1 - plain.cursors[3].x));
  assert.equal(mirrored.cursors[3].grabbed, true);
  assert.equal(mirrored.cursors.at(-1), null);
});

test("HUD mirrors preview only and prevents orientation changes mid-tracking", () => {
  const panel = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /useState\(false\);\s*const \[gestureMode/);
  assert.match(panel, /scaleX\(-1\)/);
  assert.match(panel, /checked=\{mirrored\} disabled=\{gesture === "starting" \|\| gesture === "live"\}[\s\S]*?if \(!tracking.current\) setMirrored/);
  assert.match(panel, /createLiveSceneGrab[\s\S]*?\}, mirrored, sensitivity\);/);
  assert.match(panel, /image_base64: readSceneCameraFrame\(video\)/);
  assert.match(panel, /createLiveSceneZoom\(delta =>[^\n]+\n\s*: createLiveSceneGrab/);
});
