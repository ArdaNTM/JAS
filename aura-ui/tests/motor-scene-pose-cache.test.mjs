import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getCylinderPose } from "../src/components/engineCycle.ts";
import { createMotorScenePoseCache } from "../src/components/motorScenePoseCache.ts";

test("paused visualization reuses exactly six computed poses across 120 drawing frames", () => {
  let work = 0;
  const pose = createMotorScenePoseCache((...args) => { work++; return getCylinderPose(...args); });
  const first = pose(32);
  for (let frame = 1; frame < 120; frame++) assert.equal(pose(32), first);
  assert.equal(work, 6);
  assert.deepEqual(first, [0, 1].map(bank => [0, 1, 2].map(cylinder => getCylinderPose(32, bank, cylinder))));
  const changed = pose(32.01);
  assert.notEqual(changed, first);
  assert.deepEqual(changed[1][2], getCylinderPose(32.01, 1, 2));
  assert.equal(work, 12);
});

test("motor pose work exists only in the motor render path; the renderer keeps drawing", () => {
  const panel = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(panel, /const motorPoses = modelId === "motor-v1" \? createMotorScenePoseCache\(\) : null/);
  const animation = panel.slice(panel.indexOf("const animate ="), panel.indexOf("    const frames = createAstralFrameScheduler"));
  assert.match(animation, /const poses = motorPoses\?\.\(degrees\)/);
  assert.doesNotMatch(animation, /getCylinderPose\(/);
  assert.match(animation, /renderer\.render\(scene, camera\)/);
});
