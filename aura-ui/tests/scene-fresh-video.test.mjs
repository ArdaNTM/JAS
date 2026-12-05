import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { waitForFreshSceneFrame } from "../src/spatial/sceneFreshVideoFrame.ts";

function fixture() {
  let next, fallback, delay, wakes = 0, canceled = [], cleared = [];
  const video = {
    requestVideoFrameCallback(fn) { next = fn; return 3; },
    cancelVideoFrameCallback(id) { canceled.push(id); },
  };
  const timer = { set(fn, ms) { fallback = fn; delay = ms; return 7; }, clear(id) { cleared.push(id); } };
  return { video, timer, start: (target = video) => waitForFreshSceneFrame(target, 55, () => wakes++, timer),
    frame: () => next?.(), fallback: () => fallback?.(), delay: () => delay,
    result: () => [wakes, canceled, cleared] };
}

test("duplicate capture resumes at the next fresh camera callback without queuing a fallback frame", () => {
  const x = fixture();
  x.start();
  assert.equal(x.delay(), 150);
  x.frame();
  x.frame(); x.fallback();
  assert.deepEqual(x.result(), [1, [], [7]]);
});

test("cancel, fallback, and missing frame APIs never create a second wakeup", () => {
  const expired = fixture();
  expired.start();
  expired.fallback(); expired.frame();
  assert.deepEqual(expired.result(), [1, [3], [7]]);
  const canceled = fixture();
  canceled.start()();
  canceled.fallback(); canceled.frame();
  assert.deepEqual(canceled.result(), [0, [3], [7]]);
  for (const target of [{}, { ...canceled.video, requestVideoFrameCallback() { throw Error("unavailable"); } }]) {
    const legacy = fixture();
    legacy.start(target);
    assert.equal(legacy.delay(), 55);
    legacy.fallback(); legacy.fallback();
    assert.deepEqual(legacy.result(), [1, [], [7]]);
  }
});

test("hand camera entry uses the one-shot wait only after a duplicate and cancels it on abort", () => {
  const panel = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /job.signal.addEventListener\("abort",[\s\S]*?cancelFrameWait\?\.\(\)/);
  assert.match(panel, /const duplicate = video.currentTime === lastFrameTime;[\s\S]*?await detector.submit[\s\S]*?if \(duplicate\) \{\s*cancelFrameWait = waitForFreshSceneFrame/);
});
