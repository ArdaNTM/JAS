import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLiveSceneGrab, sampleGestureFrame } from "../src/spatial/liveSceneHand.ts";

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
  assert.deepEqual(events[1], { selection: null, yaw: .13, pitch: 0, lost: false });
  ctrl.consume([]);
  ctrl.consume([hand(.8)]);
  ctrl.consume([hand(.8)]);
  ctrl.consume([hand(.8), hand(.4)]);
  ctrl.consume([hand(.8, .03, .79)]);
  ctrl.consume([hand(.8)]);
  assert.equal(events.length, 2);
});

test("capture clamps the RGB budget, wipes the canvas and clears frame bytes on disposal", () => {
  const trace = [];
  let rgba;
  const canvas = {
    getContext(type, options) {
      assert.equal(type, "2d"); assert.deepEqual(options, { alpha: false, willReadFrequently: true });
      return {
        drawImage: (...args) => trace.push(args),
        getImageData: (_x,_y,w,h) => {
          rgba = new Uint8ClampedArray(w*h*4).fill(17);
          return { data: rgba };
        },
      };
    },
  };
  const video = { videoWidth: 1920, videoHeight: 1080, readyState: 2 };
  const frame = sampleGestureFrame(video, () => canvas);
  assert.deepEqual(trace, [[video, 0, 0, 384, 216]]);
  assert.equal(canvas.width * canvas.height, 0);
  assert.equal(frame.rgb.byteLength, 384 * 216 * 3);
  assert.equal(new Uint8Array(frame.rgb)[0], 17);
  assert.equal(rgba[0], 0);
  frame.close();
  assert.equal(new Uint8Array(frame.rgb)[0], 0);
  assert.equal(sampleGestureFrame({ ...video, readyState: 1 }, () => assert.fail()), null);
});

test("camera and gestures are separate clicks, stop removes the inference session", () => {
  const panel = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /else void lifecycle\.current\?\.start\(\)/);
  assert.match(panel, /else void startTracking\(\)/);
  assert.match(panel, /if \(next !== "live"\) stopTracking\(\)/);
  assert.match(panel, /detector\.stop\(\); clearTimeout\(timer\); grab\.reset\(\)/);
  const scene = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(scene, /onGesture=\{change => \{ applyHandPreview\.current\(change\); \}\}/);
});
