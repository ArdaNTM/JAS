import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

test("production HUD placement controls announce Turkish actions and keep reset reversibility visible", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Controls } = await server.ssrLoadModule("/src/components/HudPanelPlacement.tsx");
    const render = canUndo => renderToStaticMarkup(createElement(Controls, {
      title: "Mavi ev", canUndo, change: () => assert.fail("render must not invoke IPC"),
    }));
    assert.match(render(false), /role="group" aria-label="Panel konumu: Mavi ev"/);
    assert.match(render(false), /aria-disabled="true"[^>]*>Konumu geri al/);
    assert.match(render(true), /aria-disabled="false"[^>]*>Konumu geri al/);
    assert.match(render(true), /Konumu sıfırla/);
    assert.match(render(true), /Bu ekrandaki son taşıma veya sıfırlamayı geri al/);
    assert.match(render(true), /role="status"/);
    const overlay = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
    assert.match(overlay, /scene\?\.interactive && window\.auraDesktop\?\.hudPanelPlacement[\s\S]*hudPanelPlacement\?\.\(panel\.id, action\)/);
  } finally { await server.close(); }
});
