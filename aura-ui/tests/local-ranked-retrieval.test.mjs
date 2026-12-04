import test from "node:test";
import assert from "node:assert/strict";
import { previewLocalText } from "../src/documents/localTextPreview.ts";
import { removeLocalSource } from "../src/documents/localDocumentComparison.ts";
import { buildRankedIndex, searchRankedIndex } from "../src/documents/localRankedRetrieval.ts";

function source(id, value) {
  const bytes = new TextEncoder().encode(value);
  return { id, bytes: bytes.length, preview: previewLocalText("notlar.txt", bytes) };
}

test("ranks word coverage first with Turkish normalization and stable citations", () => {
  const index = buildRankedIndex([source(2, "Başlık\nİzmir ve Berlin\nizmirli"),source(7, "İZMİR\nBerlin ile İzmir")]);
  assert.deepEqual(searchRankedIndex(index, "izmir berlin izmir").map(hit => [hit.sourceId,hit.number,hit.hits]),
    [[2,2,2],[7,2,2],[7,1,1]]);
  assert.deepEqual(searchRankedIndex(index, "İZMİRLİ").map(hit=>hit.number), [3]);
  assert.deepEqual(searchRankedIndex(index, "..."), []);
});

test("clearing a source excludes it from both citations and scores after rebuild", () => {
  const sources = [source(2,"İzmir"),source(7,"İzmir\nİzmir")];
  const result = searchRankedIndex(buildRankedIndex(removeLocalSource(sources, 7)), "izmir");
  assert.deepEqual(result.map(hit => hit.sourceId), [2]);
  assert.deepEqual(searchRankedIndex(buildRankedIndex([]), "izmir"), []);
});

test("caps kept hits, reports a partial index and returns relevant late snippets", () => {
  const index = buildRankedIndex([source(1, "x".repeat(900) + " güzel İzmir " + "y".repeat(900) + "\n" + "İzmir\n".repeat(1300))]);
  const hits = searchRankedIndex(index, "güzel İzmir");
  assert.equal(hits.length, 20);
  assert.equal(hits[0].number, 1);
  assert.equal(hits[0].leading, true);
  assert.match(hits[0].text, /güzel İzmir/);
  assert.equal(index.limited, true);
});
