import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { focusReviewedEdit, reviewedWordEdits, restoreReviewedEdit } from "../src/voice/reviewedWordEdits.ts";
import { confirmShelfDimensionCommand, parseShelfDimensionCommand, previewShelfDimensionCommand } from "../src/spatial/deskShelfCommand.ts";
import { startGeometryHistory, stepGeometryRevision } from "../src/spatial/geometryRevisionHistory.ts";

test("the merged correction controls change only local text, then the explicit preview can commit the checked geometry", () => {
  const spoken = "Rafın derinliğini iki yüz elli metre yap.";
  const corrected = "Rafın derinliğini iki yüz elli milimetre yap.";
  const [fix] = reviewedWordEdits(spoken, corrected);
  let selected = "";
  focusReviewedEdit({ value: corrected, focus() {}, setSelectionRange(start, end) { selected = corrected.slice(start, end); } },
    corrected, corrected, fix);
  assert.equal(selected, "milimetre");
  assert.equal(parseShelfDimensionCommand(restoreReviewedEdit(corrected, corrected, fix)), null);
  const revision = startGeometryHistory();
  const proposal = previewShelfDimensionCommand(revision, parseShelfDimensionCommand(corrected));
  assert.equal(revision.current, null);
  assert.equal(proposal.geometry.dimensions.depth, 250);
  const applied = confirmShelfDimensionCommand(revision, proposal);
  assert.equal(stepGeometryRevision(applied, "undo").current.dimensions.depth, 210);
  assert.equal(confirmShelfDimensionCommand(applied, proposal), null);
});

test("production Turkish review keeps shelf preview and HUD shortcuts disjoint without dispatching from render", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Review } = await server.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const fail = () => assert.fail("render dispatched a callback");
    const render = (text, blocked = false) => renderToStaticMarkup(createElement(Review, {
      pending: { text, source: "microphone" }, blocked, chatDraft: "", taskDraft: "",
      onChat: fail, onTask: fail, onDiscard: fail, onShortcut: fail, onShelfPreview: fail,
    }));
    const shelf = render("Rafın derinliğini iki yüz elli milimetre yap.");
    assert.match(shelf, /Düzeltmeleri karşılaştır/);
    assert.match(shelf, /type="button" class="astral-pill">Raf ölçüsü önizlemesini aç/);
    assert.doesNotMatch(shelf, /Yerel kısayol:|Ölçüyü uygula|type="submit"/);
    const blocked = render("Rafın derinliğini 250 mm yap", true);
    assert.match(blocked, /type="button" class="astral-pill" disabled="">Raf ölçüsü önizlemesini aç/);
    const agenda = render("Ajandamı göster");
    assert.match(agenda, /Yerel kısayol: Ajandamı göster/);
    assert.doesNotMatch(agenda, /Raf ölçüsü önizlemesini aç/);
    const source = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    assert.match(source, /onShelfPreview=\{edit => \{\s*if \(!voiceReview \|\| blocked\) return;\s*clearArmQuestion\(\);\s*setShelfVoiceInput\(edit\); setVoiceReview\(null\); showDrawer\("image"\);\s*\}\}/);
  } finally { await server.close(); }
});
