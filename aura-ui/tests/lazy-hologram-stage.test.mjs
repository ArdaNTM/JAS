import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement, lazy } from "react";
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const root = fileURLToPath(new URL("..", import.meta.url));
const viteOptions = { root, configFile: false, server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } };

function collect(element, marker) {
  const shell = deferred(), done = deferred(), stream = new PassThrough();
  let body = "";
  stream.on("data", chunk => { body += chunk.toString(); if (body.includes(marker)) shell.resolve(); });
  stream.on("end", () => done.resolve(body));
  const errors = [];
  const renderer = renderToPipeableStream(element, {
    onShellReady: () => renderer.pipe(stream),
    onError: error => { errors.push(error); },
  });
  return { shell: shell.promise, done: done.promise, abort: renderer.abort, errors, html: () => body };
}

test("actual deferred 3B entry shows a Turkish loading shell and renders an open model on demand", { timeout: 10000 }, async () => {
  const vite = await createServer(viteOptions);
  const oldWindow = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    const { default: Hologram } = await vite.ssrLoadModule("/src/components/DeferredHologram3D.tsx");
    assert.equal(renderToStaticMarkup(createElement(Hologram, { active: false, target: "Oyuncak robot" })), "");
    assert.equal(renderToStaticMarkup(createElement(Hologram, { active: true, target: "" })), "");
    const html = collect(createElement(Hologram, { active: true, target: "Küçük modern mavi ev", modelId: "house-v1" }), "3B sahne hazırlanıyor");
    const result = await html.done;
    assert.deepEqual(html.errors, []);
    assert.match(result, /role="status">3B sahne hazırlanıyor…/u);
    assert.match(result, /Küçük modern mavi ev/u);
    assert.match(result, /Kamera ve el kontrolü/u);
    assert.doesNotMatch(result, /<video\b|autofocus=/iu);
  } finally {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
    await vite.close();
  }
});

test("cancel leaves the close control available and the late optional scene never renders on the retired surface", { timeout: 10000 }, async () => {
  const vite = await createServer(viteOptions);
  try {
    const { default: Boundary } = await vite.ssrLoadModule("/src/components/DeferredSceneBoundary.tsx");
    const moduleResult = deferred();
    let starts = 0, renders = 0;
    const Probe = lazy(() => { starts++; return moduleResult.promise; });
    const panel = visible => createElement("div", null, visible
      ? [createElement(Boundary, { surface: "hologram", key: "scene" }, createElement(Probe)),
        createElement("button", { key: "close", type: "button" }, "3B çalışma alanını kapat")]
      : null);
    assert.doesNotMatch(renderToStaticMarkup(panel(false)), /3B sahne/u);
    assert.equal(starts, 0);
    const html = collect(panel(true), "3B sahne hazırlanıyor");
    await html.shell;
    assert.equal(starts, 1);
    assert.match(html.html(), /<button type="button">3B çalışma alanını kapat<\/button>/u);
    html.abort(new Error("sentetik sahne kapatıldı"));
    moduleResult.resolve({ default: () => { renders++; return createElement("p", null, "Eski sahne içeriği"); } });
    assert.doesNotMatch(await html.done, /Eski sahne içeriği/u);
    assert.equal(renders, 0);
    assert.equal(html.errors.length, 1);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const hud = readFileSync(new URL("../src/HudOverlay.tsx", import.meta.url), "utf8");
    assert.match(app, /hologramTarget && <div className="astral-projection">[\s\S]*?<button\b[\s\S]*?>3B çalışma alanını kapat<\/button>[\s\S]*?<DynamicHologram3D ref=\{hologramControls\}/u);
    assert.match(hud, /panel.kind === "hologram" \? <div className="hud-hologram">\s*<DynamicHologram3D/u);
    assert.doesNotMatch(app + hud, /import\s+\{[^}]+\}\s+from\s+"\.\/components\/creativeScenes"/u);
  } finally { await vite.close(); }
});
