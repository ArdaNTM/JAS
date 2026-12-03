import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addLocalSource, compareLocalSources, removeLocalSource } from "../src/documents/localDocumentComparison.ts";
import { previewLocalText } from "../src/documents/localTextPreview.ts";

const make = (id, value, bytesOverride) => {
  const bytes = new TextEncoder().encode(value);
  return { id, bytes: bytesOverride ?? bytes.length, preview: previewLocalText("not.txt", bytes) };
};

test("retains distinct same-name sources and original line citations", () => {
  const sources = [make(1, "başlık\nİstanbul"), make(2, "İstanbul"), make(3, "Ankara")];
  const result = compareLocalSources(sources, "istanbul");
  assert.deepEqual(result.map(x => [x.id, x.name, x.lines.map(l => l.number)]),
    [[1, "not.txt", [2]], [2, "not.txt", [1]], [3, "not.txt", []]]);
  assert.deepEqual(compareLocalSources(sources, " "), []);
  assert.deepEqual(compareLocalSources(removeLocalSource(sources, 2), "istanbul").map(x => x.id), [1, 3]);
});

test("enforces count, cumulative raw bytes, single input validity and duplicate snapshot protection", () => {
  const big = [make(1, "x", 262144), make(2, "y", 262144)];
  assert.equal(addLocalSource([], big[0]).length, 1);
  assert.throws(() => addLocalSource(big, make(3, "z")), /512 KB/);
  assert.throws(() => addLocalSource([], make(1, "x", 0)), /geçersiz/);
  const four = [1, 2, 3, 4].map(id => make(id, "x"));
  assert.equal(addLocalSource(four, four[0]), four);
  assert.throws(() => addLocalSource(four, make(5, "x")), /4 belge/);
});

test("caps the results independently for each document", () => {
  const sources = [make(1, "İzmir\n".repeat(80)), make(2, "başlık\nİzmir\n".repeat(80))];
  assert.deepEqual(compareLocalSources(sources, "izmir").map(x => x.lines.map(l => l.number)), [[1, 2, 3, 4, 5], [2, 4, 6, 8, 10]]);
});

test("comparison is populated by an explicit add action with no network or disk sinks", () => {
  const src = readFileSync(new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url), "utf8");
  assert.match(src, /onClick=\{addToComparison\}/);
  assert.doesNotMatch(src, /fetch\(|localStorage|sessionStorage|indexedDB|showDirectoryPicker/);
});
