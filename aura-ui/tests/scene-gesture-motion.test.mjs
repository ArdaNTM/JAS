import test from "node:test";
import assert from "node:assert/strict";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { createLiveSceneGrab } from "../src/spatial/liveSceneHand.ts";

const move = { selection: null, yaw: .12, pitch: -.06, lost: false };
test("one observed delta is distributed over display frames and never overshoots", () => {
  const events = [];
  const motion = createSceneGestureMotion(change => events.push(change));
  motion.observe(move, 100);
  assert.equal(motion.advance(98), true);
  for (const ms of [116, 132, 148, 164, 180, 196]) motion.advance(ms);
  assert.equal(events.length, 5);
  assert.ok(events.every(e => e.yaw > 0 && e.yaw < move.yaw));
  assert.ok(Math.abs(events.reduce((s, e) => s + e.yaw, 0) - move.yaw) < 1e-10);
  assert.ok(Math.abs(events.reduce((s, e) => s + e.pitch, 0) - move.pitch) < 1e-10);
});
test("reset or stalled display never replays buffered movement", () => {
  const events = [];
  const motion = createSceneGestureMotion(change => events.push(change));
  motion.observe(move, 100);
  motion.advance(300);
  motion.observe(move, 320);
  motion.reset();
  assert.equal(motion.advance(330), false);
  assert.deepEqual(events, []);
});
test("cursor has passive and grabbed states, then disappears on ambiguous tracking", () => {
  const events = [], cursors = [];
  const control = createLiveSceneGrab(change => events.push(change), cursor => cursors.push(cursor));
  const hand = (x, opening) => ({ confidence: .95, thumb: { x, y: .5 }, index: { x: x + opening, y: .5 } });
  control.consume([hand(.4, .11)]);
  assert.equal(cursors.at(-1).grabbed, false);
  for (let i = 0; i < 3; i++) control.consume([hand(.4, .03)]);
  assert.equal(cursors.at(-1).grabbed, true);
  assert.equal(events.length, 1);
  control.consume([hand(.4, .03), hand(.7, .03)]);
  assert.equal(cursors.at(-1), null);
  control.consume([hand(.7, .03)]);
  assert.equal(cursors.at(-1).grabbed, false);
  assert.equal(events.length, 1);
});
