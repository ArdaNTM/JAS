import type { CoreFirstVoicePhase } from "./coreFirstVoicePhase";
import type { AcousticReplyCapture } from "./conversationReplyTiming";

/**
 * One volatile software-phase record for the active, addressed acoustic turn.
 * Never a model transcript, a recording, a conversation-history receipt or
 * proof that anything reached a speaker. Measurements share the renderer's
 * monotonic clock except the explicitly estimated worklet delivery field.
 */
export const TRACE_STAGE_NAMES = ["model-request", "first-text", "model-terminal", "tts-request", "audio-event", "tts-ack", "audio-graph", "first-end"] as const;
export type AcousticTraceStage = typeof TRACE_STAGE_NAMES[number];
export type AcousticClipObservation = Extract<AcousticTraceStage, "audio-event" | "tts-ack" | "audio-graph" | "first-end">;
export type AcousticTurnOutcome = "complete" | "cut" | "model-error" | "audio-error" | "text-limit" | "no-spoken-output";
export type AcousticTracePoint = Readonly<{ stage: AcousticTraceStage; ms: number }>;
export type AcousticTurnTrace = Readonly<{
  outcome: AcousticTurnOutcome;
  totalAfterCaptureMs: number;
  finalPcmToAcceptedMs: number;
  finalFrameToTranscriptMs: number;
  estimatedWorkletDeliveryMs?: number;
  silenceThresholdMs: 500 | 700;
  core?: CoreFirstVoicePhase;
  points: readonly AcousticTracePoint[];
}>;
const MAX_DURATION_MS = 600_000;
const finiteDuration = (value: number, max = MAX_DURATION_MS) =>
  Number.isFinite(value) && value >= 0 && value <= max;

export const TRACE_STAGE_DEPENDENCIES = {
  "model-request": [],
  "first-text": ["model-request"],
  "model-terminal": ["first-text"],
  "tts-request": ["first-text"],
  "audio-event": ["tts-request"],
  "tts-ack": ["tts-request"],
  "audio-graph": ["audio-event"],
  "first-end": ["audio-graph"],
} as const satisfies Record<AcousticTraceStage, readonly AcousticTraceStage[]>;

/**
 * Do not turn each streamed fragment into a UI update. Keep a fixed number
 * of scalar markers, publish only a proven terminal observation.
 */
export function observeAcousticTurnTrace(capture: AcousticReplyCapture, acceptedAt: number,
  now: () => number, onFinished: (trace: AcousticTurnTrace) => void) {
  const valid = finiteDuration(acceptedAt, Number.MAX_SAFE_INTEGER)
    && finiteDuration(capture.endFrameReceivedAt, Number.MAX_SAFE_INTEGER)
    && (capture.quietTailMs === 500 || capture.quietTailMs === 700)
    && finiteDuration(acceptedAt - capture.finalPcmReceivedAt)
    && finiteDuration(capture.finalPcmReceivedAt - capture.endFrameReceivedAt);
  const silenceThresholdMs = capture.quietTailMs;
  const finalPcmToAcceptedMs = acceptedAt - capture.finalPcmReceivedAt;
  const finalFrameToTranscriptMs = capture.finalPcmReceivedAt - capture.endFrameReceivedAt;
  const worklet = capture.workletDeliveryMs;
  const estimatedWorkletDeliveryMs = typeof worklet === "number" && finiteDuration(worklet, 5_000)
    ? worklet : undefined;
  const stages = new Map<AcousticTraceStage, number>();
  let sealed = !valid;
  let core: CoreFirstVoicePhase | undefined;
  let previous = 0;
  return {
    mark(stage: AcousticTraceStage, timestamp = now()): boolean {
      const ms = timestamp - acceptedAt;
      if (sealed || !finiteDuration(ms) || ms < previous || stages.has(stage)
        || !Object.hasOwn(TRACE_STAGE_DEPENDENCIES, stage)
        || !TRACE_STAGE_DEPENDENCIES[stage].every(dep => stages.has(dep))) return false;
      stages.set(stage, ms);
      previous = ms;
      return true;
    },
    observeCore(phases: CoreFirstVoicePhase): boolean {
      if (sealed || core || !stages.has("first-text")) return false;
      core = phases;
      return true;
    },
    finish(outcome: AcousticTurnOutcome): boolean {
      if (sealed) return false;
      sealed = true;
      const totalAfterCaptureMs = now() - acceptedAt;
      // A clean full turn requires model terminal and actual exact source
      // end plus ACK, not merely a successful HTTP response or graph start.
      if (!finiteDuration(totalAfterCaptureMs) || totalAfterCaptureMs < previous
        || (outcome === "complete" && (!stages.has("model-terminal") || !stages.has("first-end") || !stages.has("tts-ack")))) {
        return false;
      }
      onFinished(Object.freeze({
        outcome, totalAfterCaptureMs, finalPcmToAcceptedMs, finalFrameToTranscriptMs,
        silenceThresholdMs,
        ...(core ? { core } : {}),
        ...(estimatedWorkletDeliveryMs === undefined ? {} : { estimatedWorkletDeliveryMs }),
        points: Object.freeze(Array.from(stages, ([stage, ms]) => Object.freeze({ stage, ms }))),
      }));
      return true;
    },
    discard() {
      stages.clear();
      core = undefined;
      sealed = true;
    },
  };
}
