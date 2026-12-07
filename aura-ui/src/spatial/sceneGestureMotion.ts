import type { HandPreview } from "./sceneHandPreview";

const MIN_SETTLE_MS = 40;
const MAX_SETTLE_MS = 72;
const MAX_DRAW_GAP_MS = 2 * MAX_SETTLE_MS;
const MAX_LARGE_SETTLE_MS = 96;
const FULL_BLEND_DELTA = .13;
const MAX_DELTA = .26;
const MAX_GESTURE_DRAW_STEP = .06;
function settleMs(yaw: number, pitch: number) {
  // Sub-step changes need less interpolation than a large turn. Keep a gradual
  // transition so tiny movements have less lag without snapping faster drags.
  const travel = Math.hypot(yaw, pitch);
  if (travel > FULL_BLEND_DELTA) {
    // Stretch a larger, observed turn across more of a typical slow capture
    // interval. Keep the low latency of small, precise movements unchanged.
    const blend = (travel - FULL_BLEND_DELTA) / (MAX_DELTA - FULL_BLEND_DELTA);
    return MAX_SETTLE_MS + (MAX_LARGE_SETTLE_MS - MAX_SETTLE_MS) * Math.min(1, blend);
  }
  const blend = Math.max(0,
    (travel - MAX_GESTURE_DRAW_STEP) / (FULL_BLEND_DELTA - MAX_GESTURE_DRAW_STEP));
  return MIN_SETTLE_MS + (MAX_SETTLE_MS - MIN_SETTLE_MS) * blend;
}

/** Spread observed rotation across display frames. Never predicts unobserved rotation. */
export type SceneGestureDiscard = "reset" | "expired";

export function createSceneGestureMotion(publish: (change: HandPreview) => void,
    onDiscard?: (reason: SceneGestureDiscard, at?: number) => void) {
  let yaw = 0, pitch = 0, start = 0, end = 0, acceptedAt = 0;
  function discard(reason: SceneGestureDiscard, at?: number) {
    yaw = pitch = start = end = acceptedAt = 0;
    onDiscard?.(reason, at);
  }
  const reset = () => discard("reset");
  const pending = () => Boolean(yaw || pitch);
  // A fast detector can keep extending the interpolation while the renderer
  // is stalled. Inference must not renew this independent draw deadline.
  const expired = (now: number) => now - start > MAX_DRAW_GAP_MS
    || now - acceptedAt > MAX_DRAW_GAP_MS || now - end > MAX_SETTLE_MS;
  function advance(now: number) {
    if (!pending() || !Number.isFinite(now)) return false;
    if (now <= Math.max(start, acceptedAt)) return true;
    if (expired(now)) { discard("expired", now); return false; }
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
    if (!change.yaw && !change.pitch) return pending();
    if (pending() && now < Math.max(start, acceptedAt)) return true;
    if (pending() && expired(now)) discard("expired", now);
    // Never apply rotation from an inference callback. A new accepted delta
    // extends the remaining interpolation; only the real scene draw consumes it.
    if (!pending()) start = now;
    yaw += change.yaw;
    pitch += change.pitch;
    const queuedTravel = Math.hypot(yaw, pitch);
    if (queuedTravel > MAX_DELTA) {
      // Preserve the measured direction instead of clipping the axes differently.
      const scale = MAX_DELTA / queuedTravel;
      yaw *= scale;
      pitch *= scale;
    }
    acceptedAt = now;
    end = now + settleMs(yaw, pitch);
    return !!(yaw || pitch);
  }
  return { observe, advance, reset, pending };
}
