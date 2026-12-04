import test from "node:test";
import assert from "node:assert/strict";
import { adjustPhoto, readPhotoHeader } from "../src/image/offlinePhoto.ts";

function pngHeader(width, height) {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  view.setUint32(12, 0x49484452);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

test("PNG safety bounds and preview downsize preserve aspect ratio", () => {
  assert.deepEqual(readPhotoHeader(pngHeader(2560, 1440)), {
    mime: "image/png", width: 2560, height: 1440, outputWidth: 1280, outputHeight: 720,
  });
  assert.throws(() => readPhotoHeader(pngHeader(4096, 4096)), /çok büyük/);
  assert.throws(() => readPhotoHeader(pngHeader(0, 10)), /çok büyük/);
  assert.throws(() => readPhotoHeader(new TextEncoder().encode("<svg></svg>")), /Geçerli bir PNG veya JPEG/);
});

test("JPEG scan reads dimensions from a bounded baseline frame", () => {
  const jpg = Uint8Array.of(
    255, 216, 255, 224, 0, 3, 0, 255, 192, 0, 11, 8, 0, 16, 0, 20, 1, 1, 17, 0,
  );
  assert.deepEqual(readPhotoHeader(jpg), { mime: "image/jpeg", width: 20, height: 16,
    outputWidth: 20, outputHeight: 16 });
  assert.throws(() => readPhotoHeader(jpg.subarray(0, 13)), /Geçerli bir PNG veya JPEG/);
});

test("pixel recipe preserves transparency and never mutates the source", () => {
  const input = Uint8ClampedArray.of(226, 73, 92, 48, 0, 255, 0, 0);
  assert.deepEqual([...adjustPhoto(input, { mode: "grayscale", brightness: 0, contrast: 0 })],
    [121, 121, 121, 48, 150, 150, 150, 0]);
  assert.deepEqual([...adjustPhoto(input, { mode: "original", brightness: 0, contrast: 0 })], [...input]);
  assert.deepEqual([...input], [226, 73, 92, 48, 0, 255, 0, 0]);
  const warm = adjustPhoto(input, { mode: "warm", brightness: 1000, contrast: 1000 });
  assert.equal(warm[0], 255);
  assert.equal(warm[3], 48);
});

test("the 2D light stays local, can brighten or darken and preserves alpha and input", () => {
  const width = 7, height = 3;
  const bytes = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < bytes.length; i += 4) bytes.set([100, 120, 140, 55], i);
  bytes.set([10, 20, 30, 0], (width + 1) * 4);
  const original = bytes.slice();
  const options = { mode: "original", brightness: 0, contrast: 0 };
  const lighting = { strength: 90, horizontal: 0, vertical: 50, spread: 45 };
  const bright = adjustPhoto(bytes, { ...options, softLight: lighting }, { width, height });
  const point = (index, x, y) => index.slice((y * width + x) * 4, (y * width + x) * 4 + 4);
  assert.ok(point(bright, 0, 1)[0] > point(bright, 0, 0)[0]);
  assert.deepEqual(point(bright, 6, 1), point(bytes, 6, 1));
  assert.deepEqual(point(bright, 1, 1), Uint8ClampedArray.of(10, 20, 30, 0));
  assert.equal(point(bright, 0, 1)[3], 55);
  const dark = adjustPhoto(bytes, { ...options, softLight: { ...lighting, strength: -90 } },
    { width, height });
  assert.ok(point(dark, 0, 1)[0] < 100);
  assert.deepEqual(bytes, original);
  assert.deepEqual(adjustPhoto(bytes, { ...options, softLight: {...lighting, strength: 0} },
    { width, height }), original);
  assert.deepEqual(adjustPhoto(bytes, { ...options, softLight: lighting },
    { width: width + 1, height }), original);
});

test("increasing spread extends the effect smoothly without changing peak strength", () => {
  const dimensions = { width: 9, height: 1 };
  const bytes = Uint8ClampedArray.from({ length: 36 }, () => 110);
  const options = { mode: "original", brightness: 0, contrast: 0 };
  const light = { strength: 70, horizontal: 50, vertical: 50, spread: 25 };
  const narrow = adjustPhoto(bytes, {...options, softLight: light }, dimensions);
  const wide = adjustPhoto(bytes, {...options, softLight: { ...light, spread: 80 } }, dimensions);
  assert.equal(narrow[4 * 4], wide[4 * 4]);
  assert.equal(narrow[1 * 4], 110);
  assert.ok(wide[1 * 4] > 110 && wide[1 * 4] < wide[4 * 4]);
  assert.deepEqual(adjustPhoto(bytes, { ...options, softLight: {...light, strength: Number.NaN} },
    dimensions), bytes);
});
