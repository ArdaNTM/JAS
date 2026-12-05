import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localCitationContext } from "../src/documents/localCitationContext.ts";
import { previewLocalSourceLines } from "../src/documents/localTextPreview.ts";
import { buildRankedIndex, searchRankedIndex } from "../src/documents/localRankedRetrieval.ts";
import { compareLocalSources } from "../src/documents/localDocumentComparison.ts";

const first = { id: 1, bytes: 42, preview: previewLocalSourceLines("plan.txt", ["Giriş", "Teslim Salı", "Yalnız Berlin"]) };
const second = { id: 2, bytes: 42, citations: ["Sayfa 4", "Sayfa 5"],
  preview: previewLocalSourceLines("plan.pdf", ["Teslim Çarşamba", "Kargo dahil"]) };

test("ranked and exact search each open only the original hit's neighbors and citations", () => {
  const sources = [first, second];
  const [hit] = searchRankedIndex(buildRankedIndex(sources), "teslim salı");
  assert.equal(hit.sourceId, 1);
  const context = localCitationContext(sources, hit.sourceId, hit.number);
  assert.deepEqual(context.rows.map(row => [row.citation, row.text, row.matched]),
    [["Satır 1", "Giriş", false], ["Satır 2", "Teslim Salı", true], ["Satır 3", "Yalnız Berlin", false]]);
  const [exact] = compareLocalSources([second], "teslim çarşamba");
  assert.deepEqual(localCitationContext([second], exact.id, exact.lines[0].number).rows.map(row => row.citation), ["Sayfa 4", "Sayfa 5"]);
  assert.equal(localCitationContext([second], hit.sourceId, hit.number), null);
  assert.equal(localCitationContext(sources, 2, 0), null);
  assert.equal(localCitationContext(sources, 2, 1.5), null);
  assert.equal(localCitationContext(sources, 2, 3), null);
});

test("context stays bounded and does not cut a surrogate pair", () => {
  const long = { id: 3, bytes: 4096, preview: previewLocalSourceLines("x.md", ["x".repeat(1399) + "🙂", "", "son", "hariç"]) };
  const ctx = localCitationContext([long], 3, 2);
  assert.equal(ctx.rows[0].text.length, 1399);
  assert.equal(ctx.rows[0].shortened, true);
  assert.equal(ctx.rows[1].text, "");
  assert.equal(ctx.rows[2].text, "son");
  assert.equal(ctx.rows.length, 3);
});

test("all comparison modes scope explicit context and reset it on mode or query change", () => {
  const view = readFileSync(new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url), "utf8");
  const component = readFileSync(new URL("../src/components/LocalCitationContext.tsx", import.meta.url), "utf8");
  assert.match(view, /key=\{compareMode \+ ":" \+ compareQuery\} sources=\{scopedSources\} sourceId=\{hit.sourceId\} number=\{hit.number\}/);
  assert.match(view, /key=\{compareMode \+ ":" \+ compareQuery\} sources=\{scopedSources\} sourceId=\{source.id\} number=\{line.number\}/);
  assert.match(component, /open \? localCitationContext\(sources, sourceId, number\) : null/);
});
