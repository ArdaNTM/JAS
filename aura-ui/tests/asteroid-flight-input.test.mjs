import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { asteroidFlightStep, startAsteroidFlight } from "../src/spatial/asteroidFlight.ts";
import { createAsteroidFlightInput } from "../src/spatial/asteroidFlightInput.ts";

test("simultaneously held direction and boost pointers match the existing held keyboard controls", () => {
  const pointer = createAsteroidFlightInput(), keyboard = createAsteroidFlightInput();
  pointer.hold(1, "ArrowRight"); pointer.hold(2, "Space");
  keyboard.key("ArrowRight", true); keyboard.key("Space", true);
  const a = asteroidFlightStep(startAsteroidFlight(), pointer.read());
  const b = asteroidFlightStep(startAsteroidFlight(), keyboard.read());
  assert.deepEqual(a, b);
  assert.equal(a.x, 165);
  assert.equal(a.reserve, 87);
});

test("cancel/release clears only its pointer, while pause clears held pointers and keys", () => {
  const input = createAsteroidFlightInput();
  input.hold(9, "ArrowRight"); input.hold(11, "ArrowRight");
  input.key("Space", true);
  input.release(9);
  assert.deepEqual(input.read(), [false, true, false, false, true]);
  input.release(11); input.release(99);
  assert.deepEqual(input.read(), [false, false, false, false, true]);
  input.hold(21, "ArrowDown");
  input.clear();
  assert.deepEqual(input.read(), [false, false, false, false, false]);
  assert.equal(input.key("Enter", true), false);
});

test("the actual game entry renders five initially disabled labeled hold controls and keeps cleanup linked", async () => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/LocalAsteroidPreview.tsx");
    const html = renderToStaticMarkup(createElement(Panel));
    assert.match(html, /aria-label="Dokunmatik uçuş kontrolleri"/);
    for (const label of ["Sol", "Sağ", "Yukarı", "Aşağı", "Hızlan"]) {
      assert.match(html, new RegExp(`aria-label="${label}" disabled=""`));
    }
    assert.match(html, /Başlatmaya hazır/);
  } finally { await server.close(); }
  const panel = readFileSync(new URL("../src/components/LocalAsteroidPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /onPointerUp=\{releasePointer\}\s+onPointerCancel=\{releasePointer\} onLostPointerCapture=\{releasePointer\}/);
  assert.match(panel, /function pause\(\) \{ input.clear\(\); setPlaying\(false\); \}/);
  assert.match(panel, /visibilityState !== "visible"\) pause\(\)/);
  assert.match(panel, /window.addEventListener\("blur", pause\)/);
});
