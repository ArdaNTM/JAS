import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compareLocalSourceDigest, MAX_SOURCE_BYTES } from "../src/components/localSourceDigest.ts";

const HELLO = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
test("review source fingerprint compares real SHA-256 over exact selected bytes", async () => {
  assert.equal(await compareLocalSourceDigest(new Blob(["hello"]), HELLO, webcrypto.subtle), "match");
  assert.equal(await compareLocalSourceDigest(new Blob(["hello\n"]), HELLO, webcrypto.subtle), "mismatch");
});
test("source digest rejects malformed fingerprints and files outside the byte cap before reading", async () => {
  for (const [size, digest] of [[0, HELLO], [MAX_SOURCE_BYTES + 1, HELLO], [5, "invalid"]]) {
    const source = { size, arrayBuffer() { assert.fail("bytes must not be read"); } };
    await assert.rejects(compareLocalSourceDigest(source, digest, webcrypto.subtle), /invalid|bounds/);
  }
  await assert.rejects(compareLocalSourceDigest({
    size: 5, arrayBuffer: async () => new ArrayBuffer(6),
  }, HELLO, webcrypto.subtle), /inconsistent/);
});
test("read-only quarantine cards offer local comparison only for validated pending rows", () => {
  const view = readFileSync(new URL("../src/components/EvolutionReviewPanel.tsx", import.meta.url), "utf8");
  const comparison = readFileSync(new URL("../src/components/LocalSourceDigestCheck.tsx", import.meta.url), "utf8");
  assert.match(view, /!loading && evidenceAvailable && quarantineEvidence\(\[draft\]\)\.drafts.length === 1 &&\s*<LocalSourceDigestCheck/);
  assert.match(comparison, /type="file"[\s\S]*onClick=\{\(\) => void check\(\)\}/);
  assert.doesNotMatch(comparison, /\b(fetch|XMLHttpRequest|sendBeacon|localStorage|indexedDB)\b/);
});
