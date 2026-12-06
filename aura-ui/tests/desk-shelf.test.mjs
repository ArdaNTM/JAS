import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { inspectAssemblyOrientations } from "../src/spatial/assemblyEnvelopeFit.ts";
import { makeDeskShelf, designDeskShelf, reviewDeskShelfDimensions, SAMPLE_SHELF } from "../src/spatial/deskShelf.ts";

import { startGeometryHistory, stepGeometryRevision } from "../src/spatial/geometryRevisionHistory.ts";

test("the shelf edit keeps invariant outside width and bounded inner opening", () => {
  const prior = designDeskShelf(SAMPLE_SHELF);
  const larger = designDeskShelf({ ...SAMPLE_SHELF, thickness: 20, clearHeight: 115, depth: 230 });
  assert.equal(prior.opening, 330);
  assert.equal(larger.opening, 320);
  assert.deepEqual(larger.parts[0].size, [400, 20, 230]);
  assert.equal(larger.parts[1].center[0], -170);
  assert.equal(larger.parts[2].center[0], 170);
  assert.equal(designDeskShelf({ ...SAMPLE_SHELF, thickness: NaN }), null);
  assert.equal(designDeskShelf({ ...SAMPLE_SHELF, inset: 176 }), null);
  assert.equal(designDeskShelf({ ...SAMPLE_SHELF, inset: 175 }).opening, 20);
  assert.throws(() => { larger.parts[1].center[0] = 0; }, TypeError);
});

test("production shelf panel keeps its export gated behind the Turkish review", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel, DeskShelfFront } = await server.ssrLoadModule("/src/components/LocalDeskShelf.tsx");
    const initial = renderToStaticMarkup(createElement(Panel));
    assert.match(initial, /Raf ölçülerini incele/);
    assert.match(initial, /Türkçe komutla raf ölçüsünü düzenle/);
    assert.match(initial, /Raf proje dosyası seç/);
    assert.doesNotMatch(initial, /Proje ölçülerini uygula|İncelenen rafı proje olarak indir/);
    assert.doesNotMatch(initial, /Ölçüyü uygula/);
    const { default: VoiceReview } = await server.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const voice = pending => renderToStaticMarkup(createElement(VoiceReview, {
      pending: { text: pending, source: "microphone" }, blocked: false, chatDraft: "", taskDraft: "",
      onChat() {}, onTask() {}, onDiscard() {}, onShortcut() {}, onShelfPreview() {},
    }));
    assert.match(voice("Rafın derinliğini 250 mm yap"), /Raf ölçüsü önizlemesini aç/);
    assert.doesNotMatch(voice("Rafın derinliğini 250 ölç"), /Raf ölçüsü önizlemesini aç/);
    assert.doesNotMatch(initial, /GLB olarak indir|Raf değişikliğini geri al|<svg/);
    const reviewed = renderToStaticMarkup(createElement(DeskShelfFront, { draft: designDeskShelf(SAMPLE_SHELF) }));
    assert.match(reviewed, /330 × 105 mm/);
    assert.equal([...reviewed.matchAll(/<rect/g)].length, 3);
    const { default: Fit, AssemblyOrientationResults } = await server.ssrLoadModule("/src/components/AssemblyEnvelopeFit.tsx");
    const shelf = makeDeskShelf(designDeskShelf(SAMPLE_SHELF));
    const initialFit = renderToStaticMarkup(createElement(Fit, { build: () => { throw Error("Render must not build mesh"); } }));
    assert.match(initialFit, /Dik açılı diğer yönelimleri karşılaştır/);
    assert.doesNotMatch(initialFit, /eksen diziliminde ağ sınırları/);
    try {
      const results = inspectAssemblyOrientations(shelf, { width: 215, height: 125, depth: 410 }, true);
      const html = renderToStaticMarkup(createElement(AssemblyOrientationResults, { results }));
      assert.match(html, /1 \/ 6 eksen diziliminde/);
      assert.match(html, /Z, Y, X: Sığıyor/);
      assert.match(html, /X: 5 mm pay; Y: 5 mm pay; Z: 10 mm pay/);
      assert.match(html, /Model döndürülmez/);
    } finally {
      shelf.traverse(node => { if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); } });
    }
  } finally { await server.close(); }
});

test("reviewed shelf transactions cap history, reject invalid edits and fork redo only after a new review", () => {
  const clean = startGeometryHistory();
  let timeline = reviewDeskShelfDimensions(clean, SAMPLE_SHELF);
  assert.equal(stepGeometryRevision(timeline, "undo"), timeline);
  assert.equal(reviewDeskShelfDimensions(timeline, { ...SAMPLE_SHELF }), timeline);
  for (let depth = 211; depth <= 228; depth++) {
    timeline = reviewDeskShelfDimensions(timeline, { ...SAMPLE_SHELF, depth });
  }
  assert.equal(timeline.past.length, 12);
  for (let i = 0; i < 12; i++) timeline = stepGeometryRevision(timeline, "undo");
  assert.equal(timeline.current.dimensions.depth, 216);
  assert.equal(reviewDeskShelfDimensions(timeline, { ...SAMPLE_SHELF, inset: 176 }), null);
  assert.equal(stepGeometryRevision(timeline, "redo").current.dimensions.depth, 217);
  const fork = reviewDeskShelfDimensions(timeline, { ...SAMPLE_SHELF, depth: 500 });
  assert.equal(stepGeometryRevision(fork, "redo"), fork);
  assert.equal(stepGeometryRevision(fork, "undo").current.dimensions.depth, 216);
  assert.equal(timeline.future.length, 12);
  assert.throws(() => timeline.future.pop(), TypeError);
});
