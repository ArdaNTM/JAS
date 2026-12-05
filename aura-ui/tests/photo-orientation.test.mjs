import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { orientPhotoPixels, orientedPhotoSize, turnPhoto } from "../src/image/photoOrientation.ts";
import { drawPhotoCopy } from "../src/image/renderPhotoCopy.ts";

const pixels = [
  [101, 2, 3, 0], [112, 5, 6, 13], [123, 8, 9, 255],
  [144, 15, 16, 23], [155, 18, 19, 255], [166, 21, 22, 45],
];
const source = { width: 3, height: 2, data: Uint8ClampedArray.from(pixels.flat()) };
const r = (image) => [...image.data].filter((_v, i) => i % 4 === 0);

test("non-square rotation maps actual RGBA without interpolation or source edits", () => {
  const cw = orientPhotoPixels(source, 1);
  assert.deepEqual([cw.width, cw.height], [2, 3]);
  assert.deepEqual([...cw.data], [pixels[3], pixels[0], pixels[4], pixels[1], pixels[5], pixels[2]].flat());
  assert.deepEqual(r(orientPhotoPixels(source, 2)), [166, 155, 144, 123, 112, 101]);
  assert.deepEqual(r(orientPhotoPixels(source, 3)), [123, 166, 112, 155, 101, 144]);
  assert.deepEqual(orientPhotoPixels(cw, 3), source);
  assert.deepEqual([...source.data], pixels.flat());
  assert.equal(orientPhotoPixels(source, 0), source);
  assert.deepEqual(orientedPhotoSize(source, 1), { width: 2, height: 3 });
  assert.equal(turnPhoto(turnPhoto(0, -1), 1), 0);
});

test("shared production canvas rotates only the applied crop, retaining its alpha and independent reset", () => {
  let output;
  const canvas = { getContext: () => ({
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(4 * width * height) }),
    putImageData: image => { output = image; },
  }) };
  const crop = { left: 1, top: 0, width: 2, height: 1 };
  const settings = { mode: "original", brightness: 0, contrast: 0 };
  assert.equal(drawPhotoCopy(canvas, source, settings, crop, 1), true);
  assert.deepEqual([canvas.width, canvas.height], [1, 2]);
  assert.deepEqual([...output.data], [pixels[1], pixels[2]].flat());
  assert.equal(drawPhotoCopy(canvas, source, settings, crop, 3), true);
  assert.deepEqual([...output.data], [pixels[2], pixels[1]].flat());
  assert.equal(drawPhotoCopy(canvas, source, settings, crop, 0), true);
  assert.deepEqual([canvas.width, canvas.height], [2, 1]);
  assert.deepEqual([...output.data], [pixels[1], pixels[2]].flat());
  const panel = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
  assert.match(panel, /orientedPhotoSize\(crop \?\? source, orientation\)/);
  assert.match(panel, /setOrientation\(0\)\}>Yalnız yönü sıfırla/);
});
