import type { HandPreview } from "./sceneHandPreview";

const SETTLE_MS = 72;
const MAX_DELTA = .26;
const bounded = (value: number) => Math.max(-MAX_DELTA, Math.min(MAX_DELTA, value));

/** Spread observed rotation across display frames. Never predicts unobserved rotation. */
export function createSceneGestureMotion(publish: (change: HandPreview) => void) {
  let yaw = 0, pitch = 0, start = 0, end = 0;
  function reset() { yaw = pitch = start = end = 0; }
  function advance(now: number) {
    if ((!yaw && !pitch) || !Number.isFinite(now)) return false;
    if (now <= start) return true;
    if (now > end + SETTLE_MS) { reset(); return false; }
    const ratio = Math.min(1, (now - start) / (end - start));
    const dy = yaw * ratio, dp = pitch * ratio;
    yaw -= dy;
    pitch -= dp;
    start = now;
    publish({ selection: null, yaw: dy, pitch: dp, lost: false });
    return !!(yaw || pitch);
  }
  function observe(change: HandPreview, now: number) {
    if (change.lost) { reset(); return false; }
    if (!Number.isFinite(now) || !Number.isFinite(change.yaw) || !Number.isFinite(change.pitch)) return false;
    if (change.selection) { reset(); publish(change); return false; }
    advance(now);
    yaw = bounded(yaw + change.yaw);
    pitch = bounded(pitch + change.pitch);
    start = now;
    end = now + SETTLE_MS;
    return !!(yaw || pitch);
  }
  return { observe, advance, reset };
}
