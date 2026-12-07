const ID = /^[a-f0-9]{24}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const TOOL = /^[a-z][a-z0-9_]{2,63}$/;
const CATEGORY = {
  source_correctness: "Kaynak doğruluğu",
  runtime_reliability: "Çalışma güvenilirliği",
  maintenance: "Bakım",
  capability_review: "Yetenek incelemesi",
} as const;

interface GoalGroup {
  goal_id: string;
  category: string;
  evidence_count: number;
  proposal_ids: string[];
}

interface ReviewDraft {
  draft_id: string;
  source_sha256: string;
  tool_name: string;
  test_count: number;
  status: "awaiting_local_owner_review";
  independent_attestation: false;
  approval_granted: false;
  tool_registered: false;
}

export interface EvolutionReviewSnapshot {
  tree: { mode: "read_only_proposals" | "disabled"; groups: GoalGroup[]; proposal_count: number };
  draftsDisabled: boolean;
  drafts: ReviewDraft[];
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function identifier(value: unknown, pattern: RegExp): value is string {
  return typeof value === "string" && pattern.test(value);
}

function invalid(): never {
  throw new Error("Hedef ve karantina yanıtı doğrulanamadı. İnceleme özeti gösterilmedi.");
}

/** Project read-only metadata; unknown authority, execution or contradictory rows fail closed. */
export function evolutionReviewSnapshot(goals: unknown, quarantine: unknown): EvolutionReviewSnapshot {
  const tree = record(goals);
  const review = record(quarantine);
  if (!tree || tree.authorization_granted !== false || !Array.isArray(tree.groups) || tree.groups.length > 4 ||
      (tree.mode !== "read_only_proposals" && tree.mode !== "disabled")) return invalid();
  if (!review || review.approval_granted !== false || review.execution_performed !== false ||
      !Array.isArray(review.items) || review.items.length > 20 ||
      (review.mode !== "quarantined_owner_review" && review.mode !== "disabled")) return invalid();

  const groups: GoalGroup[] = [];
  const groupIds = new Set<string>();
  const proposals = new Set<string>();
  for (const raw of tree.groups) {
    const group = record(raw);
    if (!group || !identifier(group.goal_id, ID) || groupIds.has(group.goal_id) ||
        typeof group.category !== "string" || !Object.hasOwn(CATEGORY, group.category) ||
        group.requires_owner_review !== true || !Array.isArray(group.proposal_ids) ||
        group.proposal_ids.length < 1 || group.proposal_ids.length > 100 ||
        group.evidence_count !== group.proposal_ids.length) return invalid();
    const ids: string[] = [];
    for (const id of group.proposal_ids) {
      if (!identifier(id, ID) || proposals.has(id)) return invalid();
      proposals.add(id);
      ids.push(id);
    }
    groupIds.add(group.goal_id);
    groups.push({ goal_id: group.goal_id, category: CATEGORY[group.category as keyof typeof CATEGORY],
      evidence_count: ids.length, proposal_ids: ids });
  }
  if (proposals.size > 100 || (tree.mode === "read_only_proposals"
    ? (tree.proposal_count !== proposals.size || !identifier(tree.tree_sha256, DIGEST))
    : groups.length !== 0 || (tree.proposal_count !== undefined && tree.proposal_count !== 0))) return invalid();

  const drafts: ReviewDraft[] = [];
  const draftIds = new Set<string>();
  for (const raw of review.items) {
    const draft = record(raw);
    if (!draft || !identifier(draft.draft_id, ID) || draftIds.has(draft.draft_id) ||
        !identifier(draft.source_sha256, DIGEST) || !identifier(draft.tool_name, TOOL) ||
        typeof draft.test_count !== "number" || !Number.isSafeInteger(draft.test_count) ||
        draft.test_count < 1 || draft.test_count > 8 || draft.status !== "awaiting_local_owner_review" ||
        draft.approval_granted !== false || draft.independent_attestation !== false ||
        draft.tool_registered !== false) return invalid();
    draftIds.add(draft.draft_id);
    drafts.push({ draft_id: draft.draft_id, source_sha256: draft.source_sha256, tool_name: draft.tool_name,
      test_count: draft.test_count, status: draft.status, approval_granted: false,
      independent_attestation: false, tool_registered: false });
  }
  if (review.mode === "disabled" && drafts.length > 0) return invalid();
  return { tree: { mode: tree.mode, groups, proposal_count: proposals.size },
    draftsDisabled: review.mode === "disabled", drafts };
}
