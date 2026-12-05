const DIGEST = /^[a-f0-9]{64}$/;
const LIMIT = 20;

/** Copy only validated, already visible quarantine metadata into a local export. */
export function quarantineEvidence(rows: readonly unknown[]) {
  const drafts = [];
  for (const row of rows.slice(0, LIMIT)) {
    if (!row || typeof row !== "object") continue;
    const draft = row as Record<string, unknown>;
    if (draft.approval_granted !== false || draft.independent_attestation !== false ||
        draft.tool_registered !== false || draft.status !== "awaiting_local_owner_review" ||
        typeof draft.source_sha256 !== "string" || !DIGEST.test(draft.source_sha256) ||
        typeof draft.test_count !== "number" || !Number.isSafeInteger(draft.test_count) ||
        draft.test_count < 0 || draft.test_count > 1000) continue;
    drafts.push({ source_sha256: draft.source_sha256, proposed_test_count: draft.test_count });
  }
  return {
    format: "aura-quarantine-evidence-v1",
    authority: "none",
    independent_attestation: false,
    approval_granted: false,
    drafts,
  } as const;
}
