import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLiveSceneGrab, createLiveSceneZoom, createGestureFrameSampler } from "../src/spatial/liveSceneHand.ts";
import { createOfflineSceneHandSession } from "../src/spatial/offlineSceneHandSession.ts";

const hand = (x, gap = .035, confidence = .95) => ({
  confidence, thumb: { x: x - gap / 2, y: .5 }, index: { x: x + gap / 2, y: .5 },
});
test("three close frames select once; rotation is bounded and lost hands need rearming", () => {
  const events = [];
  const ctrl = createLiveSceneGrab(change => events.push(change));
  ctrl.consume([hand(.5, .15)]);
  ctrl.consume([hand(.5)]);
  ctrl.consume([hand(.5)]);
  assert.equal(events.length, 0);
  ctrl.consume([hand(.5)]);
  assert.deepEqual(events[0], { selection: { x: .5, y: .5 }, yaw: 0, pitch: 0, lost: false });
  ctrl.consume([hand(.8)]);
  assert.equal(events[1].selection, null);
  assert.ok(Math.abs(events[1].yaw - .26) < 1e-10);
  assert.equal(events[1].pitch, 0);
  assert.equal(events[1].lost, false);
  ctrl.consume([]);
  ctrl.consume([hand(.8)]);
  ctrl.consume([hand(.8)]);
  ctrl.consume([hand(.8), hand(.4)]);
  ctrl.consume([hand(.8, .03, .79)]);
  ctrl.consume([hand(.8)]);
  assert.equal(events.length, 2);
});

test("a session reuses the bounded surface but wipes pixels per frame and releases it on stop", () => {
  const trace = [];
  let rgba, allocations = 0, contexts = 0, clears = 0;
  const canvas = {
    getContext(type, options) {
      contexts++; assert.equal(type, "2d"); assert.deepEqual(options, { alpha: false, willReadFrequently: true });
      return {
        drawImage: (...args) => trace.push(args),
        clearRect: () => { clears++; },
        getImageData: (_x,_y,w,h) => {
          rgba = new Uint8ClampedArray(w*h*4).fill(17);
          return { data: rgba };
        },
      };
    },
  };
  const video = { videoWidth: 1920, videoHeight: 1080, readyState: 2 };
  const sampler = createGestureFrameSampler(() => { allocations++; return canvas; });
  assert.equal(sampler.sample({ ...video, readyState: 1 }), null);
  const frame = sampler.sample(video);
  const second = sampler.sample(video);
  assert.deepEqual(trace, [[video, 0, 0, 384, 216], [video, 0, 0, 384, 216]]);
  assert.deepEqual([allocations, contexts, clears], [1, 1, 2]);
  assert.equal(frame.rgb.byteLength, 384 * 216 * 3);
  assert.equal(new Uint8Array(frame.rgb)[0], 17);
  assert.equal(rgba[0], 0);
  frame.close();
  assert.equal(new Uint8Array(frame.rgb)[0], 0);
  assert.equal(new Uint8Array(second.rgb)[0], 17);
  second.close();
  sampler.close();
  assert.equal(canvas.width * canvas.height, 0);
  assert.equal(sampler.sample(video), null);
});

test("camera and gestures are separate clicks, stop removes the inference session", () => {
  const panel = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /else void lifecycle\.current\?\.start\(\)/);
  assert.match(panel, /else void startTracking\(\)/);
  assert.match(panel, /if \(next !== "live"\) stopTracking\(\)/);
  assert.match(panel, /detector\.stop\(\); clearWake\(\); clearTimeout\(stale\); resetCallback\.current\?\.\(\); control\.reset\(\); sampler\.close\(\)/);
  const scene = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(scene, /onGesture=\{change => \{ queueLiveHand\.current\(change\); \}\}/);
});

test("two-hand zoom calibrates, clamps changes and never uses stale calibration after loss", () => {
  const commands = [];
  const ctrl = createLiveSceneZoom(delta => commands.push(delta));
  const pair = spread => [hand(.5 - spread / 2), hand(.5 + spread / 2)];
  for (const spread of [.22, .31, .3, .31]) ctrl.consume(pair(spread));
  assert.deepEqual(commands, []);
  ctrl.consume(pair(.32).reverse());
  assert.deepEqual(commands, []);
  ctrl.consume(pair(.5));
  assert.deepEqual(commands, [-.18]);
  ctrl.consume([hand(.45)]); // track loss must not produce compensating zoom
  ctrl.consume(pair(.5));
  ctrl.consume(pair(.5));
  ctrl.consume(pair(.5).reverse());
  assert.deepEqual(commands, [-.18]);
  ctrl.consume(pair(.26));
  assert.deepEqual(commands, [-.18, .18]);
  ctrl.consume([hand(.3, .03, .79), hand(.6)]);
  ctrl.consume(pair(.63));
  assert.equal(commands.length, 2);
});

test("zoom stays within the scene and cannot run in parallel with single-hand control", () => {
  const panel = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /gestureMode === "zoom"\s*\? createLiveSceneZoom/);
  assert.match(panel, /disabled=\{gesture === "starting" \|\| gesture === "live"\}/);
  const scene = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(scene, /onZoom=\{delta => \{ zoomLiveHand\.current\(delta\); \}\}/);
  assert.match(scene, /zoomLiveHand\.current = delta => \{\s*if \(handMayMove\(\)\) applySceneZoom\.current\(delta\);/);
});

test("synthetic detector results drive scene zoom only during an active session", async () => {
  const commands = [];
  const ctrl = createLiveSceneZoom(delta => commands.push(delta));
  const encode = (x) => ({ confidence: .9, points: Array.from({ length: 21 }, () => [x, .5]) });
  let spread = .3;
  const session = createOfflineSceneHandSession({
    allowed: () => true,
    detect: async () => ({ schema: "aura.offline-hand-observations.v1", hands: spread === 0 ? [] :
      [encode(.5 - spread / 2), encode(.5 + spread / 2)] }),
    publish: ctrl.consume,
  });
  const frame = () => ({ close() {} });
  assert.equal(await session.submit(frame(), 0), false);
  assert.equal(session.start(), true);
  for (const t of [0, 100, 200]) assert.equal(await session.submit(frame(), t), true);
  spread = .55;
  await session.submit(frame(), 300);
  assert.deepEqual(commands, [-.18]);
  spread = 0;
  await session.submit(frame(), 400);
  spread = .4;
  await session.submit(frame(), 500);
  session.stop();
  await session.submit(frame(), 600);
  assert.deepEqual(commands, [-.18]);
});

test("valid slow inference can arm and rotate; a truly stale result or pause drops the grab", async () => {
  const commands = [];
  const statuses = [];
  const ctrl = createLiveSceneGrab(change => commands.push(change));
  let clock = 0, inferenceMs = 180, x = .5, gap = .035, visible = true;
  const session = createOfflineSceneHandSession({
    allowed: () => true,
    clock: () => clock,
    detect: async () => {
      clock += inferenceMs;
      const points = Array.from({ length: 21 }, () => [x, .5]);
      points[4] = [x - gap / 2, .5];
      points[8] = [x + gap / 2, .5];
      return { schema: "aura.offline-hand-observations.v1", hands: visible ? [{ confidence: .9, points }] : [] };
    },
    publish: hands => statuses.push(ctrl.consume(hands)),
    onSlowFrame: () => statuses.push("slow"),
  });
  const sample = async (idle = 90) => {
    const frame = { closed: 0, close() { this.closed++; } };
    const accepted = await session.submit(frame, clock);
    assert.equal(frame.closed, 1);
    clock += idle;
    return accepted;
  };
  assert.equal(session.start(), true);
  visible = false;
  await sample();
  visible = true;
  gap = .12;
  await sample();
  gap = .035;
  await sample(); await sample(); await sample();
  x = .6;
  await sample();
  assert.deepEqual(statuses, ["searching", "hand", "hand", "hand", "holding", "action"]);
  assert.deepEqual(commands.map(change => +change.yaw.toFixed(5)), [0, .26]);

  inferenceMs = 251;
  x = .7;
  assert.equal(await sample(), false);
  assert.deepEqual(statuses.slice(-2), ["searching", "slow"]);
  inferenceMs = 180;
  await sample(); await sample(); await sample(300);
  assert.equal(statuses.at(-1), "holding");
  x = .8;
  await sample();
  assert.deepEqual(statuses.slice(-2), ["searching", "hand"]);
  assert.deepEqual(commands.map(change => +change.yaw.toFixed(5)), [0, .26, 0]);
});
