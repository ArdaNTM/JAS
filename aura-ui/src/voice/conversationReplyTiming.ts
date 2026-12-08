export type AcousticReplyCapture = {
  quietTailMs: 500 | 700;
  endFrameReceivedAt: number;
  finalPcmReceivedAt: number;
  workletDeliveryMs?: number;
};

export type AcousticReplyTiming = {
  quietTailMs: 500 | 700;
  finalFrameToTranscriptMs: number;
  workletDeliveryMs?: number;
  transcriptToBrowserScheduleMs: number | null;
  estimatedTailToScheduleMs: number | null;
};

export type ConversationReplyTiming = {
  firstTextMs: number;
  completedTextMs: number | null;
  firstSpeechDispatchMs: number | null;
  firstSpeechResponseMs: number | null;
  acoustic?: AcousticReplyTiming;
  textLimited?: true;
};

export type ConversationReplyProbe = {
  replyId: string;
  sessionId: string;
  acceptedAt: number;
  acousticCapture?: AcousticReplyCapture;
};

// Running clock in the *capture* AudioContext only. It can lag one short
// render quantum upon receipt; larger disagreements do not yield a total.
const PCM_SAMPLE_RATE = 16_000;
const LAST_RENDER_QUANTUM_SLOP_MS = 16;
const MAX_CAPTURE_CLOCK_GAP_MS = 5_000;

export function approximateWorkletDeliveryMs(
  state: string, sampleRate: number, currentTime: number, endFrame: unknown,
): number | undefined {
  if (state !== "running" || sampleRate !== PCM_SAMPLE_RATE || !Number.isFinite(currentTime) || currentTime < 0
    || typeof endFrame !== "number" || !Number.isSafeInteger(endFrame) || endFrame < 1_600) return;
  const delta = (currentTime - endFrame / sampleRate) * 1_000;
  if (delta < -LAST_RENDER_QUANTUM_SLOP_MS || delta > MAX_CAPTURE_CLOCK_GAP_MS) return;
  return Math.max(0, delta);
}

export function observeConversationReply(
  acceptedAt: number,
  now: () => number,
  publish: (timing: ConversationReplyTiming | null) => void,
  capture?: AcousticReplyCapture,
) {
  const validCapture = capture
    && (capture.quietTailMs === 500 || capture.quietTailMs === 700)
    && Number.isFinite(capture.endFrameReceivedAt) && capture.endFrameReceivedAt >= 0
    && Number.isFinite(capture.finalPcmReceivedAt) && capture.finalPcmReceivedAt >= capture.endFrameReceivedAt
    && Number.isFinite(acceptedAt) && acceptedAt >= capture.finalPcmReceivedAt ? { ...capture } : undefined;
  const candidateDelivery = validCapture?.workletDeliveryMs;
  const workletDeliveryMs = typeof candidateDelivery === "number" && Number.isFinite(candidateDelivery)
    && candidateDelivery >= 0 && candidateDelivery <= MAX_CAPTURE_CLOCK_GAP_MS
    ? candidateDelivery : undefined;
  let timing: ConversationReplyTiming | null = null;
  let cancelled = false;
  const elapsed = () => {
    const value = now();
    return Number.isFinite(value) && Number.isFinite(acceptedAt) && acceptedAt >= 0 && value >= acceptedAt
      ? value - acceptedAt : null;
  };
  const milestone = (key: Exclude<keyof ConversationReplyTiming, "firstTextMs" | "acoustic" | "textLimited">, previous: number | null) => {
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
          finalFrameToTranscriptMs: validCapture.finalPcmReceivedAt - validCapture.endFrameReceivedAt,
          ...(workletDeliveryMs !== undefined ? { workletDeliveryMs } : {}),
          transcriptToBrowserScheduleMs: null,
          estimatedTailToScheduleMs: null,
        } } : {}) };
      publish(timing);
    },
    completeText() {
      if (timing?.textLimited) return;
      milestone("completedTextMs", timing?.firstTextMs ?? null);
    },
    limitText() {
      if (cancelled || !timing || timing.completedTextMs !== null || timing.textLimited) return;
      timing = { ...timing, textLimited: true };
      publish(timing);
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
        estimatedTailToScheduleMs: validCapture.quietTailMs + (workletDeliveryMs ?? 0) + at - validCapture.endFrameReceivedAt,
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
