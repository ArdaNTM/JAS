import test from "node:test";
import assert from "node:assert/strict";
import { checkPrimitiveRelativeAxis } from "../benchmarks/primitive-assembly-evidence.mjs";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { createAstralFrameScheduler } from "../src/components/astralFrameScheduler.ts";

test("a stalled hand-driven viewpoint cannot sneak a rotation into a reviewed local axis operation", async () => {
  const turns = [], expired = [];
  let draw, frame = 0;
  const motion = createSceneGestureMotion(delta => turns.push(delta.yaw), (why, at) => expired.push([why, at]));
  const scene = createAstralFrameScheduler({
    request(callback) { draw = callback; return ++frame; },
    cancel() { draw = undefined; }, hidden: () => false, staticFrame: () => !motion.pending(),
  }, now => motion.advance(now));
  function input(now, yaw) {
    if (motion.observe({ selection: null, yaw, pitch: 0, lost: false }, now)) scene.invalidate();
  }
  function tick(now) { const scheduled = draw; draw = undefined; scheduled?.(now); }
  const result = await checkPrimitiveRelativeAxis({ whilePreviewed() {
    input(0, .09); input(55, .09); input(110, .09);
    assert.deepEqual(turns, []);
    tick(145);
    assert.deepEqual(turns, []);
    assert.deepEqual(expired, [["expired", 145]]);
    input(165, .09);
    for (const at of [181, 197, 213, 229, 245]) tick(at);
    assert.ok(Math.abs(turns.reduce((sum, step) => sum + step, 0) - .09) < 1e-10);
  } });
  assert.deepEqual(result.appliedCenter, [46.93, 12, -4.25]);
  assert.deepEqual(result.undoCenter, [50.1, 12, -4.25]);
  assert.equal(result.neighborsUnchanged, true);
});
