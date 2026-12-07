import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createLiveSceneGrab } from "../src/spatial/liveSceneHand.ts";
import { createSceneGestureMotion } from "../src/spatial/sceneGestureMotion.ts";
import { checkScopedGlbCopy, checkTranslatedProjectCopy } from "../benchmarks/placed-glb-copy-evidence.mjs";
import { checkPrimitiveQuarterTurnHistory } from "../benchmarks/primitive-assembly-evidence.mjs";
import { createSceneHandInputFence, createSceneInputOwnership } from "../src/spatial/sceneInputOwnership.ts";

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

function mountCamera({ onGesture, onGestureReset, ownership } = {}) {
  return new Function("createSceneHandInputFence", "createSceneMediaContinuity", "realTiming", "hooks", `
    let focused = true, epoch = {}, timerId = 0, cap = [], scheduled = new Map(), frames = new Set(), listeners = new Map(), sourceResets = [], results = [], cadenceResults = [];
    let pending, offered = 0, applied = 0, canceled = 0, phase;
    const window = {
      addEventListener(type, cb) { listeners.set(type, cb); },
      removeEventListener(type, cb) { if (listeners.get(type) === cb) listeners.delete(type); }
    };
    const document = { hasFocus: () => focused, visibilityState: "visible" };
    const setTimeout = (cb, delay) => { scheduled.set(++timerId,{ cb, delay }); return timerId; };
    const clearTimeout = id => scheduled.delete(id);
    let clock = 0, owns = true;
    const performance = { now: () => clock };
    const mediaListeners = new Map();
    const trackListeners = new Map();
    const track = { readyState: "live", muted: false, enabled: true,
      addEventListener(type, cb) { trackListeners.set(type, cb); },
      removeEventListener(type, cb) { if (trackListeners.get(type) === cb) trackListeners.delete(type); } };
    const stream = { getVideoTracks: () => [track] };
    const video = { srcObject: stream, currentTime: 0, videoWidth: 640, videoHeight: 480, readyState: 4,
      addEventListener(type, cb) { mediaListeners.set(type, cb); },
      removeEventListener(type, cb) { if (mediaListeners.get(type) === cb) mediaListeners.delete(type); } };
    const ref = { current: video }, callback = { current(change) { hooks.onGesture?.(change, clock); } }, tracking = { current: null };
    const zoomCallback = {}, cursorCallback = {}, resetCallback = { current: hooks.onGestureReset };
    const handInputEpoch = { current: () => hooks.ownership ? hooks.ownership.handEpoch() : focused && owns ? epoch : null };
    const gestureMode = "grab", state = "live", localOcr = true, mirrored = false, sensitivity = "standard";
    const setTiming = () => {}, setGesture = () => {}, setProgress = value => { phase = value; };
    const stopTracking = () => { tracking.current?.abort(); tracking.current = null; };
    const openLocalHandInference = async () => ({ active: () => true });
    const createLiveSceneGrab = (...args) => {
      const grab = hooks.onGesture ? hooks.createLiveSceneGrab(...args) : null;
      return { reset() { grab?.reset(); }, consume(hands) { applied++; return grab?.consume(hands) ?? "searching"; } };
    };
    const createGestureFrameSampler = () => ({ sample(v) { cap.push(v.currentTime); return {}; }, close() {} });
    const createSceneHandOutcomeWindow = () => ({ breakContinuity(reason) { sourceResets.push(reason); }, observe() {}, snapshot() {}, activeResetCounts() {} });
    const createOfflineSceneHandSession = ({publish}) => ({
      start: () => true, stop() {},
      submit() { offered++; return new Promise(resolve => { pending = (hands) => { publish(hands, "sample"); resolve(true); }; }); }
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
      tick(t) { video.currentTime = t; const [id, { cb }] = [...scheduled].sort((a, b) => a[1].delay - b[1].delay)[0]; scheduled.delete(id); cb(); },
      focus(f, t, changeOwner = true) { video.currentTime = t; focused = f; if (changeOwner) epoch = {}; listeners.get(f ? "focus" : "blur")?.(); },
      frame(time, width = video.videoWidth, height = video.videoHeight) {
        video.currentTime = time; video.videoWidth = width; video.videoHeight = height;
      },
      mediaState(state, event) { video.readyState = state; mediaListeners.get(event)?.(); },
      mediaListeners: () => mediaListeners.size,
      trackMute(muted, event) { track.muted = muted; trackListeners.get(event)?.(); },
      trackListeners: () => trackListeners.size,
      fresh() { const cb = frames.values().next().value; frames.delete(cb); cb(); },
      complete(hands = []) { pending(hands); },
      metrics: () => ({ sourceResets: [...sourceResets], results: [...results], cadenceResults: [...cadenceResults] }),
      status: () => ({ delay: scheduled.size, frames: frames.size, cap: [...cap], offered, applied, canceled, phase, listeners: listeners.size }),
    };
  `)(createSceneHandInputFence, createSceneMediaContinuity, createSceneHandTiming, { createLiveSceneGrab, onGesture, onGestureReset, ownership });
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

test("camera interruption clears queued grab motion during explicit Turkish turn and portable restore review", async () => {
  const turns = [], selections = [], discards = [];
  const motion = createSceneGestureMotion(change => {
    if (change.selection) selections.push(change.selection);
    else turns.push(change.yaw);
  }, reason => discards.push(reason));
  const fixture = mountCamera({ onGesture: motion.observe, onGestureReset: motion.reset });
  const point = x => [{ confidence: .95, thumb: { x: x - .0175, y: .5 }, index: { x: x + .0175, y: .5 } }];
  async function frame(ms, media, x) {
    fixture.clock(ms); fixture.tick(media);
    fixture.clock(ms + 5); fixture.complete(point(x));
    await Promise.resolve();
  }
  await fixture.startTracking();
  try {
    const evidence = await checkPrimitiveQuarterTurnHistory({
      async whileTurnPreviewed() {
        await frame(100, 1, .5);
        await frame(160, 1.06, .5);
        await frame(220, 1.12, .5);
        await frame(280, 1.18, .54);
        assert.equal(selections.length, 1);
        assert.equal(motion.pending(), true, "accepted rotation is queued, not drawn");
        assert.deepEqual(turns, []);
        fixture.clock(340); fixture.tick(1.24);
        fixture.clock(345); fixture.mediaState(1, "waiting");
        fixture.mediaState(4);
        fixture.complete(point(.70));
        await Promise.resolve();
        assert.equal(fixture.status().applied, 4);
        assert.equal(motion.pending(), false, "camera outage retires undrawn motion through production grab reset");
        assert.equal(motion.advance(350), false);
        assert.deepEqual(turns, []);
      },
      async whileRestorePreviewed() {
        fixture.clock(405); fixture.tick(1.24);
        assert.equal(fixture.status().offered, 5, "retained image was not offered as a fresh grab");
        fixture.clock(420); fixture.frame(1.30); fixture.fresh(); fixture.complete(point(.5));
        await Promise.resolve();
        assert.equal(selections.length, 1);
        await frame(480, 1.36, .5);
        assert.equal(selections.length, 1);
        await frame(540, 1.42, .5);
        assert.equal(selections.length, 2, "three fresh closed fingers are required to reacquire");
        await frame(600, 1.48, .54);
        assert.equal(motion.pending(), true);
        for (const t of [621, 637, 653, 669]) motion.advance(t);
        assert.ok(turns.length > 0 && turns.every(delta => delta > 0 && delta <= .06));
        assert.deepEqual(fixture.metrics().results, [true, true, true, true, false, true, true, true, true]);
      },
    });
    assert.ok(discards.includes("reset"));
    assert.deepEqual(evidence.restoredBoundsMm, [20, 14, 30]);
    assert.deepEqual(evidence.undoneBoundsMm, [30, 14, 20]);
    assert.equal(evidence.neighborsUnchanged, true);
    assert.equal(evidence.explicitApplyAndRestore, true);
  } finally { fixture.stopTracking(); }
});

test("camera-track mute retires an in-flight result even while the video element stays ready", async () => {
  const fixture = mountCamera();
  await fixture.startTracking();
  fixture.clock(100);
  fixture.tick(1);
  fixture.clock(120);
  fixture.frame(1.05); // Element stays HAVE_ENOUGH_DATA; there is no waiting event.
  fixture.trackMute(true, "mute");
  fixture.frame(1.10);
  fixture.trackMute(false, "unmute");
  fixture.complete();
  await Promise.resolve();
  assert.equal(fixture.status().applied, 0);
  assert.equal(fixture.timing().source.unavailable, 1);
  fixture.clock(180);
  fixture.tick(1.10);
  assert.deepEqual(fixture.status().cap, [1]);
  fixture.clock(200);
  fixture.frame(1.16);
  fixture.fresh();
  fixture.clock(215);
  fixture.complete();
  await Promise.resolve();
  assert.deepEqual(fixture.metrics().results, [false, true]);
  assert.equal(fixture.status().applied, 1);
  fixture.stopTracking();
  assert.equal(fixture.trackListeners(), 0);
});

test("camera-track mute without an event prevents copying while the video clock advances", async () => {
  const fixture = mountCamera();
  await fixture.startTracking();
  fixture.clock(100);
  fixture.tick(1);
  fixture.clock(120);
  fixture.trackMute(true);
  fixture.complete();
  await Promise.resolve();
  assert.equal(fixture.status().applied, 0);
  fixture.clock(180);
  fixture.tick(1.2);
  assert.deepEqual(fixture.status().cap, [1]);
  fixture.clock(250);
  fixture.frame(1.3);
  fixture.trackMute(false); // The next poll establishes a recovery baseline.
  fixture.fresh();
  assert.deepEqual(fixture.status().cap, [1]);
  fixture.clock(280);
  fixture.frame(1.36);
  fixture.fresh();
  fixture.complete();
  await Promise.resolve();
  assert.deepEqual(fixture.status().cap, [1, 1.36]);
  assert.equal(fixture.status().applied, 1);
  assert.equal(fixture.timing().source.unavailable, 1);
  fixture.stopTracking();
});

test("track mute at ready video does not apply queued hand motion or authorize a selected GLB copy", async () => {
  const turns = [], selections = [];
  const motion = createSceneGestureMotion(change => {
    if (change.selection) selections.push(change.selection);
    else turns.push(change.yaw);
  });
  const fixture = mountCamera({ onGesture: motion.observe, onGestureReset: motion.reset });
  const point = x => [{ confidence: .95, thumb: { x: x - .0175, y: .5 }, index: { x: x + .0175, y: .5 } }];
  async function frame(ms, media, x) {
    fixture.clock(ms); fixture.tick(media);
    fixture.clock(ms + 5); fixture.complete(point(x));
    await Promise.resolve();
  }
  await fixture.startTracking();
  try {
    const evidence = await checkScopedGlbCopy({
      async beforeExplicitCopy(key) {
        if (key === "applied") {
          await frame(100, 1, .5);
          await frame(160, 1.06, .5);
          await frame(220, 1.12, .5);
          await frame(280, 1.18, .54);
          assert.equal(selections.length, 1);
          assert.equal(motion.pending(), true);
          fixture.clock(340); fixture.tick(1.24);
          fixture.clock(345); fixture.frame(1.25);
          fixture.trackMute(true, "mute"); // Video element remains ready, without waiting.
          fixture.frame(1.26);
          fixture.trackMute(false, "unmute");
          fixture.complete(point(.70));
          await Promise.resolve();
          assert.equal(fixture.status().applied, 4);
          assert.equal(motion.pending(), false);
          motion.advance(365);
          assert.deepEqual(turns, []);
        } else {
          fixture.clock(405); fixture.tick(1.26);
          assert.equal(fixture.status().offered, 5);
          fixture.clock(420); fixture.frame(1.30); fixture.fresh(); fixture.complete(point(.5));
          await Promise.resolve();
          assert.equal(selections.length, 1);
          await frame(480, 1.36, .5);
          await frame(540, 1.42, .5);
          assert.equal(selections.length, 2);
          await frame(600, 1.48, .54);
          for (const t of [621, 637, 653, 669]) motion.advance(t);
          assert.ok(turns.length > 0 && turns.every(delta => delta > 0 && delta <= .06));
          assert.deepEqual(fixture.metrics().results, [true, true, true, true, false, true, true, true, true]);
        }
      },
    });
    assert.equal(fixture.timing().source.unavailable, 1);
    assert.deepEqual(evidence.centerMm, [6.25, 1, 0]);
    assert.deepEqual(evidence.appliedBoundsMm, [20, 14, 30]);
    assert.deepEqual(evidence.undoneBoundsMm, [30, 14, 20]);
    assert.equal(evidence.exportedPlacementCount, 1);
    assert.equal(evidence.sourceUnchanged, true);
  } finally { fixture.stopTracking(); }
});

test("brief manual pointer ownership cannot seed a selection or approve a reviewed translated GLB", async () => {
  const pointer = createSceneInputOwnership(), gestures = [];
  const fixture = mountCamera({ ownership: pointer, onGesture: change => gestures.push(change) });
  const point = { pointerId: 7, clientX: 120, clientY: 140 };
  const hand = [{ confidence: .98, thumb: { x: .30, y: .50 }, index: { x: .32, y: .50 } }];
  await fixture.startTracking();
  try {
    const evidence = await checkTranslatedProjectCopy({
      async whileTranslationReviewed(key) {
        if (key !== "applied") return;
        fixture.tick(1);
        fixture.complete(hand);
        await Promise.resolve();
        assert.equal(pointer.begin({ ...point, isPrimary: true, button: 0 }, () => {}), true);
        fixture.frame(1.1); // The only new frame arrived while manual input owned the scene.
        pointer.end(point, false);
        fixture.tick(1.1); // No tracking tick saw the scene in its paused state.
        assert.deepEqual(fixture.status().cap, [1]);
        assert.equal(fixture.status().frames, 1);
        fixture.frame(1.2);
        fixture.fresh();
        fixture.complete(hand);
        await Promise.resolve();
        fixture.tick(1.3);
        fixture.complete(hand);
        await Promise.resolve();
        assert.deepEqual(gestures, [], "the carried-over frame cannot contribute toward selection");
        fixture.tick(1.4);
        fixture.complete(hand);
        await Promise.resolve();
        assert.deepEqual(fixture.status().cap, [1, 1.2, 1.3, 1.4]);
        assert.deepEqual(gestures.map(change => change.selection), [{ x: .31, y: .50 }]);
        assert.deepEqual(fixture.metrics().results, [true, true, true, true]);
      },
    });
    assert.equal(evidence.explicitDownload, true);
    assert.deepEqual(evidence.exportedCenterMm, [6.25, -1.35, 0]);
    assert.deepEqual(evidence.appliedBoundsMm, [20, 14, 30]);
    assert.deepEqual(evidence.undoneBoundsMm, [30, 14, 20]);
    assert.equal(evidence.sourceUnchanged, true);
  } finally { fixture.stopTracking(); }
});
