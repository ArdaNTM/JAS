import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findLocalLines, MAX_LOCAL_TEXT_BYTES, previewLocalText } from "../src/documents/localTextPreview.ts";

const bytes = (value) => new TextEncoder().encode(value);

test("reads only selected bounded UTF-8 formats and retains line citations", () => {
  const preview = previewLocalText("notlar.MD", bytes("\uFEFFBaşlık\r\nİstanbul notu\rDers"));
  assert.deepEqual(preview.lines.map(({ number, text }) => [number, text]), [
    [1, "Başlık"], [2, "İstanbul notu"], [3, "Ders"],
  ]);
  assert.deepEqual(findLocalLines(preview, "istanbul").map(line => line.number), [2]);
  assert.throws(() => previewLocalText("bilgi.pdf", bytes("fake")), /TXT/);
  assert.throws(() => previewLocalText("bilgi.md", Uint8Array.of(255, 254)), /UTF-8/);
  assert.throws(() => previewLocalText("bilgi.md", bytes("null\u0000")), /düz metin/);
  assert.throws(() => previewLocalText("bilgi.md", new Uint8Array(MAX_LOCAL_TEXT_BYTES + 1)), /256 KB/);
});

test("caps long lines and source search while preserving code as display text", () => {
  const preview = previewLocalText("not\u202e.md",
    bytes("<script>not executable</script>\n" + "ş".repeat(900) + "\n" + "not\n".repeat(1800)));
  assert.equal(preview.name, "not.md");
  assert.equal(preview.lines[0].text, "<script>not executable</script>");
  assert.equal(preview.lines[1].shortened, true);
  assert.equal(preview.lines[1].text.length, 700);
  assert.equal(preview.lineLimitReached, true);
  assert.equal(findLocalLines(preview, "not").length, 40);
});

test("document UI reads bytes only from its selected File and has no network or HTML sink", () => {
  const src = readFileSync(new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url), "utf8");
  const reader = readFileSync(new URL("../src/documents/readLocalDocument.ts", import.meta.url), "utf8");
  assert.match(src, /await readLocalDocument\(picked,/);
  assert.match(src, /await readLocalDocumentBatch\(\s*batchFiles,/);
  assert.match(src, /onClick=\{\(\) => void addSelectedBatch\(\)\}/);
  assert.match(reader, /await file\.arrayBuffer\(\)/);
  assert.doesNotMatch(reader, /\bfetch\(|localStorage|dangerouslySetInnerHTML|showDirectoryPicker/);
  assert.match(src, /onClick=\{\(\) => void showPicked\(\)\}/);
  assert.doesNotMatch(src, /\bfetch\(|localStorage|dangerouslySetInnerHTML|showDirectoryPicker/);
});

test("retrieves a late phrase with its real source line and nearby display text", () => {
  const preview = previewLocalText("notlar.txt", bytes("başlık\n" + "x".repeat(900) + " İstanbul limanı " + "y".repeat(900)));
  const [hit] = findLocalLines(preview, "istanbul limanı");
  assert.equal(hit.number, 2);
  assert.match(hit.text, /İstanbul limanı/);
  assert.equal(hit.startsMidLine, true);
  assert.equal(hit.shortened, true);
  assert.ok(hit.text.length <= 700);
});

test("whole words in any order stay on the same line and reject substring-only matches", () => {
  const preview = previewLocalText("notlar.md", bytes("İzmir ve Iğdır\nIĞDIR; İzmir\nIğdır'da İzmirli\nIğdır\nİzmir"));
  assert.deepEqual(findLocalLines(preview, "ığdır izmir").map(x => x.number), []);
  assert.deepEqual(findLocalLines(preview, "ığdır izmir ığdır", "allWords").map(x => x.number), [1, 2]);
  assert.deepEqual(findLocalLines(preview, "...", "allWords"), []);
});
