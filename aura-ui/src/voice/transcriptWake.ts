/** A local review gate over completed STT. Not an acoustic detector or authorization. */
export function transcriptWake(
  transcript: string, armedUntil: number, now: number,
): { armedUntil: number; detected: boolean; draft: string } {
  const text = transcript.trim();
  const inactive = { armedUntil: 0, detected: false, draft: "" };
  if (!Number.isFinite(now) || !Number.isFinite(armedUntil) || !text) return inactive;
  const phrase = text.normalize("NFKC").toLowerCase().replace(/^[\s.,!?]+|[\s.,!?]+$/gu, "").replace(/\s+/gu, " ");
  if (phrase === "hey aura") return { ...inactive, detected: true, armedUntil: now + 12_000 };
  if (armedUntil > now) return { ...inactive, draft: text };
  return inactive;
}
