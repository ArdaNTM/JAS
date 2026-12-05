import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { reviewedWordEdits, restoreReviewedEdit } from "../src/voice/reviewedWordEdits.ts";

test("undoing one Turkish recognition edit keeps the other exact local corrections", () => {
  const detected = "İkide gel.\n\nÖlcüleri yaz.";
  const edited = "Üçte gel!\n\nÖlçüleri yaz.";
  const diffs = reviewedWordEdits(detected, edited);
  assert.deepEqual(diffs.map(x => [x.detected, x.edited]), [["İkide", "Üçte"], [".", "!"], ["Ölcüleri", "Ölçüleri"]]);
  assert.equal(restoreReviewedEdit(edited, edited, diffs[2]), "Üçte gel!\n\nÖlcüleri yaz.");
  assert.equal(restoreReviewedEdit("Yeni " + edited, edited, diffs[2]), "Yeni " + edited);
});

test("insertion, deletion, whitespace and unsupported long drafts fail safely", () => {
  for (const [original, draft] of [
    ["Ölçüleri yaz.", "Ölçüleri şimdi yaz."],
    ["Ölçüleri şimdi yaz.", "Ölçüleri yaz."],
    ["İlk satır\n\nSon satır", "İlk satır\nSon satır"],
    ["Ağaç 🪴", "Ağaç 🎍"],
    ["Ağaç", ""],
  ]) {
    const edits = reviewedWordEdits(original, draft);
    assert.equal(edits.length, 1);
    assert.equal(restoreReviewedEdit(draft, draft, edits[0]), original);
  }
  assert.equal(reviewedWordEdits("a ".repeat(200), "Başka"), null);
  assert.equal(reviewedWordEdits("A".repeat(4001), ""), null);
  assert.deepEqual(reviewedWordEdits("Türkçe", "Türkçe"), []);
  assert.equal(restoreReviewedEdit("a".repeat(4000), "a".repeat(4000),
    { start: 0, end: 0, edited: "", detected: "ş" }), "a".repeat(4000));
});

test("real Turkish voice surface renders bounded correction choices without hardware or dispatch", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Review } = await server.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const { default: Edits } = await server.ssrLoadModule("/src/components/ReviewedVoiceEdits.tsx");
    const block = renderToStaticMarkup(createElement(Review, { pending: { text: "İkide gel.", source: "microphone" },
      blocked: false, chatDraft: "", taskDraft: "" }));
    assert.match(block, /Düzeltmeleri karşılaştır/);
    assert.doesNotMatch(block, /Bu düzeltmeyi geri al/);
    const render = (original, draft) => renderToStaticMarkup(createElement(Edits, { original, draft, onRestore() {} }));
    const result = render("İkide gel.", "Üçte gel!");
    assert.match(result, /İkide[\s\S]*Üçte[\s\S]*Bu düzeltmeyi geri al \(1\. parça\)/);
    assert.equal((result.match(/>Bu düzeltmeyi geri al</g) ?? []).length, 2);
    assert.match(render("a\n\nb", "a\nb"), /2 satır sonu/);
    assert.match(render("a ".repeat(200), ""), /parça parça karşılaştırma için uzun/);
    assert.doesNotMatch(result, /<form|type="submit"|<audio/);
  } finally { await server.close(); }
});
