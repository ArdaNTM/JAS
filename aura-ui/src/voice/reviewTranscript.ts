export const COMPOSER_TEXT_LIMIT = 4000;

/** Reject overflow without losing either the typed draft or the reviewed text. */
export function appendReviewedText(current: string, reviewed: string): string | null {
  const part = reviewed.trim();
  if (!part) return null;
  const separator = /[\r\n]/u.test(current.trim() + part) ? "\n" : " ";
  const draft = current.trim() ? current.trimEnd() + separator + part : part;
  return draft.length <= COMPOSER_TEXT_LIMIT ? draft : null;
}

export type VoiceCaptureSource = "microphone" | "continuous" | "full-duplex";
export type VoiceHudShortcut = "status" | "capabilities" | "hud";

export interface ReviewedTranscript {
  text: string;
  source: VoiceCaptureSource;
}

const HUD_SHORTCUTS: ReadonlyMap<string, VoiceHudShortcut> = new Map([
  ["sistem durumunu göster", "status"],
  ["yetenek merkezini aç", "capabilities"],
  ["ana ekrana dön", "hud"],
]);

/** Matches only whole Turkish phrases, after optional leading wake word and punctuation. */
export function voiceHudShortcut(transcript: string): VoiceHudShortcut | null {
  const cleaned = transcript.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/^aura(?:\s*[,.:;!?-]\s*|\s+)/u, "")
    .replace(/[.!?…]+$/u, "").trim().replace(/\s+/gu, " ");
  return HUD_SHORTCUTS.get(cleaned) ?? null;
}

/** Preserve the visible review even if another listening segment finishes. */
export function stageVoiceReview(
  pending: ReviewedTranscript | null,
  transcript: string,
  source: VoiceCaptureSource,
): ReviewedTranscript | null {
  const text = transcript.trim();
  return pending ?? (text ? { text, source } : null);
}

/** Match the old Enter-to-submit behavior without treating IME confirmation as submit. */
export function composerSubmitKey(event: Readonly<{
  key: string; keyCode: number; isComposing: boolean; shiftKey: boolean;
  ctrlKey: boolean; altKey: boolean; metaKey: boolean; repeat: boolean;
}>): boolean {
  return event.key === "Enter" && event.keyCode !== 229 && !event.isComposing
    && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.repeat;
}
