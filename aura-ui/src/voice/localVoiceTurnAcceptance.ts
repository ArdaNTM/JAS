/** Only a recorder closed by the current silence detector can submit a clip. */
export function hasLocalTurnEnd<T>(
  recorder: T,
  end: { recorder: T; lastVoiceAt: number; stoppedAt: number } | null,
): end is { recorder: T; lastVoiceAt: number; stoppedAt: number } {
  return end !== null && end.recorder === recorder
    && Number.isFinite(end.lastVoiceAt) && Number.isFinite(end.stoppedAt)
    && end.lastVoiceAt >= 0 && end.stoppedAt >= end.lastVoiceAt;
}

/** Preserve spoken words/numbers verbatim, but punctuation and noise are not a turn. */
export function readLocalVoiceTurn(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return /[\p{L}\p{N}]/u.test(text) ? text : "";
}
