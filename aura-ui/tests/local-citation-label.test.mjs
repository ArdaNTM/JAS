import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localCitationLabel } from "../src/documents/localCitationLabel.ts";

test("copies only an explicit citation identity with a sanitized basename", () => {
  const selection = {
    sourceId: 7,
    name: "D:\\private/öz\u202e\u0009et.md",
    citation: "Satır\n12",
    text: "PRIVATE EXCERPT",
    query: "PRIVATE QUERY",
  };
  assert.equal(localCitationLabel(selection), "Kaynak #7: öz et.md · Satır 12");
  assert.equal(localCitationLabel({ ...selection, name: "name/", sourceId: 0 }), null);
  assert.equal(localCitationLabel({ ...selection, citation: "\u202E\n" }), null);
  assert.equal(localCitationLabel({ ...selection, name: "a".repeat(99) + "🙂.md" }),
    "Kaynak #7: " + "a".repeat(99) + " · Satır 12");
});

test("both visible result lists pass identity only to an explicit clipboard control", () => {
  const panel = readFileSync(new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url), "utf8");
  const button = readFileSync(new URL("../src/components/LocalCitationCopy.tsx", import.meta.url), "utf8");
  assert.match(panel, /<LocalCitationCopy sourceId=\{hit.sourceId\} name=\{hit.name\} citation=\{hit.citation\} \/>/);
  assert.match(panel, /<LocalCitationCopy sourceId=\{source.id\} name=\{source.name\} citation=\{line.citation\} \/>/);
  assert.match(button, /type="button" onClick=\{\(\) => void copyIdentity\(\)\}/);
  assert.match(button, /navigator\.clipboard\.writeText\(identity\)/);
  assert.doesNotMatch(button, /readText|fetch\(|localStorage|permissions|useEffect/);
});
