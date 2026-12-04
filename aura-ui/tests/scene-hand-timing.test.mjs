import test from "node:test";
import assert from "node:assert/strict";
import { createSceneHandTiming } from "../src/spatial/sceneHandTiming.ts";

test("empty, valid, rejected and duplicate observations are distinct", () => {
  const timing = createSceneHandTiming();
  assert.equal(timing.snapshot().p95Ms, null);
  timing.observe(0, 40, true);
  timing.observe(90, 150, true);
  timing.observe(150, 500, false);
  timing.duplicate();
  timing.observe(NaN, 520, true);
  timing.observe(530, 529, true);
  timing.observe(30, 40, true);
  assert.deepEqual(timing.snapshot(), {
    accepted: 2, rejected: 1, duplicates: 1, p50Ms: 40, p95Ms: 60, gapP95Ms: 110,
  });
});
test("timing windows expire old outliers and keep session totals", () => {
  const timing = createSceneHandTiming();
  for (let i = 0; i < 10; i++) timing.observe(i * 500, i * 500 + 200, true);
  for (let i = 10; i < 140; i++) timing.observe(i * 500, i * 500 + 25, true);
  assert.deepEqual(timing.snapshot(), {
    accepted: 140, rejected: 0, duplicates: 0, p50Ms: 25, p95Ms: 25, gapP95Ms: 500,
  });
  assert.equal(createSceneHandTiming().snapshot().accepted, 0);
});
