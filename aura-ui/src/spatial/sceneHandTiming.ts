const WINDOW = 120;

export function createSceneHandTiming() {
  const roundTrip: number[] = [];
  const gaps: number[] = [];
  const preparation: number[] = [];
  const processing: number[] = [];
  let previous: number | null = null;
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
  return {
    observe,
    duplicate: () => { duplicates++; },
    snapshot: () => ({
      accepted, rejected, duplicates,
      p50Ms: percentile(roundTrip, .5),
      p95Ms: percentile(roundTrip, .95),
      gapP95Ms: percentile(gaps, .95),
      prepareP95Ms: percentile(preparation, .95),
      processP95Ms: percentile(processing, .95),
    }),
  };
}
