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

test("selected documents choose the passage with most distinct nearby evidence and highlight whole Turkish words", async () => {
  const { readLocalDocumentBatch } = await import("../src/documents/readLocalDocument.ts");
  const { localCitationReport } = await import("../src/documents/localCitationReport.ts");
  let next = 30;
  const line = "İzmir " + " 🧩 ".repeat(310) + "izmirli İZMİR & IŞIK. Kıyı.";
  const { sources } = await readLocalDocumentBatch([
    new File(["Başlık\n" + line], "notlar.txt"),
    new File(["İzmir\nIşık"], "ikinci.txt"),
  ], [], () => ++next, new AbortController().signal);
  const hits = searchRankedIndex(buildRankedIndex(sources), "izmir ışık");
  const [first] = hits;
  assert.equal(first.citation, "Satır 2");
  assert.equal(first.visibleWords, 2);
  assert.equal(first.hits, 2);
  assert.equal(first.leading, true);
  assert.ok(first.text.length <= 700);
  assert.deepEqual(first.marks.map(({start, end}) => first.text.slice(start, end)), ["İZMİR", "IŞIK"]);
  assert.doesNotMatch(first.text, /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u);
  const safe = JSON.parse(localCitationReport("ranked", false, [first]));
  assert.deepEqual(safe.results, [{ sourceId: 31, name: "notlar.txt", citation: "Satır 2" }]);
  assert.match(localCitationReport("ranked", false, [first], true), /İZMİR & IŞIK/);
});

test("distant words stay counted in the source but undisplayed evidence is never marked", () => {
  const whole = "İzmir" + " .".repeat(400) + " Işık";
  const [result] = searchRankedIndex(buildRankedIndex([source(2, whole)]), "izmir ışık");
  assert.deepEqual([result.hits, result.visibleWords, result.trailing], [2, 1, true]);
  assert.deepEqual(result.marks.map(({ start, end }) => result.text.slice(start, end)), ["İzmir"]);
});

test("actual Turkish comparison excerpt exposes the coverage gap and renders source markup as text", async () => {
  const { fileURLToPath } = await import("node:url");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Excerpt } = await server.ssrLoadModule("/src/components/RankedCitationExcerpt.tsx");
    const [hit] = searchRankedIndex(buildRankedIndex([source(5, "<img> İzmir " + " .".repeat(430) + " Işık")]), "izmir ışık");
    const html = renderToStaticMarkup(createElement(Excerpt, hit));
    assert.match(html, /Alıntıda görünen arama sözcükleri: 1\/2/);
    assert.match(html, /bu alıntının dışında/);
    assert.match(html, /&lt;img&gt; <mark>İzmir<\/mark>/);
    assert.doesNotMatch(html, /<img>/);
  } finally { await server.close(); }
});
