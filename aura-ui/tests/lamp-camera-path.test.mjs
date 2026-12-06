import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("production camera path starts closed, stays local and is scoped to the current typed scene", async () => {
  const local = path => readFileSync(new URL("../src/components/" + path, import.meta.url), "utf8");
  const viewport = local("DynamicHologram3D.tsx");
  assert.match(viewport, /active && creative === "lamp-v1" && lampSceneState &&\s+<LampCameraPathPanel key={sceneKey} design={lampSceneState}/);
  const source = local("LampCameraPathPanel.tsx");
  assert.match(source, /if \(query.matches\) timeline.pause\(\)/);
  assert.match(source, /if \(document.hidden\) timeline.pause\(\)/);
  assert.match(source, /timeline.dispose\(\)/);
  assert.doesNotMatch(source, /getUserMedia|fetch\(/);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel } = await vite.ssrLoadModule("/src/components/LampCameraPathPanel.tsx");
    const html = renderToStaticMarkup(createElement(Panel, { design: { modelId: "lamp-v1",
      design: { color: "mavi", scale: 100, shadeWidth: 116 } } }));
    assert.match(html, /Masa lambası: kamera yolu/);
    assert.doesNotMatch(html, /<svg|Kamera yolunu oynat/);
  } finally { await vite.close(); }
});
