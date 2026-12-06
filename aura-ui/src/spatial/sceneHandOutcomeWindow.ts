import type { LiveHandProgress } from "./liveSceneHand";

const WINDOW = 120;

export type SceneHandContinuityReset = "gap" | "slow" | "failure" | "source" | "timeout" | "pointer";

/** Aggregates only outcomes from delivered frames, without retaining hand observations or images. */
export function createSceneHandOutcomeWindow() {
  const ring: LiveHandProgress[] = [];
  const counts: Record<LiveHandProgress, number> = { searching: 0, hand: 0, holding: 0, action: 0 };
  let at = 0;
  let previousActive = false;
  let interrupted = 0;
  const activeResets: Record<SceneHandContinuityReset, number> = {
    gap: 0, slow: 0, failure: 0, source: 0, timeout: 0, pointer: 0,
  };

  return {
    observe(outcome: LiveHandProgress) {
      if (ring.length === WINDOW) counts[ring[at]]--;
      ring[at] = outcome;
      counts[outcome]++;
      at = (at + 1) % WINDOW;
      if (previousActive && outcome === "searching") interrupted++;
      previousActive = outcome === "holding" || outcome === "action";
    },
    breakContinuity(reason: SceneHandContinuityReset) {
      if (previousActive) activeResets[reason]++;
      previousActive = false;
    },
    activeResetCounts: () => ({ ...activeResets }),
    snapshot() {
      return {
        frames: ring.length,
        usable: ring.length - counts.searching,
        active: counts.holding + counts.action,
        movement: counts.action,
        interrupted,
      };
    },
  };
}
