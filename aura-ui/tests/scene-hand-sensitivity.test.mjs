import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLiveSceneGrab, SCENE_GRAB_SENSITIVITIES } from "../src/spatial/liveSceneHand.ts";

const frame = (x, y, spread = .02) => [{ confidence: .96, thumb: { x, y }, index: { x: x + spread, y } }];
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-8, `${a} vs ${b}`);

test("three sensitivity levels preserve selection, smoothing input fences, cursor and pinch criteria", () => {
  for (const [i, mode] of SCENE_GRAB_SENSITIVITIES.entries()) {
    const events = [], cursors = [];
    const gain = [1.5, 3, 4.5][i];
    const c = createLiveSceneGrab(x => events.push(x), x => cursors.push(x), true, mode);
    assert.deepEqual([c.consume(frame(.2,.3)), c.consume(frame(.2,.3)), c.consume(frame(.2,.3))], ["hand", "hand", "holding"]);
    near(events[0].selection.x,.79); near(cursors.at(-1).y,.3);
    assert.equal(c.consume(frame(.201,.301)), "holding");
    assert.equal(events.length,1);
    assert.equal(c.consume(frame(.225,.32)), "action");
    const excess = 1 - .003 / Math.hypot(.025, .02);
    near(events[1].yaw, -.025 * excess * gain); near(events[1].pitch, .02 * excess * gain);
    assert.equal(c.consume(frame(.7,.5,.12)), "hand");
    assert.equal(c.consume([]), "searching");
    assert.deepEqual([c.consume(frame(.5,.4)), c.consume(frame(.5,.4)), c.consume(frame(.5,.4))], ["hand", "hand", "holding"]);
    near(events.at(-1).yaw,0);
    assert.equal(c.consume(frame(.8,.8)), "action");
    // All modes preserve the same radial cap and keep mirrored diagonals aligned.
    near(Math.hypot(events.at(-1).yaw, events.at(-1).pitch), .26);
    near(events.at(-1).yaw / events.at(-1).pitch, -.3 / .4);
  }
});

test("HUD exposes only scene grab settings and freezes choice during inference", () => {
  const panel = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /useState<SceneGrabSensitivity>\("standard"\)/);
  assert.match(panel, /gestureMode === "grab" && <label[^>]*>Tek el döndürme ayarı/);
  assert.match(panel, /value=\{sensitivity\} disabled=\{gesture === "starting" \|\| gesture === "live"\}/);
  assert.match(panel, /if \(value && !tracking.current\) setSensitivity\(value\)/);
  assert.match(panel, /createLiveSceneZoom\(delta =>[^\n]+\n\s*: createLiveSceneGrab[\s\S]*?\}, mirrored, sensitivity\);/);
});
