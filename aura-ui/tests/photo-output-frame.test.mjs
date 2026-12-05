import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { padPhotoOutput, parsePhotoOutputFrame } from "../src/image/photoOutputFrame.ts";
import { drawPhotoCopy } from "../src/image/renderPhotoCopy.ts";

test("output frame validates dimensions and centers whole original RGBA pixels with an odd remainder", () => {
  const img = { width: 2, height: 1, data: Uint8ClampedArray.of(11, 22, 33, 180, 44, 55, 66, 2) };
  assert.deepEqual(parsePhotoOutputFrame("5", "4", img), { width: 5, height: 4 });
  for (const [width, height] of [["1", "4"], ["5", "0"], ["1281", "1"], ["1e2", "2"], ["5", "1.5"]]) {
    assert.equal(parsePhotoOutputFrame(width, height, img), null);
  }
  assert.equal(padPhotoOutput(img, { width: 2, height: 1 }), img);
  const padded = padPhotoOutput(img, { width: 5, height: 4 });
  const expected = new Uint8ClampedArray(5 * 4 * 4);
  expected.set(img.data, (5 + 1) * 4);
  assert.deepEqual(padded, { width: 5, height: 4, data: expected });
  assert.equal(padPhotoOutput(img, { width: 1, height: 1 }), null);
  assert.deepEqual([...img.data], [11, 22, 33, 180, 44, 55, 66, 2]);
});

test("shared production compositor applies transparent frame after rotation/crop/color key and preserves rejected canvas", () => {
  let output;
  const canvas = { getContext: () => ({
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(4 * width * height) }),
    putImageData: image => { output = image; },
  }) };
  const source = { width: 3, height: 1, data: Uint8ClampedArray.of(90, 90, 90, 80, 255, 255, 255, 255, 80, 90, 100, 160) };
  const settings = { mode: "original", brightness: 0, contrast: 0,
    colorMask: { color: "#ffffff", tolerance: 0, feather: 0 } };
  const crop = { left: 1, top: 0, width: 2, height: 1 };
  const frame = { width: 3, height: 4 };
  assert.equal(drawPhotoCopy(canvas, source, settings, crop, 1, frame), true);
  assert.deepEqual([canvas.width, canvas.height], [3, 4]);
  const expected = new Uint8ClampedArray(3 * 4 * 4);
  expected.set([255, 255, 255, 0], (3 + 1) * 4);
  expected.set([80, 90, 100, 160], (6 + 1) * 4);
  assert.deepEqual(output.data, expected);
  assert.equal(drawPhotoCopy(canvas, source, settings, crop, 1, { width: 2, height: 1 }), false);
  assert.deepEqual(output.data, expected);
  assert.equal(drawPhotoCopy(canvas, source, settings, crop, 1), true);
  assert.deepEqual([canvas.width, canvas.height], [1, 2]);
  const panel = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
  assert.match(panel, /Saydam PNG tuvali/);
  assert.match(panel, /PNG’yi indirmek için tuvali büyüt veya kaldır/);
  assert.match(panel, /onClick=\{download\} disabled=\{busy \|\| frameDoesNotFit\}/);
});
