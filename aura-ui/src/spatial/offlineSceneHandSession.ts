import { createSceneDetectorSession } from "./sceneDetectorSession.ts";

const SCHEMA = "aura.offline-hand-observations.v1";
const coordinate = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const keys = (value: Record<string, unknown>, expected: string[]) =>
  Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));

/** Validate the whole local inference message; keep no image or tracking identifiers. */
export function parseOfflineSceneHands(value: unknown) {
  if (!record(value) || !keys(value, ["schema", "hands"]) || value.schema !== SCHEMA
      || !Array.isArray(value.hands) || value.hands.length > 2) return [];
  const hands: Array<{ confidence: number; points: { x: number; y: number }[] }> = [];
  for (const hand of value.hands) {
    if (!record(hand) || !keys(hand, ["confidence", "points"]) || !coordinate(hand.confidence) || hand.confidence < 0.8
        || !Array.isArray(hand.points) || hand.points.length !== 21) return [];
    const points = [];
    for (const point of hand.points) {
      if (!Array.isArray(point) || point.length !== 2 || !coordinate(point[0]) || !coordinate(point[1])) return [];
      points.push({ x: point[0], y: point[1] });
    }
    hands.push({ confidence: hand.confidence, points });
  }
  return hands;
}

/** Does not start a camera, host network endpoint, or grant access. */
export function createOfflineSceneHandSession<Frame extends { close: () => void }>(
  options: Parameters<typeof createSceneDetectorSession<Frame>>[0],
) {
  return createSceneDetectorSession<Frame>({
    ...options,
    detect: async (frame, timeMs, signal) =>
      parseOfflineSceneHands(await options.detect(frame, timeMs, signal)),
  });
}
