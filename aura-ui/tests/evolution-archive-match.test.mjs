import test from "node:test";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";
import { archiveComparisonRecord, compareEvolutionArchive, createEvolutionArchiveReview, EVOLUTION_ARCHIVE_MAX_BYTES } from "../src/components/evolutionArchiveMatch.ts";

const original = Buffer.from("UEsDBBQAAAAAAAAAIQC/plJqDQAAAA0AAAAHAAAATk9ULnR4dFllcmVsIGRlbmVtZS5QSwECFAMUAAAAAAAAACEAv6ZSag0AAAANAAAABwAAAAAAAAAAAAAAgAEAAAAATk9ULnR4dFBLBQYAAAAAAQABADUAAAAyAAAAAAA=", "base64");
const digest = createHash("sha256").update(original).digest("hex");
const changed = Buffer.from(original);
changed[35] ^= 1;
const changedDigest = createHash("sha256").update(changed).digest("hex");

test("exact local file comparison records both raw SHA-256 digests and byte count but no file metadata", async () => {
  const file = new File([original], "gizli-dosya-konumu.zip");
  const expectedMatch = { kind: "match", expected: digest, actual: digest, bytes: original.length };
  assert.deepEqual(await compareEvolutionArchive(file, digest, webcrypto.subtle), expectedMatch);
  const mismatch = await compareEvolutionArchive(new File([changed], "yerel.zip"), digest, webcrypto.subtle);
  assert.deepEqual(mismatch, { kind: "mismatch", expected: digest, actual: changedDigest, bytes: changed.length });
  assert.deepEqual(archiveComparisonRecord(mismatch), {
    format: "aura-local-archive-comparison-v1", authority: "none", approval_granted: false,
    independent_attestation: false, execution_performed: false, expected_sha256: digest,
    actual_sha256: changedDigest, byte_count: changed.length, match: false,
  });
  assert.equal(archiveComparisonRecord(expectedMatch).match, true);
  assert.doesNotMatch(JSON.stringify(archiveComparisonRecord(expectedMatch)), /gizli|NOT\.txt|Yerel deneme/);
  assert.deepEqual(await compareEvolutionArchive(file, "bad", webcrypto.subtle), { kind: "unavailable" });
  assert.deepEqual(await compareEvolutionArchive(file, digest, { async digest() { return new ArrayBuffer(16); } }), { kind: "unavailable" });
  assert.deepEqual(await compareEvolutionArchive({ size: 2, arrayBuffer: () => file.arrayBuffer() }, digest), { kind: "unavailable" });
  assert.deepEqual(await compareEvolutionArchive({ size: EVOLUTION_ARCHIVE_MAX_BYTES + 1,
    arrayBuffer: () => assert.fail("over-limit bytes requested") }, digest), { kind: "size" });
});

test("clear and dispose suppress earlier asynchronous comparison records, and the next check works", async () => {
  const queue = [], states = [];
  const review = createEvolutionArchiveReview("known", result => states.push(result),
    () => new Promise(resolve => queue.push(resolve)));
  const file = new File(["example"], "yerel.zip");
  const exact = { kind: "match", expected: digest, actual: digest, bytes: original.length };
  const altered = { kind: "mismatch", expected: digest, actual: changedDigest, bytes: changed.length };
  const first = review.check(file);
  review.clear();
  const second = review.check(file);
  queue[1](exact);
  queue[0](altered);
  await Promise.all([first, second]);
  assert.deepEqual(states, ["busy", null, "busy", exact]);
  const third = review.check(file);
  review.dispose();
  queue[2](altered);
  await third;
  assert.deepEqual(states, ["busy", null, "busy", exact, "busy"]);
});

test("real Turkish comparison result exposes local download only after a complete selected-file check", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Check, EvolutionArchiveComparisonResult: Result, downloadArchiveComparison } =
      await vite.ssrLoadModule("/src/components/EvolutionLocalArchiveCheck.tsx");
    const initial = renderToStaticMarkup(createElement(Check, { digest }));
    // React reconciles by position and key; A→B unmounts A, so B→A cannot retain that check state.
    const firstScope = Check({ digest });
    const nextScope = Check({ digest: changedDigest });
    assert.equal(firstScope.type, nextScope.type);
    assert.notEqual(firstScope.key, nextScope.key);
    assert.equal(Check({ digest }).key, firstScope.key);
    assert.doesNotMatch(renderToStaticMarkup(nextScope), /Karşılaştırma kaydını yerel indir/);
    assert.doesNotMatch(renderToStaticMarkup(Check({ digest })), /Karşılaştırma kaydını yerel indir/);
    assert.doesNotMatch(initial, /Karşılaştırma kaydını yerel indir|Seçilen dosyanın SHA-256/);
    const result = await compareEvolutionArchive(new File([changed], "yerel.zip"), digest, webcrypto.subtle);
    const downloads = [];
    const props = { result, onDownload: value => downloads.push(archiveComparisonRecord(value)) };
    const html = renderToStaticMarkup(createElement(Result, props));
    assert.match(html, /Beklenen SHA-256.*Seçilen dosyanın SHA-256 özeti/u);
    assert.ok(html.includes(digest) && html.includes(changedDigest));
    assert.match(html, /aynı paketin kanıtı olarak kullanma/i);
    assert.match(html, /Bu kayıt doğrulama veya onay belgesi değildir/);
    assert.deepEqual(downloads, []);
    Result(props).props.children.at(-1).props.onClick();
    assert.deepEqual(downloads, [archiveComparisonRecord(result)]);
    let blob, downloaded, revoked;
    const source = { start: URL.createObjectURL, revoke: URL.revokeObjectURL, document: globalThis.document, window: globalThis.window };
    try {
      URL.createObjectURL = value => { blob = value; return "blob:local-evidence"; };
      URL.revokeObjectURL = value => { revoked = value; };
      globalThis.document = { createElement: tag => {
        assert.equal(tag, "a");
        return { click() { downloaded = [this.href, this.download]; } };
      } };
      globalThis.window = { setTimeout(run, delay) { assert.equal(delay, 10_000); run(); } };
      downloadArchiveComparison(result);
      assert.equal(blob.type, "application/json");
      assert.deepEqual(JSON.parse(await blob.text()), archiveComparisonRecord(result));
      assert.deepEqual(downloaded, ["blob:local-evidence", "aura-yerel-arsiv-karsilastirmasi.json"]);
      assert.equal(revoked, "blob:local-evidence");
    } finally {
      URL.createObjectURL = source.start; URL.revokeObjectURL = source.revoke;
      if (source.document === undefined) delete globalThis.document; else globalThis.document = source.document;
      if (source.window === undefined) delete globalThis.window; else globalThis.window = source.window;
    }
  } finally { await vite.close(); }
});
