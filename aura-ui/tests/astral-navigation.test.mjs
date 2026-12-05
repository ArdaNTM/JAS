import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { focusAstralComposer } from "../src/spatial/astralNavigation.ts";

test("composer focus stays usable when a running action disables its input", () => {
  const focused = [];
  const input = { disabled: false, focus() { focused.push("input"); } };
  const form = { focus() { focused.push("form"); } };
  assert.equal(focusAstralComposer(input, form), true);
  input.disabled = true;
  assert.equal(focusAstralComposer(input, form), true);
  assert.equal(focusAstralComposer(null, form), true);
  assert.equal(focusAstralComposer(input, null), false);
  assert.deepEqual(focused, ["input", "form", "form"]);
});

test("HUD bypass links are first, have real landmarks and preserve focus after closing a scene", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/astral-hud.css", import.meta.url), "utf8");
  assert.match(app, /<nav className="astral-skip-links"[\s\S]*?href="#aura-main-workspace"[\s\S]*?href="#aura-composer"[\s\S]*?<\/nav>[\s\S]*?<header/);
  assert.match(app, /<main id="aura-main-workspace" ref=\{workspaceRef\} tabIndex=\{-1\}[\s\S]*?<CapabilityAndToolCenter/);
  assert.match(app, /<form id="aura-composer" ref=\{composerFormRef\} tabIndex=\{-1\}/);
  assert.match(app, /focusComposer\(\);\s*\}\}>3B çalışma alanını kapat/);
  assert.match(css, /\.astral-skip-links a:focus \{[\s\S]*?outline:2px solid/);
  assert.match(css, /:is\(#aura-main-workspace, #aura-composer\):focus-visible/);
});
