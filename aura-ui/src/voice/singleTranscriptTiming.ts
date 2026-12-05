/** Timing only for a user-initiated stop that returned a usable local transcript. */
export function measureSingleTranscript(stopped: number | null, prepared: number, completed: number) {
  if (stopped === null || ![stopped, prepared, completed].every(Number.isFinite)
      || stopped < 0 || prepared < stopped || completed < prepared) return null;
  return { recordingFinishMs: Math.round(prepared - stopped), requestMs: Math.round(completed - prepared),
    totalMs: Math.round(completed - stopped) };
}

export const SINGLE_TRANSCRIPT_WINDOW = 12;
type SingleTranscriptTiming = NonNullable<ReturnType<typeof measureSingleTranscript>>;

// the only retained values for this page session are elapsed times. A reset
// invalidates even a late successful result from the previously measured stop.
export function createSingleTranscriptWindow() {
  let enabled = false;
  let revision = 0;
  let records: SingleTranscriptTiming[] = [];

  function reset() {
    revision++;
    records = [];
  }

  function setEnabled(next: boolean) {
    if (enabled === next) return;
    enabled = next;
    reset();
  }

  function median(values: readonly number[]) {
    const ordered = [...values].sort((a, b) => a - b);
    const middle = Math.floor(ordered.length / 2);
    return ordered.length % 2 ? ordered[middle] : Math.round((ordered[middle - 1] + ordered[middle]) / 2);
  }

  return {
    reset,
    setEnabled,
    token: () => enabled ? revision : null,
    observe(token: number | null, sample: SingleTranscriptTiming | null) {
      if (!enabled || token !== revision || !sample) return;
      const { recordingFinishMs, requestMs, totalMs } = sample;
      if (![recordingFinishMs, requestMs, totalMs].every(value => Number.isSafeInteger(value) && value >= 0)
          || Math.abs(recordingFinishMs + requestMs - totalMs) > 1) return;
      records = [...records.slice(-(SINGLE_TRANSCRIPT_WINDOW - 1)), { recordingFinishMs, requestMs, totalMs }];
    },
    snapshot() {
      if (!records.length) return { enabled, metrics: null } as const;
      const totals = records.map(record => record.totalMs);
      return {
        enabled,
        metrics: {
          count: records.length,
          totalMedianMs: median(totals),
          totalMinMs: Math.min(...totals),
          totalMaxMs: Math.max(...totals),
          recordingFinishMedianMs: median(records.map(record => record.recordingFinishMs)),
          requestMedianMs: median(records.map(record => record.requestMs)),
        },
      } as const;
    },
  };
}
