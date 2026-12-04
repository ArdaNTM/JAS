import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canReviewPatch, PATCH_LIMIT, reviewLocalPatch } from "../src/developer/localPatchReview.ts";

const encode = value => new TextEncoder().encode(value);
const parse = value => reviewLocalPatch(encode(value));
const sample = [
  "diff --git a/example.txt b/example.txt", "index 1111111..2222222 100644",
  "--- a/example.txt", "+++ b/example.txt", "@@ -4,2 +4,3 @@ example", " unchanged",
  "-before", "+after", "+extra", "\\ No newline at end of file",
  "diff --git a/new.txt b/new.txt", "new file mode 100644", "index 0000000..5555555",
  "--- /dev/null", "+++ b/new.txt", "@@ -0,0 +1 @@", "+created", "",
].join("\r\n");

test("preserves patch line and source range with exact counts in a multi-file CRLF patch", () => {
  const review = parse(sample);
  assert.deepEqual([review.added, review.removed], [3, 1]);
  assert.deepEqual(review.files[0].hunks, [{
    sourceLine: 5, oldStart: 4, oldCount: 2, newStart: 4, newCount: 3, added: 2, removed: 1,
  }]);
  assert.equal(review.files[1].sourceLine, 14);
  assert.deepEqual(review.files[1].hunks[0], {
    sourceLine: 16, oldStart: 0, oldCount: 0, newStart: 1, newCount: 1, added: 1, removed: 0,
  });
  assert.doesNotMatch(JSON.stringify(review), /unchanged|created|extra/);
});

test("rejects malformed, truncated and unsupported formats altogether", () => {
  for (const patch of [
    "", "GIT binary patch\nliteral 0", "diff --cc example\n@@@",
    "--- a/a\n+++ b/a\n@@ -1,2 +1 @@\n-a\n+b",
    "--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n+c",
    "--- a/a\n+++ b/a\n@@ -0 +1 @@\n-a\n+b",
    "--- a/a\n+++ b/a\n@@ -1,0 +1,0 @@",
    "--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\u0000",
    sample + "garbage",
  ]) assert.throws(() => parse(patch));
  assert.throws(() => reviewLocalPatch(Uint8Array.from([0xc3, 0x28])));
});

test("file, byte, line, and hunk budgets fail closed", () => {
  assert.equal(canReviewPatch("Example.PATCH", PATCH_LIMIT), true);
  assert.equal(canReviewPatch("a.diff.exe", 20), false);
  assert.equal(canReviewPatch("a.diff", 0), false);
  assert.equal(canReviewPatch("a.diff", PATCH_LIMIT + 1), false);
  assert.throws(() => reviewLocalPatch(new Uint8Array(PATCH_LIMIT + 1)));
  assert.throws(() => parse("--- a/a\n+++ b/a\n@@ -0,0 +1 @@\n+" + "a".repeat(4096)));
  assert.throws(() => parse("--- a/a\n+++ b/a\n" + "@@ -1 +1 @@\n-a\n+b\n".repeat(81)));
  assert.throws(() => parse("--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n".repeat(33)));
});

test("header-like changes are kept within the current hunk, and paths are inert labels", () => {
  const review = parse("--- ../../name\n+++ <img onerror=ignored>\n@@ -1 +1 @@\n--- header-like old\n+++ header-like new\n");
  assert.equal(review.files[0].before, "../../name");
  assert.equal(review.files[0].after, "<img onerror=ignored>");
  assert.equal(review.files.length, 1);
  assert.deepEqual([review.added, review.removed], [1, 1]);
});

test("patch review entry point is in tools, with explicit separate read and no execution sinks", () => {
  const ui = readFileSync(new URL("../src/components/LocalPatchReview.tsx", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<LocalPatchReview \/>/);
  assert.match(ui, /onClick=\{\(\) => void inspect\(\)\}/);
  assert.match(ui, /readId.current\+\+/);
  assert.doesNotMatch(ui, /fetch\(|localStorage|ipcRenderer|dangerouslySetInnerHTML|<a[ >]/);
});
