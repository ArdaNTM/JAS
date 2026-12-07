import { speechChunks } from "./speechPresentation.ts";

/** Match the local streamed reply bound without raising the per-playback budget. */
export const REPLAY_REPLY_LIMIT = 24000;
const REPLAY_RUN_LIMIT = 6000;

export function speechReplaySegments(raw: string): string[] {
  const preceding = raw.charCodeAt(REPLAY_REPLY_LIMIT - 1);
  const end = raw.length > REPLAY_REPLY_LIMIT && preceding >= 0xd800 && preceding <= 0xdbff
    ? REPLAY_REPLY_LIMIT - 1 : REPLAY_REPLY_LIMIT;
  // Normalize the whole bounded reply as one document, not independently per
  // window: a code fence or URL crossing a playback boundary stays suppressed.
  return speechChunks(raw.slice(0, end), 420);
}

export type ReplaySectionScope = "one" | "remaining";

export function speechReplayPlan(raw: string, segment?: number, scope: ReplaySectionScope = "one") {
  if (scope !== "one" && scope !== "remaining") return null;
  if (segment === undefined && scope === "remaining") return null;
  const segments = speechReplaySegments(raw);
  if (segment !== undefined && (!Number.isInteger(segment) || segment < 0 || !segments[segment])) return null;
  if (segment !== undefined && scope === "one") return { chunks: [segments[segment]], bounded: false };

  const start = segment ?? 0;
  let end = start, length = 0;
  while (end < segments.length) {
    const next = length + (end === start ? 0 : 1) + segments[end].length;
    if (next > REPLAY_RUN_LIMIT) break;
    length = next;
    end++;
  }
  return { chunks: segments.slice(start, end), bounded: end < segments.length || raw.length > REPLAY_REPLY_LIMIT };
}
