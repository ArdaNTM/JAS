import { speechChunks } from "./speechPresentation.ts";

export const REPLAY_TEXT_LIMIT = 6000;

export function speechReplaySegments(raw: string): string[] {
  return speechChunks(raw.slice(0, REPLAY_TEXT_LIMIT), 420);
}

export function speechReplayPlan(raw: string, segment?: number) {
  const segments = speechReplaySegments(raw);
  if (segment === undefined) return { chunks: segments, bounded: raw.length > REPLAY_TEXT_LIMIT };
  if (!Number.isInteger(segment) || segment < 0 || !segments[segment]) return null;
  return { chunks: [segments[segment]], bounded: false };
}
