import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adjustPhoto } from "../src/image/offlinePhoto.ts";
import { drawPhotoCopy } from "../src/image/renderPhotoCopy.ts";

const base = { mode: "original", brightness: 0, contrast: 0 };
const source = { width: 3, height: 1, data: Uint8ClampedArray.of(
  200, 100, 50, 127, 0, 100, 200, 0, 240, 240, 240, 255,
) };

test("saturation at zero is byte-identical; extremes, clamp, invalid values and alpha are bounded", () => {
  const change = saturation => [...adjustPhoto(source.data, { ...base, saturation })];
  assert.deepEqual(change(0), [...source.data]);
  assert.deepEqual(change(NaN), [...source.data]);
  assert.deepEqual(change(-100), [124, 124, 124, 127, 0, 100, 200, 0, 240, 240, 240, 255]);
  assert.deepEqual(change(100), [255, 76, 0, 127, 0, 100, 200, 0, 240, 240, 240, 255]);
  assert.deepEqual(change(1000), change(100));
  assert.deepEqual([...source.data], [200, 100, 50, 127, 0, 100, 200, 0, 240, 240, 240, 255]);
});

test("production preview and PNG compositor preserve original color-mask decisions, crop and pad with changed saturation", () => {
  let output;
  const canvas = { getContext: () => ({
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(4 * width * height) }),
    putImageData: image => { output = image; },
  }) };
  const mask = { color: "#c86432", feather: 0, tolerance: 0 };
  const crop = { left: 0, top: 0, width: 2, height: 1 };
  const frame = { width: 3, height: 1 };
  const reflection = { horizontal: true, vertical: false };
  assert.equal(drawPhotoCopy(canvas, source, { ...base, saturation: 100 }, crop, 0, frame, reflection), true);
  assert.deepEqual([...output.data], [0, 100, 200, 0, 255, 76, 0, 127, 0, 0, 0, 0]);
  assert.equal(drawPhotoCopy(canvas, source, { ...base, saturation: 100, colorMask: mask }, crop, 0, frame, reflection), true);
  assert.deepEqual([...output.data], [0, 100, 200, 0, 200, 100, 50, 0, 0, 0, 0, 0]);
  const panel = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
  assert.match(panel, /Renk doygunluğu:[\s\S]*Yalnız doygunluğu sıfırla/);
  assert.equal((panel.match(/drawPhotoCopy\(canvas, source, settings, crop, orientation, effectiveFrame, reflection\)/g) ?? []).length, 2);
  assert.match(panel, /current => \(\{ \.\.\.current, saturation: 0 \}\)/);
});
