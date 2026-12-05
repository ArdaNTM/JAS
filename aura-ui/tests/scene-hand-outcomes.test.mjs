import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSceneHandOutcomeWindow } from "../src/spatial/sceneHandOutcomeWindow.ts";

test("delivered outcomes distinguish resting, pinch and movement from tracking loss", () => {
  const values = createSceneHandOutcomeWindow();
  assert.deepEqual(values.snapshot(), { frames: 0, usable: 0, active: 0, movement: 0, interrupted: 0 });
  for (const outcome of ["searching", "hand", "holding", "action", "hand", "searching", "holding", "searching", "searching"]) {
    values.observe(outcome);
  }
  assert.deepEqual(values.snapshot(), { frames: 9, usable: 5, active: 3, movement: 1, interrupted: 1 });
  assert.equal(createSceneHandOutcomeWindow().snapshot().interrupted, 0);
});

test("detection and movement counts roll over; interruptions remain session-wide", () => {
  const values = createSceneHandOutcomeWindow();
  values.observe("action");
  for (let i = 0; i < 121; i++) values.observe("searching");
  assert.deepEqual(values.snapshot(), { frames: 120, usable: 0, active: 0, movement: 0, interrupted: 1 });
  values.observe("action");
  assert.deepEqual(values.snapshot(), { frames: 120, usable: 1, active: 1, movement: 1, interrupted: 1 });
});

test("camera panel reads only explicitly active detector outcomes, never rejected frames", () => {
  const panel = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /const outcomes = createSceneHandOutcomeWindow\(\);[\s\S]*publish: hands => \{\s*const outcome = control.consume\(hands\);\s*outcomes.observe\(outcome\);/);
  assert.match(panel, /onSlowFrame: \(\) => \{ setProgress\("slow"\); \}/);
  assert.match(panel, /gesture === "live" && <details>[\s\S]*timing.outcomes.interrupted/);
  assert.match(panel, /stopTracking\(\); setGesture\("off"\); setTiming\(null\)/);
});
