import test from "node:test";
import assert from "node:assert/strict";
import { citationRowKey, MAX_CITATION_REPORT_ROWS, localCitationReport, selectedCitationReport, updateCitationSelection } from "../src/documents/localCitationReport.ts";
import { makeExtractedSource } from "../src/documents/localCollectionSource.ts";
import { buildRankedIndex, searchRankedIndex } from "../src/documents/localRankedRetrieval.ts";

test("a scoped ranked result exports just the visible source citation by default", () => {
  const sources = [
    makeExtractedSource(1, "gezi.pdf", [{ text: "Berlin diğer belge", citation: "Sayfa 6" }]),
    makeExtractedSource(2, "plan.docx", [{ text: "Berlin özel plan", citation: "Paragraf 9" }], true),
  ];
  const index = buildRankedIndex(sources.filter(source => source.id === 2));
  const result = JSON.parse(localCitationReport("ranked", index.limited, searchRankedIndex(index, "Berlin")));
  assert.deepEqual(result, {
    format: "aura-local-citations-v1", mode: "ranked", partialSources: true,
    results: [{ sourceId: 2, name: "plan.docx", citation: "Paragraf 9" }],
  });
});

test("explicit excerpt reports are plain, bounded JSON without serializing source objects", () => {
  const entry = {
    sourceId: 1, name: "D:\\docs\\test.txt", citation: "Satır 8", text: "=1+2 " + "x".repeat(694) + "😀",
    leading: true, internalPath: "/private/must-not-appear",
  };
  const report = localCitationReport("phrase", false, Array(22).fill(entry), true);
  assert.ok(!report.includes("must-not-appear"));
  const { results } = JSON.parse(report);
  assert.equal(results.length, 20);
  assert.equal(results[0].name, "test.txt");
  assert.equal(results[0].excerpt.length, 699);
  assert.ok(results[0].excerpt.startsWith("=1+2 "));
  assert.equal(results[0].leadingOmitted, true);
  assert.equal(results[0].trailingOmitted, true);
});

test("selected report retains exact visible rows, even for equal source names or labels", () => {
  const sources = [
    makeExtractedSource(1, "not.pdf", [{ text: "Berlin birinci", citation: "Sayfa 9" }, { text: "Berlin ikinci", citation: "Sayfa 14" }]),
    makeExtractedSource(2, "not.pdf", [{ text: "Berlin üçüncü", citation: "Sayfa 9" }]),
  ];
  const index = buildRankedIndex(sources);
  const hits = searchRankedIndex(index, "Berlin");
  const visible = hits.map(hit => citationRowKey(hit.sourceId, hit.number));
  let selection = { revision: 2, keys: [] };
  assert.equal(selectedCitationReport("ranked", false, hits, selection, 2), null);
  selection = updateCitationSelection(selection, 2, visible, citationRowKey(1, 2), true);
  selection = updateCitationSelection(selection, 2, visible, citationRowKey(2, 1), true);
  assert.equal(updateCitationSelection(selection, 1, visible, "1:1", true), selection);
  assert.equal(updateCitationSelection(selection, 2, visible, "3:3", true), selection);
  const report = JSON.parse(selectedCitationReport("ranked", index.limited, hits, selection, 2));
  assert.equal(report.results.length, 2);
  assert.deepEqual(report.results, hits.filter(hit => selection.keys.includes(citationRowKey(hit.sourceId, hit.number)))
    .map(({ sourceId, name, citation }) => ({ sourceId, name, citation })));
  assert.equal(selectedCitationReport("ranked", false, hits, selection, 3, true), null, "same-looking restored query cannot revive an earlier selection");
  assert.equal(selectedCitationReport("ranked", false, hits.filter(hit => hit.sourceId !== 2), selection, 2, true), null);
  const excerpts = JSON.parse(selectedCitationReport("ranked", false, hits, selection, 2, true));
  assert.deepEqual(new Set(excerpts.results.map(hit => hit.excerpt)), new Set(["Berlin ikinci", "Berlin üçüncü"]));
});

test("explicit selection count is bounded and unchecked rows are never silently exported", () => {
  const visible = Array.from({ length: 22 }, (_, i) => citationRowKey(1, i + 1));
  let selection = { revision: 5, keys: [] };
  for (const key of visible) selection = updateCitationSelection(selection, 5, visible, key, true);
  assert.equal(selection.keys.length, MAX_CITATION_REPORT_ROWS);
  assert.equal(selection.keys.includes("1:21"), false);
  selection = updateCitationSelection(selection, 5, visible, "1:4", false);
  selection = updateCitationSelection(selection, 5, visible, "1:21", true);
  assert.equal(selection.keys.includes("1:21"), true);
  assert.equal(selection.keys.includes("1:4"), false);
});
