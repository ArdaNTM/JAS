import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readLocalDocumentBatch } from "../src/documents/readLocalDocument.ts";
import { compareLocalSources } from "../src/documents/localDocumentComparison.ts";
import { buildRankedIndex, searchRankedIndex } from "../src/documents/localRankedRetrieval.ts";
import { localCitationReport } from "../src/documents/localCitationReport.ts";
import { pinLocalCitation, removePinnedCitation } from "../src/documents/localCitationSelection.ts";

test("explicit hits from real local documents stay selected across different queries, never export other results", async () => {
  let id = 0;
  const docs = [new File(["İlk satır\nTürkçe not\nDiğer içerik"], "kaynak.txt"),
    new File(["Farklı not"], "ikinci.md")];
  const { sources } = await readLocalDocumentBatch(docs, [], () => ++id, new AbortController().signal);
  const [group] = compareLocalSources(sources, "Türkçe");
  const [line] = group.lines;
  const selection = pinLocalCitation([], { sourceId: group.id, name: group.name, number: line.number,
    text: line.text, citation: line.citation });
  const rankedSame = searchRankedIndex(buildRankedIndex(sources), "Türkçe")[0];
  assert.equal(pinLocalCitation(selection, rankedSame), selection);
  assert.equal(compareLocalSources(sources, "Farklı")[1].lines.length, 1);
  const safe = JSON.parse(localCitationReport("selection", false, selection));
  assert.deepEqual(safe.results, [{ sourceId: 1, name: "kaynak.txt", citation: "Satır 2" }]);
  assert.equal(safe.mode, "selection");
  const excerpts = localCitationReport("selection", false, selection, true);
  assert.match(excerpts, /Türkçe not/);
  assert.doesNotMatch(excerpts, /Farklı not|Diğer içerik|ikinci\.md/);
  const other = searchRankedIndex(buildRankedIndex(sources), "Farklı")[0];
  assert.deepEqual(removePinnedCitation(pinLocalCitation(selection, other), 1), [pinLocalCitation([], other)[0]]);
});

test("bounded selection validates stable ids, removes paths and limits retained excerpts", () => {
  const hit = { sourceId: 1, name: "C:\\private\\kaynak.txt", number: 1, citation: "Satır 1",
    text: "a".repeat(699) + "🧩" };
  let selection = [];
  for (let i = 1; i <= 20; i++) selection = pinLocalCitation(selection, { ...hit, number: i });
  assert.equal(selection.length, 8);
  assert.equal(selection[0].name, "kaynak.txt");
  assert.equal(selection[0].text.length, 699);
  assert.equal(selection[0].trailing, true);
  assert.deepEqual(pinLocalCitation([], { ...hit, number: 0 }), []);
  assert.equal(removePinnedCitation(selection, 1, 2).length, 7);
  const panel = readFileSync(new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /Seçili kaynakları JSON olarak indir/);
  assert.match(panel, /downloadCitations\("selection", pinned, includePinnedExcerpts\)/);
  assert.match(panel, /removePinnedCitation\(current, source.id\)/);
});

test("the production Turkish selected-citation list exposes the opt-in export without rendering retained excerpts", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { PinnedCitationList } = await server.ssrLoadModule("/src/components/LocalDocumentPreview.tsx");
    const never = () => assert.fail("render performed an export or edited state");
    const props = { includeExcerpts: false, onToggle: never, onRemove: never, onDownload: never };
    const empty = renderToStaticMarkup(createElement(PinnedCitationList, { ...props, pinned: [] }));
    assert.match(empty, /0\/8 kaynak seçildi/);
    assert.doesNotMatch(empty, /JSON olarak indir/);
    const selected = renderToStaticMarkup(createElement(PinnedCitationList, { ...props, pinned: [{
      sourceId: 2, number: 7, name: "belge.md", citation: "Satır 7", text: "özel alıntı",
    }] }));
    assert.match(selected, /belge.md, Satır 7/);
    assert.match(selected, /Seçtiğim sonuçlarda görünen alıntıları rapora ekle/);
    assert.match(selected, /Seçili kaynakları JSON olarak indir/);
    assert.doesNotMatch(selected, /özel alıntı|checked=""/);
  } finally { await server.close(); }
});
