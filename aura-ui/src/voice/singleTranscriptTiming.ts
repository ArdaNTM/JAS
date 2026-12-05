/** Timing only for a user-initiated stop that returned a usable local transcript. */
export function measureSingleTranscript(stopped: number | null, prepared: number, completed: number) {
  if (stopped === null || ![stopped, prepared, completed].every(Number.isFinite)
      || stopped < 0 || prepared < stopped || completed < prepared) return null;
  return { recordingFinishMs: Math.round(prepared - stopped), requestMs: Math.round(completed - prepared),
    totalMs: Math.round(completed - stopped) };
}
