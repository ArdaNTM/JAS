import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSceneDetectorSession } from "../src/spatial/sceneDetectorSession.ts";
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
  assert.match(panel, /const outcomes = createSceneHandOutcomeWindow\(\);[\s\S]*publish: \(hands, delivery\) => \{\s*if \(delivery !== "sample"\) \{[\s\S]*?return;\s*\}\s*const outcome = control.consume\(hands\);\s*outcomes.observe\(outcome\);/);
  assert.match(panel, /if \(outcome !== "searching"\) stale = setTimeout\([\s\S]+?interruptTracking\(\);[\s\S]+?SCENE_HAND_STALE_MS/);
  assert.match(panel, /onSlowFrame: \(\) => \{ setProgress\("slow"\); \}/);
  assert.match(panel, /gesture === "live" && <details>[\s\S]*timing.outcomes.interrupted/);
  assert.match(panel, /stopTracking\(\); setGesture\("off"\); setTiming\(null\)/);
});

test("detector distinguishes an accepted empty frame from gap, slow and failure resets", async () => {
  let now = 0, duration = 0, failure = false;
  const seen = [];
  const outcomes = createSceneHandOutcomeWindow();
  const detector = createSceneDetectorSession({
    allowed: () => true, clock: () => now,
    detect: async () => { now += duration; if (failure) throw Error("offline"); return []; },
    publish: (_hands, delivery) => {
      seen.push(delivery);
      if (delivery === "sample") outcomes.observe("searching");
      else outcomes.breakContinuity();
    },
  });
  const frame = () => ({ close() {} });
  detector.start();
  outcomes.observe("holding");
  assert.equal(await detector.submit(frame(), 0), true);
  outcomes.observe("holding");
  now = 400;
  assert.equal(await detector.submit(frame(), 400), true);
  outcomes.observe("action");
  duration = 300; now = 500;
  assert.equal(await detector.submit(frame(), 500), false);
  failure = true; now = 810;
  assert.equal(await detector.submit(frame(), 810), false);
  assert.deepEqual(seen, ["sample", "gap", "sample", "slow", "gap", "failure"]);
  assert.deepEqual(outcomes.snapshot(), { frames: 5, usable: 3, active: 3, movement: 1, interrupted: 1 });
});
