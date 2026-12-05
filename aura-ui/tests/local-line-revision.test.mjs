import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addLocalRevisionDraft, localRevisionBatchCopy, localRevisionCopy as copy, previewLocalLineRevision as review } from "../src/documents/localLineRevision.ts";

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
const encode = value => new TextEncoder().encode(value);

test("explicit download takes its copy only from the opened text snapshot", () => {
  const panel = readFileSync(new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url), "utf8");
  const revision = readFileSync(new URL("../src/components/LocalLineRevision.tsx", import.meta.url), "utf8");
  assert.match(panel, /setRevisionSource\(supportsLocalLineRevision\(picked.name\) \? \{ name: picked.name, bytes \}/);
  assert.match(panel, /revisionSource && <LocalLineRevision lines=\{preview.sourceLines\} source=\{revisionSource\}/);
  assert.match(panel, /setRevisionSource\(null\)/);
  assert.match(revision, /onClick=\{downloadCopy\}/);
  assert.match(revision, /onClick=\{stageRevision\}/);
  assert.match(revision, /if \(!result \|\| "problem" in result \|\| full \|\| duplicate\) return/);
  assert.match(revision, /localRevisionBatchCopy\(source.name, source.bytes, drafts\)/);
  assert.match(revision, /previous.filter\(item => item.reviewed.line !== reviewed.line\)/);
  assert.doesNotMatch(revision, /fetch\(|localStorage|clipboard|showSaveFilePicker|dangerouslySetInnerHTML/);
});

test("revision copy preserves exact BOM, mixed separators, trailing content and original bytes", () => {
  const content = "\uFEFFö\r\nBugün\r" + "kalan\n".repeat(1201);
  const bytes = encode(content);
  const result = copy("C:\\Test\\Belge.MD", bytes, "2", "Bugün", "Yarın", review(["ö", "Bugün"], "2", "Bugün", "Yarın"));
  assert.equal(result.name, "Belge-duzenlenmis.md");
  assert.deepEqual(result.bytes, encode(content.replace("Bugün", "Yarın")));
  assert.deepEqual(bytes, encode(content));
});

test("copy fails if the raw line differs from its reviewed preview or the result is stale", () => {
  const preview = review(["Bugün"], "1", "Bugün", "Yarın");
  for (const [name, content, replacement] of [
    ["a.txt", "B\u202Eugün", "Yarın"], ["a.txt", "Bugün", "Dün"], ["a.csv", "Bugün", "Yarın"],
    ["a.txt", "Bugün\n" + "x".repeat(256 * 1024), "Yarın"],
  ]) assert.throws(() => copy(name, encode(content), "1", "Bugün", replacement, preview));
});

test("two distinct staged revisions export only reviewed lines, keeping the source byte-for-byte", () => {
  const text = "\uFEFFBugün\r\nKalan\rÜcret\nDördüncü";
  const bytes = encode(text);
  const lines = ["Bugün", "Kalan", "Ücret", "Dördüncü"];
  const first = { line: "1", search: "Bugün", replacement: "Yarın", reviewed: review(lines, "1", "Bugün", "Yarın") };
  const third = { line: "3", search: "Ücret", replacement: "", reviewed: review(lines, "3", "Ücret", "") };
  const staged = addLocalRevisionDraft(addLocalRevisionDraft([], third), first);
  assert.equal(staged.length, 2);
  assert.equal(addLocalRevisionDraft([third], third).length, 1);
  assert.equal(addLocalRevisionDraft(staged, { ...third, reviewed: { ...third.reviewed, line: 4 } }), staged);
  assert.deepEqual(localRevisionBatchCopy("Plan.TXT", bytes, staged), {
    name: "Plan-duzenlenmis.txt", bytes: encode("\uFEFFYarın\r\nKalan\r\nDördüncü"),
  });
  assert.deepEqual(localRevisionBatchCopy("Plan.TXT", bytes, [first]).bytes, encode(text.replace("Bugün", "Yarın")));
  assert.deepEqual(bytes, encode(text));
  assert.throws(() => localRevisionBatchCopy("Plan.TXT", bytes, [first, first]), /iki farklı/);
  assert.throws(() => localRevisionBatchCopy("Plan.TXT", bytes, [first, third, first]), /iki farklı/);
  assert.throws(() => localRevisionBatchCopy("Plan.TXT", bytes, []), /iki farklı/);
  assert.throws(() => localRevisionBatchCopy("Plan.TXT", bytes, [first, { ...third, replacement: "X" }]), /önizlemeyle aynı değil/);
});
