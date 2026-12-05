type FrameVideo = Pick<HTMLVideoElement, "requestVideoFrameCallback" | "cancelVideoFrameCallback">;
type Timer = { set: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clear: (id: ReturnType<typeof setTimeout>) => void };
const timers: Timer = { set: (callback, delay) => setTimeout(callback, delay), clear: id => clearTimeout(id) };
const FRAME_WAIT_MS = 150;

/** A single wakeup on the next decoded frame, with bounded polling fallback. */
export function waitForFreshSceneFrame(video: Partial<FrameVideo>, pollMs: number, wake: () => void, clock = timers) {
  let finished = false;
  let frameId: number | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  function cancel() {
    if (finished) return;
    finished = true;
    if (timeout !== undefined) clock.clear(timeout);
    if (frameId !== undefined) video.cancelVideoFrameCallback?.(frameId);
  }
  function finish() {
    if (finished) return;
    cancel();
    wake();
  }
  if (typeof video.requestVideoFrameCallback === "function" && typeof video.cancelVideoFrameCallback === "function") {
    try {
      frameId = video.requestVideoFrameCallback(() => {
        frameId = undefined;
        finish();
      });
      timeout = clock.set(finish, Math.max(pollMs, FRAME_WAIT_MS));
      return cancel;
    } catch { /* Older or partially implemented video pipeline: use the existing polling interval. */ }
  }
  timeout = clock.set(finish, pollMs);
  return cancel;
}
