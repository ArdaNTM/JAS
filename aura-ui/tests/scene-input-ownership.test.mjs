import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSceneHandInputFence, createSceneInputOwnership } from "../src/spatial/sceneInputOwnership.ts";
import { createLiveSceneGrab, createLiveSceneZoom } from "../src/spatial/liveSceneHand.ts";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";

const point = (pointerId, clientX, clientY) => ({ pointerId, clientX, clientY });
const down = (pointerId, clientX = 0, clientY = 0, button = 0, isPrimary = true) =>
  ({ ...point(pointerId, clientX, clientY), button, isPrimary });

test("only the captured direct primary pointer can turn or finish the scene", () => {
  const input = createSceneInputOwnership(), captures = [];
  const capture = id => captures.push(id);
  assert.equal(input.begin(down(1, 0, 0, 2), capture), false);
  assert.equal(input.begin(down(2, 0, 0, 0, false), capture), false);
  assert.equal(input.begin(down(3), () => { throw new Error("no capture"); }), false);
  assert.equal(input.acceptsHand(), true);
  assert.equal(input.begin(down(7, 10, 20), capture), true);
  assert.equal(input.acceptsHand(), false);
  assert.equal(input.begin(down(8), capture), false);
  assert.equal(input.move(point(8, 200, 300)), null);
  assert.equal(input.end(point(8, 200, 300), true), null);
  assert.deepEqual(input.move(point(7, 13, 24)), { dx: 3, dy: 4 });
  assert.deepEqual(input.end(point(7, 13, 24), true), { pick: false });
  assert.equal(input.acceptsHand(), true);
  assert.deepEqual(captures, [7]);
});

test("capture loss or blur restores hand control without picking a part or keeping obsolete motion", () => {
  const input = createSceneInputOwnership(), seen = [];
  const motion = createSceneGestureMotion(value => seen.push(value));
  motion.observe({ yaw: .15, pitch: 0, lost: false }, 0);
  assert.equal(motion.pending(), true);
  assert.equal(input.begin(down(4), () => {}), true);
  motion.reset(); // the real scene resets live interpolation on direct pointer takeover
  assert.equal(input.acceptsHand(), false);
  assert.deepEqual(input.end(point(4, 0, 0), false), { pick: false });
  assert.equal(input.acceptsHand(), true);
  motion.advance(90);
  assert.deepEqual(seen, []);
  motion.observe({ yaw: .15, pitch: 0, lost: false }, 100);
  motion.advance(120);
  assert.ok(seen.length === 1 && seen[0].yaw > 0);
  assert.equal(input.begin(down(5), () => {}), true);
  assert.equal(input.cancel(), 5);
  assert.equal(input.cancel(), null);
  assert.equal(input.acceptsHand(), true);
  assert.equal(input.dragging(), false);
});

test("draw and real scene controls share direct-pointer ownership for live rotation and zoom", () => {
  const source = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(source, /input\.begin\(event, id => canvas\.setPointerCapture\(id\)\)\) return;\s*resetLiveHand\.current\(\);/);
  assert.match(source, /const handMayMove = \(\) => !disposed && active && !document\.hidden && input\.acceptsHand\(\)/);
  assert.match(source, /queueLiveHand\.current = preview => \{\s*if \(!handMayMove\(\)\)/);
  assert.match(source, /zoomLiveHand\.current = delta => \{\s*if \(handMayMove\(\)\) applySceneZoom\.current\(delta\)/);
  assert.match(source, /onZoom=\{delta => \{ zoomLiveHand\.current\(delta\); \}\}/);
  assert.match(source, /canvas\.addEventListener\("lostpointercapture", up\)/);
  assert.match(source, /window\.addEventListener\("blur", onWindowBlur\)/);
  assert.match(source, /if \(document\.hidden\) \{ cancelPointer\(\); handMotion\.reset\(\); paintHandCursor\(null\); \}/);
  assert.match(source, /modes\.current\.playing, input\.dragging\(\), reduced\.matches/);
  assert.match(source, /resetLiveHand\.current\(\);\s*paintHandCursor\(null\);/);
  assert.match(source, /handInputEpoch.current = \(\) => handMayMove\(\) \? input.handEpoch\(\) : null/);
  assert.match(source, /<SceneCameraPreview[\s\S]*?handInputEpoch=\{handInputEpoch\}/);
  const panel = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /const captureEpoch = syncInputEpoch\(\);[\s\S]*?!captureEpoch\)[\s\S]*?else if \(!duplicate\)[\s\S]*?inputFence.recordCapture\(captureEpoch\)/);
  assert.match(panel, /Sahne yeniden el kontrolüne açık olduğunda takip yeni kamera kareleriyle devam eder\./);
});

test("late camera results spanning a complete mouse drag cannot select or turn, then a fresh pinch reacquires", async () => {
  const input = createSceneInputOwnership(), seen = [], cursor = [];
  const grab = createLiveSceneGrab(change => seen.push(change), position => cursor.push(position));
  const fence = createSceneHandInputFence(input.handEpoch, grab.reset);
  const hand = (x) => [{ confidence: .98, thumb: { x, y: .50 }, index: { x: x + .02, y: .50 } }];
  const capture = () => {
    const epoch = fence.sync();
    if (epoch) fence.recordCapture(epoch);
    return epoch;
  };
  const emit = x => { if (fence.mayDeliver()) grab.consume(hand(x)); };
  for (let i = 0; i < 3; i++) { capture(); emit(.30); }
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].selection, { x: .31, y: .5 });
  capture();
  const late = Promise.resolve().then(() => emit(.55));
  assert.equal(input.begin(down(9), () => {}), true);
  assert.equal(input.end(point(9, 0, 0), true).pick, true);
  await late;
  assert.equal(seen.length, 1);
  assert.equal(cursor.at(-1), null);
  for (const x of [.55, .55]) { capture(); emit(x); }
  assert.equal(seen.length, 1);
  capture(); emit(.55);
  assert.equal(seen.length, 2);
  assert.equal(seen.at(-1).yaw, 0);
  capture(); emit(.59);
  assert.ok(seen.at(-1).yaw > 0);
});

test("capture loss resumes two-hand zoom only after three fresh calibration frames", () => {
  const input = createSceneInputOwnership(), seen = [];
  const zoom = createLiveSceneZoom(delta => seen.push(delta));
  const fence = createSceneHandInputFence(input.handEpoch, zoom.reset);
  const hand = x => ({ confidence: .99, thumb: { x, y: .5 }, index: { x: x + .02, y: .5 } });
  function sample(left, right) {
    const epoch = fence.sync();
    if (epoch) fence.recordCapture(epoch);
    if (fence.mayDeliver()) zoom.consume([hand(left), hand(right)]);
  }
  for (let i = 0; i < 3; i++) sample(.2, .5);
  assert.equal(input.begin(down(7), () => {}), true);
  sample(.2, .65);
  assert.equal(seen.length, 0);
  assert.deepEqual(input.end(point(7, 0, 0), false), { pick: false });
  for (let i = 0; i < 3; i++) sample(.2, .65);
  assert.equal(seen.length, 0);
  sample(.2, .75);
  assert.equal(seen.length, 1);
  assert.ok(seen[0] < 0);
});

test("window blur discards queued hand motion and rejects an old result even after immediate refocus", () => {
  const input = createSceneInputOwnership();
  const updates = [], cursor = [];
  const motion = createSceneGestureMotion(update => updates.push(update));
  const fence = createSceneHandInputFence(input.handEpoch, motion.reset);
  const scene = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  const handlers = scene.match(/const onWindowBlur = \(\) => \{[\s\S]*?const onWindowFocus = \(\) => \{[^\n]*\};/)?.[0];
  assert.ok(handlers, "production window handlers are present");
  const events = new Map();
  const window = new EventTarget();
  window.addEventListener = (name, handler) => events.set(name, handler);
  let pointerCancels = 0;
  new Function("input", "clearHandMotion", "paintHandCursor", "cancelPointer", "window",
    handlers + '\nwindow.addEventListener("blur", onWindowBlur); window.addEventListener("focus", onWindowFocus);'
  )(input, motion.reset, value => cursor.push(value), () => { pointerCancels++; input.cancel(); }, window);
  assert.match(scene, /input\.setWindowFocused\(document\.hasFocus\(\)\)/);
  assert.match(scene, /window\.addEventListener\("blur", onWindowBlur\);\s*window\.addEventListener\("focus", onWindowFocus\);/);
  assert.match(scene, /window\.removeEventListener\("blur", onWindowBlur\);\s*window\.removeEventListener\("focus", onWindowFocus\);/);

  const first = fence.sync();
  fence.recordCapture(first);
  motion.observe({ yaw: .15, pitch: 0, selection: null, lost: false }, 0);
  assert.equal(motion.pending(), true);
  events.get("blur")();
  assert.equal(input.acceptsHand(), false);
  assert.deepEqual(cursor, [null]);
  assert.equal(pointerCancels, 1);
  assert.equal(motion.advance(16), false);
  assert.deepEqual(updates, []);

  // No camera frame happened during blur; refocus alone must still fence it out.
  events.get("focus")();
  assert.equal(input.acceptsHand(), true);
  assert.notEqual(input.handEpoch(), first);
  assert.equal(fence.mayDeliver(), false);
  fence.recordCapture(fence.sync());
  assert.equal(fence.mayDeliver(), true);

  // Refocusing cannot clear a separate overlay suspension.
  input.setHandSuspended(true);
  events.get("blur")();
  events.get("focus")();
  assert.equal(input.acceptsHand(), false);
  assert.equal(fence.mayDeliver(), false);
  input.setHandSuspended(false);
  assert.equal(input.acceptsHand(), true);
  assert.equal(fence.mayDeliver(), false);
});
