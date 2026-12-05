export const DRAW_SAMPLE_MS = 10_000;
const LIMIT = 600;

export type DrawSample = Readonly<{
  durationMs: number;
  frames: number;
  durationSamples: number;
  p95Ms: number | null;
}>;

/** Count actual draws inside a single explicit foreground window; never retains timestamps or content. */
export function createHologramDrawSample(start: number, clock: () => number) {
  const values: number[] = [];
  let frames = 0;
  let next = 0;
  let closed = false;
  const end = start + DRAW_SAMPLE_MS;
  return {
    draw(work: () => void) {
      const before = clock();
      work();
      if (closed || !Number.isFinite(before) || before < start || before >= end) return;
      frames++;
      const after = clock();
      if (!Number.isFinite(after) || after < before || after > end) return;
      values[next] = after - before;
      next = (next + 1) % LIMIT;
    },
    finish(now: number): DrawSample | null {
      if (closed || !Number.isFinite(now) || now < end) return null;
      closed = true;
      const sorted = [...values].sort((a, b) => a - b);
      return { durationMs: DRAW_SAMPLE_MS, frames, durationSamples: sorted.length,
        p95Ms: sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : null };
    },
  };
}
