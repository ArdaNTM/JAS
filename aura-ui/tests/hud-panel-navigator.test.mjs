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

test("keyboard dismissal waits for both confirmation and actual same-display removal", async () => {
  const { settleHudDismissal } = await import("../src/components/hudPanelFocus.ts");
  const calls = [];
  const node = name => ({ isConnected: true, focus: options => calls.push([name, options]) });
  const targets = { stillInWindow: true, viewportHasFocus: true, navigator: node("selector"), empty: node("empty") };
  const stillOpen = { interactive: true, displayId: 31, panels: [{ id: "ev" }, { id: "lamba" }] };
  const removed = { ...stillOpen, panels: [{ id: "lamba" }] };
  const attempt = { panelId: "ev", displayId: 31, phase: "pending", recoverFocus: true };
  assert.equal(settleHudDismissal(attempt, removed, targets), "waiting");
  const accepted = { ...attempt, phase: "confirmed" };
  assert.equal(settleHudDismissal(accepted, stillOpen, targets), "waiting");
  assert.deepEqual(calls, []);
  assert.equal(settleHudDismissal(accepted, removed, targets), "finished");
  assert.deepEqual(calls, [["selector", { preventScroll: true }]]);
  calls.length = 0;
  assert.equal(settleHudDismissal(accepted, { ...removed, panels: [] }, targets), "finished");
  assert.deepEqual(calls, [["empty", { preventScroll: true }]]);
});

test("dismissal never steals focus after a move, failed close, display change or click-through", async () => {
  const { settleHudDismissal } = await import("../src/components/hudPanelFocus.ts");
  const node = { isConnected: true, focus: () => assert.fail("Focus must remain with the user") };
  const targets = { stillInWindow: true, viewportHasFocus: true, navigator: node, empty: node };
  const scene = { interactive: true, displayId: 31, panels: [] };
  const accepted = { panelId: "ev", displayId: 31, phase: "confirmed", recoverFocus: true };
  for (const [attempt, current, focus] of [
    [{ ...accepted, recoverFocus: false }, scene, targets],
    [{ ...accepted, phase: "failed" }, scene, targets],
    [accepted, { ...scene, interactive: false }, targets],
    [accepted, { ...scene, displayId: 32 }, targets],
    [accepted, scene, { ...targets, viewportHasFocus: false }],
    [accepted, scene, { ...targets, stillInWindow: false }],
    [accepted, scene, { ...targets, empty: { ...node, isConnected: false } }],
  ]) assert.equal(settleHudDismissal(attempt, current, focus), "finished");
});

test("actual HUD wiring restores focus only after the IPC and DOM state settle", () => {
  const overlay = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
  assert.match(overlay, /recoverFocus: document\.activeElement === button/);
  assert.match(overlay, /await desktop\.hudDismissPanel\(id\)/);
  assert.match(overlay, /current === attempt[\s\S]*confirmed \? "confirmed" : "failed"/);
  assert.match(overlay, /useLayoutEffect\(\(\) => \{[\s\S]*settleHudDismissal\(dismissal, scene/);
  assert.match(overlay, /selectRef=\{panelNavigator\}/);
  assert.match(overlay, /scene\?\.interactive && scene\.panels\.length === 0 &&\s*<p[^>]+tabIndex=\{-1\}>Bu ekranda açık panel yok/);
  assert.match(overlay, /role="alert">Panel kapatılamadı/);
});
