import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { appendReviewedText, updateTranscriptCorrection } from "../src/voice/reviewTranscript.ts";
import { previewTranscriptTasks } from "../src/notes/localTaskPreview.ts";

test("edits and restores have distinct task preview revisions, even after returning to exactly the original text", () => {
  const initial = { text: "Yapılacak: mavi ışığı aç.\nNot al: defteri getir.", revision: 0 };
  assert.equal(updateTranscriptCorrection(initial, initial.text), initial);
  const edit = updateTranscriptCorrection(initial, "Yapılacak: yaşil ışığı aç.");
  const corrected = updateTranscriptCorrection(edit, "Yapılacak: yeşil ışığı aç.");
  const restored = updateTranscriptCorrection(corrected, initial.text);
  assert.deepEqual([initial.revision, edit.revision, corrected.revision, restored.revision], [0, 1, 2, 3]);
  assert.equal(restored.text, initial.text);
  assert.equal(previewTranscriptTasks(corrected.text).tasks[0].text, "yeşil ışığı aç.");
  assert.equal(appendReviewedText("Yazdığım", corrected.text), "Yazdığım Yapılacak: yeşil ışığı aç.");
});

test("HUD keeps comparison read-only and fences extraction across edit and restore", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)),
    configFile: false, server: { middlewareMode: true, ws: false }, appType: "custom",
    esbuild: { jsx: "automatic" },
  });
  const transcript = "İlk söylenen: <script>ş</script>\nİkinci satır";
  try {
    const { default: Review, TranscriptOriginalComparison } = await server.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const initial = renderToStaticMarkup(React.createElement(Review, {
      pending: { text: transcript, source: "microphone" }, blocked: false, chatDraft: "", taskDraft: "",
    }));
    assert.match(initial, /Henüz gönderilmedi/);
    assert.match(initial, /Görev taslağına ekle/);
    assert.match(initial, /disabled=""[^>]*>Yalnız seçili bölümü kullan/);
    assert.doesNotMatch(initial, /Taslağa eklenecek bölüm|Metnin tamamını kullan/);
    assert.doesNotMatch(initial, /İlk algılanan metinle karşılaştır|Algılanan metne dön/);
    const comparison = renderToStaticMarkup(React.createElement(TranscriptOriginalComparison, { original: transcript, reviewed: "Düzeltilmiş metin" }));
    assert.match(comparison, /İlk algılanan metinle karşılaştır/);
    assert.match(comparison, /&lt;script&gt;ş&lt;\/script&gt;\nİkinci satır/);
    assert.doesNotMatch(comparison, /Düzeltilmiş metin|<script>|textarea|button|<details open/);
    const source = readFileSync(new URL("../src/components/VoiceTranscriptReview.tsx", import.meta.url), "utf8");
    assert.match(source, /<TranscriptOriginalComparison original=\{pending.text\} reviewed=\{reviewed\}/);
    assert.match(source, /setCorrection\(previous => updateTranscriptCorrection\(previous, text\)\)/);
    assert.match(source, /setReviewed\(pending.text\);\s*reviewEditor.current\?\.focus\(\);/);
    assert.match(source, /<TranscriptTaskReview key=\{revision\} text=\{reviewed\}/);
  } finally {
    await server.close();
  }
});

test("selected reviewed Turkish excerpt stages exact text without replacing the correction", async () => {
  const { selectedTranscriptExcerpt, transcriptHandoff } = await import("../src/voice/reviewTranscript.ts");
  const reviewed = { text: "Önce not al. Şimdi yeşil ışığı aç. Sonra bekle.", revision: 3 };
  const expected = "Şimdi yeşil ışığı aç.";
  const start = reviewed.text.indexOf(expected);
  const excerpt = selectedTranscriptExcerpt(reviewed, start - 1, start + expected.length + 1);
  assert.deepEqual(excerpt, { text: expected, revision: 3 });
  assert.equal(transcriptHandoff(reviewed, excerpt), expected);
  assert.equal(transcriptHandoff(reviewed, null), reviewed.text);
  assert.equal(appendReviewedText("Yazılmış:", transcriptHandoff(reviewed, excerpt)), "Yazılmış: " + expected);
  assert.equal(appendReviewedText("a".repeat(3990), transcriptHandoff(reviewed, excerpt)), null);
  const edited = updateTranscriptCorrection(reviewed, reviewed.text.replace("yeşil", "mavi"));
  const restored = updateTranscriptCorrection(edited, reviewed.text);
  for (const stage of [edited, restored]) assert.equal(transcriptHandoff(stage, excerpt), stage.text);
  for (const [a,b] of [[-1,2], [1,1], [3,0], [0,999], [1.1,2], [start-1,start], [0,reviewed.text.length]]) {
    assert.equal(selectedTranscriptExcerpt(reviewed, a, b), null);
  }
  const component = readFileSync(new URL("../src/components/VoiceTranscriptReview.tsx", import.meta.url), "utf8");
  assert.match(component, /onSelect=\{event => \{[\s\S]*?selectedTranscriptExcerpt\(correction, selectionStart, selectionEnd\)/);
  assert.match(component, /if \(!blocked && selection\?\.revision === revision\) setExcerpt\(selection\)/);
  assert.match(component, /disabled=\{blocked \|\| !chatFits\} onClick=\{\(\) => onChat\(handoff\)\}/);
  assert.match(component, /disabled=\{blocked \|\| !taskFits\} onClick=\{\(\) => onTask\(handoff\)\}/);
  assert.match(component, /const shortcut = !currentExcerpt && reviewed === pending.text/);
});
