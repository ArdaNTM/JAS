import type { HandPreview } from "./sceneHandPreview";

const SETTLE_MS = 72;
const MAX_DELTA = .26;
const MAX_GESTURE_DRAW_STEP = .06;
const bounded = (value: number) => Math.max(-MAX_DELTA, Math.min(MAX_DELTA, value));

/** Spread observed rotation across display frames. Never predicts unobserved rotation. */
export function createSceneGestureMotion(publish: (change: HandPreview) => void, onDiscard?: () => void) {
  let yaw = 0, pitch = 0, start = 0, end = 0;
  function reset() { yaw = pitch = start = end = 0; onDiscard?.(); }
  const pending = () => Boolean(yaw || pitch);
  function advance(now: number) {
    if (!pending() || !Number.isFinite(now)) return false;
    if (now <= start) return true;
    if (now > end + SETTLE_MS) { reset(); return false; }
    const ratio = now >= end ? 1 : (now - start) / (end - start);
    const step = Math.hypot(yaw, pitch) * ratio;
    // A delayed draw may make the whole interpolation due, but applying it in
    // one visible frame creates a jump. Draw only a bounded vector, keep its
    // direction, and let the existing expiration discard any too-late tail.
    const visibleRatio = step > MAX_GESTURE_DRAW_STEP ? ratio * MAX_GESTURE_DRAW_STEP / step : ratio;
    const dy = yaw * visibleRatio, dp = pitch * visibleRatio;
    yaw -= dy;
    pitch -= dp;
    start = now;
    publish({ selection: null, yaw: dy, pitch: dp, lost: false });
    return !!(yaw || pitch);
  }
  function observe(change: HandPreview, now: number) {
    if (change.lost) { reset(); return false; }
    if (!Number.isFinite(now) || !Number.isFinite(change.yaw) || !Number.isFinite(change.pitch)) return false;
    if (change.selection) {
      // Selection uses the last visible pose and never moves the model.
      reset();
      publish({ selection: change.selection, yaw: 0, pitch: 0, lost: false });
      return false;
    }
    if (pending() && now < start) return true;
    if (pending() && now > end + SETTLE_MS) reset();
    // Never apply rotation from an inference callback. A new accepted delta
    // extends the remaining interpolation; only the real scene draw consumes it.
    if (!pending()) start = now;
    yaw = bounded(yaw + change.yaw);
    pitch = bounded(pitch + change.pitch);
    end = now + SETTLE_MS;
    return !!(yaw || pitch);
  }
  return { observe, advance, reset, pending };
}
