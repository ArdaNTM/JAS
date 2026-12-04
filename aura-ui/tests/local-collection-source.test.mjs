import test from "node:test";
import assert from "node:assert/strict";
import { makeExtractedSource, workbookRows } from "../src/documents/localCollectionSource.ts";
import { addLocalSource, compareLocalSources, removeLocalSource } from "../src/documents/localDocumentComparison.ts";
import { buildRankedIndex, searchRankedIndex } from "../src/documents/localRankedRetrieval.ts";

test("mixed collection matches cite PDF pages, Word paragraphs and actual Excel cells", () => {
  const pdf = makeExtractedSource(1, "gezi.pdf", [{ text: "Berlin ulaşım", citation: "Sayfa 6" }]);
  const word = makeExtractedSource(2, "plan.docx", [{ text: "Berlin planı", citation: "Paragraf 9" }]);
  const xlsx = makeExtractedSource(3, "bütçe.xlsx", workbookRows([{ label: "Aralık", cells: [
    { ref: "B5", value: "Berlin maliyeti", formula: false },
    { ref: "A1", value: "Berlin formül gizli", formula: true },
  ], limited: false }]));
  const sources = [pdf, word, xlsx].reduce(addLocalSource, []);
  assert.deepEqual(compareLocalSources(sources, "Berlin").flatMap(s => s.lines.map(l => l.citation)),
    ["Sayfa 6", "Paragraf 9", "Aralık · B5"]);
  const index = buildRankedIndex(removeLocalSource(sources, 2));
  assert.deepEqual(searchRankedIndex(index, "Berlin").map(x => x.citation).sort(), ["Aralık · B5", "Sayfa 6"]);
  assert.deepEqual(searchRankedIndex(index, "gizli"), []);
});

test("extraction is UTF-8 bounded, partial is visible, and empty rows are not searchable", () => {
  const many = makeExtractedSource(4, "çok.pdf", [{ text: "😀".repeat(90_000), citation: "Sayfa 1" }]);
  assert.ok(many.bytes <= 256 * 1024);
  assert.equal(many.preview.lineLimitReached, true);
  assert.equal(many.preview.sourceLines[0].length % 2, 0);
  assert.equal(makeExtractedSource(5, "boş.docx", [{ text: "  ", citation: "Paragraf 1" }]), null);
});
