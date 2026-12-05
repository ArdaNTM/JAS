import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");

test("actual 3D mavi ev view renders comparison controls without activating camera by default", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  const priorWindow = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: Scene } = await server.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const html = renderToStaticMarkup(React.createElement(Scene, { target: "Küçük modern mavi ev", modelId: "house-v1", active: true }));
    assert.match(html, /Küçük modern mavi ev/);
    assert.match(html, /aria-pressed="false"[^>]*>Sahneye odaklan/);
    assert.match(html, /aria-pressed="false"[^>]*>Hafif çizim/);
    assert.match(html, /aria-expanded="false"[^>]*>Kamera ve el kontrolü/);
    assert.doesNotMatch(html, /Yerel kamerayı aç|Tek el döndürme ayarı|<video/);
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
    await server.close();
  }
});

test("comparison options use one renderer resize and one scene-keyed camera panel", () => {
  const scene = read("../src/components/DynamicHologram3D.tsx");
  const hand = read("../src/components/SceneCameraPreview.tsx");
  assert.equal((scene.match(/<SceneCameraPreview\b/g) ?? []).length, 1);
  assert.match(scene, /<SceneCameraPreview key=\{sceneKey\}/);
  assert.match(scene, /refreshDrawingDensity.current\(\);[\s\S]*?>Hafif çizim/);
  assert.doesNotMatch(scene, /key=\{(?:economyDrawing|sceneFocused)\}/);
  assert.match(hand, /\}, mirrored, sensitivity\);/);
});
