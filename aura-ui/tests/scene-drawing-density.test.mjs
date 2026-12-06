import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sceneDrawingDensity } from "../src/components/sceneDrawingDensity.ts";

test("the optional density cap reduces backing pixels, not model or viewport units", () => {
  const pixels = (density) => Math.floor(800 * density) * Math.floor(500 * density);
  assert.equal(sceneDrawingDensity(2, false, false), 1.75);
  assert.equal(pixels(sceneDrawingDensity(2, false, false)), 1_225_000);
  assert.equal(pixels(sceneDrawingDensity(2, true, false)), 400_000);
  assert.equal(sceneDrawingDensity(0.8, false, false), 0.8);
  assert.equal(sceneDrawingDensity(0.8, true, false), 0.8);
  assert.equal(sceneDrawingDensity(2, false, true), 1.5);
  assert.equal(sceneDrawingDensity(2, true, true), 1);
  for (const invalid of [0, -2, Infinity, NaN]) assert.equal(sceneDrawingDensity(invalid, false, false), 1);
});

test("HUD density toggle resizes the existing renderer without altering camera session or effect identity", () => {
  const panel = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(panel, /aria-pressed=\{economyDrawing\}[\s\S]*?refreshDrawingDensity.current\(\);[\s\S]*?>Hafif çizim</);
  assert.match(panel, /const density = sceneDrawingDensity\(window.devicePixelRatio, economyDrawingRef.current, canvasMode\)/);
  assert.match(panel, /renderer.setPixelRatio\(density\);[\s\S]+?renderer.setSize\(width, height, false\)/);
  assert.match(panel, /refreshDrawingDensity.current = resize/);
  assert.match(panel, /refreshDrawingDensity.current = \(\) => \{\};/);
  assert.match(panel, /\}, \[modelId, active, target, creative, toySceneState, sceneKey, reliefWidth, lampSceneState, deskRevision\.side\]\);/);
  assert.match(panel, /<SceneCameraPreview key=\{sceneKey\}/);
});
