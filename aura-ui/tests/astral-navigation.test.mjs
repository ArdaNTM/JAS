import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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

test("visible HUD navigation renders both workspace states and wires only explicit local actions", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  try {
    const { default: Navigation } = await server.ssrLoadModule("/src/components/AstralWorkspaceNavigation.tsx");
    const calls = [];
    let canFocus = true;
    const props = { current: "hud", onSelect: value => calls.push(value), focusComposer: () => canFocus };
    const html = current => renderToStaticMarkup(React.createElement(Navigation, { ...props, current }));
    assert.match(html("hud"), /<nav[^>]+aria-label="AURA çalışma alanları"/);
    assert.match(html("hud"), /aria-pressed="true" aria-controls="aura-main-workspace">Ana HUD<\/button>.*aria-pressed="false"[^>]+>Yetenek merkezi/);
    assert.match(html("capabilities"), /aria-pressed="false"[^>]+>Ana HUD<\/button>.*aria-pressed="true" aria-controls="aura-main-workspace">Yetenek merkezi/);
    assert.match(html("hud"), /<a[^>]+href="#aura-composer">Sohbet ve görev alanına geç/);
    assert.deepEqual(calls, []);
    const [switcher, jump] = Navigation(props).props.children;
    switcher.props.children[1].props.onClick();
    switcher.props.children[0].props.onClick();
    assert.deepEqual(calls, ["capabilities", "hud"]);
    let prevented = 0;
    const event = { preventDefault() { prevented++; } };
    jump.props.onClick(event);
    canFocus = false;
    jump.props.onClick(event);
    assert.equal(prevented, 1, "preserve native anchor fallback when no form can be focused");
  } finally { await server.close(); }
});

test("HUD renders workspace selector immediately before its actual main view and uses shared composer focus", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<AstralWorkspaceNavigation current=\{mainView\} onSelect=\{setMainView\} focusComposer=\{focusComposer\} \/>\s*<main id="aura-main-workspace"/);
  assert.match(app, /function focusComposer\(\) \{\s*return focusAstralComposer\(commandInputRef.current, composerFormRef.current\)/);
  assert.doesNotMatch(app, /setMainView\(mainView === "hud"/);
});
