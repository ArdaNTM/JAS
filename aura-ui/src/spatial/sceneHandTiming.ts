const WINDOW = 120;

export function createSceneHandTiming() {
  const roundTrip: number[] = [];
  const gaps: number[] = [];
  const preparation: number[] = [];
  const processing: number[] = [];
  const captureGaps: number[] = [];
  const videoGaps: number[] = [];
  let previous: number | null = null;
  let previousCapture: number | null = null;
  let previousVideo: number | null = null;
  let sampled = 0, unavailable = 0, videoResets = 0;
  let accepted = 0, rejected = 0, duplicates = 0;
  function collect(window: number[], value: number) {
    if (window.length === WINDOW) window.shift();
    window.push(value);
  }
  function percentile(window: number[], fraction: number) {
    if (!window.length) return null;
    const sorted = [...window].sort((a, b) => a - b);
    return Math.round(sorted[Math.ceil(sorted.length * fraction) - 1]);
  }
  function observe(captured: number, prepared: number, completed: number, ok: boolean) {
    if (![captured, prepared, completed].every(Number.isFinite) || captured < 0 || prepared < captured || completed < prepared) return;
    if (!ok) { rejected++; return; }
    if (previous !== null && completed <= previous) return;
    accepted++;
    collect(roundTrip, completed - captured);
    collect(preparation, prepared - captured);
    collect(processing, completed - prepared);
    if (previous !== null) collect(gaps, completed - previous);
    previous = completed;
  }
  // Distinct frames copied locally, regardless of detector acceptance. Retain
  // only bounded interval arrays and the last readings of the two clocks.
  function sourceSample(captured: number, mediaSeconds: number) {
    if (!Number.isFinite(captured) || captured < 0 ||
        (previousCapture !== null && captured <= previousCapture)) return;
    if (previousCapture !== null) collect(captureGaps, captured - previousCapture);
    previousCapture = captured;
    sampled++;
    const mediaMs = mediaSeconds * 1000;
    if (!Number.isFinite(mediaMs) || mediaMs < 0) { previousVideo = null; return; }
    if (previousVideo !== null) {
      if (mediaMs < previousVideo) {
        videoResets++;
        videoGaps.length = 0;
      } else if (mediaMs > previousVideo) collect(videoGaps, mediaMs - previousVideo);
    }
    previousVideo = mediaMs;
  }
  return {
    observe, sourceSample,
    sourceUnavailable: () => { unavailable++; },
    duplicate: () => { duplicates++; },
    snapshot: () => ({
      accepted, rejected, duplicates,
      source: {
        sampled, unavailable, videoResets,
        captureGapP95Ms: percentile(captureGaps, .95),
        videoGapP95Ms: percentile(videoGaps, .95),
      },
      p50Ms: percentile(roundTrip, .5),
      p95Ms: percentile(roundTrip, .95),
      gapP95Ms: percentile(gaps, .95),
      prepareP95Ms: percentile(preparation, .95),
      processP95Ms: percentile(processing, .95),
    }),
  };
}
