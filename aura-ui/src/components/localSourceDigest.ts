const SHA256 = /^[a-f0-9]{64}$/;
export const MAX_SOURCE_BYTES = 16 * 1024 * 1024;

/** Byte equality to a review fingerprint is not approval, identity, or a code check. */
export async function compareLocalSourceDigest(
  source: Blob,
  expected: string,
  subtle: Pick<SubtleCrypto, "digest">,
): Promise<"match" | "mismatch"> {
  if (!SHA256.test(expected)) throw new Error("invalid expected digest");
  if (source.size < 1 || source.size > MAX_SOURCE_BYTES) throw new Error("source size out of bounds");
  const content = await source.arrayBuffer();
  if (content.byteLength !== source.size) throw new Error("inconsistent source size");
  const fingerprint = await subtle.digest("SHA-256", content);
  const actual = Array.from(new Uint8Array(fingerprint), byte => byte.toString(16).padStart(2, "0")).join("");
  return actual === expected ? "match" : "mismatch";
}
