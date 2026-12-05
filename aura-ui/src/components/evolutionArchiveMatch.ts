export const EVOLUTION_ARCHIVE_MAX_BYTES = 16 * 1024 * 1024;
type ArchiveInput = Pick<File, "size" | "arrayBuffer">;
type DigestAPI = Pick<SubtleCrypto, "digest">;
export type ArchiveMatch = "match" | "mismatch" | "size" | "unavailable";

/** Compares the exact selected archive bytes. Does not parse, extract, or run them. */
export async function compareEvolutionArchive(file: ArchiveInput, expectedDigest: string,
  subtle = globalThis.crypto?.subtle as DigestAPI | undefined): Promise<ArchiveMatch> {
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > EVOLUTION_ARCHIVE_MAX_BYTES) return "size";
  if (!subtle || !/^[a-f0-9]{64}$/.test(expectedDigest)) return "unavailable";
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size) return "unavailable";
    const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
    const actual = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
    return actual === expectedDigest ? "match" : "mismatch";
  } catch {
    return "unavailable";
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
