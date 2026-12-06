import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("production lamp comparison is opt-in and renders two pictures from the same typed draft", async () => {
  const viewport = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
  assert.match(viewport, /active && creative === "lamp-v1" && lampSceneState &&\s+<LampFinishPanel key=/);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, FinishFrames } = await vite.ssrLoadModule("/src/components/LampFinishPanel.tsx");
    const props = { design: { modelId: "lamp-v1", design: { color: "kırmızı", scale: 120, shadeWidth: 140 } } };
    const closed = renderToStaticMarkup(createElement(Panel, props));
    assert.match(closed, /Masa lambası: mat ve metalik yüzey/);
    assert.doesNotMatch(closed, /polygon/);
    const open = renderToStaticMarkup(createElement(FinishFrames, props));
    const pictures = open.match(/<svg[\s\S]*?<\/svg>/g);
    const polygons = picture => Array.from(picture.matchAll(/<polygon points="([^"]+)" fill="([^"]+)"/g), match => match.slice(1, 3));
    assert.equal(pictures.length, 2);
    assert.match(pictures[0], /Mat yüzey/);
    assert.match(pictures[1], /Metalik yüzey/);
    const [a, b] = pictures.map(polygons);
    assert.ok(a.length > 100);
    assert.deepEqual(a.map(p => p[0]), b.map(p => p[0]));
    assert.notDeepEqual(a.map(p => p[1]), b.map(p => p[1]));
  } finally { await vite.close(); }
});
