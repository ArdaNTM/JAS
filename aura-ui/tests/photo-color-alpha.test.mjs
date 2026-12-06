import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adjustPhoto, photoInputErrorText, readPhotoHeader } from "../src/image/offlinePhoto.ts";
import { drawPhotoCopy } from "../src/image/renderPhotoCopy.ts";

const source = { width: 3, height: 2, data: Uint8ClampedArray.from([
  80, 90, 100, 255, 131, 90, 100, 120, 182, 90, 100, 200,
  0, 0, 0, 0, 255, 0, 0, 60, 80, 90, 100, 140,
]) };
const defaults = { mode: "original", brightness: 0, contrast: 0 };
const colorMask = { color: "#505a64", tolerance: 0, feather: 40 };
const alpha = (data) => [...data].filter((_, index) => index % 4 === 3);

test("color mask attenuates only existing alpha, classifies original colors and leaves input intact", () => {
  const snapshot = source.data.slice();
  assert.deepEqual(alpha(adjustPhoto(source.data, { ...defaults, colorMask }, source)), [0, 60, 200, 0, 60, 0]);
  assert.deepEqual(alpha(adjustPhoto(source.data, { ...defaults, colorMask, mode: "warm", brightness: 99 }, source)), [0, 60, 200, 0, 60, 0]);
  assert.deepEqual(alpha(adjustPhoto(source.data, { ...defaults, colorMask: { ...colorMask, feather: 0 } }, source)),
    [0, 120, 200, 0, 60, 0]);
  assert.deepEqual(adjustPhoto(source.data, { ...defaults, colorMask: { ...colorMask, color: "#xyz123" } }, source), snapshot);
  assert.deepEqual(source.data, snapshot);
});

test("shared preview/export compositor composes mask, crop and rotation; turning it off keeps the other edits", () => {
  let output;
  const canvas = { getContext: () => ({
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(4 * width * height) }),
    putImageData: image => { output = image; },
  }) };
  const crop = { left: 1, top: 0, width: 2, height: 2 };
  assert.equal(drawPhotoCopy(canvas, source, { ...defaults, colorMask }, crop, 1), true);
  assert.deepEqual([canvas.width, canvas.height], [2, 2]);
  assert.deepEqual(alpha(output.data), [60, 60, 0, 200]);
  assert.equal(drawPhotoCopy(canvas, source, defaults, crop, 1), true);
  assert.deepEqual(alpha(output.data), [60, 120, 140, 200]);
  const panel = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
  assert.match(panel, /Kopyada seçili rengi saydamlaştır/);
  assert.match(panel, /nesne ile fon otomatik ayrılmaz/);
  assert.equal([...panel.matchAll(/drawPhotoCopy\(canvas, source, settings, crop, orientation, effectiveFrame, reflection\)/g)].length, 2);
  assert.match(panel, /"image\/png"/);
});

test("photo read errors exposed by the controls are Turkish, including unexpected browser errors", () => {
  assert.throws(() => readPhotoHeader(new Uint8Array()), error => {
    assert.equal(photoInputErrorText(error), "Geçerli bir PNG veya JPEG dosyası seç.");
    return true;
  });
  assert.equal(photoInputErrorText(new Error("The requested resource could not be decoded.")), "Görsel okunamadı.");
  assert.equal(photoInputErrorText(undefined), "Görsel okunamadı.");
});
