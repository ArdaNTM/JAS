import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adjustPhoto, photoChannelOffset } from "../src/image/offlinePhoto.ts";
import { measureNewPhotoClipping, createPhotoComparisonRenderer } from "../src/image/photoPixelComparison.ts";
import { beginPhotoHistory, addPhotoAdjustment, applyPhotoReference, photoReferenceChanges, stepPhotoAdjustment } from "../src/image/photoAdjustmentHistory.ts";

test("independent channel edits affect only visible matching values and participate in native clipping analysis", () => {
  const prior = Uint8ClampedArray.of(240, 10, 30, 255, 10, 1, 150, 128, 40, 50, 60, 0);
  const edit = { ...beginPhotoHistory().current, channels: { red: 999, green: -10, blue: NaN } };
  const now = adjustPhoto(prior, edit, { width: 3, height: 1 });
  assert.equal(photoChannelOffset(1.7), 2);
  assert.deepEqual([...now], [255, 0, 30, 255, 58, 0, 150, 128, 40, 50, 60, 0]);
  assert.deepEqual(measureNewPhotoClipping(prior, now).clipping, { shadow: 1, highlight: 0, mixed: 1 });
  assert.deepEqual([...prior], [240, 10, 30, 255, 10, 1, 150, 128, 40, 50, 60, 0]);
});

test("split compares pinned and current channels; undo and color copy do not overwrite light", () => {
  const empty = beginPhotoHistory();
  const base = { ...empty.current, channels: { red: 20, green: 0, blue: 0 } };
  const current = { ...empty.current, channels: { red: 0, green: 0, blue: 18 }, softLight: { ...empty.current.softLight, spread: 90 } };
  const history = addPhotoAdjustment(empty, current);
  assert.deepEqual(photoReferenceChanges(current, base), { color: true, light: true, all: true });
  const copied = applyPhotoReference(history, base, "color");
  assert.deepEqual(copied.current.channels, base.channels);
  assert.strictEqual(copied.current.softLight, current.softLight);
  assert.strictEqual(stepPhotoAdjustment(copied, "undo").current, current);
  assert.equal(applyPhotoReference(copied, empty.current, "all").current.channels, undefined);
  const source = { width: 2, height: 1, data: Uint8ClampedArray.of(10, 20, 30, 255, 10, 20, 30, 128) };
  let pixels;
  const canvas = { getContext: () => ({createImageData: () => ({ data: new Uint8ClampedArray(8) }), putImageData: i => { pixels = i.data; }}) };
  const compositor = createPhotoComparisonRenderer();
  assert.ok(compositor.draw(canvas, source, current, "split", 50, { source, settings: base }));
  assert.deepEqual([...pixels], [30, 20, 30, 255, 10, 20, 48, 128]);
  assert.ok(compositor.draw(canvas, source, current, "split", 50, { source: { ...source }, settings: base }));
  assert.deepEqual([...pixels], [10, 20, 30, 255, 10, 20, 48, 128]);
  const ui = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
  assert.match(ui, /Renk kanalı düzeltmesi/);
  assert.match(ui, /photoChannelOffset\(event\.currentTarget\.valueAsNumber\)/);
  assert.match(ui, /"channel\." \+ field/);
});
