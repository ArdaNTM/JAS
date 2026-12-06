export const EVOLUTION_ARCHIVE_MAX_BYTES = 16 * 1024 * 1024;
type ArchiveInput = Pick<File, "size" | "arrayBuffer">;
type DigestAPI = Pick<SubtleCrypto, "digest">;
export type ArchiveComparison = Readonly<{
  kind: "match" | "mismatch"; expected: string; actual: string; bytes: number;
}>;
export type ArchiveMatch = ArchiveComparison | Readonly<{ kind: "size" | "unavailable" }>;

export function archiveComparisonRecord(result: ArchiveComparison) {
  return {
    format: "aura-local-archive-comparison-v1",
    authority: "none",
    approval_granted: false,
    independent_attestation: false,
    execution_performed: false,
    expected_sha256: result.expected,
    actual_sha256: result.actual,
    byte_count: result.bytes,
    match: result.kind === "match",
  } as const;
}

const RECORD_MAX_BYTES = 1024;

/** Local, unsigned notes only; untrusted fields are never returned to the review. */
export async function readArchiveComparisonRecord(file: ArchiveInput): Promise<ArchiveComparison | null> {
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > RECORD_MAX_BYTES) return null;
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size) return null;
    const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r\n/g, "\n").trim();
    const raw = JSON.parse(source);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (typeof raw.expected_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(raw.expected_sha256)
      || typeof raw.actual_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(raw.actual_sha256)
      || !Number.isSafeInteger(raw.byte_count) || raw.byte_count < 1 || raw.byte_count > EVOLUTION_ARCHIVE_MAX_BYTES) return null;
    const record: ArchiveComparison = { kind: raw.expected_sha256 === raw.actual_sha256 ? "match" : "mismatch",
      expected: raw.expected_sha256, actual: raw.actual_sha256, bytes: raw.byte_count };
    // Only the exported shape is supported, including the no-authority fields.
    // Canonical text also rejects duplicate keys, inconsistent flags and extra fields.
    return source === JSON.stringify(archiveComparisonRecord(record), null, 2) ? record : null;
  } catch {
    return null;
  }
}

/** Compares the exact selected archive bytes. Does not parse, extract, or run them. */
export async function compareEvolutionArchive(file: ArchiveInput, expectedDigest: string,
  subtle = globalThis.crypto?.subtle as DigestAPI | undefined): Promise<ArchiveMatch> {
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > EVOLUTION_ARCHIVE_MAX_BYTES) return { kind: "size" };
  if (!subtle || !/^[a-f0-9]{64}$/.test(expectedDigest)) return { kind: "unavailable" };
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size) return { kind: "unavailable" };
    const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
    if (digest.length !== 32) return { kind: "unavailable" };
    const actual = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
    return { kind: actual === expectedDigest ? "match" : "mismatch", expected: expectedDigest, actual, bytes: bytes.byteLength };
  } catch {
    return { kind: "unavailable" };
  }
}

/** A file read may finish after another check or after its card closes. */
export function createEvolutionArchiveReview(digest: string, report: (state: ArchiveMatch | "busy" | null) => void,
  compare = compareEvolutionArchive) {
  let generation = 0;
  return {
    async check(file: ArchiveInput) {
      const current = ++generation;
      report("busy");
      const result = await compare(file, digest);
      if (current === generation) report(result);
    },
    clear() { generation++; report(null); },
    dispose() { generation++; },
  };
}
