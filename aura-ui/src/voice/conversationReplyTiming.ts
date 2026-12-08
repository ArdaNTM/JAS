export type AcousticReplyCapture = {
  quietTailMs: number;
  endpointPolicy?: "compact";
  endFrameReceivedAt: number;
  finalPcmReceivedAt: number;
};

export type AcousticReplyTiming = {
  quietTailMs: number;
  endpointPolicy?: "compact";
  finalFrameToTranscriptMs: number;
  transcriptToBrowserScheduleMs: number | null;
  estimatedTailToScheduleMs: number | null;
};

export type ConversationReplyTiming = {
  firstTextMs: number;
  completedTextMs: number | null;
  firstSpeechDispatchMs: number | null;
  firstSpeechResponseMs: number | null;
  acoustic?: AcousticReplyTiming;
};

export type ConversationReplyProbe = {
  replyId: string;
  sessionId: string;
  acceptedAt: number;
  acousticCapture?: AcousticReplyCapture;
};

export function acousticEndpointTiming(
  quietTailMs: unknown, endpointPolicy: unknown, compactSelected: boolean,
): Pick<AcousticReplyCapture, "quietTailMs" | "endpointPolicy"> | null {
  if (endpointPolicy === "compact") {
    return compactSelected && typeof quietTailMs === "number" && Number.isInteger(quietTailMs)
      && quietTailMs >= 320 && quietTailMs <= 800 && quietTailMs % 20 === 0
      ? { quietTailMs, endpointPolicy } : null;
  }
  return endpointPolicy === undefined && (quietTailMs === 500 || quietTailMs === 700)
    ? { quietTailMs } : null;
}

export function observeConversationReply(
  acceptedAt: number,
  now: () => number,
  publish: (timing: ConversationReplyTiming | null) => void,
  capture?: AcousticReplyCapture,
) {
  const validCapture = capture
    && acousticEndpointTiming(capture.quietTailMs, capture.endpointPolicy, true)
    && Number.isFinite(capture.endFrameReceivedAt) && capture.endFrameReceivedAt >= 0
    && Number.isFinite(capture.finalPcmReceivedAt) && capture.finalPcmReceivedAt >= capture.endFrameReceivedAt
    && Number.isFinite(acceptedAt) && acceptedAt >= capture.finalPcmReceivedAt ? { ...capture } : undefined;
  let timing: ConversationReplyTiming | null = null;
  let cancelled = false;
  const elapsed = () => {
    const value = now();
    return Number.isFinite(value) && Number.isFinite(acceptedAt) && acceptedAt >= 0 && value >= acceptedAt
      ? value - acceptedAt : null;
  };
  const milestone = (key: Exclude<keyof ConversationReplyTiming, "firstTextMs" | "acoustic">, previous: number | null) => {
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
      timing = { firstTextMs: duration, completedTextMs: null, firstSpeechDispatchMs: null, firstSpeechResponseMs: null,
        ...(validCapture ? { acoustic: {
          quietTailMs: validCapture.quietTailMs,
          ...(validCapture.endpointPolicy ? { endpointPolicy: validCapture.endpointPolicy } : {}),
          finalFrameToTranscriptMs: validCapture.finalPcmReceivedAt - validCapture.endFrameReceivedAt,
          transcriptToBrowserScheduleMs: null,
          estimatedTailToScheduleMs: null,
        } } : {}) };
      publish(timing);
    },
    completeText() {
      milestone("completedTextMs", timing?.firstTextMs ?? null);
    },
    dispatch() {
      milestone("firstSpeechDispatchMs", timing?.firstTextMs ?? null);
    },
    confirmSpeech() {
      milestone("firstSpeechResponseMs", timing?.firstSpeechDispatchMs ?? null);
    },
    browserScheduled() {
      if (cancelled || !validCapture || !timing?.acoustic || timing.acoustic.estimatedTailToScheduleMs !== null
        || timing.firstSpeechDispatchMs === null) return;
      const at = now();
      if (!Number.isFinite(at) || at < acceptedAt + timing.firstSpeechDispatchMs) return;
      timing = { ...timing, acoustic: {
        ...timing.acoustic,
        transcriptToBrowserScheduleMs: at - validCapture.finalPcmReceivedAt,
        estimatedTailToScheduleMs: validCapture.quietTailMs + at - validCapture.endFrameReceivedAt,
      } };
      publish(timing);
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      timing = null;
      publish(null);
    },
  };
}
