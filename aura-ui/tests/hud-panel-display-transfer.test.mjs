import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

test("production transfer has a labeled Turkish keyboard select and requires explicit submit", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Control } = await server.ssrLoadModule("/src/components/HudPanelDisplayTransfer.tsx");
    const html = renderToStaticMarkup(createElement(Control, {
      title: "Mavi ev", topology: { revision: 5, targets: [{ id: 12, index: 2, total: 2, primary: true }] },
      move: () => assert.fail("Rendering must not move anything"),
      announce: () => assert.fail("Rendering must not publish"),
    }));
    assert.match(html, /aria-label="Ekran seçimi: Mavi ev"/);
    const [, id] = /<label for="([^"]+)">Hedef ekran<\/label>/.exec(html);
    assert.ok(html.includes(`<select id="${id}"`));
    assert.match(html, /<option value="12">Ana ekran · 2\/2<\/option>/);
    assert.match(html, /<button type="submit" disabled="">Seçilen ekrana taşı<\/button>/);
    const overlay = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
    assert.match(overlay, /key=\{scene\.placementTopology\.revision\}/);
    assert.match(overlay, /hudTransferPanel\?\.\(panel\.id, target, revision\)/);
    assert.doesNotMatch(readFileSync(new URL("../src/components/HudPanelDisplayTransfer.tsx", import.meta.url), "utf8"), /\.focus\(/);
  } finally { await server.close(); }
});
