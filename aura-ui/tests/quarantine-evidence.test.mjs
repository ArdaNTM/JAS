import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { quarantineEvidence } from "../src/components/quarantineEvidence.ts";

const good = { source_sha256: "a".repeat(64), test_count: 3,
  status: "awaiting_local_owner_review", approval_granted: false,
  independent_attestation: false, tool_registered: false, token: "not-for-export" };

test("quarantine receipt projects only pending hashes and proposed counts", () => {
  assert.deepEqual(quarantineEvidence([good]), {
    format: "aura-quarantine-evidence-v1", authority: "none", independent_attestation: false,
    approval_granted: false, drafts: [{ source_sha256: "a".repeat(64), proposed_test_count: 3 }],
  });
  assert.deepEqual(quarantineEvidence([null, {}, ...[
    { approval_granted: true }, { independent_attestation: true }, { tool_registered: undefined },
    { status: "executed" }, { source_sha256: "bad" }, { test_count: Infinity }, { test_count: -1 },
  ].map(patch => ({ ...good, ...patch }))]).drafts, []);
  assert.equal(quarantineEvidence(Array(29).fill(good)).drafts.length, 20);
});

test("receipt is mounted in quarantine review and locally downloaded on click", () => {
  const panel = readFileSync(new URL("../src/components/EvolutionReviewPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /const evidence = quarantineEvidence\(drafts\)/);
  assert.match(panel, /disabled=\{loading \|\| !evidence.drafts.length\}[\s\S]*?onClick=\{downloadEvidence\}/);
  const handler = panel.split("function downloadEvidence()")[1].split("\n  return (")[0];
  assert.match(handler, /createObjectURL\(file\)/);
  assert.match(handler, /revokeObjectURL\(url\)/);
  assert.doesNotMatch(handler, /fetch\(|localStorage|navigator\.clipboard/);
});
