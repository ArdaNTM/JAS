import { reviewContourVertexCommand } from "./contourVertexCommand.ts";
import { applyContourVertex, type ContourRevision, type ContourVertexReview } from "./localContourRevision.ts";
import type { ReviewedTranscript } from "../voice/reviewTranscript.ts";

export type ContourSpeechScope = Readonly<{
  base: ContourRevision; index: number; source: ReviewedTranscript;
}>;
export type ContourSpeechPreview = Readonly<{
  scope: ContourSpeechScope; reviewed: string; review: Extract<ContourVertexReview, { kind: "ready" }>;
}>;

export function sameContourSpeechScope(current: ContourSpeechScope, target: ContourSpeechScope): boolean {
  return current.base === target.base && current.index === target.index && current.source === target.source;
}

/** Reviewing existing speech never changes the underlying contour or dispatches a task. */
export function reviewContourSpeech(current: ContourSpeechScope, target: ContourSpeechScope, reviewed: string): ContourSpeechPreview | null {
  if (!sameContourSpeechScope(current, target)) return null;
  const parsed = reviewContourVertexCommand(current.base, current.index, reviewed);
  return parsed.kind === "coordinates" && parsed.review.kind === "ready" ? { scope: target, reviewed, review: parsed.review } : null;
}

/** The final, explicitly requested apply still checks the exact target and transcript. */
export function applyContourSpeech(current: ContourSpeechScope, preview: ContourSpeechPreview): ContourRevision {
  return sameContourSpeechScope(current, preview.scope) ? applyContourVertex(current.base, preview.review) : current.base;
}
