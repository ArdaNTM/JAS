import { speechChunks } from "./speechPresentation.ts";

export const REPLAY_TEXT_LIMIT = 6000;

export function speechReplaySegments(raw: string): string[] {
  return speechChunks(raw.slice(0, REPLAY_TEXT_LIMIT), 420);
}

export type ReplaySectionScope = "one" | "remaining";

export function speechReplayPlan(raw: string, segment?: number, scope: ReplaySectionScope = "one") {
  const segments = speechReplaySegments(raw);
  if (segment === undefined) return scope === "one" ? { chunks: segments, bounded: raw.length > REPLAY_TEXT_LIMIT } : null;
  if (!Number.isInteger(segment) || segment < 0 || !segments[segment]) return null;
  return scope === "remaining"
    ? { chunks: segments.slice(segment), bounded: raw.length > REPLAY_TEXT_LIMIT }
    : { chunks: [segments[segment]], bounded: false };
}
