import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import * as placement from "../src/components/officeDeskRevision.ts";

test("actual Turkish controls present separate A/B preview and apply, close clears draft", () => {
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/components/RoomDeskPlacement.tsx", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  let current = null, calls = 0, undo = 0, revision = placement.ORIGINAL_DESK;
  const module = { exports: {} };
  const make = (type, props) => ({ type, props });
  new Function("require", "module", "exports", outputText)(name => ({
    "react/jsx-runtime": { jsx: make, jsxs: make },
    react: { useState: () => [current, value => { current = value; }] },
    "./officeDeskRevision": placement,
  })[name], module, module.exports);
  const render = () => module.exports.default({
    revision, onApply(review) { ++calls; revision = placement.applyDeskPlacement(revision, review); },
    onUndo(expected) { assert.equal(expected, revision); ++undo; revision = placement.undoDeskPlacement(revision); },
  });
  const locate = (node, label) => {
    if (node?.type === "button" && (Array.isArray(node.props.children) ? node.props.children.join("") : node.props.children) === label) return node.props;
    for (const child of [node?.props?.children].flat()) { const hit = locateChild(child); if (hit) return hit; }
    function locateChild(child) { return child && typeof child === "object" ? locate(child, label) : undefined; }
  };
  assert.equal(locate(render(), "Masa konumunu uygula"), undefined);
  locate(render(), "Pencerenin solu için planı önizle").onClick();
  assert.equal(calls, 0);
  assert.equal(revision.side, "right");
  render().props.onToggle({ currentTarget: { open: false } });
  assert.equal(locate(render(), "Masa konumunu uygula"), undefined);
  locate(render(), "Pencerenin solu için planı önizle").onClick();
  locate(render(), "Masa konumunu uygula").onClick();
  assert.equal(calls, 1);
  assert.equal(revision.side, "left");
  locate(render(), "Masa konumunu geri al").onClick();
  assert.equal(undo, 1);
  assert.equal(revision.side, "right");
});

test("production viewport offers placement only for the existing office variant", async () => {
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const saved = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: View } = await vite.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const render = (target, active = true) => renderToStaticMarkup(createElement(View, { modelId: "room-v1", target, active }));
    assert.match(render("Modern çalışma odası"), /Çalışma masasını taşı/);
    assert.doesNotMatch(render("Modern çalışma odası"), /Masa konumunu uygula/);
    assert.doesNotMatch(render("Modern çalışma odası", false), /Çalışma masasını taşı/);
    assert.doesNotMatch(render("Küçük modern oturma odası"), /Çalışma masasını taşı/);
  } finally { if (saved === undefined) delete globalThis.window; else globalThis.window = saved; await vite.close(); }
});
