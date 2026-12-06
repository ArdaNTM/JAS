import type { ReviewSnapshot } from "./evolutionReviewSnapshot.ts";

export type ReadyReview = Extract<ReviewSnapshot, { kind: "ready" }>;

function compareRows<T>(before: ReadonlyMap<string, T>, after: ReadonlyMap<string, T>, equal: (a: T, b: T) => boolean) {
  const added: string[] = [], removed: string[] = [], changed: string[] = [];
  for (const [id, row] of after) {
    const prior = before.get(id);
    if (prior === undefined) added.push(id);
    else if (!equal(prior, row)) changed.push(id);
  }
  for (const id of before.keys()) if (!after.has(id)) removed.push(id);
  return { added: added.sort(), removed: removed.sort(), changed: changed.sort() };
}

/** Compare only independently accepted views of the existing two read-only resources. */
export function compareEvolutionReviews(before: ReadyReview, after: ReadyReview) {
  const proposals = (view: ReadyReview) => new Map(view.groups.flatMap(group =>
    group.proposal_ids.map(id => [id, group.goal_id + ":" + group.categoryLabel] as const)));
  const drafts = (view: ReadyReview) => new Map(view.drafts.map(draft => [draft.draft_id, draft] as const));
  return {
    modeChanged: before.modeLabel !== after.modeLabel,
    priorMode: before.modeLabel,
    latestMode: after.modeLabel,
    proposals: compareRows(proposals(before), proposals(after), (a, b) => a === b),
    drafts: compareRows(drafts(before), drafts(after), (a, b) => a.source_sha256 === b.source_sha256
      && a.test_count === b.test_count && a.tool_name === b.tool_name),
  };
}
