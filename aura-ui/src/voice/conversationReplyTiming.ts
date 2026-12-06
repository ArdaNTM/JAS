export type ConversationReplyTiming = {
  firstTextMs: number;
  completedTextMs: number | null;
  firstSpeechDispatchMs: number | null;
  firstSpeechResponseMs: number | null;
};

export type ConversationReplyProbe = {
  replyId: string;
  sessionId: string;
  acceptedAt: number;
};

export function observeConversationReply(
  acceptedAt: number,
  now: () => number,
  publish: (timing: ConversationReplyTiming | null) => void,
) {
  let timing: ConversationReplyTiming | null = null;
  let cancelled = false;
  const elapsed = () => {
    const value = now();
    return Number.isFinite(value) && Number.isFinite(acceptedAt) && acceptedAt >= 0 && value >= acceptedAt
      ? value - acceptedAt : null;
  };
  const milestone = (key: Exclude<keyof ConversationReplyTiming, "firstTextMs">, previous: number | null) => {
    if (cancelled || timing === null || timing[key] !== null || previous === null) return;
    const duration = elapsed();
    if (duration === null || duration < previous) return;
    timing = { ...timing, [key]: duration };
    publish(timing);
  };
  return {
    delta(text: string) {
      if (cancelled || timing !== null || !text.trim()) return;
      const duration = elapsed();
      if (duration === null) return;
      timing = { firstTextMs: duration, completedTextMs: null, firstSpeechDispatchMs: null, firstSpeechResponseMs: null };
      publish(timing);
    },
    completeText() {
      milestone("completedTextMs", timing?.firstTextMs ?? null);
    },
    dispatch() {
      milestone("firstSpeechDispatchMs", timing?.completedTextMs ?? null);
    },
    confirmSpeech() {
      milestone("firstSpeechResponseMs", timing?.firstSpeechDispatchMs ?? null);
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      timing = null;
      publish(null);
    },
  };
}
