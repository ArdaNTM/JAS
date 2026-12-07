import { FAST_SCENE_HAND_INTERVAL_MS } from "./sceneHandCadence.ts";
import { adaptSceneDetectorFrames } from "./sceneDetectorFrames.ts";

type DisposableFrame = { close: () => void };
type HandResult = ReturnType<typeof adaptSceneDetectorFrames>[number];
const minIntervalMs = 80;
export const SCENE_HAND_STALE_MS = 250;
export type SceneHandDelivery = "sample" | "gap" | "slow" | "failure";

/** One instance per explicitly activated scene. It never acquires the camera. */
export function createSceneDetectorSession<Frame extends DisposableFrame>(options: {
  allowed: () => boolean;
  detect: (frame: Frame, timeMs: number, signal: AbortSignal) => Promise<unknown>;
  publish: (hands: HandResult, delivery: SceneHandDelivery) => void;
  clock?: () => number;
  onSlowFrame?: () => void;
  cadence?: "adaptive-local";
}) {
  const life = new AbortController();
  let active = false;
  let inFlight = false;
  let lastTime: number | null = null;
  let lastAcceptedDuration = 0;
  const minimum = options.cadence === "adaptive-local" ? FAST_SCENE_HAND_INTERVAL_MS : minIntervalMs;
  const clock = options.clock ?? (() => performance.now());

  function start() {
    if (life.signal.aborted || !options.allowed()) return false;
    active = true;
    return true;
  }
  function stop() {
    active = false;
    life.abort();
  }
  async function submit(frame: Frame, timeMs: number, sampledAt?: number): Promise<boolean> {
    if (!active || life.signal.aborted || !options.allowed() || inFlight
        || !Number.isSafeInteger(timeMs) || timeMs < 0
        || (lastTime !== null && timeMs - lastTime < minimum)) {
      frame.close();
      return false;
    }
    // Frames are processed serially. Time spent waiting for the previous valid result
    // is not a capture pause: counting it here prevents grabs on slower computers.
    const gap = lastTime !== null && timeMs - lastTime - lastAcceptedDuration > SCENE_HAND_STALE_MS;
    lastAcceptedDuration = 0;
    lastTime = timeMs;
    inFlight = true;
    const mayPublish = () => active && !life.signal.aborted && options.allowed();
    const markSlow = () => {
      options.publish([], "slow");
      options.onSlowFrame?.();
      return false;
    };
    const stale = (at: number) => !Number.isFinite(at) || at < 0 || at > SCENE_HAND_STALE_MS;
    try {
      if (gap && mayPublish()) options.publish([], "gap");
      if (!mayPublish()) return false;
      const started = clock();
      // This timestamp is in the same monotonic clock as inference. Camera
      // extraction and copying can exhaust the freshness budget before inference.
      if (sampledAt !== undefined && stale(started - sampledAt)) return markSlow();
      const hands = await options.detect(frame, timeMs, life.signal);
      if (!mayPublish()) return false;
      const completed = clock();
      const elapsed = completed - started;
      const sampleAge = sampledAt === undefined ? elapsed : completed - sampledAt;
      if (stale(elapsed) || stale(sampleAge)) return markSlow();
      lastAcceptedDuration = sampleAge;
      const [parsed] = adaptSceneDetectorFrames([{ timeMs, hands }], true);
      options.publish(parsed, "sample");
      return true;
    } catch {
      if (mayPublish()) options.publish([], "failure");
      stop();
      return false;
    } finally {
      inFlight = false;
      frame.close();
    }
  }
  return { start, stop, submit };
}
