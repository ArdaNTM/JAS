import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { selectDocumentProject, storeDocumentProjectSources } from "../src/documents/localDocumentProjects.ts";
import { compareLocalSources } from "../src/documents/localDocumentComparison.ts";
import { localCitationContext } from "../src/documents/localCitationContext.ts";

const origin = { project: "project-a", epoch: 0 };
const blank = { "project-a": [], "project-b": [] };
const doc = (text) => ({ id: 1, bytes: 42, preview: { name: "shared.txt", sourceLines: [text], lineLimitReached: false } });

test("same-named source and same local ID remain project-specific for search and citations", () => {
  const a = doc("test eşleşmesi A");
  const b = doc("test eşleşmesi B");
  const other = selectDocumentProject(origin, "project-b");
  const projects = storeDocumentProjectSources(
    storeDocumentProjectSources(blank, origin, origin, [a]), other, other, [b],
  );
  for (const [project, own, foreign] of [["project-a", a, b], ["project-b", b, a]]) {
    assert.equal(compareLocalSources(projects[project], "test")[0].lines[0].text, own.preview.sourceLines[0]);
    assert.deepEqual(compareLocalSources(projects[project], foreign.preview.sourceLines[0])[0].lines, []);
    assert.equal(localCitationContext(projects[project], 1, 1).rows[0].text, own.preview.sourceLines[0]);
  }
});

test("in-flight import from an old session cannot write across or after returning to a project", () => {
  assert.equal(selectDocumentProject(origin, "project-a"), origin);
  const other = selectDocumentProject(origin, "project-b");
  const back = selectDocumentProject(other, "project-a");
  assert.equal(back.epoch, 2);
  assert.equal(storeDocumentProjectSources(blank, other, origin, [doc("old")]), blank);
  assert.equal(storeDocumentProjectSources(blank, back, origin, [doc("old")]), blank);
  assert.notEqual(storeDocumentProjectSources(blank, back, back, [doc("new")]), blank);
});

test("project switching synchronously fences completion and remounts/aborts the local file panel", () => {
  const view = readFileSync(new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url), "utf8");
  assert.match(view, /active.current = next;\s+setSession\(next\)/);
  assert.match(view, /key=\{session.epoch\} sources=\{projects\[session.project\]\}/);
  assert.match(view, /if \(current !== session\) return;/);
  assert.match(view, /useEffect\(\(\) => \(\) => \{ generation.current\+\+; singleAbort.current\?\.abort\(\); batchAbort.current\?\.abort\(\)/);
});
