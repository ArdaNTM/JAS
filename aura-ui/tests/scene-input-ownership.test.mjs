import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSceneInputOwnership } from "../src/spatial/sceneInputOwnership.ts";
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
  assert.match(source, /window\.addEventListener\("blur", cancelPointer\)/);
  assert.match(source, /if \(document\.hidden\) \{ cancelPointer\(\); handMotion\.reset\(\); \}/);
  assert.match(source, /modes\.current\.playing, input\.dragging\(\), reduced\.matches/);
  assert.match(source, /Fareyle sürüklerken el hareketleri modeli döndürmez veya yakınlaştırmaz\./);
});
