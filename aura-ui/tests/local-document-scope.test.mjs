import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compareLocalSources, removeLocalSource, scopeLocalSources } from "../src/documents/localDocumentComparison.ts";
import { buildRankedIndex, searchRankedIndex } from "../src/documents/localRankedRetrieval.ts";
import { localCitationContext } from "../src/documents/localCitationContext.ts";

const first = { id: 1, bytes: 42, preview: { name: "bir.txt", sourceLines: ["arama bir"], lineLimitReached: false } };
const second = { id: 2, bytes: 42, preview: { name: "iki.txt", sourceLines: ["arama iki"], lineLimitReached: false } };

test("removing the scoped document never silently exposes another result or citation", () => {
  const list = removeLocalSource([first, second], first.id);
  const scope = scopeLocalSources(list, first.id);
  assert.deepEqual(scope, { sources: [], missing: true });
  assert.deepEqual(compareLocalSources(scope.sources, "arama"), []);
  assert.deepEqual(searchRankedIndex(buildRankedIndex(scope.sources), "arama"), []);
  assert.equal(localCitationContext(scope.sources, second.id, 1), null);
  const next = { ...first, id: 3 };
  assert.deepEqual(scopeLocalSources([...list, next], first.id), scope);
  assert.deepEqual(scopeLocalSources(list, second.id), { sources: [second], missing: false });
  assert.deepEqual(scopeLocalSources(list, null), { sources: [second], missing: false });
});

test("exact subset searches only checked sources; removals never substitute new imports", () => {
  const third = { id: 3, bytes: 42, preview: { name: "üç.txt", sourceLines: ["arama üç"], lineLimitReached: false } };
  const fourth = { ...first, id: 4 };
  const all = [first, second, third];
  assert.deepEqual(scopeLocalSources(all, []), { sources: [], missing: false });
  assert.deepEqual(scopeLocalSources(all, null), { sources: all, missing: false });
  const selected = scopeLocalSources([...all, fourth], [third.id, first.id]);
  assert.deepEqual(selected.sources, [first, third]);
  assert.deepEqual(compareLocalSources(selected.sources, "arama").map(source => source.name), ["bir.txt", "üç.txt"]);
  assert.deepEqual(searchRankedIndex(buildRankedIndex(selected.sources), "arama").map(hit => hit.sourceId).sort(), [1, 3]);
  assert.equal(localCitationContext(selected.sources, second.id, 1), null);
  const removed = scopeLocalSources([second, third, fourth], [third.id, first.id]);
  assert.deepEqual(removed, { sources: [], missing: true });
  assert.deepEqual(scopeLocalSources([second, third, fourth], [third.id]), { sources: [third], missing: false });
});

test("HUD defaults to no sources, keeps removal explicit and blocks citation export with no results", () => {
  const panel = readFileSync(new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url), "utf8");
  const removal = panel.match(/setSources\(removeLocalSource\(sources, source.id\)\);([\s\S]*?)}}>Çıkar/);
  assert.ok(removal);
  assert.doesNotMatch(removal[1], /setCompareSourceIds/);
  assert.match(panel, /useState<readonly number\[\]>\(\[\]\)/);
  assert.match(panel, /scopeLocalSources\(sources, compareSourceIds\)/);
  assert.match(panel, /<input type="checkbox" checked=\{compareSourceIds.includes\(source.id\)\}/);
  assert.match(panel, /Çıkarılmış kaynakları kapsamdan kaldır/);
  assert.match(panel, /setCompareSourceIds\(sources.map\(source => source.id\)\)/);
  assert.doesNotMatch(panel, /setCompareSourceIds\(null\)/);
  assert.match(panel, /if \(!citations.length\) return;/);
});
