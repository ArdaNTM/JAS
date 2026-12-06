import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { parseDecorativeReliefBrief, reliefTitle } from "../src/components/decorativeRelief.ts";

test("the combined candidate exposes Turkish outline creation and separate cold local contour editing", async () => {
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const windowBefore = globalThis.window;
  const fetchBefore = globalThis.fetch;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    globalThis.fetch = () => assert.fail("A preview must not send requests");
    const { default: App } = await vite.ssrLoadModule("/src/App.tsx");
    const { default: Panel } = await vite.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const { default: Drawer } = await vite.ssrLoadModule("/src/components/SystemDrawer.tsx");
    const { default: Studio } = await vite.ssrLoadModule("/src/components/LocalImageStudio.tsx");
    const brief = "Sarı altıgenden dekoratif rozet oluştur";
    const start = renderToStaticMarkup(h(App));
    assert.match(start, /AURA sohbet mesajı/);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.ok(app.includes(brief));
    assert.match(app, /lazy\(\(\) => import\("\.\/components\/LocalImageStudio"\)\)/);
    assert.doesNotMatch(start, /Yerel kontur projesini aç|<video/);
    const relief = renderToStaticMarkup(h(Panel, { active: true, target: reliefTitle(parseDecorativeReliefBrief(brief)), modelId: "relief-v1" }));
    assert.match(relief, /2B kaynak kontur/);
    assert.match(relief, /altıgen/);
    assert.doesNotMatch(relief, /Yerel kontur projesini aç/);
    const studio = renderToStaticMarkup(h(Drawer, { open: true, startSection: "image", sections: { image: h(Studio) },
      onClose: () => assert.fail("Rendering must not change workspace state") }));
    assert.match(studio, /Çizgilerden dekoratif plaka/);
    assert.match(studio, /Yerel kontur projesini aç/);
    assert.doesNotMatch(studio, /Plaka kopyasını GLB olarak indir|Mevcut taslağı bu dosyayla değiştir|<video/);
  } finally {
    if (windowBefore === undefined) delete globalThis.window; else globalThis.window = windowBefore;
    globalThis.fetch = fetchBefore;
    await vite.close();
  }
});
