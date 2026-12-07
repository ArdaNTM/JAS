export const COMPOSER_TEXT_LIMIT = 4000;

/** Reject overflow without losing either the typed draft or the reviewed text. */
export function appendReviewedText(current: string, reviewed: string): string | null {
  const part = reviewed.trim();
  if (!part) return null;
  const separator = /[\r\n]/u.test(current.trim() + part) ? "\n" : " ";
  const draft = current.trim() ? current.trimEnd() + separator + part : part;
  return draft.length <= COMPOSER_TEXT_LIMIT ? draft : null;
}

export type VoiceInsertionReceipt = Readonly<{
  destination: "chat" | "task";
  before: string;
  after: string;
  previousTaskFromVoice: boolean;
}>;

export type VoiceCaptureSource = "microphone" | "continuous" | "full-duplex";
export const HUD_SHORTCUT_LABELS = {
  status: "Sistem durumunu göster",
  capabilities: "Yetenek merkezini aç",
  hud: "Ana ekrana dön",
  agenda: "Ajandamı göster",
} as const;
export type VoiceHudShortcut = keyof typeof HUD_SHORTCUT_LABELS;

export interface ReviewedTranscript {
  text: string;
  source: VoiceCaptureSource;
}

const HUD_SHORTCUTS = new Map(
  (Object.entries(HUD_SHORTCUT_LABELS) as Array<[VoiceHudShortcut, string]>)
    .map(([id, label]) => [label.toLocaleLowerCase("tr-TR"), id] as const),
);

/** Matches only whole Turkish phrases, after optional leading wake word and punctuation. */
export function voiceHudShortcut(transcript: string): VoiceHudShortcut | null {
  if (!transcript || transcript.length > 120 || /[\r\n]/u.test(transcript)) return null;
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

export type VoiceReviewSlot<T extends ReviewedTranscript> = Readonly<{
  pending: T | null;
  skippedUtterance: boolean;
}>;

export function emptyVoiceReviewSlot<T extends ReviewedTranscript>(): VoiceReviewSlot<T> {
  return { pending: null, skippedUtterance: false };
}

/** A collision keeps the exact pending object; only a session-local bit records the skipped input. */
export function addToVoiceReviewSlot<T extends ReviewedTranscript>(
  slot: VoiceReviewSlot<T>, transcript: string, source: VoiceCaptureSource, scope: (draft: ReviewedTranscript) => T,
): VoiceReviewSlot<T> {
  if (!transcript.trim()) return slot;
  if (slot.pending) return slot.skippedUtterance ? slot : { ...slot, skippedUtterance: true };
  const draft = stageVoiceReview(null, transcript, source);
  return draft ? { pending: scope(draft), skippedUtterance: false } : slot;
}

/** Match the old Enter-to-submit behavior without treating IME confirmation as submit. */
export function composerSubmitKey(event: Readonly<{
  key: string; keyCode: number; isComposing: boolean; shiftKey: boolean;
  ctrlKey: boolean; altKey: boolean; metaKey: boolean; repeat: boolean;
}>): boolean {
  return event.key === "Enter" && event.keyCode !== 229 && !event.isComposing
    && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.repeat;
}

export type ReviewedSelection = Readonly<{ snapshot: string; part: string }>;
type SelectionEditor = Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd">;

/** Read the explicit corrected selection as shown in the textarea; never split a grapheme. */
export function readReviewedSelection(editor: SelectionEditor, snapshot: string): ReviewedSelection | null {
  const { value, selectionStart: start, selectionEnd: end } = editor;
  if (value !== snapshot.replace(/\r\n?/gu, "\n")
    || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > value.length) return null;
  // The reviewed recording can be longer than a destination draft. Only the chosen text
  // has to fit; the original draft and the untouched remainder stay in the review.
  const part = value.slice(start, end).trim();
  if (part.length > COMPOSER_TEXT_LIMIT || !/[\p{L}\p{N}]/u.test(part)) return null;
  if (typeof Intl.Segmenter !== "function") return null;
  const segments = new Intl.Segmenter("tr", { granularity: "grapheme" }).segment(value);
  if (segments.containing(start)?.index !== start || (end < value.length && segments.containing(end)?.index !== end)) return null;
  return { snapshot, part };
}
