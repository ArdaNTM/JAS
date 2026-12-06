import { lookupEvolutionEvidence } from "./evolutionEvidenceIdentity.ts";
import type { ReadyReview } from "./evolutionReviewDelta.ts";

type Scope = Readonly<{ goalId: string; categoryLabel: string; visibleCount: number }>;
type Change = "none" | "earlier-only" | "current-only" | "moved" | "scope-changed" | "unchanged";
export type ProposalComparison = Readonly<{ kind: "invalid" }>
  | Readonly<{ kind: Change; earlier: Scope | null; current: Scope | null }>;

/** Compare owning goal evidence only for a complete proposal ID in two accepted views. */
export function compareVisibleProposal(before: ReadyReview, after: ReadyReview, query: string): ProposalComparison {
  const prior = lookupEvolutionEvidence(before, "proposal", query);
  const latest = lookupEvolutionEvidence(after, "proposal", query);
  if (prior.kind === "invalid" || latest.kind === "invalid") return { kind: "invalid" };
  const brief = (result: typeof prior): Scope | null => result.kind === "proposal"
    ? { goalId: result.group.goal_id, categoryLabel: result.group.categoryLabel, visibleCount: result.group.evidence_count }
    : null;
  const earlier = brief(prior), current = brief(latest);
  if (!earlier || !current) {
    return { kind: earlier ? "earlier-only" : current ? "current-only" : "none", earlier, current };
  }
  const kind = earlier.goalId !== current.goalId ? "moved"
    : earlier.categoryLabel !== current.categoryLabel || earlier.visibleCount !== current.visibleCount ? "scope-changed" : "unchanged";
  return { kind, earlier, current };
}
