import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSceneHandCadence } from "../src/spatial/sceneHandCadence.ts";
import { createSceneDetectorSession } from "../src/spatial/sceneDetectorSession.ts";

test("quick sustained inference shortens the interval; slow or rejected frames back off", () => {
  const cadence = createSceneHandCadence();
  for (let i = 0; i < 3; i++) cadence.observe(22, true);
  assert.equal(cadence.intervalMs(), 90);
  cadence.observe(22, true);
  assert.equal(cadence.intervalMs(), 55);
  assert.equal(cadence.delayAfter(22), 33);
  cadence.observe(86, true);
  assert.equal(cadence.intervalMs(), 90);
  assert.equal(cadence.delayAfter(86), 12);
  cadence.observe(251, false);
  assert.equal(cadence.intervalMs(), 130);
  assert.equal(cadence.delayAfter(251), 12);
  for (let i = 0; i < 3; i++) cadence.observe(25, true);
  assert.equal(cadence.intervalMs(), 130);
  cadence.observe(25, true);
  assert.equal(cadence.intervalMs(), 55);
  cadence.observe(NaN, true);
  assert.equal(cadence.delayAfter(NaN), 130);
});

test("adaptive detector still rejects too-early, in-flight, slow and post-stop submissions", async () => {
  let now = 0, release, closed = 0, published = 0, slow = 0;
  const frame = () => ({ close: () => closed++ });
  const detector = createSceneDetectorSession({
    cadence: "adaptive-local", allowed: () => true, clock: () => now,
    detect: () => new Promise(resolve => { release = resolve; }),
    publish: () => published++, onSlowFrame: () => slow++,
  });
  assert.equal(await detector.submit(frame(), 0), false);
  assert.equal(detector.start(), true);
  const a = detector.submit(frame(), 0);
  assert.equal(await detector.submit(frame(), 55), false);
  now = 20; release([]);
  assert.equal(await a, true);
  assert.equal(await detector.submit(frame(), 54), false);
  now = 55;
  const b = detector.submit(frame(), 55);
  now = 310; release([]);
  assert.equal(await b, false);
  now = 322;
  const c = detector.submit(frame(), 322);
  detector.stop(); release([]);
  assert.equal(await c, false);
  assert.deepEqual([closed, published, slow], [6, 3, 1]);
});

test("camera panel uses the policy after serial inference and aborts active tracking", () => {
  const source = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(source, /cadence: "adaptive-local"/);
  assert.match(source, /await detector\.submit.*\n.*\n.*\n.*cadence\.observe/);
  assert.match(source, /cadence\.delayAfter\(now - sampledAt\)/);
  assert.match(source, /detector\.stop\(\); clearTimeout\(timer\)/);
});
