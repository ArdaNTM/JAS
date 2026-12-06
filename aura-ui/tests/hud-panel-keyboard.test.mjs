import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

test("the actual keyboard move control renders with Turkish accessible text and never performs a move on render", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Control } = await server.ssrLoadModule("/src/components/HudPanelKeyboardMove.tsx");
    const html = renderToStaticMarkup(createElement(Control, {
      title: "Mavi ev", move: () => assert.fail("Motion must be explicit"),
    }));
    assert.match(html, /<button type="button" aria-pressed="false" aria-describedby="([^"]+)" aria-label="Klavye ile taşı: Mavi ev"/);
    const description = /aria-describedby="([^"]+)"/.exec(html)[1];
    assert.ok(html.includes(`id="${description}"`));
    assert.match(html, /Ok tuşlarıyla taşı. Shift ile daha küçük adım at. Esc veya Tab ile bırak./);
    assert.doesNotMatch(html, /role="status"/);
    const overlay = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
    assert.match(overlay, /scene\?\.interactive && <div className="hud-float-actions">[\s\S]*?hudNudgePanel\?\.\(panel\.id, direction, fine\)/);
  } finally { await server.close(); }
});
