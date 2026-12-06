export const DRAW_SAMPLE_MS = 10_000;
const LIMIT = 600;

export type DrawSample = Readonly<{
  durationMs: number;
  frames: number;
  durationSamples: number;
  p95Ms: number | null;
  gestureToDraw: Readonly<{ count: number; p95Ms: number | null }>;
}>;

/** Count actual draws inside a single explicit foreground window; never retains timestamps or content. */
export function createHologramDrawSample(start: number, clock: () => number) {
  const values: number[] = [];
  const gestureValues: number[] = [];
  let gestureIndex = 0;
  let oldestAccepted: number | null = null;
  let frames = 0;
  let next = 0;
  let closed = false;
  const end = start + DRAW_SAMPLE_MS;
  const inside = (now: number) => !closed && Number.isFinite(now) && now >= start && now < end;
  const p95 = (scores: number[]) => scores.length ? scores[Math.ceil(scores.length * 0.95) - 1] : null;
  return {
    acceptHand(now: number) {
      // Multiple accepted movements before a draw form one group.
      if (inside(now) && oldestAccepted === null) oldestAccepted = now;
    },
    discardHand() { oldestAccepted = null; },
    drawHand(now: number) {
      const accepted = oldestAccepted;
      oldestAccepted = null;
      if (accepted === null || !inside(now) || now < accepted) return;
      gestureValues[gestureIndex] = now - accepted;
      gestureIndex = (gestureIndex + 1) % LIMIT;
    },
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
      oldestAccepted = null;
      const sorted = [...values].sort((a, b) => a - b);
      const hand = [...gestureValues].sort((a, b) => a - b);
      return { durationMs: DRAW_SAMPLE_MS, frames, durationSamples: sorted.length, p95Ms: p95(sorted),
        gestureToDraw: { count: hand.length, p95Ms: p95(hand) } };
    },
  };
}
