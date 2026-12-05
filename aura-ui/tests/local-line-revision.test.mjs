import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { previewLocalLineRevision as review } from "../src/documents/localLineRevision.ts";

test("literal revision previews one occurrence on the selected line without mutation", () => {
  const lines = Object.freeze(["Ödeme tarihi: 12 Aralık", "Ödeme tarihi: 12 Aralık"]);
  assert.deepEqual(review(lines, "2", "12 Aralık", "16 Aralık"),
    { line: 2, before: lines[1], after: "Ödeme tarihi: 16 Aralık" });
  assert.equal(lines[1], "Ödeme tarihi: 12 Aralık");
  assert.equal(review(["Dosya"], "1", "Dosya", "").after, "");
});
test("missing, ambiguous, unbounded and visually deceptive revisions are blocked", () => {
  for (const result of [review(["aaa"], "1", "aa", "x"), review(["a"], "2", "a", "x"),
    review(["a"], "1e0", "a", "x"), review(["a"], "1", "A", "x"),
    review(["a"], "1", "a", "\u202Ex"), review(["a"], "1", "a", "x\ny"),
    review(["a"], "1", "a", "x".repeat(161)), review(["a".repeat(701)], "1", "aaa", "x")]) {
    assert.ok(result.problem);
  }
});
test("entry is limited to the already opened text preview and has no write path", () => {
  const panel = readFileSync(new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url), "utf8");
  const revision = readFileSync(new URL("../src/components/LocalLineRevision.tsx", import.meta.url), "utf8");
  assert.match(panel, /picked && .*txt\|md\|markdown.*<LocalLineRevision lines=\{preview.sourceLines\}/);
  assert.match(revision, /onClick=\{\(\) => setResult\(previewLocalLineRevision/);
  assert.doesNotMatch(revision, /fetch\(|localStorage|clipboard|showSaveFilePicker|dangerouslySetInnerHTML/);
});
