import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { allowSceneCameraOcr, readSceneCameraFrame } from "../src/spatial/sceneCameraOcr.ts";

test("scene OCR accepts only secure top-level HTTP 127.0.0.1", () => {
  const location = new URL("http://127.0.0.1:5173");
  assert.equal(allowSceneCameraOcr(location, true, true), true);
  assert.equal(allowSceneCameraOcr(location, false, true), false);
  assert.equal(allowSceneCameraOcr(location, true, false), false);
  assert.equal(allowSceneCameraOcr(new URL("http://localhost:5173"), true, true), false);
  assert.equal(allowSceneCameraOcr(new URL("https://127.0.0.1.test"), true, true), false);
});

test("capture draws one bounded frame and drops its canvas backing store", () => {
  const trace = [];
  const video = { videoWidth: 1920, videoHeight: 1080, readyState: 2 };
  const canvas = {
    getContext(type, options) {
      assert.equal(type, "2d"); assert.deepEqual(options, { alpha: false });
      return { drawImage: (...args) => trace.push(args) };
    },
    toDataURL(type) { assert.equal(type, "image/png"); return "data:image/png;base64,cG5n"; },
  };
  assert.equal(readSceneCameraFrame(video, () => canvas), "cG5n");
  assert.deepEqual(trace, [[video, 0, 0, 960, 540]]);
  assert.equal(canvas.width, 0);
  assert.equal(canvas.height, 0);
});

test("capture refuses a not-yet-loaded frame and releases invalid output", () => {
  assert.throws(() => readSceneCameraFrame({ videoWidth: 640, videoHeight: 480, readyState: 1 }, () => {
    assert.fail("not ready");
  }), /hazır değil/);
  const canvas = { getContext: () => ({ drawImage() {} }), toDataURL: () => "data:," };
  assert.throws(() => readSceneCameraFrame({ videoWidth: 640, videoHeight: 480, readyState: 2 }, () => canvas));
  assert.equal(canvas.width * canvas.height, 0);
});

test("scene read is an explicit action and late OCR results are discarded", () => {
  const file = readFileSync(new URL("../src/components/SceneCameraPreview.tsx", import.meta.url), "utf8");
  assert.match(file, /onClick=\{\(\) => void readFrame\(\)\}/);
  assert.match(file, /if \(next !== "live"\) cancelOcr\(\)/);
  assert.match(file, /pendingOcr.current !== job \|\| job.signal.aborted/);
});
