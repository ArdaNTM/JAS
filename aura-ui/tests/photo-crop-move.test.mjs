import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { movePhotoCrop, photoCropOverlay, validatePhotoCrop } from "../src/image/photoCrop.ts";
import { drawPhotoCopy } from "../src/image/renderPhotoCopy.ts";

const bounds = { width: 4, height: 3 };
const original = { left: "1", top: "0", width: "2", height: "2" };

test("crop translation preserves dimensions, clamps at image edges and never repairs invalid drafts", () => {
  const lowerRight = movePhotoCrop(movePhotoCrop(original, bounds, "right", 10), bounds, "down", 10);
  assert.deepEqual(lowerRight, { left: "2", top: "1", width: "2", height: "2" });
  assert.equal(movePhotoCrop(lowerRight, bounds, "right", 1), lowerRight);
  assert.equal(movePhotoCrop(lowerRight, bounds, "down", 1), lowerRight);
  const invalid = { ...original, width: "" };
  assert.equal(movePhotoCrop(invalid, bounds, "right", 1), invalid);
  assert.deepEqual(photoCropOverlay(validatePhotoCrop(lowerRight, bounds), bounds), {
    left: "50%", top: "33.333333333333336%", width: "50%", height: "66.66666666666667%",
  });
});

test("production compositor only changes after explicit draft application, preserving source and rotation", () => {
  const draw = [];
  const canvas = { getContext: () => ({
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: image => draw.push([...image.data].filter((_, i) => i % 4 === 0)),
  }) };
  const rgba = Uint8ClampedArray.from({ length: 48 }, (_, index) => index % 4 === 3 ? 255 : Math.floor(index / 4));
  const source = { ...bounds, data: rgba };
  const untouched = [...rgba];
  const settings = { mode: "original", brightness: 0, contrast: 0 };
  const applied = validatePhotoCrop(original, source);
  const draft = movePhotoCrop(original, source, "down", 1);
  assert.equal(drawPhotoCopy(canvas, source, settings, applied, 1), true);
  assert.equal(drawPhotoCopy(canvas, source, settings, validatePhotoCrop(draft, source), 1), true);
  assert.deepEqual(draw, [[5, 1, 6, 2], [9, 5, 10, 6]]);
  assert.deepEqual([...source.data], untouched);
});

test("production Turkish crop move controls keep arrow keys scoped to the enabled move controls", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true, include: [] },
    appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { PhotoCropMoveControls } = await server.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const calls = [];
    const props = { disabled: false, step: 10, onMove: (...change) => calls.push(change), onStep: () => {} };
    assert.match(renderToStaticMarkup(createElement(PhotoCropMoveControls, props)), /Kırpma seçimini taşı[\s\S]+Sola taşı[\s\S]+10 piksel/);
    const keyboard = PhotoCropMoveControls(props).props.onKeyDown;
    let prevented = 0;
    for (const [tagName, key, ctrlKey] of [["SELECT", "ArrowLeft", false], ["BUTTON", "ArrowLeft", true], ["BUTTON", "ArrowDown", false]]) {
      keyboard({ target: { tagName }, key, ctrlKey, preventDefault: () => prevented++ });
    }
    assert.equal(prevented, 1);
    assert.deepEqual(calls, [["down", 10]]);
  } finally { await server.close(); }
});
