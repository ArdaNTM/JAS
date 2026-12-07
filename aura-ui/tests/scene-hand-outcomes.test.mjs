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
  assert.match(panel, /publish: \(hands, delivery\) => \{[\s\S]*?if \(!mayUseResult\(\)\) return;[\s\S]*?if \(delivery !== "sample"\)[\s\S]*?if \(!trackHasData\(\)\) return;\s*if \(video.readyState < 2 \|\| continuity === "invalid"\)[\s\S]*?if \(continuity === "changed"\)[\s\S]*?const outcome = control.consume\(hands\);\s*consumedSample = true;\s*outcomes.observe\(outcome\);/);
  assert.match(panel, /if \(outcome !== "searching"\) stale = setTimeout\([\s\S]+?interruptTracking\("timeout"\);[\s\S]+?SCENE_HAND_STALE_MS/);
  assert.match(panel, /onSlowFrame: \(\) => \{ if \(mayUseResult\(\)\) setProgress\("slow"\); \}/);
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
      else outcomes.breakContinuity(delivery);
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
  assert.deepEqual(outcomes.activeResetCounts(), { gap: 1, slow: 1, failure: 0, source: 0, timeout: 0, pointer: 0 });
  assert.deepEqual(outcomes.snapshot(), { frames: 5, usable: 3, active: 3, movement: 1, interrupted: 1 });
});

test("only the first active reset counts; normal release does not become a source or timeout interruption", () => {
  const values = createSceneHandOutcomeWindow();
  values.observe("holding");
  values.observe("hand");
  values.breakContinuity("timeout");
  values.observe("action");
  values.breakContinuity("source");
  values.breakContinuity("timeout");
  values.observe("holding");
  values.breakContinuity("timeout");
  values.breakContinuity("failure");
  assert.deepEqual(values.activeResetCounts(), { gap: 0, slow: 0, failure: 0, source: 1, timeout: 1, pointer: 0 });
  const snapshot = values.activeResetCounts();
  snapshot.timeout = 9;
  assert.equal(values.activeResetCounts().timeout, 1);
  assert.equal(createSceneHandOutcomeWindow().activeResetCounts().timeout, 0);
});

test("camera panel connects the actual timeout, unavailable source and detector reset handlers", () => {
  const panel = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /function pauseSource\(\) \{[\s\S]+?statistics\.sourceUnavailable\(\);\s*interruptTracking\("source"\);/);
  assert.match(panel, /delivery !== "sample"\) \{\s*interruptTracking\(delivery\);/);
  assert.match(panel, /activeResets: outcomes.activeResetCounts\(\)/);
  assert.match(panel, /Aktif kontrolü sıfırlayan kesintiler \(oturum\)/);
});
