import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { createServer } from "vite";
import { applyPrimitivePlan, emptyPlanHistory, reviewPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { reviewContourPlate } from "../src/spatial/localContourPlate.ts";
import { reviewContourVertexCommand } from "../src/spatial/contourVertexCommand.ts";
import { startContourRevision } from "../src/spatial/localContourRevision.ts";

test("one Turkish candidate preserves composer excerpts, scoped 3D review and a separate local contour", async () => {
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  const windowBefore = globalThis.window;
  const fetchBefore = globalThis.fetch;
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    globalThis.fetch = () => assert.fail("Rendering must not send requests");
    const { default: App } = await vite.ssrLoadModule("/src/App.tsx");
    const { default: Review } = await vite.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const { ContourVertexControls } = await vite.ssrLoadModule("/src/components/LocalContourPlate.tsx");
    const deny = () => assert.fail("Rendering must not dispatch a preview or draft");
    const empty = emptyPlanHistory();
    const primitive = applyPrimitivePlan(empty, reviewPrimitivePlan(empty,
      "mavi kutu 20 × 12 × 10 mm; merkez -22 × 0 × 0 mm\nsarı silindir 10 × 12 mm; merkez 22 × 0 × 0 mm"));
    assert.match(render(h(App)), /AURA sohbet mesajı/);
    const props = { pending: { text: "İkinci parçanın merkezini otuz çarpı otuz çarpı eksi sıfır virgül beş milimetre yap.", source: "microphone" },
      blocked: false, chatDraft: "", taskDraft: "", onChat: deny, onTask: deny, onDiscard: deny, onShortcut: deny,
      onPrimitivePartPreview: deny, onSelection: deny };
    const exact = render(h(Review, { ...props, primitiveRevisionBase: primitive }));
    assert.match(exact, /Henüz gönderilmedi/);
    assert.match(exact, /Parça değişikliğini önizle/);
    assert.match(exact, /disabled="">Seçili bölümü sohbete ekle/);
    assert.match(exact, /disabled="">Seçili bölümü görev taslağına ekle/);
    assert.doesNotMatch(render(h(Review, { ...props, primitiveRevisionBase: null })), /Parça değişikliğini önizle/);
    const contour = startContourRevision(reviewContourPlate("0; 0\n40,25; 0\n40,25; 30\n20; 12\n0; 30", "4,5").plate);
    const command = "Seçili köşeyi X elli dört virgül yirmi beş Y otuz altı virgül yetmiş beş milimetreye taşı.";
    const preview = reviewContourVertexCommand(contour, 2, command);
    assert.equal(preview.kind, "coordinates");
    assert.deepEqual(contour.current.points[2], [4025, 3000]);
    assert.deepEqual(preview.review.plate.points[2], [5425, 3675]);
    const local = render(h(ContourVertexControls, { plate: contour.current, vertex: 2, vertexX: preview.x, vertexY: preview.y,
      vertexPreview: preview.review, canUndo: false, canRedo: false, command, onCommand: deny, onCommandPreview: deny,
      onSelect: deny, onX: deny, onY: deny, onPreview: deny, onAccept: deny, onDiscard: deny, onUndo: deny, onRedo: deny }));
    assert.match(local, /Köşe değişikliğini uygula/);
    assert.match(local, /Kontur henüz değişmedi/);
    assert.doesNotMatch(local, /Seçili bölümü sohbete ekle|<video/);
    assert.doesNotMatch(exact, /Köşe değişikliğini uygula|type="submit"/);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(app, /primitiveHistoryRef\.current !== draft\.base/);
    assert.match(app, /onSelection=\{\(destination, part\) => insertVoiceReview\(destination, part, true\)\}/);
    assert.match(app, /replay\.play\(latestReply\.content, replayRate, index, scope\)/);
    assert.match(app, /lazy\(\(\) => import\("\.\/components\/LocalImageStudio"\)\)/);
  } finally {
    if (windowBefore === undefined) delete globalThis.window; else globalThis.window = windowBefore;
    globalThis.fetch = fetchBefore;
    await vite.close();
  }
});
