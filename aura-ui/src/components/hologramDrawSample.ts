import type { SceneGestureDiscard } from "../spatial/sceneGestureMotion";

export const DRAW_SAMPLE_MS = 10_000;
const LIMIT = 600;

type InputDrawSample = Readonly<{ count: number; p95Ms: number | null }>;

export type DrawSample = Readonly<{
  durationMs: number;
  frames: number;
  durationSamples: number;
  p95Ms: number | null;
  gestureToDraw: InputDrawSample;
  undrawnHand: Readonly<{ expired: number; reset: number }>;
  mouseToDraw: InputDrawSample;
}>;

/** Count actual draws inside a single explicit foreground window; never retains timestamps or content. */
export function createHologramDrawSample(start: number, clock: () => number) {
  const values: number[] = [];
  let frames = 0;
  let next = 0;
  let closed = false;
  const end = start + DRAW_SAMPLE_MS;
  const inside = (now: number) => !closed && Number.isFinite(now) && now >= start && now < end;
  const p95 = (scores: number[]) => scores.length ? scores[Math.ceil(scores.length * 0.95) - 1] : null;
  function inputDraw() {
    const samples: number[] = [];
    let index = 0;
    let oldest: number | null = null;
    return {
      accept(now: number) {
        if (inside(now) && oldest === null) oldest = now;
      },
      discard() {
        const accepted = oldest;
        oldest = null;
        return accepted;
      },
      complete(now: number) {
        const accepted = oldest;
        oldest = null;
        if (accepted === null || !inside(now) || now < accepted) return;
        samples[index] = now - accepted;
        index = (index + 1) % LIMIT;
      },
      report(): InputDrawSample {
        oldest = null;
        const sorted = [...samples].sort((a, b) => a - b);
        return { count: sorted.length, p95Ms: p95(sorted) };
      },
    };
  }
  const hand = inputDraw();
  const mouse = inputDraw();
  const undrawnHand = { expired: 0, reset: 0 };
  return {
    acceptHand: hand.accept, drawHand: hand.complete,
    discardHand(reason: SceneGestureDiscard = "reset", at = clock()) {
      const accepted = hand.discard();
      if (accepted !== null && inside(at) && at >= accepted) undrawnHand[reason]++;
    },
    acceptMouse: mouse.accept, discardMouse: mouse.discard, drawMouse: mouse.complete,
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
      return { durationMs: DRAW_SAMPLE_MS, frames, durationSamples: sorted.length, p95Ms: p95(sorted),
        gestureToDraw: hand.report(), undrawnHand: { ...undrawnHand }, mouseToDraw: mouse.report() };
    },
  };
}
