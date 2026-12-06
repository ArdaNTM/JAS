import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { parseTransparentCropMargin, transparentPhotoCrop, validatePhotoCrop } from "../src/image/photoCrop.ts";
import { drawPhotoCopy } from "../src/image/renderPhotoCopy.ts";

const source = { width: 5, height: 4, data: Uint8ClampedArray.from({ length: 80 }, (_, i) =>
  i % 4 === 3 ? ({ 6: 255, 7: 128, 13: 1 })[Math.floor(i / 4)] ?? 0 : Math.floor(i / 4)) };

test("only alpha zero is excluded from a minimal bounding crop", () => {
  const crop = { left: "1", top: "1", width: "3", height: "2" };
  assert.deepEqual(transparentPhotoCrop(source), { kind: "draft", crop });
  assert.equal(transparentPhotoCrop({ ...source, data: new Uint8ClampedArray(80) }).kind, "empty");
  assert.equal(transparentPhotoCrop({ ...source, data: new Uint8ClampedArray(79) }).kind, "invalid");
  assert.equal(transparentPhotoCrop({ ...source, width: 1281 }).kind, "invalid");
  assert.equal(transparentPhotoCrop({ ...source, data: new Uint8ClampedArray(80).fill(255) }).kind, "unchanged");
  const pixel = new Uint8ClampedArray(80);
  pixel[79] = 1;
  assert.deepEqual(transparentPhotoCrop({ ...source, data: pixel }), {
    kind: "draft", crop: { left: "4", top: "3", width: "1", height: "1" },
  });
});

test("production compositor retains fractional alpha and internal holes after rotated applied crop", () => {
  const images = [];
  const canvas = { getContext: () => ({
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: image => images.push(image),
  }) };
  const old = [...source.data];
  const settings = { mode: "original", brightness: 0, contrast: 0 };
  const result = transparentPhotoCrop(source);
  assert.equal(drawPhotoCopy(canvas, source, settings, null, 1), true);
  assert.deepEqual([canvas.width, canvas.height], [4, 5]);
  assert.equal(drawPhotoCopy(canvas, source, settings, validatePhotoCrop(result.crop, source), 1), true);
  assert.deepEqual([canvas.width, canvas.height], [2, 3]);
  assert.deepEqual([...images[1].data].filter((_, i) => i % 4 === 3), [0, 255, 0, 128, 1, 0]);
  assert.deepEqual([...source.data], old);
});

const larger = { width: 7, height: 6, data: new Uint8ClampedArray(7 * 6 * 4) };
for (let y = 0; y < source.height; y++) {
  larger.data.set(source.data.subarray(y * 20, (y + 1) * 20), ((y + 1) * 7 + 1) * 4);
}

test("bounded margin does not grow the source or replace a selection when the full frame is requested", () => {
  for (const [text, value] of [["0", 0], ["128", 128], ["129", null], ["", null], ["-1", null],
    ["1,5", null], ["99999", null], ["2e1", null], [" 2", null]]) {
    assert.equal(parseTransparentCropMargin(text), value, text);
  }
  for (const bad of [NaN, Infinity, -1, 129, 1.5]) {
    assert.equal(transparentPhotoCrop(larger, bad).kind, "invalid");
  }
  assert.equal(transparentPhotoCrop(source, 1).kind, "margin-full");
  assert.equal(transparentPhotoCrop(larger, 128).kind, "margin-full");
  assert.equal(transparentPhotoCrop({ ...larger, data: new Uint8ClampedArray(168) }, 128).kind, "empty");
  const edge = new Uint8ClampedArray(168);
  edge[167] = 1;
  assert.deepEqual(transparentPhotoCrop({ ...larger, data: edge }, 2), {
    kind: "draft", crop: { left: "4", top: "3", width: "3", height: "3" },
  });
});

test("production rotation uses padded bounds and preserves the exact alpha and untouched source", () => {
  const images = [];
  const canvas = { getContext: () => ({
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: image => images.push(image),
  }) };
  const old = [...larger.data];
  const result = transparentPhotoCrop(larger, 1);
  assert.deepEqual(result, { kind: "draft", crop: { left: "1", top: "1", width: "5", height: "4" } });
  const settings = { mode: "original", brightness: 0, contrast: 0 };
  assert.equal(drawPhotoCopy(canvas, larger, settings, null, 1), true);
  assert.deepEqual([canvas.width, canvas.height], [6, 7]);
  assert.equal(drawPhotoCopy(canvas, larger, settings, validatePhotoCrop(result.crop, larger), 1), true);
  assert.deepEqual([canvas.width, canvas.height], [4, 5]);
  assert.deepEqual([...images[1].data].filter((_, i) => i % 4 === 3),
    [0,0,0,0, 0,0,255,0, 0,0,128,0, 0,1,0,0, 0,0,0,0]);
  assert.deepEqual([...larger.data], old);
});

test("rendered Turkish selector emits only an explicit local draft and respects disabled state", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true, include: [] },
    appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { TransparentCropControl } = await vite.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const reviews = [];
    const props = { source, disabled: true, onReview: value => reviews.push(value) };
    assert.match(renderToStaticMarkup(createElement(TransparentCropControl, props)), /disabled=""[^>]*>Saydam kenarlar olmadan seç/);
    TransparentCropControl(props).props.onClick();
    assert.deepEqual(reviews, []);
    TransparentCropControl({ ...props, disabled: false }).props.onClick();
    assert.deepEqual(reviews, [transparentPhotoCrop(source)]);
    const padded = { ...props, source: larger, disabled: false, margin: 1 };
    assert.match(renderToStaticMarkup(createElement(TransparentCropControl, padded)), /Saydam payla seçim oluştur/);
    TransparentCropControl(padded).props.onClick();
    assert.deepEqual(reviews[1], transparentPhotoCrop(larger, 1));
  } finally { await vite.close(); }
});
