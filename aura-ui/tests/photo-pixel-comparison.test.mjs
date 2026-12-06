import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drawPhotoComparison, encodeEditedPhoto, measurePhotoDifference, measureNewPhotoClipping } from "../src/image/photoPixelComparison.ts";

function canvasFixture() {
  let pixels, mime;
  const canvas = {
    getContext(type) {
      assert.equal(type, "2d");
      return {
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: (image, x, y) => { assert.deepEqual([x, y], [0, 0]); pixels = [...image.data]; },
      };
    },
    toBlob(emit, type) { mime = type; emit(new Blob([Uint8Array.from(pixels)], { type })); },
  };
  return { canvas, pixels: () => pixels, mime: () => mime };
}

test("actual local compositor paints alpha-weighted difference and encodes edited RGBA on a separate canvas", async () => {
  const data = new Uint8ClampedArray([10, 20, 30, 255, 10, 20, 30, 128, 10, 20, 30, 0]);
  const source = { width: 3, height: 1, data };
  const settings = { mode: "original", brightness: 20, contrast: 0 };
  const preview = canvasFixture(), exported = canvasFixture();
  const result = drawPhotoComparison(preview.canvas, source, settings, "difference");
  assert.deepEqual(result.stats, { visible: 2, changed: 2, peak: 26 });
  const expectedOverlay = [34, 211, 238, 26, 34, 211, 238, 13, 0, 0, 0, 0];
  assert.deepEqual(preview.pixels(), expectedOverlay);
  let emitted;
  assert.equal(encodeEditedPhoto(source, settings, blob => { emitted = blob; }, () => exported.canvas), true);
  assert.equal(exported.mime(), "image/png");
  const expectedEdited = [36, 46, 56, 255, 36, 46, 56, 128, 36, 46, 56, 0];
  assert.deepEqual([...new Uint8Array(await emitted.arrayBuffer())], expectedEdited);
  assert.deepEqual(preview.pixels(), expectedOverlay);
  assert.deepEqual([...source.data], [10, 20, 30, 255, 10, 20, 30, 128, 10, 20, 30, 0]);
  assert.equal(measurePhotoDifference(data, Uint8ClampedArray.from([1, 2, 3, 4])), null);
  const transparentChange = new Uint8ClampedArray(data); transparentChange[8] = 250;
  assert.deepEqual(measurePhotoDifference(data, transparentChange).stats, { visible: 2, changed: 0, peak: 0 });
  assert.equal(drawPhotoComparison(preview.canvas, { width: 1281, height: 1, data }, settings, "difference"), null);
});

test("production Turkish photo control is opt-in and does not turn the difference into an output mode", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Studio, PhotoDifferenceControl } = await vite.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const calls = [];
    const props = { show: false, busy: false, stats: null, onToggle: value => calls.push(value) };
    assert.doesNotMatch(renderToStaticMarkup(createElement(Studio)), /Sonra görünümünde piksel farkını göster/);
    const off = renderToStaticMarkup(createElement(PhotoDifferenceControl, props));
    assert.match(off, /Sonra görünümünde piksel farkını göster/);
    assert.doesNotMatch(off, /role="status"/);
    PhotoDifferenceControl(props).props.children[0].props.children[0].props.onChange({ currentTarget: { checked: true } });
    PhotoDifferenceControl({ ...props, busy: true }).props.children[0].props.children[0].props.onChange({ currentTarget: { checked: false } });
    assert.deepEqual(calls, [true]);
    const on = renderToStaticMarkup(createElement(PhotoDifferenceControl, { ...props, show: true, stats: { visible: 2, changed: 1, peak: 20 } }));
    assert.match(on, /PNG kopyasında maske yoktur/);
    assert.match(on, /2 görünür pikselden 1 tanesi değişti/);
    const studio = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
    assert.match(studio, /drawPhotoComparison\(canvas, source, settings, previewMode\)/);
    assert.match(studio, /encodeEditedPhoto\(source, settings, blob =>/);
  } finally { await vite.close(); }
});

test("new clipping isolates only newly saturated channels and retains per-pixel source alpha", async () => {
  const data = new Uint8ClampedArray([
    30, 128, 128, 128, 128, 220, 128, 255, 30, 220, 128, 255,
    0, 255, 128, 255, 30, 220, 128, 0,
  ]);
  const source = { width: 5, height: 1, data };
  const settings = { mode: "original", brightness: 0, contrast: 100 };
  const preview = canvasFixture(), actual = canvasFixture();
  const result = drawPhotoComparison(preview.canvas, source, settings, "clipping");
  assert.deepEqual(result, { stats: null, clipping: { shadow: 1, highlight: 1, mixed: 1 } });
  assert.deepEqual(preview.pixels(), [88,158,255,128,255,195,72,255,231,103,226,255,0,0,0,0,0,0,0,0]);
  let emitted;
  assert.equal(encodeEditedPhoto(source, settings, blob => { emitted = blob; }, () => actual.canvas), true);
  assert.deepEqual([...new Uint8Array(await emitted.arrayBuffer())],
    [0,128,128,128,128,255,128,255,0,255,128,255,0,255,128,255,0,255,128,0]);
  assert.equal(measureNewPhotoClipping(data, new Uint8ClampedArray(4)), null);
  assert.deepEqual(measureNewPhotoClipping(data, data).clipping, { shadow: 0, highlight: 0, mixed: 0 });
  assert.deepEqual(measureNewPhotoClipping(Uint8ClampedArray.from([0, 255, 0, 255]),
    Uint8ClampedArray.from([255, 0, 0, 255])).clipping, { shadow: 0, highlight: 0, mixed: 1 });
});

test("production clipping control exposes disjoint Turkish counts and remains display-only", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { PhotoClippingControl } = await vite.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const calls = [];
    const props = { show: false, busy: false, stats: null, onToggle: value => calls.push(value) };
    const off = renderToStaticMarkup(createElement(PhotoClippingControl, props));
    assert.match(off, /Yeni renk kanalı kırpılmasını göster/);
    assert.doesNotMatch(off, /role="status"/);
    PhotoClippingControl(props).props.children[0].props.children[0].props.onChange({ currentTarget: { checked: true } });
    PhotoClippingControl({ ...props, busy: true }).props.children[0].props.children[0].props.onChange({ currentTarget: { checked: false } });
    assert.deepEqual(calls, [true]);
    const on = renderToStaticMarkup(createElement(PhotoClippingControl, { ...props, show: true, stats: { shadow: 1, highlight: 2, mixed: 3 } }));
    assert.match(on, /PNG kopyasında maske yoktur/);
    assert.match(on, /Aynı sınırda kalan kanallar ve tam saydam pikseller sayılmaz/);
    assert.match(on, /Yalnız gölge \(mavi\): 1 · Yalnız parlak alan \(sarı\): 2 · İkisi birden \(mor\): 3 piksel/);
  } finally { await vite.close(); }
});
