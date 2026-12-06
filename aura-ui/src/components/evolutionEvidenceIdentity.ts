import type { ReadyReview } from "./evolutionReviewDelta.ts";
import type { ReviewDraft } from "./evolutionReviewSnapshot.ts";

export type EvidenceKind = "goal" | "proposal" | "draft" | "source";
export type EvidenceMatch =
  | { kind: "invalid" | "not-visible" }
  | { kind: "goal" | "proposal"; id: string; group: ReadyReview["groups"][number] }
  | { kind: "draft" | "source"; id: string; drafts: readonly ReviewDraft[] };

/** No cross-namespace association, substring search, baseline search or network. */
export function lookupEvolutionEvidence(view: ReadyReview, kind: EvidenceKind, value: string): EvidenceMatch {
  if (!["goal", "proposal", "draft", "source"].includes(kind) || value.length > 72) return { kind: "invalid" };
  const id = value.trim().toLowerCase();
  if (!/^[a-f0-9]+$/u.test(id) || id.length !== (kind === "goal" || kind === "proposal" ? 24 : 64)) {
    return { kind: "invalid" };
  }
  if (kind === "goal" || kind === "proposal") {
    const group = view.groups.find(group => kind === "goal" ? group.goal_id === id : group.proposal_ids.includes(id));
    return group ? { kind, id, group } : { kind: "not-visible" };
  }
  const drafts = view.drafts.filter(draft => kind === "draft" ? draft.draft_id === id : draft.source_sha256 === id);
  return drafts.length ? { kind, id, drafts } : { kind: "not-visible" };
}
