import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compareLocalSources, scopeLocalSources } from "../src/documents/localDocumentComparison.ts";
import { localCitationReport } from "../src/documents/localCitationReport.ts";
import { makeExtractedSource } from "../src/documents/localCollectionSource.ts";

test("all-words never combines separate locations or substitutes sources; citations stay attached", () => {
  const selected = makeExtractedSource(1, "not.docx", [
    { text: "İSTANBUL toplantısı; rapor hazır.", citation: "Paragraf 1" },
    { text: "İstanbul.", citation: "Paragraf 2" },
    { text: "Rapor.", citation: "Paragraf 3" },
    { text: "İstanbul raporu hazır.", citation: "Paragraf 4" },
  ]);
  const ignored = makeExtractedSource(2, "başka.txt", [
    { text: "Rapor İstanbul", citation: "Satır 8" },
  ]);
  const { sources } = scopeLocalSources([selected, ignored], [1]);
  const query = "RAPOR istanbul RAPOR";
  assert.deepEqual(compareLocalSources(sources, query)[0].lines, []);
  const [{ lines }] = compareLocalSources(sources, query, "allWords");
  assert.deepEqual(lines.map(line => line.citation), ["Paragraf 1"]);
  assert.deepEqual(compareLocalSources(scopeLocalSources([ignored], [1]).sources, query, "allWords"), []);
  assert.deepEqual(compareLocalSources(sources, "!?$%", "allWords")[0].lines, []);
  const [line] = lines;
  const report = JSON.parse(localCitationReport("allWords", false, [{ ...line, sourceId: selected.id, name: selected.preview.name }]));
  assert.equal(report.mode, "allWords");
  assert.deepEqual(report.results, [{ sourceId: 1, name: "not.docx", citation: "Paragraf 1" }]);
  assert.doesNotMatch(JSON.stringify(report), /RAPOR|İSTANBUL|başka/);
});

test("HUD renders and wires the actual selectable comparison modes", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  try {
    const { default: Picker } = await server.ssrLoadModule("/src/components/LocalComparisonModePicker.tsx");
    const calls = [];
    const props = { mode: "allWords", onMode: mode => calls.push(mode) };
    const html = renderToStaticMarkup(React.createElement(Picker, props));
    assert.match(html, /<option value="phrase">Tam ifade<\/option>/);
    assert.match(html, /<option value="allWords" selected="">Tüm sözcükler aynı kaynak konumunda<\/option>/);
    assert.match(html, /<option value="ranked">Sözcük eşleşmesine göre sırala<\/option>/);
    assert.match(html, /aria-describedby="local-comparison-mode-help"/);
    const select = Picker(props).props.children[0].props.children[1];
    for (const value of ["phrase", "invalid", "ranked", "allWords"]) select.props.onChange({ currentTarget: { value } });
    assert.deepEqual(calls, ["phrase", "ranked", "allWords"]);
  } finally { await server.close(); }
  const panel = readFileSync(new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url), "utf8");
  assert.match(panel, /useState<LocalComparisonMode>\("phrase"\)/);
  assert.match(panel, /compareLocalSources\(scopedSources, compareQuery, compareMode\)/);
  assert.match(panel, /<LocalComparisonModePicker mode=\{compareMode\} onMode=\{mode => \{\s*setCompareMode\(mode\);\s*setIncludeExcerpts\(false\);/);
});
