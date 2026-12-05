import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { exportToyArmGlb } from "../src/components/toyArmGlb.ts";

test("the dedicated arm exporter rejects any other authored/unknown part", async () => {
  await assert.rejects(exportToyArmGlb("", undefined, "toy.head"), /oyuncak kolu bulunamadı/);
});

test("production Turkish export offers both sides separately and only on an active toy scene", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/ToyArmGlbExport.tsx");
    const html = renderToStaticMarkup(createElement(Panel, { target: "Oyuncak robot" }));
    assert.match(html, /Tek oyuncak kolunu dışa aktar/);
    assert.match(html, /Sol kol · GLB olarak indir/);
    assert.match(html, /Sağ kol · GLB olarak indir/);
    assert.match(html, /Fiziksel ölçek ve üretim doğrulanmadı/);
    const inspector = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
    assert.match(inspector, /active && !unavailable && creative === "toy-robot-v1" &&\s*<ToyArmGlbExport key=\{sceneKey\}/);
    assert.doesNotMatch(html, /<a |<form/);
  } finally { await server.close(); }
});
