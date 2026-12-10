export type AcousticReplyCapture = {
  quietTailMs: 500 | 700;
  /** Private capture-scoped negotiated playback authority, never telemetry. */
  targetedInterrupt?: true;
  endFrameReceivedAt: number;
  finalPcmReceivedAt: number;
  finalPcmDispatchedAt?: number;
  workletDeliveryMs?: number;
};

export type FirstReplyScheduleEvidence = Readonly<{
  eventAt: number;
  exactAcoustic?: true;
  signalOffsetMs?: number | null;
  plannedLeadMs?: number;
  skippedLeadInMs?: number;
}>;

type FirstReplyPlaybackTiming = Readonly<{
  requestToEventMs: number;
  eventToScheduleMs: number;
  signalOffsetMs?: number;
  plannedLeadMs?: number;
  skippedLeadInMs?: number;
  graphSignalMs?: number;
}>;

export type AcousticReplyTiming = {
  quietTailMs: 500 | 700;
  finalFrameToTranscriptMs: number;
  finalFrameQueueMs?: number;
  finalPcmSentToTranscriptMs?: number;
  workletDeliveryMs?: number;
  transcriptToBrowserScheduleMs: number | null;
  estimatedTailToScheduleMs: number | null;
  observedFirstPlayback?: FirstReplyPlaybackTiming;
  qualifiedFirstPlayback?: FirstReplyPlaybackTiming;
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

export function measuredWorkletMessageAge(
  state: string, sampleRate: number, currentTime: number, endFrame: unknown,
): number | undefined {
  if (state !== "running" || sampleRate !== PCM_SAMPLE_RATE || !Number.isFinite(currentTime) || currentTime < 0
    || typeof endFrame !== "number" || !Number.isSafeInteger(endFrame) || endFrame < 1_600) return;
  const delta = (currentTime - endFrame / sampleRate) * 1_000;
  if (!Number.isFinite(delta) || delta < -LAST_RENDER_QUANTUM_SLOP_MS) return;
  return Math.max(0, delta);
}

export function approximateWorkletDeliveryMs(
  state: string, sampleRate: number, currentTime: number, endFrame: unknown,
): number | undefined {
  const age = measuredWorkletMessageAge(state, sampleRate, currentTime, endFrame);
  if (age !== undefined && age <= MAX_CAPTURE_CLOCK_GAP_MS) return age;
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
  const finalPcmDispatchedAt = validCapture?.finalPcmDispatchedAt;
  // All three milestones use this browser's monotonic clock. Omit the
  // breakdown rather than deriving one from an inverted or missing sample.
  const pcmBreakdown = validCapture && typeof finalPcmDispatchedAt === "number"
    && Number.isFinite(finalPcmDispatchedAt) && finalPcmDispatchedAt >= validCapture.endFrameReceivedAt
    && finalPcmDispatchedAt <= validCapture.finalPcmReceivedAt ? {
      finalFrameQueueMs: finalPcmDispatchedAt - validCapture.endFrameReceivedAt,
      finalPcmSentToTranscriptMs: validCapture.finalPcmReceivedAt - finalPcmDispatchedAt,
    } : undefined;
  const candidateDelivery = validCapture?.workletDeliveryMs;
  const workletDeliveryMs = typeof candidateDelivery === "number" && Number.isFinite(candidateDelivery)
    && candidateDelivery >= 0 && candidateDelivery <= MAX_CAPTURE_CLOCK_GAP_MS
    ? candidateDelivery : undefined;
  let timing: ConversationReplyTiming | null = null;
  let cancelled = false;
  let firstClip: FirstReplyPlaybackTiming | undefined;
  let exactFirstScheduled = false;
  let firstPlaybackEnded = false;
  let playbackQualified = false;
  let playbackRejected = false;
  const publishPlaybackEvidence = () => {
    if (cancelled || playbackRejected || !firstClip || !timing?.acoustic
      || timing.firstSpeechResponseMs === null) return;
    const observed = !timing.acoustic.observedFirstPlayback && exactFirstScheduled && firstPlaybackEnded;
    const qualified = !timing.acoustic.qualifiedFirstPlayback && playbackQualified;
    if (!observed && !qualified) return;
    timing = { ...timing, acoustic: {
      ...timing.acoustic,
      ...(observed ? { observedFirstPlayback: firstClip } : {}),
      ...(qualified ? { qualifiedFirstPlayback: firstClip } : {}),
    } };
    publish(timing);
  };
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
          ...pcmBreakdown,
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
      publishPlaybackEvidence();
    },
    observeFirstGraphSignal(ms: number) {
      if (cancelled || playbackRejected || !firstClip || !exactFirstScheduled
        || firstClip.graphSignalMs !== undefined || !Number.isFinite(ms) || ms < 0 || ms > 8_100) return;
      firstClip = { ...firstClip, graphSignalMs: ms };
    },
    observeFirstPlaybackEnd() {
      if (cancelled || playbackRejected) return;
      firstPlaybackEnded = true;
      publishPlaybackEvidence();
    },
    qualifyPlayback() {
      if (playbackRejected) return;
      playbackQualified = true;
      publishPlaybackEvidence();
    },
    rejectPlayback() {
      firstClip = undefined;
      playbackQualified = false;
      playbackRejected = true;
    },
    browserScheduled(evidence?: FirstReplyScheduleEvidence) {
      if (cancelled || !validCapture || !timing?.acoustic || timing.acoustic.estimatedTailToScheduleMs !== null
        || timing.firstSpeechDispatchMs === null) return;
      const at = now();
      const dispatchedAt = acceptedAt + timing.firstSpeechDispatchMs;
      if (!Number.isFinite(at) || at < dispatchedAt) return;
      if (!playbackRejected && evidence && Number.isFinite(evidence.eventAt) && evidence.eventAt >= dispatchedAt
        && evidence.eventAt <= at) {
        const { signalOffsetMs, plannedLeadMs, skippedLeadInMs } = evidence;
        exactFirstScheduled = evidence.exactAcoustic === true;
        firstClip = {
          requestToEventMs: evidence.eventAt - dispatchedAt,
          eventToScheduleMs: at - evidence.eventAt,
          ...(typeof signalOffsetMs === "number" && Number.isFinite(signalOffsetMs)
            && signalOffsetMs >= 0 && signalOffsetMs <= 8_000 ? { signalOffsetMs } : {}),
          ...(typeof skippedLeadInMs === "number" && Number.isFinite(skippedLeadInMs)
            && skippedLeadInMs >= 50 && skippedLeadInMs <= 1_000 ? { skippedLeadInMs } : {}),
          ...(typeof plannedLeadMs === "number" && Number.isFinite(plannedLeadMs)
            && plannedLeadMs > 0 && plannedLeadMs <= 16 ? { plannedLeadMs } : {}),
        };
      }
      timing = { ...timing, acoustic: {
        ...timing.acoustic,
        transcriptToBrowserScheduleMs: at - validCapture.finalPcmReceivedAt,
        estimatedTailToScheduleMs: validCapture.quietTailMs + (workletDeliveryMs ?? 0) + at - validCapture.endFrameReceivedAt,
      } };
      publish(timing);
      publishPlaybackEvidence();
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      firstClip = undefined;
      // Preserve only a first clip that this exact active reply already
      // acknowledged and finished. A cut cannot create a full-reply receipt.
      timing = timing?.acoustic?.observedFirstPlayback ? {
        ...timing, acoustic: { ...timing.acoustic, qualifiedFirstPlayback: undefined },
      } : null;
      publish(timing);
    },
  };
}
