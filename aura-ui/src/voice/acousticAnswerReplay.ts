/** A local repeat command only after a genuinely addressed acoustic final.
 * Keep the vocabulary deliberately narrow: quoted instructions, chained
 * commands and requests to rewrite an answer are ordinary conversation. */
const REPEAT_LAST = new Set([
  "son yanıtını tekrar et", "son yanıtını tekrar eder misin",
  "son cevabını tekrar et", "son cevabını tekrar eder misin",
  "son söylediğini tekrar et", "son söylediğini tekrar eder misin",
  "son yanıtını bir daha söyler misin", "son yanıtını tekrar söyle",
  "son cevabını bir daha söyler misin", "son cevabını tekrar söyle",
  "son söylediğini bir daha söyler misin", "son söylediğini tekrar söyle",
]);

export function isAcousticAnswerReplay(raw: string): boolean {
  if (!raw || raw.length > 84 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return false;
  const text = raw.normalize("NFC").toLocaleLowerCase("tr-TR").trim()
    .replace(/[.!?…]+$/u, "").trim().replace(/ +/gu, " ");
  // ASR may preserve the wake phrase; removing it here never grants
  // authority. The caller must already hold the live acoustic final.
  const wake = /^hey aura[ ,.:;!?…—–-]+(.+)$/u.exec(text);
  return REPEAT_LAST.has(wake?.[1] ?? text);
}

export const REPLAY_UNAVAILABLE_TEXT = "Tekrarlayabileceğim tamamlanmış bir sesli yanıt yok.";
export const MAX_ACOUSTIC_REPLAY_SEGMENTS = 12;
const MAX_ACOUSTIC_REPLAY_SEGMENT_CHARS = 420;
const MAX_ACOUSTIC_REPLAY_CHARS = 4_000;

export function completeAcousticReplaySegments(parts: readonly string[]): readonly string[] | null {
  if (!parts.length || parts.length > MAX_ACOUSTIC_REPLAY_SEGMENTS) return null;
  let length = 0;
  for (const part of parts) {
    if (!part || part !== part.trim() || part.length > MAX_ACOUSTIC_REPLAY_SEGMENT_CHARS) return null;
    length += part.length;
  }
  if (length + parts.length - 1 > MAX_ACOUSTIC_REPLAY_CHARS) return null;
  return Object.freeze(parts.slice());
}

export type ScopedAcousticReplay = Readonly<{
  sessionId: string;
  replyId: string;
  segments: readonly string[];
}>;

/** Hold at most one exact, completed voice answer in volatile session state.
 * This is not a cache of a model transcript, a recording, or another history
 * source. A newer normal turn always invalidates the older selection. */
export function createAcousticAnswerReplay() {
  let slot: { sessionId: string; sourceReply: string; owner: string; segments: readonly string[] | null } | null = null;
  return {
    begin(sessionId: string | null, replyId: string) {
      slot = sessionId ? { sessionId, sourceReply: replyId, owner: replyId, segments: null } : null;
    },
    complete(sessionId: string, replyId: string, parts: readonly string[] | null) {
      if (!parts || !slot || slot.sessionId !== sessionId || slot.sourceReply !== replyId
        || slot.owner !== replyId || slot.segments) return false;
      const complete = completeAcousticReplaySegments(parts);
      if (!complete) return false;
      slot.segments = complete;
      return true;
    },
    take(sessionId: string, previous: string | null, replyId: string): ScopedAcousticReplay {
      const current = previous && slot?.sessionId === sessionId && slot.owner === previous ? slot : null;
      const segments = current?.segments;
      // A late completion of speech that was pending when asked must not
      // become a new source during or after the spoken unavailable notice.
      slot = current && segments ? { ...current, owner: replyId } : null;
      return { sessionId, replyId, segments: segments ?? [REPLAY_UNAVAILABLE_TEXT] };
    },
    keepOnlySession(sessionId: string | null) {
      if (slot?.sessionId !== sessionId) slot = null;
    },
  };
}

export function acceptsScopedAcousticReplay(
  replay: ScopedAcousticReplay, active: { replyId?: string | null; sessionId?: string | null; confirmed: boolean },
): boolean {
  return active.confirmed && Boolean(active.replyId && active.sessionId)
    && replay.replyId === active.replyId && replay.sessionId === active.sessionId;
}
