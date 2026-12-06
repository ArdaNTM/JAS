import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");

test("focus is explicit, current-scene only and does not remount camera or renderer", () => {
  const panel = read("../src/components/DynamicHologram3D.tsx");
  assert.match(panel, /const sceneFocused = active && !unavailable && focusedScene === sceneKey/);
  assert.match(panel, /setFocusedScene\(null\); \}, \[sceneKey\]/);
  assert.match(panel, /aria-pressed=\{sceneFocused\}\s*onClick=\{\(\) => setFocusedScene\(sceneFocused \? null : sceneKey\)\}>Sahneye odaklan/);
  assert.match(panel, /showCameraControls && <aside[\s\S]+?<SceneCameraPreview key=\{sceneKey\}/);
  assert.match(panel, /new ResizeObserver\(resize\)/);
  assert.match(panel, /\}, \[modelId, active, target, creative, toySceneState, sceneKey, reliefWidth, lampSceneState, deskRevision\.side\]\);/);
});

test("focus puts camera and inspector below a larger model with short-height fallback", () => {
  const css = read("../src/astral-hud.css");
  assert.match(css, /\[data-scene-focus="true"\] \.astral-scene-layout-with-camera,\s*[^\n]*\.astral-engine-workbench \{\s*grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css, /\[data-scene-focus="true"\] \.astral-scene-camera \{ grid-row:auto; \}/);
  assert.match(css, /\[data-scene-focus="true"\] \.astral-hologram-viewport \{\s*height:clamp\(310px,62vh,700px\)/);
  assert.match(css, /@media \(max-height:520px\) \{\s*[^\n]+height:clamp\(245px,68vh,380px\)/);
});
