import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { applyPrimitivePlan, emptyPlanHistory, reviewPrimitivePlan } from "../src/spatial/localPrimitivePlan.ts";
import { previewScopedPrimitiveVoicePart, scopeReviewedPrimitiveVoicePart } from "../src/spatial/primitiveVoicePlan.ts";

const blank = emptyPlanHistory();
const scene = applyPrimitivePlan(blank, reviewPrimitivePlan(blank,
  "mavi kutu 40 × 20 × 30 mm; merkez 0 × 10 × 0 mm\nmavi kutu 30 × 20 × 30 mm; merkez 65 × 10 × 0 mm"));
const spoken = "İkinci parçanın genişliğini otuz dört virgül beş milimetre yap.";

test("corrected numbered speech edits only the explicit part after confirmation and rejects stale base", () => {
  for (const invalid of ["Mavi kutunun genişliğini 34 mm yap.", "İkinci parçanın genişliğini 34 cm yap.",
    "Üçüncü parçanın genişliğini 34 mm yap.", "İkinci parçanın genişliğini 34 mm yap ve kaydet.",
    "İkinci parçanın x merkezini yirmi milimetre yap.", "İkinci parçanın genişliğini 34 mm yapma."]) {
    assert.equal(scopeReviewedPrimitiveVoicePart(scene, invalid), null);
  }
  const draft = scopeReviewedPrimitiveVoicePart(scene, spoken);
  assert.equal(draft.partId, "parca-2");
  assert.equal(scopeReviewedPrimitiveVoicePart(scene, "Parça 2: genişliğini 34,5 mm ayarla").command, draft.command);
  assert.equal(scopeReviewedPrimitiveVoicePart(scene, "2. parçanın genişliğini 34.5 mm yap").partId, draft.partId);
  assert.equal(previewScopedPrimitiveVoicePart({ ...scene }, draft), null);
  const review = previewScopedPrimitiveVoicePart(scene, draft);
  assert.equal(scene.current[1].dimensions[0], 30);
  const changed = applyPrimitivePlan(scene, review);
  assert.equal(changed.current[0], scene.current[0]);
  assert.equal(changed.current[1].dimensions[0], 34.5);
  assert.equal(previewScopedPrimitiveVoicePart(changed, draft), null);
});

test("actual Turkish review offers a separate part preview only when applied context is present", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Review } = await server.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const props = { pending: { text: spoken, source: "microphone" }, blocked: false, chatDraft: "", taskDraft: "",
      onChat: () => assert.fail(), onTask: () => assert.fail(), onDiscard: () => assert.fail(), onShortcut: () => assert.fail(),
      onPrimitivePartPreview: () => assert.fail() };
    assert.match(renderToStaticMarkup(createElement(Review, { ...props, primitiveRevisionBase: scene })), />Parça değişikliğini önizle</);
    assert.doesNotMatch(renderToStaticMarkup(createElement(Review, { ...props, primitiveRevisionBase: null })), />Parça değişikliğini önizle</);
    assert.match(renderToStaticMarkup(createElement(Review, { ...props, primitiveRevisionBase: scene, blocked: true })),
      /disabled="">Parça değişikliğini önizle/);
    const relative = { ...props, pending: { text: "Seçili parçayı X ekseninde eksi üç virgül on yedi milimetre kaydır", source: "microphone" },
      onAxisOffsetText: () => assert.fail("render may not apply a draft") };
    assert.match(renderToStaticMarkup(createElement(Review, { ...relative, primitiveRevisionBase: scene })),
      />Eksen kaydırma metnini 3B düzenleyiciye al<\//);
    assert.doesNotMatch(renderToStaticMarkup(createElement(Review, { ...relative, primitiveRevisionBase: null })),
      />Eksen kaydırma metnini 3B düzenleyiciye al<\//);
    assert.match(renderToStaticMarkup(createElement(Review, { ...relative, primitiveRevisionBase: scene, blocked: true })),
      /disabled="">Eksen kaydırma metnini 3B düzenleyiciye al/);
    const quarter = { ...props, pending: { text: "Seçili kutuyu Y ekseninde doksan derece döndür", source: "microphone" },
      onQuarterTurnText: () => assert.fail("render may not apply a draft") };
    const label = /Çeyrek dönüş metnini 3B düzenleyiciye al/;
    assert.match(renderToStaticMarkup(createElement(Review, { ...quarter, primitiveRevisionBase: scene })), label);
    assert.doesNotMatch(renderToStaticMarkup(createElement(Review, { ...quarter, primitiveRevisionBase: null })), label);
    assert.match(renderToStaticMarkup(createElement(Review, { ...quarter, primitiveRevisionBase: scene, blocked: true })),
      /disabled="">Çeyrek dönüş metnini 3B düzenleyiciye al/);
    const cylinders = applyPrimitivePlan(blank, reviewPrimitivePlan(blank,
      "mavi silindir 20 × 20 mm; merkez 0 × 10 × 0 mm\nsarı silindir 20 × 20 mm; merkez 65 × 10 × 0 mm"));
    assert.doesNotMatch(renderToStaticMarkup(createElement(Review, { ...quarter, primitiveRevisionBase: cylinders })), label);
    const ambiguous = { ...quarter, pending: { text: "Seçili kutuyu doksan derece döndür", source: "microphone" } };
    assert.doesNotMatch(renderToStaticMarkup(createElement(Review, { ...ambiguous, primitiveRevisionBase: scene })), label);
    const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(app, /onAxisOffsetText=\{draft => \{\s*if \(!voiceReview \|\| blocked \|\| drawer \|\| voiceReview\.primitiveBase !== draft\.base\s*\|\| primitiveHistoryRef\.current !== draft\.base \|\| !parsePrimitiveAxisOffsetText\(draft\.text\)\) return;/);
    const plan = readFileSync(new URL("../src/components/LocalPrimitivePlan.tsx", import.meta.url), "utf8");
    assert.match(plan, /review.partId === partId/);
    assert.match(plan, /if \(canApply\) commit\(applyPrimitivePlan/);
    assert.match(app, /primitiveHistoryRef.current !== draft.base/);
  } finally { await server.close(); }
});
