/** Browser-local timings for one accepted, completed MediaRecorder segment. */
export type ConversationCaptureTiming = Readonly<{
  endDetectionMs: number;
  recordingFinalizeMs: number;
  localRecognitionRoundTripMs: number;
  totalMs: number;
}>;

export function conversationCaptureTiming(
  lastVoiceAt: number,
  stoppedAt: number,
  submittedAt: number,
  acceptedAt: number,
): ConversationCaptureTiming | null {
  const times = [lastVoiceAt, stoppedAt, submittedAt, acceptedAt];
  if (!times.every(value => Number.isFinite(value) && value >= 0)
    || stoppedAt < lastVoiceAt || submittedAt < stoppedAt || acceptedAt < submittedAt) return null;
  return {
    endDetectionMs: stoppedAt - lastVoiceAt,
    recordingFinalizeMs: submittedAt - stoppedAt,
    localRecognitionRoundTripMs: acceptedAt - submittedAt,
    totalMs: acceptedAt - lastVoiceAt,
  };
}
