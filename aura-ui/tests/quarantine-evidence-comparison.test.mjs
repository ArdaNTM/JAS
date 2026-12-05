import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { quarantineEvidence } from "../src/components/quarantineEvidence.ts";
import { compareQuarantineEvidence } from "../src/components/quarantineEvidenceComparison.ts";

function row(source, count) {
  return { source_sha256: source.repeat(64), test_count: count,
    status: "awaiting_local_owner_review", approval_granted: false,
    independent_attestation: false, tool_registered: false };
}
const encode = data => new TextEncoder().encode(JSON.stringify(data));
test("exact export comparison ignores order but counts duplicates and changed proposals", () => {
  const before = quarantineEvidence([row("a", 1), row("b", 2), row("a", 1), row("c", 1)]);
  const after = quarantineEvidence([row("b", 2), row("a", 1), row("c", 2)]);
  assert.deepEqual(compareQuarantineEvidence(encode(before), after.drafts), { matched: 2, fileOnly: 2, panelOnly: 1 });
  assert.deepEqual(compareQuarantineEvidence(encode(before), []), { matched: 0, fileOnly: 4, panelOnly: 0 });
});

test("rejects foreign metadata, authority or attestation, malformed bytes and overlong files", () => {
  const evidence = quarantineEvidence([row("a", 1)]);
  for (const item of [{ ...evidence, approval_granted: true }, { ...evidence, independent_attestation: true },
    { ...evidence, authority: "admin" }, { ...evidence, drafts: [{ ...evidence.drafts[0], code: "ignored" }] },
    { ...evidence, drafts: Array(21).fill(evidence.drafts[0]) }, { ...evidence, drafts: [{ ...evidence.drafts[0], proposed_test_count: -1 }] }]) {
    assert.equal(compareQuarantineEvidence(encode(item), evidence.drafts), null);
  }
  assert.equal(compareQuarantineEvidence(new Uint8Array([0xff]), []), null);
  assert.equal(compareQuarantineEvidence(new Uint8Array(8193), []), null);
});

test("comparison is explicit and unavailable while pending review metadata is unknown or refreshing", () => {
  const panel = readFileSync(new URL("../src/components/EvolutionReviewPanel.tsx", import.meta.url), "utf8");
  const component = readFileSync(new URL("../src/components/QuarantineEvidenceComparison.tsx", import.meta.url), "utf8");
  assert.match(panel, /!loading && evidenceAvailable && <QuarantineEvidenceComparison/);
  assert.match(panel, /setEvidenceAvailable\(Array.isArray\(payload.items\) && payload.approval_granted === false &&\s+payload.execution_performed === false && payload.mode === "quarantined_owner_review"\)/);
  assert.match(component, /onClick=\{\(\) => void compare\(\)\}/);
  assert.doesNotMatch(component, /fetch\(|localStorage|eval\(/);
});
