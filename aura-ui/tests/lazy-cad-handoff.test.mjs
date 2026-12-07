import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { applyPrimitivePlan, emptyPlanHistory, reviewPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { previewScopedPrimitiveVoicePart, scopeReviewedPrimitiveVoicePart } from "../src/spatial/primitiveVoicePlan.ts";

function deferred() {
  let complete;
  return { promise: new Promise(resolve => { complete = resolve; }), complete: value => complete(value) };
}

test("actual lazy drawer streams no private CAD draft when abandoned; an accepted new revision remains review-only", { timeout: 10000 }, async () => {
  const [{ createElement, lazy }, { renderToStaticMarkup, renderToPipeableStream }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const root = fileURLToPath(new URL("..", import.meta.url));
  const vite = await createServer({ root, configFile: false, server: { middlewareMode: true, ws: false },
    appType: "custom", esbuild: { jsx: "automatic" } });
  const sceneBlank = emptyPlanHistory();
  const scene = applyPrimitivePlan(sceneBlank, reviewPrimitivePlan(sceneBlank,
    "mavi kutu 20 × 12 × 10 mm; merkez -22 × 0 × 0 mm\nsarı silindir 10 × 12 mm; merkez 22 × 0 × 0 mm"));
  const text = "İkinci parçanın merkezini otuz çarpı otuz çarpı eksi sıfır virgül beş milimetre yap.";
  const scoped = scopeReviewedPrimitiveVoicePart(scene, text);
  assert.ok(scoped);
  try {
    const { default: Drawer } = await vite.ssrLoadModule("/src/components/SystemDrawer.tsx");
    const { default: Studio } = await vite.ssrLoadModule("/src/components/LocalImageStudio.tsx");
    const { default: Review } = await vite.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const noSideEffect = () => assert.fail("SSR cannot apply geometry, send data or activate a device");
    let rendered = 0;
    let loaded = 0;
    const module = deferred();
    const Delayed = lazy(() => { loaded++; return module.promise; });
    const createProp = current => ({ shelfVoiceInput: null, primitiveVoiceInput: null, voicePart: scoped,
      appliedHistory: current, onHistoryChange: noSideEffect, onVoicePartUsed: noSideEffect });
    const drawer = (open, startSection, Component, current = scene) => createElement(Drawer, {
      open, startSection, onClose: noSideEffect, sections: { image: createElement(Component, createProp(current)) },
    });
    assert.match(renderToStaticMarkup(drawer(true, "system", Delayed)), /Sistem Çekirdeği/);
    assert.equal(loaded, 0);
    const shell = deferred(), end = deferred(), output = new PassThrough();
    let html = "";
    output.on("data", data => { html += data.toString(); if (html.includes("Görüntü stüdyosu hazırlanıyor")) shell.complete(); });
    output.on("end", () => end.complete());
    const errors = [];
    const stream = renderToPipeableStream(drawer(true, "image", Delayed), {
      onShellReady: () => stream.pipe(output), onError: error => errors.push(error),
    });
    await shell.promise;
    assert.equal(loaded, 1);
    assert.match(html, /aria-label="Kapat"/);
    stream.abort(new Error("sentetik panel kapatıldı"));
    module.complete({ default: props => {
      rendered++;
      return createElement(Studio, props);
    } });
    await end.promise;
    assert.equal(rendered, 0);
    assert.equal(errors.length, 1);
    assert.doesNotMatch(html, /Kopyayı modele ekle|Sarı silindir|Uygulanmamış parça önizlemesi|<video/);
    assert.equal(renderToStaticMarkup(drawer(false, "image", Delayed)), "");

    const reviewed = renderToStaticMarkup(createElement(Review, { pending: { text, source: "microphone" },
      primitiveRevisionBase: scene, blocked: false, chatDraft: "", taskDraft: "", onChat: noSideEffect,
      onTask: noSideEffect, onDiscard: noSideEffect, onShortcut: noSideEffect, onPrimitivePartPreview: noSideEffect }));
    assert.match(reviewed, /Henüz gönderilmedi/);
    assert.match(reviewed, /Parça değişikliğini önizle/);
    const plan = previewScopedPrimitiveVoicePart(scene, scoped);
    assert.deepEqual(plan.next[1].center, [30, 30, -.5]);
    assert.deepEqual(scene.current[1].center, [22, 0, 0]);
    assert.equal(previewScopedPrimitiveVoicePart(applyPrimitivePlan(scene, plan), scoped), null);
    assert.match(renderToStaticMarkup(drawer(true, "image", Studio)), /Metinle geometrik kompozisyon/);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(app, /closeDrawer = useCallback\(\(\) => \{\s*setAxisOffsetText\(null\);\s*setQuarterTurnText\(null\);\s*setStackedShelfVoice\(null\); setShelfVoiceInput\(null\); setPrimitiveVoiceInput\(null\); setPrimitiveVoicePart\(null\); setFaceGapText\(null\); setDrawer\(false\);/);
    assert.match(app, /primitiveHistoryRef\.current !== draft\.base/);
  } finally { await vite.close(); }
});
