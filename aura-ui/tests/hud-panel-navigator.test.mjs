import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("the production panel jump only focuses a connected article from this display", async () => {
  const { focusVisibleHudPanel } = await import("../src/components/hudPanelFocus.ts");
  const calls = [];
  const visible = [{ id: "ev" }, { id: "lamba" }];
  const locate = id => {
    calls.push(["locate", id]);
    return { isConnected: id === "ev", focus: options => calls.push(["focus", options]) };
  };
  assert.equal(focusVisibleHudPanel(visible, "diğer-ekran", locate), false);
  assert.equal(focusVisibleHudPanel(visible, "", locate), false);
  assert.deepEqual(calls, []);
  assert.equal(focusVisibleHudPanel(visible, "lamba", locate), false);
  assert.equal(focusVisibleHudPanel(visible, "ev", locate), true);
  assert.deepEqual(calls, [
    ["locate", "lamba"], ["locate", "ev"], ["focus", { preventScroll: true }],
  ]);
  assert.equal(focusVisibleHudPanel([], "ev", () => assert.fail("Dismissed panels must not receive focus")), false);
});

test("HUD panel navigation renders an inert, labeled Turkish native select and explicit button", async () => {
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Navigator } = await server.ssrLoadModule("/src/components/HudPanelNavigator.tsx");
    const html = renderToStaticMarkup(createElement(Navigator, {
      panels: [{ id: "a", title: "Mavi ev" }, { id: "b", title: "Mavi ev" }],
      onJump: () => assert.fail("Rendering must not move focus"),
    }));
    const [, labelId, selectId] = /<label id="([^"]+)" for="([^"]+)">Bu ekrandaki paneller<\/label>/.exec(html);
    assert.ok(html.includes(`aria-labelledby="${labelId}"`));
    assert.ok(html.includes(`<select id="${selectId}"`));
    assert.match(html, /<option value="" selected="">Panel seçin<\/option>/);
    assert.match(html, /<option value="a">1\. Mavi ev<\/option><option value="b">2\. Mavi ev<\/option>/);
    assert.match(html, /<button type="submit" disabled="">Panele git<\/button>/);
    const overlay = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
    assert.match(overlay, /scene\?\.interactive && scene\.panels\.length > 0 && <HudPanelNavigator panels=\{scene\.panels\}/);
    assert.match(overlay, /<article aria-label=\{panel\.title\} tabIndex=\{scene\?\.interactive \? -1 : undefined\}/);
    assert.match(overlay, /<p tabIndex=\{scene\?\.interactive \? 0 : undefined\}/);
  } finally { await server.close(); }
});
