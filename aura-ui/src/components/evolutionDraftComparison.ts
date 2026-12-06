import { lookupEvolutionEvidence } from "./evolutionEvidenceIdentity.ts";
import type { ReadyReview } from "./evolutionReviewDelta.ts";
import type { ReviewDraft } from "./evolutionReviewSnapshot.ts";

type VisibleChange = "none" | "earlier-only" | "current-only" | "unchanged" | "changed";
export type DraftComparison =
  | { kind: "invalid" }
  | { kind: VisibleChange; earlier: ReviewDraft | null; current: ReviewDraft | null };

/** Compare identity, not source hashes. Missing evidence is only nonvisibility. */
export function compareVisibleDraft(before: ReadyReview, after: ReadyReview, query: string): DraftComparison {
  const prior = lookupEvolutionEvidence(before, "draft", query);
  const latest = lookupEvolutionEvidence(after, "draft", query);
  if (prior.kind === "invalid" || latest.kind === "invalid") return { kind: "invalid" };
  const earlier = "drafts" in prior ? prior.drafts[0] ?? null : null;
  const current = "drafts" in latest ? latest.drafts[0] ?? null : null;
  if (!earlier || !current) {
    return { kind: earlier ? "earlier-only" : current ? "current-only" : "none", earlier, current };
  }
  const changed = earlier.tool_name !== current.tool_name || earlier.source_sha256 !== current.source_sha256
    || earlier.test_count !== current.test_count;
  return { kind: changed ? "changed" : "unchanged", earlier, current };
}
