export const FAST_SCENE_HAND_INTERVAL_MS = 55;
const DEFAULT_INTERVAL_MS = 90;
const RECOVERY_INTERVAL_MS = 130;

/** Per-session policy; only completed, valid inference can earn a quicker cadence. */
export function createSceneHandCadence() {
  let interval = DEFAULT_INTERVAL_MS;
  let quickRun = 0;
  return {
    observe(elapsed: number, accepted: boolean) {
      if (!accepted || !Number.isFinite(elapsed) || elapsed < 0 || elapsed > 120) {
        quickRun = 0;
        interval = RECOVERY_INTERVAL_MS;
      } else if (elapsed <= 36) {
        if (++quickRun >= 4) {
          interval = FAST_SCENE_HAND_INTERVAL_MS;
          quickRun = 4;
        }
      } else {
        quickRun = 0;
        interval = DEFAULT_INTERVAL_MS;
      }
    },
    intervalMs: () => interval,
    delayAfter(elapsed: number) {
      // Still yield after a long inference; there is never a catch-up burst.
      return Number.isFinite(elapsed) && elapsed >= 0
        ? Math.max(12, Math.ceil(interval - elapsed))
        : interval;
    },
  };
}
