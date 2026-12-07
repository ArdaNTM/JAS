import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createSceneHandInputFence } from "../src/spatial/sceneInputOwnership.ts";

import { createSceneHandTiming } from "../src/spatial/sceneHandTiming.ts";
import { createSceneMediaContinuity } from "../src/spatial/sceneMediaContinuity.ts";

const app = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("SceneCameraPreview.tsx", app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let fn;
(function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === "startTracking") fn = node;
  ts.forEachChild(node, visit);
})(ast);
assert.ok(fn);
const code = ts.transpileModule(fn.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

function mountCamera() {
  return new Function("createSceneHandInputFence", "createSceneMediaContinuity", "realTiming", `
    let focused = true, epoch = {}, timerId = 0, cap = [], scheduled = new Map(), frames = new Set(), listeners = new Map(), sourceResets = [], results = [], cadenceResults = [];
    let pending, offered = 0, applied = 0, canceled = 0, phase;
    const window = {
      addEventListener(type, cb) { listeners.set(type, cb); },
      removeEventListener(type, cb) { if (listeners.get(type) === cb) listeners.delete(type); }
    };
    const document = { hasFocus: () => focused, visibilityState: "visible" };
    const setTimeout = cb => { scheduled.set(++timerId,cb); return timerId; };
    const clearTimeout = id => scheduled.delete(id);
    let clock = 0, owns = true;
    const performance = { now: () => clock };
    const mediaListeners = new Map();
    const video = { srcObject: {}, currentTime: 0, videoWidth: 640, videoHeight: 480, readyState: 4,
      addEventListener(type, cb) { mediaListeners.set(type, cb); },
      removeEventListener(type, cb) { if (mediaListeners.get(type) === cb) mediaListeners.delete(type); } };
    const ref = { current: video }, callback = { current() {} }, tracking = { current: null };
    const zoomCallback = {}, cursorCallback = {}, resetCallback = {};
    const handInputEpoch = { current: () => focused && owns ? epoch : null };
    const gestureMode = "grab", state = "live", localOcr = true, mirrored = false, sensitivity = "standard";
    const setTiming = () => {}, setGesture = () => {}, setProgress = value => { phase = value; };
    const stopTracking = () => { tracking.current?.abort(); tracking.current = null; };
    const openLocalHandInference = async () => ({ active: () => true });
    const createLiveSceneGrab = () => ({ reset() {}, consume() { applied++; return "searching"; } });
    const createGestureFrameSampler = () => ({ sample(v) { cap.push(v.currentTime); return {}; }, close() {} });
    const createSceneHandOutcomeWindow = () => ({ breakContinuity(reason) { sourceResets.push(reason); }, observe() {}, snapshot() {}, activeResetCounts() {} });
    const createOfflineSceneHandSession = ({publish}) => ({
      start: () => true, stop() {},
      submit() { offered++; return new Promise(resolve => { pending = () => { publish([], "sample"); resolve(true); }; }); }
    });
    const timing = realTiming();
    const createSceneHandTiming = () => ({ ...timing, observe(capture, prepared, completed, accepted) {
      results.push(accepted);
      timing.observe(capture, prepared, completed, accepted);
    } });
    const createSceneHandCadence = () => ({ intervalMs: () => 60, delayAfter: () => 60, observe(_elapsed, accepted) { cadenceResults.push(accepted); } });
    const SCENE_HAND_STALE_MS = 250, hasFreshSceneFrame = () => false;
    const waitForFreshSceneFrame = (video, delay, cb) => {
      frames.add(cb);
      return () => { if (frames.delete(cb)) canceled++; };
    };
    ${code}
    return {
      startTracking, stopTracking,
      clock(ms) { clock = ms; },
      owner(value) { owns = value; epoch = {}; },
      timing: () => timing.snapshot(),
      tick(t) { video.currentTime = t; const [id, cb] = scheduled.entries().next().value; scheduled.delete(id); cb(); },
      focus(f, t, changeOwner = true) { video.currentTime = t; focused = f; if (changeOwner) epoch = {}; listeners.get(f ? "focus" : "blur")?.(); },
      frame(time, width = video.videoWidth, height = video.videoHeight) {
        video.currentTime = time; video.videoWidth = width; video.videoHeight = height;
      },
      mediaState(state, event) { video.readyState = state; mediaListeners.get(event)?.(); },
      mediaListeners: () => mediaListeners.size,
      fresh() { const cb = frames.values().next().value; frames.delete(cb); cb(); },
      complete() { pending(); },
      metrics: () => ({ sourceResets: [...sourceResets], results: [...results], cadenceResults: [...cadenceResults] }),
      status: () => ({ delay: scheduled.size, frames: frames.size, cap: [...cap], offered, applied, canceled, phase, listeners: listeners.size }),
    };
  `)(createSceneHandInputFence, createSceneMediaContinuity, createSceneHandTiming);
}

test("production camera loop leaves no sampling timer or frame callback while unfocused", async () => {
  const fixture = mountCamera();
  await fixture.startTracking();
  fixture.tick(1);
  assert.equal(fixture.status().offered, 1);
  fixture.focus(false, 1.1);
  assert.equal(fixture.status().phase, "pointer");
  assert.equal(fixture.status().delay, 0);
  fixture.focus(true, 1.2);
  assert.equal(fixture.status().delay, 0, "don't start a second inference while the retired one is pending");
  fixture.complete();
  await Promise.resolve();
  assert.equal(fixture.status().applied, 0);
  assert.equal(fixture.status().delay, 1);
  fixture.tick(1.2);
  assert.equal(fixture.status().offered, 1, "image already visible at focus does not count as a fresh sample");
  assert.equal(fixture.status().frames, 1);
  fixture.focus(false, 1.3);
  assert.equal(fixture.status().frames, 0);
  assert.equal(fixture.status().canceled, 1);
  assert.equal(fixture.status().delay, 0);
  fixture.focus(true, 1.4);
  fixture.tick(1.5);
  fixture.complete();
  await Promise.resolve();
  assert.deepEqual(fixture.status().cap, [1, 1.5]);
  assert.equal(fixture.status().applied, 1);
  assert.deepEqual(fixture.metrics().results, [false, true]);
  assert.deepEqual(fixture.metrics().cadenceResults, [false, true]);
  fixture.stopTracking();
  assert.equal(fixture.status().delay, 0);
  assert.equal(fixture.status().listeners, 0);
});

test("production loop retires old landmarks for resize and clock rewind during pending inference", async () => {
  const fixture = mountCamera();
  await fixture.startTracking();
  fixture.tick(1);
  fixture.frame(1.1); // Normal media-clock advance is not a reset.
  fixture.complete();
  await Promise.resolve();
  assert.equal(fixture.status().applied, 1);
  fixture.tick(1.2);
  fixture.frame(1.3, 800, 600);
  fixture.complete();
  await Promise.resolve();
  assert.equal(fixture.status().applied, 1, "old-size result cannot move the scene");
  assert.equal(fixture.status().phase, "waiting");
  fixture.tick(1.3);
  assert.equal(fixture.status().offered, 2, "already displayed replacement frame may not be resampled");
  fixture.frame(1.4);
  fixture.fresh();
  fixture.complete();
  await Promise.resolve();
  assert.equal(fixture.status().applied, 2, "fresh frame reacquires in the new frame space");
  fixture.tick(1.5);
  fixture.frame(0.1);
  fixture.complete();
  await Promise.resolve();
  assert.equal(fixture.status().applied, 2, "old-clock result cannot move the scene");
  assert.deepEqual(fixture.metrics().results, [true, false, true, false]);
  assert.equal(fixture.metrics().sourceResets.filter(reason => reason === "source").length, 2);
  fixture.stopTracking();
});

test("rapid focus recovery retires delayed old-size input even before the scene owner changes", async () => {
  const fixture = mountCamera();
  await fixture.startTracking();
  fixture.tick(1);
  // A complete blur/refocus may occur while the worker is awaiting a result.
  // Keep the mock owner token unchanged to verify the camera loop's own guard.
  fixture.focus(false, 1.1, false);
  fixture.frame(1.2, 800, 600);
  fixture.focus(true, 1.2, false);
  fixture.complete();
  await Promise.resolve();
  assert.equal(fixture.status().applied, 0);
  assert.equal(fixture.status().phase, "waiting");
  fixture.tick(1.2);
  assert.equal(fixture.status().offered, 1);
  fixture.frame(1.3);
  fixture.fresh();
  fixture.complete();
  await Promise.resolve();
  assert.deepEqual(fixture.status().cap, [1, 1.3]);
  assert.equal(fixture.status().applied, 1);
  assert.deepEqual(fixture.metrics().results, [false, true]);
  assert.deepEqual(fixture.metrics().cadenceResults, [false, true]);
  fixture.stopTracking();
});

test("foreground cadence excludes deliberate pauses but retains real elapsed gaps", async () => {
  const fixture = mountCamera();
  await fixture.startTracking();
  async function frame(ms, media) {
    fixture.clock(ms);
    fixture.tick(media);
    fixture.clock(ms + 20);
    fixture.complete();
    await Promise.resolve();
  }
  await frame(100, 1);
  await frame(190, 1.09);
  fixture.focus(false, 1.09);
  fixture.focus(true, 5);
  await frame(4200, 5.03);
  fixture.owner(false);
  fixture.clock(4300);
  fixture.tick(5.13);
  fixture.owner(true);
  await frame(7000, 7.83);
  await frame(7200, 8.03); // Genuine active-phase delay must still be measurable.
  const measurement = fixture.timing();
  assert.equal(measurement.accepted, 5);
  assert.equal(measurement.source.sampled, 5);
  assert.deepEqual([measurement.gapP95Ms, measurement.source.captureGapP95Ms, measurement.source.videoGapP95Ms], [200, 200, 200]);
  assert.equal(measurement.p95Ms, 20);
  fixture.stopTracking();
});

test("an outage entirely inside pending inference rejects the old result and waits for a new frame", async () => {
  const fixture = mountCamera();
  await fixture.startTracking();
  fixture.clock(100);
  fixture.tick(1);
  fixture.clock(120);
  fixture.mediaState(1, "waiting");
  fixture.mediaState(1, "emptied");
  assert.equal(fixture.status().phase, "waiting");
  fixture.mediaState(4); // Ready again before the worker replies; old result still cannot return.
  fixture.complete();
  await Promise.resolve();
  assert.equal(fixture.status().applied, 0);
  assert.equal(fixture.timing().source.unavailable, 1, "a single outage is counted once");
  fixture.clock(185);
  fixture.tick(1);
  assert.equal(fixture.status().offered, 1, "the image retained through recovery is not a new inference");
  fixture.clock(205);
  fixture.frame(1.05);
  fixture.fresh();
  fixture.clock(220);
  fixture.complete();
  await Promise.resolve();
  assert.deepEqual(fixture.status().cap, [1, 1.05]);
  assert.deepEqual(fixture.metrics().results, [false, true]);
  assert.equal(fixture.status().applied, 1);
  assert.equal(fixture.timing().source.sampled, 2);
  assert.equal(fixture.timing().p95Ms, 15);
  fixture.stopTracking();
  assert.equal(fixture.mediaListeners(), 0);
  fixture.mediaState(1, "waiting");
  assert.equal(fixture.timing().source.unavailable, 1, "late callback cannot affect the stopped session");
});

test("readiness loss without a media event neither copies frames nor accepts a pending result", async () => {
  const fixture = mountCamera();
  await fixture.startTracking();
  fixture.clock(100);
  fixture.tick(1);
  fixture.clock(120);
  fixture.mediaState(1);
  fixture.complete();
  await Promise.resolve();
  assert.equal(fixture.status().applied, 0);
  fixture.clock(200);
  fixture.tick(1.1);
  assert.deepEqual(fixture.status().cap, [1]);
  fixture.mediaState(4);
  fixture.clock(280);
  fixture.tick(1.1);
  assert.deepEqual(fixture.status().cap, [1], "the latest held image still cannot be used");
  fixture.clock(300);
  fixture.frame(1.2);
  fixture.fresh();
  fixture.clock(315);
  fixture.complete();
  await Promise.resolve();
  assert.equal(fixture.status().applied, 1);
  assert.equal(fixture.timing().source.unavailable, 1);
  assert.equal(fixture.timing().p95Ms, 15);
  fixture.stopTracking();
});
