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

test("HUD keeps removed selection explicit and blocks citation export with no results", () => {
  const panel = readFileSync(new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url), "utf8");
  const removal = panel.match(/setSources\(removeLocalSource\(sources, source.id\)\);([\s\S]*?)}}>Çıkar/);
  assert.ok(removal);
  assert.doesNotMatch(removal[1], /setCompareSourceId/);
  assert.match(panel, /scopeLocalSources\(sources, compareSourceId\)/);
  assert.match(panel, /scopeMissing && compareSourceId !== null && <option value=\{compareSourceId\} disabled>/);
  assert.match(panel, /if \(!citations.length\) return;/);
});
