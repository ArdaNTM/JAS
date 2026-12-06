export type MotionSnapshot = Readonly<{ positionMs: number; playing: boolean }>;
export type FrameClock = Readonly<{
  now(): number;
  request(frame: (at: number) => void): number;
  cancel(frameId: number): void;
}>;

export const INITIAL_MOTION: MotionSnapshot = { positionMs: 0, playing: false };

/** A single visible playhead; a late frame cannot alter a paused or scrubbed pose. */
export function createLocalMotionTimeline(clock: FrameClock, durationMs: number, publish: (snapshot: MotionSnapshot) => void) {
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0) throw new RangeError("Invalid timeline duration");
  let { positionMs, playing } = INITIAL_MOTION;
  let next: number | null = null;
  let generation = 0;
  let disposed = false;
  const snapshot = () => ({ positionMs, playing });
  const interrupt = () => {
    generation++;
    if (next !== null) clock.cancel(next);
    next = null;
    playing = false;
  };
  return {
    snapshot,
    play() {
      if (disposed || playing) return false;
      const anchor = clock.now();
      if (!Number.isFinite(anchor)) return false;
      if (positionMs === durationMs) positionMs = 0;
      const start = positionMs;
      const job = ++generation;
      const step = (stamp: number) => {
        if (job !== generation || !playing || disposed) return;
        next = null;
        if (!Number.isFinite(stamp)) {
          interrupt();
        } else {
          positionMs = Math.min(durationMs, Math.max(positionMs, start + Math.round(stamp - anchor)));
          if (positionMs < durationMs) next = clock.request(step);
          else interrupt();
        }
        publish(snapshot());
      };
      playing = true;
      next = clock.request(step);
      publish(snapshot());
      return true;
    },
    pause() {
      if (disposed || !playing) return false;
      interrupt();
      publish(snapshot());
      return true;
    },
    seek(targetMs: number) {
      if (disposed || !Number.isSafeInteger(targetMs) || targetMs < 0 || targetMs > durationMs) return false;
      interrupt();
      positionMs = targetMs;
      publish(snapshot());
      return true;
    },
    dispose() {
      if (disposed) return;
      interrupt();
      disposed = true;
    },
  };
}
