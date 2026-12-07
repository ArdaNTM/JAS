type FrameVideo = Pick<HTMLVideoElement, "requestVideoFrameCallback" | "cancelVideoFrameCallback">;
type Timer = { set: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clear: (id: ReturnType<typeof setTimeout>) => void };
const timers: Timer = { set: (callback, delay) => setTimeout(callback, delay), clear: id => clearTimeout(id) };
const FRAME_WAIT_MS = 150;
const MAX_MEDIA_EDGE = 16_384;

type MediaFrame = Pick<HTMLVideoElement, "currentTime" | "videoWidth" | "videoHeight">;

export function hasFreshSceneFrame(video: MediaFrame, baseline: MediaFrame) {
  const { currentTime, videoWidth, videoHeight } = video;
  return Number.isFinite(currentTime) && currentTime >= 0 &&
    Number.isInteger(videoWidth) && Number.isInteger(videoHeight) &&
    videoWidth >= 16 && videoHeight >= 16 && videoWidth <= MAX_MEDIA_EDGE && videoHeight <= MAX_MEDIA_EDGE &&
    (currentTime !== baseline.currentTime || videoWidth !== baseline.videoWidth || videoHeight !== baseline.videoHeight);
}

/** Exactly one sample wakeup, even if the compositor repeats an old camera frame. */
export function waitForFreshSceneFrame(video: Partial<FrameVideo>, pollMs: number, wake: () => void,
    clock = timers, isFresh: () => boolean = () => true) {
  let finished = false;
  let frameId: number | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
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
  function askFrame() {
    const current = ++generation;
    try {
      frameId = video.requestVideoFrameCallback?.(() => {
        if (finished || current !== generation) return;
        frameId = undefined;
        if (isFresh()) finish();
        else askFrame(); // Keep the original deadline, not a fresh 150 ms window.
      });
      return frameId !== undefined;
    } catch { return false; }
  }
  if (typeof video.requestVideoFrameCallback === "function" && typeof video.cancelVideoFrameCallback === "function" && askFrame()) {
    timeout = clock.set(finish, Math.max(pollMs, FRAME_WAIT_MS));
    return cancel;
  }
  timeout = clock.set(finish, pollMs);
  return cancel;
}
