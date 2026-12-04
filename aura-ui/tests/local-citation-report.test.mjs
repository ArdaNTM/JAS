import test from "node:test";
import assert from "node:assert/strict";
import { localCitationReport } from "../src/documents/localCitationReport.ts";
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
