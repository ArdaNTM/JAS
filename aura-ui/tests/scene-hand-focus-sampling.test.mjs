import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { createSceneHandInputFence } from "../src/spatial/sceneInputOwnership.ts";

const app = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("SceneCameraPreview.tsx", app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let fn;
(function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === "startTracking") fn = node;
  ts.forEachChild(node, visit);
})(ast);
assert.ok(fn);
const code = ts.transpileModule(fn.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

test("production camera loop leaves no sampling timer or frame callback while unfocused", async () => {
  const fixture = new Function("createSceneHandInputFence", `
    let focused = true, epoch = {}, timerId = 0, cap = [], scheduled = new Map(), frames = new Set(), listeners = new Map();
    let pending, offered = 0, applied = 0, canceled = 0, phase;
    const window = {
      addEventListener(type, cb) { listeners.set(type, cb); },
      removeEventListener(type, cb) { if (listeners.get(type) === cb) listeners.delete(type); }
    };
    const document = { hasFocus: () => focused, visibilityState: "visible" };
    const setTimeout = cb => { scheduled.set(++timerId,cb); return timerId; };
    const clearTimeout = id => scheduled.delete(id);
    const performance = { now: () => 0 };
    const video = { srcObject: {}, currentTime: 0, videoWidth: 640, videoHeight: 480 };
    const ref = { current: video }, callback = { current() {} }, tracking = { current: null };
    const zoomCallback = {}, cursorCallback = {}, resetCallback = {};
    const handInputEpoch = { current: () => focused ? epoch : null };
    const gestureMode = "grab", state = "live", localOcr = true, mirrored = false, sensitivity = "standard";
    const setTiming = () => {}, setGesture = () => {}, setProgress = value => { phase = value; };
    const stopTracking = () => { tracking.current?.abort(); tracking.current = null; };
    const openLocalHandInference = async () => ({ active: () => true });
    const createLiveSceneGrab = () => ({ reset() {}, consume() { applied++; return "searching"; } });
    const createGestureFrameSampler = () => ({ sample(v) { cap.push(v.currentTime); return {}; }, close() {} });
    const createSceneHandOutcomeWindow = () => ({ breakContinuity() {}, observe() {} });
    const createOfflineSceneHandSession = ({publish}) => ({
      start: () => true, stop() {},
      submit() { offered++; return new Promise(resolve => { pending = () => { publish([], "sample"); resolve(true); }; }); }
    });
    const createSceneHandTiming = () => ({ sourceSample() {}, observe() {}, duplicate() {} });
    const createSceneHandCadence = () => ({ intervalMs: () => 60, delayAfter: () => 60, observe() {} });
    const createSceneMediaContinuity = () => ({ observe: () => "continuous" });
    const SCENE_HAND_STALE_MS = 250, hasFreshSceneFrame = () => false;
    const waitForFreshSceneFrame = (video, delay, cb) => {
      frames.add(cb);
      return () => { if (frames.delete(cb)) canceled++; };
    };
    ${code}
    return {
      startTracking, stopTracking,
      tick(t) { video.currentTime = t; const [id, cb] = scheduled.entries().next().value; scheduled.delete(id); cb(); },
      focus(f, t) { video.currentTime = t; focused = f; epoch = {}; listeners.get(f ? "focus" : "blur")?.(); },
      complete() { pending(); },
      status: () => ({ delay: scheduled.size, frames: frames.size, cap: [...cap], offered, applied, canceled, phase, listeners: listeners.size }),
    };
  `)(createSceneHandInputFence);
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
  fixture.stopTracking();
  assert.equal(fixture.status().delay, 0);
  assert.equal(fixture.status().listeners, 0);
});
