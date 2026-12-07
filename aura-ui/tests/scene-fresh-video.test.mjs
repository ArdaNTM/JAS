import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasFreshSceneFrame, waitForFreshSceneFrame } from "../src/spatial/sceneFreshVideoFrame.ts";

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
  assert.match(panel, /function clearWake\(\)[\s\S]*?cancelFrameWait\?\.\(\)[\s\S]*?job.signal.addEventListener\("abort",[\s\S]*?clearWake\(\)/);
  assert.match(panel, /const duplicate = video.currentTime === lastFrameTime;[\s\S]*?await detector.submit[\s\S]*?if \(duplicate\) \{[\s\S]*?cancelFrameWait = waitForFreshSceneFrame/);
});

test("repeat compositor callbacks leave a single deadline and only a fresh camera time wakes the real sampler", () => {
  let currentTime = 3.2, samples = 0, registrations = 0, timers = 0, fallback;
  const callbacks = [], canceled = [];
  const video = {
    requestVideoFrameCallback(fn) { callbacks.push(fn); return ++registrations; },
    cancelVideoFrameCallback(id) { canceled.push(id); },
  };
  const timer = { set(fn, ms) { timers++; fallback = fn; assert.equal(ms, 150); return 12; },
    clear(id) { assert.equal(id, 12); } };
  const last = currentTime;
  const active = () => Number.isFinite(currentTime) && currentTime >= 0 && currentTime !== last;
  waitForFreshSceneFrame(video, 55, () => samples++, timer, active);
  const old = callbacks.shift();
  old();
  old(); // Late callback from prior registration cannot reset the next callback.
  callbacks.shift()();
  assert.equal(samples, 0);
  assert.equal(timers, 1, "duplicates do not push out the watchdog");
  assert.equal(registrations, 3);
  currentTime = 3.233;
  callbacks.shift()();
  fallback();
  assert.equal(samples, 1);
  assert.deepEqual(canceled, []);

  currentTime = last;
  const stop = waitForFreshSceneFrame(video, 55, () => samples++, timer, active);
  callbacks.shift()();
  stop();
  currentTime = 3.267;
  callbacks.shift()(); fallback();
  assert.deepEqual(canceled, [5]);
  assert.equal(samples, 1, "stop suppresses callback and deadline even when a new frame arrives");

  const camera = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(camera, /const baseline = \{ currentTime: lastFrameTime, videoWidth: video.videoWidth, videoHeight: video.videoHeight \};[\s\S]*?waitForFreshSceneFrame\(video, remaining,[\s\S]*?hasFreshSceneFrame\(video, baseline\)/);
});


test("same-time camera resize wakes continuity immediately, but invalid metadata waits for the watchdog", () => {
  const callbacks = [];
  let wakes = 0, deadline;
  const baseline = { currentTime: 3.2, videoWidth: 640, videoHeight: 480 };
  const video = { ...baseline, requestVideoFrameCallback(fn) { callbacks.push(fn); return callbacks.length; },
    cancelVideoFrameCallback() {} };
  const timer = { set(fn, ms) { deadline = fn; assert.equal(ms, 150); return 1; }, clear() {} };
  waitForFreshSceneFrame(video, 55, () => wakes++, timer, () => hasFreshSceneFrame(video, baseline));
  callbacks.shift()();
  assert.equal(wakes, 0);
  video.videoWidth = 0;
  callbacks.shift()();
  video.videoWidth = Infinity;
  callbacks.shift()();
  video.videoWidth = 100_000;
  callbacks.shift()();
  assert.equal(wakes, 0);
  video.videoWidth = 960;  // Browser resumed at the same timestamp, but old grip must be dropped.
  callbacks.shift()();
  assert.equal(wakes, 1);
  deadline();
  assert.equal(wakes, 1);
});
