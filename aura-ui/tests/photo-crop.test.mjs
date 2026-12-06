import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validatePhotoCrop, clipPhotoPixels } from "../src/image/photoCrop.ts";
import { drawPhotoCopy } from "../src/image/renderPhotoCopy.ts";

const bounds = { width: 3, height: 3 };
const input = { left: "1", top: "1", width: "2", height: "2" };
test("strict pixel coordinates accept edges and reject clipped, ambiguous and malformed regions", () => {
  assert.deepEqual(validatePhotoCrop(input, bounds), { left: 1, top: 1, width: 2, height: 2 });
  for (const change of [{ width: "3" }, { height: "0" }, { top: "-1" }, { left: "1.5" }, { width: "" }, { top: "1 " }])
    assert.equal(validatePhotoCrop({ ...input, ...change }, bounds), null);
  assert.equal(clipPhotoPixels(new Uint8ClampedArray(0), bounds, validatePhotoCrop(input, bounds)), null);
});

test("production canvas draws the expected edited crop and undo restores full canvas without mutating RGBA source", () => {
  const data = Uint8ClampedArray.from({ length: 36 }, (_, i) => i);
  const original = data.slice();
  const source = { ...bounds, data };
  let output;
  const canvas = {
    getContext: () => ({
      createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(4 * width * height) }),
      putImageData: (image, x, y) => { assert.deepEqual([x, y], [0, 0]); output = image; },
    }),
  };
  const settings = { mode: "original", brightness: 20, contrast: 0 };
  assert.equal(drawPhotoCopy(canvas, source, settings, validatePhotoCrop(input, bounds)), true);
  assert.deepEqual([canvas.width, canvas.height], [2, 2]);
  assert.deepEqual([...output.data], [42, 42, 44, 19, 46, 46, 48, 23, 54, 54, 56, 31, 58, 58, 60, 35]);
  assert.equal(drawPhotoCopy(canvas, source, settings, null), true);
  assert.deepEqual([canvas.width, canvas.height], [3, 3]);
  assert.deepEqual([...output.data.slice(16, 24)], [42, 42, 44, 19, 46, 46, 48, 23]);
  assert.deepEqual(data, original);
});

test("copy preview and synchronous PNG export share the applied crop, not draft fields", () => {
  const panel = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
  assert.equal((panel.match(/drawPhotoCopy\(canvas, source, settings, crop, orientation, effectiveFrame, reflection\)/g) ?? []).length, 2);
  assert.match(panel, /drawPhotoCopy\(canvas, source, settings, crop, orientation, effectiveFrame, reflection\)[^\n]*\n\s*canvas.toBlob/);
  assert.match(panel, /onClick=\{\(\) => \{ if \(validCrop\) \{ [^}]*setCrop\(validCrop\); \} \}\}>Kırpmayı önizle/);
  const review = panel.slice(panel.indexOf("<TransparentCropControl source="), panel.indexOf("{trimNotice?.source"));
  assert.match(review, /setCropDraft\(result\.crop\)/);
  assert.doesNotMatch(review, /\bsetCrop\(/);
  assert.match(panel, /Kırpmayı geri al/);
});
