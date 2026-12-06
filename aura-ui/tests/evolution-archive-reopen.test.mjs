import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { archiveComparisonRecord, readArchiveComparisonRecord } from "../src/components/evolutionArchiveMatch.ts";

const digest = "a".repeat(64), other = "b".repeat(64);
const result = { kind: "mismatch", expected: digest, actual: other, bytes: 301 };
const exported = archiveComparisonRecord(result);
const encode = value => new Blob([JSON.stringify(value, null, 2)]);

test("only bounded, exported no-authority records reopen as untrusted history", async () => {
  assert.deepEqual(await readArchiveComparisonRecord(encode(exported)), result);
  assert.deepEqual(await readArchiveComparisonRecord(new Blob([JSON.stringify(exported, null, 2).replace(/\n/g, "\r\n")])), result);
  for (const invalid of [{ ...exported, approval_granted: true }, { ...exported, independent_attestation: true },
    { ...exported, path: "C:\\private.zip" }, { ...exported, match: true }, { ...exported, authority: "owner" },
    { ...exported, byte_count: -1 }, { ...exported, actual_sha256: "<script>" }]) {
    assert.equal(await readArchiveComparisonRecord(encode(invalid)), null);
  }
  assert.equal(await readArchiveComparisonRecord(new Blob([JSON.stringify(exported, null, 2)
    .replace('"match": false', '"match": true,\n  "match": false')])), null);
  assert.equal(await readArchiveComparisonRecord(new Blob([new Uint8Array([0xff])])), null);
  assert.equal(await readArchiveComparisonRecord({ size: 1025, arrayBuffer() { assert.fail("out-of-budget read"); } }), null);
});

test("production archive card keeps past record apart from target hash checks, in Turkish", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Card, HistoricalArchiveComparison } =
      await server.ssrLoadModule("/src/components/EvolutionLocalArchiveCheck.tsx");
    const initial = renderToStaticMarkup(createElement(Card, { digest }));
    assert.match(initial, /Geçmiş karşılaştırma kaydını aç/);
    assert.doesNotMatch(initial, /İmzasız geçmiş kayıt/);
    const record = await readArchiveComparisonRecord(encode(exported));
    const same = renderToStaticMarkup(createElement(HistoricalArchiveComparison, { record, digest }));
    const different = renderToStaticMarkup(createElement(HistoricalArchiveComparison, { record, digest: other }));
    assert.match(same, /İmzasız geçmiş kayıt/);
    assert.match(same, /Arşiv yeniden okunmadı/);
    assert.match(same, /incelemekte olduğun kaynak kaydıyla aynı/);
    assert.match(different, /Bu kaydı mevcut paket için kullanma/);
    assert.doesNotMatch(same + different, /<button|<a |<form/);
    const source = readFileSync(new URL("../src/components/EvolutionLocalArchiveCheck.tsx", import.meta.url), "utf8");
    assert.match(source, /if \(id === request.current\) setValue/);
    assert.match(source, /<ArchiveCheckForSource key=\{digest\}/);
    assert.doesNotMatch(source, /fetch\(|localStorage|sessionStorage/);
  } finally { await server.close(); }
});
