import type { quarantineEvidence } from "./quarantineEvidence.ts";

type EvidenceRows = ReturnType<typeof quarantineEvidence>["drafts"];
const HASH = /^[a-f0-9]{64}$/;
export const MAX_EVIDENCE_BYTES = 8192;
const exact = (input: unknown, fields: readonly string[]): input is Record<string, unknown> =>
  !!input && typeof input === "object" && !Array.isArray(input) &&
  Object.keys(input).length === fields.length && fields.every(field => Object.hasOwn(input, field));

/** Compare an unsigned, authority-free envelope against the exact currently visible metadata. */
export function compareQuarantineEvidence(bytes: Uint8Array, current: EvidenceRows) {
  if (bytes.length < 1 || bytes.length > MAX_EVIDENCE_BYTES) return null;
  let input: unknown;
  try { input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { return null; }
  if (!exact(input, ["format", "authority", "independent_attestation", "approval_granted", "drafts"]) ||
      input.format !== "aura-quarantine-evidence-v1" || input.authority !== "none" ||
      input.independent_attestation !== false || input.approval_granted !== false ||
      !Array.isArray(input.drafts) || input.drafts.length > 20) return null;

  const key = (digest: string, count: number) => digest + ":" + count;
  const remaining = new Map<string, number>();
  for (const row of current) {
    const id = key(row.source_sha256, row.proposed_test_count);
    remaining.set(id, (remaining.get(id) ?? 0) + 1);
  }
  let matched = 0;
  for (const row of input.drafts) {
    if (!exact(row, ["source_sha256", "proposed_test_count"]) ||
        typeof row.source_sha256 !== "string" || !HASH.test(row.source_sha256) ||
        typeof row.proposed_test_count !== "number" || !Number.isSafeInteger(row.proposed_test_count) ||
        row.proposed_test_count < 0 || row.proposed_test_count > 1000) return null;
    const id = key(row.source_sha256, row.proposed_test_count);
    const count = remaining.get(id) ?? 0;
    if (count > 0) { matched++; remaining.set(id, count - 1); }
  }
  return { matched, fileOnly: input.drafts.length - matched, panelOnly: current.length - matched };
}
