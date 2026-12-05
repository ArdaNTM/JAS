import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { handleSceneViewKey } from "../src/components/sceneViewKeys.ts";

test("the scene uses bounded orbit increments, zoom and reset only when accepted", () => {
  const calls = [];
  let consumed = 0;
  let accepted = true;
  const invoke = (key, modifiers) => handleSceneViewKey({ key, preventDefault: () => consumed++, ...modifiers }, {
    orbit: (...args) => { calls.push(["orbit", ...args]); return accepted; },
    zoom: delta => { calls.push(["zoom", delta]); return accepted; },
    reset: () => { calls.push(["reset"]); return accepted; },
  });
  assert.equal(invoke("ArrowLeft"), true);
  assert.equal(invoke("ArrowUp"), true);
  assert.equal(invoke("ArrowDown"), true);
  assert.equal(invoke("ArrowRight"), true);
  assert.equal(invoke("+", { shiftKey: true }), true);
  assert.equal(invoke("="), true);
  assert.equal(invoke("-"), true);
  assert.equal(invoke("Home"), true);
  assert.deepEqual(calls, [
    ["orbit", -Math.PI / 18, 0], ["orbit", 0, -Math.PI / 18],
    ["orbit", 0, Math.PI / 18], ["orbit", Math.PI / 18, 0],
    ["zoom", -0.7], ["zoom", -0.7], ["zoom", 0.7], ["reset"],
  ]);
  assert.equal(consumed, 8);
  assert.equal(invoke("Tab"), false);
  assert.equal(invoke("Escape"), false);
  assert.equal(invoke("ArrowRight", { altKey: true }), false);
  assert.equal(invoke("Home", { ctrlKey: true }), false);
  assert.equal(invoke("Home", { metaKey: true }), false);
  assert.equal(invoke("Home", { shiftKey: true }), false);
  assert.equal(invoke("ArrowLeft", { isComposing: true }), false);
  assert.equal(invoke("ArrowUp", { defaultPrevented: true }), false);
  assert.equal(calls.length, 8);
  accepted = false;
  assert.equal(invoke("ArrowUp"), false);
  assert.equal(consumed, 8);
});

test("production scene shows its own Turkish keyboard focus target only while active", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const windowBefore = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: Panel } = await server.ssrLoadModule("/src/components/DynamicHologram3D.tsx");
    const render = active => renderToStaticMarkup(createElement(Panel, { active, target: "Mavi ev", modelId: "house-v1" }));
    const live = render(true);
    assert.match(live, /role="region" aria-label="Etkileşimli 3B model: MİMARİ KONSEPT" aria-describedby="([^"]+)" tabindex="0"/i);
    assert.match(live, /Tab tuşuyla modelden çık/);
    assert.doesNotMatch(render(false), /Tab tuşuyla modelden çık|tabindex="0"/i);
    const code = readFileSync(new URL("../src/components/DynamicHologram3D.tsx", import.meta.url), "utf8");
    assert.match(code, /event.currentTarget !== event.target \|\| !active \|\| unavailable \|\| document.hidden/);
    assert.match(code, /handleSceneViewKey\(event.nativeEvent[\s\S]*orbit: applySceneOrbit.current,[\s\S]*zoom: applySceneZoom.current/);
    assert.match(code, /applySceneOrbit.current = \(yaw, pitch\)[\s\S]*rotation.x = THREE.MathUtils.clamp[\s\S]*?invalidateScene.current\(\)/);
    assert.doesNotMatch(code, /window.addEventListener\("keydown"/);
  } finally {
    if (windowBefore === undefined) delete globalThis.window;
    else globalThis.window = windowBefore;
    await server.close();
  }
});
