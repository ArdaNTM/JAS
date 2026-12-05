export const COMPOSER_TEXT_LIMIT = 4000;

/** Reject overflow without losing either the typed draft or the reviewed text. */
export function appendReviewedText(current: string, reviewed: string): string | null {
  const part = reviewed.trim();
  if (!part) return null;
  const draft = current.trim() ? current.trimEnd() + " " + part : part;
  return draft.length <= COMPOSER_TEXT_LIMIT ? draft : null;
}

export type TranscriptCorrection = Readonly<{ text: string; revision: number }>;

/** Changing or restoring text must invalidate any extraction from the previous revision. */
export function updateTranscriptCorrection(previous: TranscriptCorrection, text: string): TranscriptCorrection {
  return previous.text === text ? previous : { text, revision: previous.revision + 1 };
}

export type TranscriptExcerpt = Readonly<{ text: string; revision: number }>;

export function selectedTranscriptExcerpt(
  correction: TranscriptCorrection, start: number, end: number,
): TranscriptExcerpt | null {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > correction.text.length) return null;
  const text = correction.text.slice(start, end).trim();
  if (!text || text === correction.text.trim()) return null;
  return { text, revision: correction.revision };
}

export function transcriptHandoff(correction: TranscriptCorrection, excerpt: TranscriptExcerpt | null): string {
  return excerpt?.revision === correction.revision ? excerpt.text : correction.text;
}

export type VoiceCaptureSource = "microphone" | "continuous" | "full-duplex";
export type VoiceHudShortcut = "status" | "capabilities" | "hud";

export type VoiceRecognitionEvidence =
  | { kind: "local-faster-whisper"; reportedLanguage: unknown }
  | { kind: "browser-recognition" }
  | { kind: "aura-session" };

type VoiceRecognitionDisplay = Readonly<{ label: string; detail: string }>;

export interface ReviewedTranscript {
  text: string;
  source: VoiceCaptureSource;
  recognition?: VoiceRecognitionDisplay;
}

export function voiceRecognitionDisplay(evidence: VoiceRecognitionEvidence): VoiceRecognitionDisplay {
  switch (evidence.kind) {
    case "local-faster-whisper": {
      const language = typeof evidence.reportedLanguage === "string" ? evidence.reportedLanguage.trim().toLowerCase() : "";
      const display = language === "tr" || language === "tr-tr" ? "Türkçe"
        : /^[a-z]{2,3}(?:-[a-z]{2})?$/.test(language) ? language : null;
      return {
        label: "Yerel Faster-Whisper",
        detail: display ? `Core dil etiketi: ${display}. Bu etiket doğruluk puanı değildir.` : "Core kullanılabilir bir dil etiketi vermedi.",
      };
    }
    case "browser-recognition":
      return { label: "Tarayıcı ses tanıma", detail: "Bu işlemin cihazında kaldığı AURA tarafından doğrulanmadı." };
    case "aura-session":
      return { label: "AURA ses oturumu", detail: "Bu sonuçta tanıma motoru ve dil etiketi belirtilmedi." };
  }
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
  evidence?: VoiceRecognitionEvidence,
): ReviewedTranscript | null {
  const text = transcript.trim();
  if (pending || !text) return pending;
  return evidence ? { text, source, recognition: voiceRecognitionDisplay(evidence) } : { text, source };
}
