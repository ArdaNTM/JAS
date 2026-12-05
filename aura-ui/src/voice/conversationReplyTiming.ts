export type ConversationReplyTiming = {
  firstTextMs: number;
  firstSpeechDispatchMs: number | null;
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
  let firstTextMs: number | null = null;
  let dispatched = false;
  let cancelled = false;
  const elapsed = () => {
    const value = now();
    return Number.isFinite(value) && Number.isFinite(acceptedAt) && acceptedAt >= 0 && value >= acceptedAt
      ? value - acceptedAt : null;
  };
  return {
    delta(text: string) {
      if (cancelled || firstTextMs !== null || !text.trim()) return;
      firstTextMs = elapsed();
      if (firstTextMs !== null) publish({ firstTextMs, firstSpeechDispatchMs: null });
    },
    dispatch() {
      if (cancelled || firstTextMs === null || dispatched) return;
      const duration = elapsed();
      if (duration === null || duration < firstTextMs) return;
      dispatched = true;
      publish({ firstTextMs, firstSpeechDispatchMs: duration });
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      publish(null);
    },
  };
}
