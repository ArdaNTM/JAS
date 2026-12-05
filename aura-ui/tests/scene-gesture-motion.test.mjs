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
test("stationary pinch jitter cannot rotate the scene but the cursor stays live", () => {
  const events = [], cursors = [];
  const control = createLiveSceneGrab(change => events.push(change), cursor => cursors.push(cursor));
  const trace = [[0, 0], [0, 0], [0, 0], [.0014, -.0017], [-.0016, .0011], [.0021, .0012], [0, 0]];
  for (const [dx, dy] of trace) control.consume([pinched(.5 + dx, .5 + dy)]);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].selection, { x: .5, y: .5 });
  assert.equal(cursors.length, trace.length);
  assert.notDeepEqual(cursors[3], cursors[4]);
});

test("slow movement crosses the noise radius without losing deltas or crossing a lost grab", () => {
  const events = [];
  const control = createLiveSceneGrab(change => events.push(change));
  for (let i = 0; i < 3; i++) control.consume([pinched(.5)]);
  for (const dx of [.001, .002, .004]) control.consume([pinched(.5 + dx)]);
  assert.equal(events.length, 2);
  assert.ok(Math.abs(events[1].yaw - .012) < 1e-8);
  assert.equal(control.consume([pinched(.505)]), "holding");
  assert.equal(control.consume([]), "searching");
  for (let i = 0; i < 3; i++) control.consume([pinched(.7)]);
  assert.equal(events.length, 3);
  assert.equal(events[2].yaw, 0);
  assert.equal(control.consume([pinched(.74)]), "action");
  assert.ok(Math.abs(events[3].yaw - .12) < 1e-8);
});

function pinched(x, y = .5) {
  return { confidence: .96, thumb: { x: x - .015, y }, index: { x: x + .015, y } };
}
