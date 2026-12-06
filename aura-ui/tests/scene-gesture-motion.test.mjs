import test from "node:test";
import assert from "node:assert/strict";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { createAstralFrameScheduler } from "../src/components/astralFrameScheduler.ts";
import { readFileSync } from "node:fs";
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

test("accepted samples are consumed before draw from one scene-frame queue; release stops the remaining tail", () => {
  const frames = new Map(), drawn = [], emitted = [];
  let serial = 0, hidden = false, rotation = 0;
  const motion = createSceneGestureMotion(change => {
    emitted.push(change);
    rotation += change.yaw;
  });
  const scene = createAstralFrameScheduler({
    request: draw => { frames.set(++serial, draw); return serial; },
    cancel: token => { frames.delete(token); },
    hidden: () => hidden, staticFrame: () => !motion.pending(),
  }, now => { motion.advance(now); drawn.push(rotation); });
  function tick(now) {
    const [token, draw] = [...frames.entries()][0];
    frames.delete(token);
    draw(now);
  }
  motion.observe({ ...move, selection: { x: .5, y: .5 } }, 0);
  assert.equal(rotation, 0, "selection may not apply a rotation before rendering");
  assert.equal(motion.pending(), false);
  emitted.length = 0;
  motion.observe(move, 0);
  scene.invalidate();
  assert.equal(rotation, 0);
  assert.equal(frames.size, 1);
  tick(16);
  assert.ok(drawn[0] > 0 && drawn[0] < move.yaw);
  motion.observe(move, 55);
  assert.equal(emitted.length, 1, "inference does not apply remainder between rendered frames");
  scene.invalidate();
  assert.equal(frames.size, 1);
  tick(64);
  assert.ok(drawn[1] > drawn[0]);
  motion.reset();
  tick(80);
  assert.equal(drawn[2], drawn[1]);
  assert.equal(frames.size, 0);
  motion.observe(move, 100);
  scene.invalidate();
  hidden = true; motion.reset(); scene.visibilityChanged();
  assert.equal(frames.size, 0);
  hidden = false; scene.visibilityChanged(); tick(200);
  assert.equal(drawn[3], drawn[2]);
});

test("production rotation uses the scene queue and invalidates on loss/visibility rather than camera rAF", () => {
  const camera = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  const scene = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(camera, /requestAnimationFrame|createSceneGestureMotion/);
  assert.match(camera, /if \(!cursor\?\.grabbed\) resetCallback\.current\?\.\(\)/);
  assert.match(scene, /onGestureReset=\{\(\) => \{ resetLiveHand\.current\(\); \}\}/);
  assert.match(scene, /handMotion\.advance\(performance\.now\(\)\);[\s\S]*renderer\.render\(/);
  assert.match(scene, /if \(document\.hidden\) \{[^}]*handMotion\.reset\(\)/);
});

test("one delayed draw does not catch up an entire observed turn at once", () => {
  const events = [];
  const motion = createSceneGestureMotion(change => events.push(change));
  motion.observe(move, 100);
  assert.equal(motion.advance(180), true);
  assert.equal(events.length, 1);
  assert.ok(Math.abs(Math.hypot(events[0].yaw, events[0].pitch) - .06) < 1e-10);
  assert.ok(Math.abs(events[0].yaw / events[0].pitch - move.yaw / move.pitch) < 1e-10);
  motion.advance(196);
  assert.equal(motion.advance(212), false);
  assert.equal(events.length, 3);
  assert.ok(events.every(e => Math.hypot(e.yaw, e.pitch) <= .06 + 1e-10));
  assert.ok(Math.abs(events.reduce((sum, e) => sum + e.yaw, 0) - move.yaw) < 1e-10);
  assert.ok(Math.abs(events.reduce((sum, e) => sum + e.pitch, 0) - move.pitch) < 1e-10);
});

test("one-clock draw continues a fresh bounded tail and discards it immediately after loss or stale time", () => {
  let pending = null, serial = 0, visible = 0;
  const motion = createSceneGestureMotion(change => { visible += Math.hypot(change.yaw, change.pitch); });
  const scene = createAstralFrameScheduler({
    request: draw => { pending = draw; return ++serial; },
    cancel: () => { pending = null; },
    hidden: () => false, staticFrame: () => !motion.pending(),
  }, now => motion.advance(now));
  const drawAt = now => { const callback = pending; pending = null; callback(now); };

  assert.equal(motion.observe({ ...move, yaw: .26, pitch: .26 }, 0), true);
  scene.invalidate();
  drawAt(90);
  assert.ok(Math.abs(visible - .06) < 1e-10);
  assert.equal(typeof pending, "function");
  const beforeExpiry = visible;
  drawAt(160); // max age; never apply leftover in a late burst.
  assert.equal(visible, beforeExpiry);
  assert.equal(pending, null);

  motion.observe(move, 180);
  scene.invalidate();
  drawAt(260);
  const partlyVisible = visible;
  motion.observe({ ...move, lost: true }, 261);
  drawAt(270);
  assert.equal(visible, partlyVisible);
  assert.equal(pending, null);
});
