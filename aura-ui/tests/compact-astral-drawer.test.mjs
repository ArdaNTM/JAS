import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("compact Astral drawer reserves space for the independently scrollable panel", () => {
  const css = source("../src/astral-hud.css");
  const compact = css.split("@media (max-width: 480px), (max-height: 520px)")[1];
  assert.ok(compact);
  assert.match(compact, /\.astral-drawer-heading\s*\{[^}]*flex:\s*0 0 auto/);
  assert.match(compact, /\.astral-drawer-nav\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*overflow-x:\s*auto;[^}]*scroll-padding-inline:\s*8px/);
  assert.match(compact, /\.astral-drawer-body\s*\{[^}]*flex:\s*1 1 0;[^}]*min-height:\s*0/);
  assert.match(css, /\.astral-drawer-body\s*\{[^}]*overflow:auto/);
});

test("HUD entry supplies the real dialog, focusable tab strip and matching panel", () => {
  const app = source("../src/App.tsx");
  const drawer = source("../src/components/SystemDrawer.tsx");
  assert.match(app, /<SystemDrawer open=\{drawer\} startSection=\{drawerSection\}/);
  assert.match(drawer, /role="tablist" className="astral-drawer-nav"/);
  assert.match(drawer, /tabButtons.current\[nextId\]\?\.focus\(\)/);
  assert.match(drawer, /ref=\{body\} className="astral-drawer-body"/);
  assert.match(drawer, /role="tabpanel"\s+aria-labelledby=\{"aura-drawer-tab-" \+ id\}/);
});
