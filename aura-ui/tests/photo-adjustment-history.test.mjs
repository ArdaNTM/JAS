import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement, Children } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { addPhotoAdjustment, beginPhotoHistory, closePhotoAdjustmentGroup, DEFAULT_PHOTO_ADJUSTMENTS,
  stepPhotoAdjustment } from "../src/image/photoAdjustmentHistory.ts";
import { adjustPhoto } from "../src/image/offlinePhoto.ts";

test("one slider interaction is reversible and redo restores exact exported adjustment bytes", () => {
  const source = Uint8ClampedArray.from([20, 90, 130, 255, 220, 100, 19, 170]);
  const original = [...source];
  const pixels = history => [...adjustPhoto(source, history.current, { width: 2, height: 1 })];
  const start = beginPhotoHistory();
  let state = start;
  for (let brightness = 1; brightness < 50; brightness++) {
    state = addPhotoAdjustment(state, { ...state.current, brightness }, "brightness");
  }
  assert.equal(state.past.length, 1);
  assert.notDeepEqual(pixels(state), pixels(start));
  const adjusted = pixels(state);
  const undone = stepPhotoAdjustment(state, "undo");
  assert.deepEqual(pixels(undone), original);
  assert.deepEqual(pixels(stepPhotoAdjustment(undone, "redo")), adjusted);
  assert.deepEqual([...source], original);
  const changed = addPhotoAdjustment(undone, { ...undone.current,
    softLight: { ...undone.current.softLight, strength: 30 } }, "softLight.strength");
  assert.equal(changed.future.length, 0);
  assert.deepEqual(stepPhotoAdjustment(addPhotoAdjustment(changed, DEFAULT_PHOTO_ADJUSTMENTS), "undo").current, changed.current);

  const still = closePhotoAdjustmentGroup(state);
  assert.equal(addPhotoAdjustment(still, { ...still.current }, "brightness"), still);
  assert.equal(addPhotoAdjustment(still, { ...still.current, brightness: 51 }, "brightness").past.length, 2);
  let many = start;
  for (let value = 1; value <= 40; value++) many = addPhotoAdjustment(many, { ...many.current, contrast: value });
  assert.equal(many.past.length, 16);
  for (let i = 0; i < 17; i++) many = stepPhotoAdjustment(many, "undo");
  assert.equal(many.current.contrast, 24);
  assert.equal(many.future.length, 16);
  assert.deepEqual(beginPhotoHistory(), start);
});

test("production photo studio offers Turkish undo and redo with actionable scope", async () => {
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Studio, PhotoAdjustmentHistoryControls: Controls } = await vite.ssrLoadModule("/src/components/OfflinePhotoStudio.tsx");
    const calls = [];
    const props = { undo: false, redo: true, busy: false, buttonClass: "", onStep: direction => calls.push(direction) };
    const studio = renderToStaticMarkup(createElement(Studio));
    assert.match(studio, /Yerel görüntü stüdyosu/);
    assert.doesNotMatch(studio, /Görsel düzenleme geçmişi/);
    const html = renderToStaticMarkup(createElement(Controls, props));
    assert.match(html, /aria-label="Görsel düzenleme geçmişi"/);
    assert.match(html, /disabled="">Geri al</);
    assert.match(html, />Yinele</);
    const buttons = state => Children.toArray(Controls(state).props.children).slice(0, 2);
    buttons(props).forEach(button => button.props.onClick());
    buttons({ ...props, undo: true, busy: true }).forEach(button => button.props.onClick());
    buttons({ ...props, undo: true, redo: false }).forEach(button => button.props.onClick());
    assert.deepEqual(calls, ["redo", "undo"]);

    const source = readFileSync(new URL("../src/components/OfflinePhotoStudio.tsx", import.meta.url), "utf8");
    assert.match(source, /setSource\(ctx.getImageData[\s\S]*?setHistory\(beginPhotoHistory\(\)\)/);
    assert.match(source, /sliderEnd = \{ onBlur: endGroup, onPointerUp: endGroup, onPointerCancel: endGroup, onKeyUp: endGroup \}/);
    assert.match(source, /pngGate\.prepared\(ticket, generation.current, revision.current\)/);
    assert.match(source, /pngGate\.take\(png.ticket, generation.current, revision.current\)/);
  } finally { await vite.close(); }
});
