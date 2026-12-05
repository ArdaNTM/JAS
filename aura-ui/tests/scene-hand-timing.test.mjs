import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSceneHandTiming } from "../src/spatial/sceneHandTiming.ts";

test("empty, valid, rejected and duplicate observations are distinct", () => {
  const timing = createSceneHandTiming();
  assert.equal(timing.snapshot().p95Ms, null);
  timing.observe(0, 8, 40, true);
  timing.observe(90, 95, 150, true);
  timing.observe(150, 300, 500, false);
  timing.duplicate();
  timing.observe(NaN, 510, 520, true);
  timing.observe(530, 530, 529, true);
  timing.observe(529, 528, 531, true);
  timing.observe(30, 30, 40, true);
  assert.deepEqual(timing.snapshot(), {
    accepted: 2, rejected: 1, duplicates: 1, p50Ms: 40, p95Ms: 60, gapP95Ms: 110, prepareP95Ms: 8, processP95Ms: 55,
  });
});
test("timing windows expire old outliers and keep session totals", () => {
  const timing = createSceneHandTiming();
  for (let i = 0; i < 10; i++) timing.observe(i * 500, i * 500 + 100, i * 500 + 200, true);
  for (let i = 10; i < 140; i++) timing.observe(i * 500, i * 500 + 5, i * 500 + 25, true);
  assert.deepEqual(timing.snapshot(), {
    accepted: 140, rejected: 0, duplicates: 0, p50Ms: 25, p95Ms: 25, gapP95Ms: 500, prepareP95Ms: 5, processP95Ms: 20,
  });
  assert.equal(createSceneHandTiming().snapshot().accepted, 0);
});

test("camera panel measures each side of the detector and never calls target cadence observed fps", () => {
  const panel = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /const frame = sampler.sample\(video\);[\s\S]*?const preparedAt = performance.now\(\);\s+const accepted = await detector.submit[\s\S]*?statistics.observe\(sampledAt, preparedAt, completedAt, accepted\)/);
  assert.match(panel, /targetIntervalMs: cadence.intervalMs\(\)/);
  assert.match(panel, /Hedef aralık ölçülmüş kare aralığı değildir/);
  assert.match(panel, /setTiming\(null\)/);
});
