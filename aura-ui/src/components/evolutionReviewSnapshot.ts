import { quarantineEvidence } from "./quarantineEvidence.ts";

const CATEGORY: Readonly<Record<string, string>> = Object.freeze({
  source_correctness: "Kaynak kodu doğruluğu",
  runtime_reliability: "Çalışma güvenilirliği",
  maintenance: "Bakım",
  capability_review: "Yetenek incelemesi",
});
export const REVIEW_UNAVAILABLE = "Gelişim incelemesi şu anda alınamadı.";
export const REVIEW_UNVERIFIED = "Salt okunur inceleme doğrulanamadı; hedefler ve taslaklar gösterilmedi.";

export interface ReviewDraft {
  draft_id: string;
  source_sha256: string;
  tool_name: string;
  test_count: number;
  status: "awaiting_local_owner_review";
  independent_attestation: false;
  tool_registered: false;
  approval_granted: false;
}
type GoalGroup = { goal_id: string; categoryLabel: string; evidence_count: number; proposal_ids: string[] };
export type ReviewSnapshot =
  | { kind: "ready"; modeLabel: string; proposalCount: number; groups: GoalGroup[]; drafts: ReviewDraft[] }
  | { kind: "unavailable" | "unverified"; message: string };

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const id = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{24}$/.test(value);
const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 100;
const unverified = () => ({ kind: "unverified", message: REVIEW_UNVERIFIED } as const);

export function readEvolutionSnapshot(goals: unknown, pending: unknown): ReviewSnapshot {
  if (!record(goals) || goals.authorization_granted !== false || !Array.isArray(goals.groups)
      || goals.groups.length > 100 || !record(pending) || pending.approval_granted !== false
      || pending.execution_performed !== false || !Array.isArray(pending.items)
      || pending.items.length > 128) return unverified();
  const disabled = goals.mode === "disabled";
  if ((!disabled && goals.mode !== "read_only_proposals") || (disabled && goals.groups.length)
      || !count(goals.proposal_count ?? (disabled ? 0 : null))
      || (pending.mode !== "disabled" && pending.mode !== "quarantined_owner_review")
      || (pending.mode === "disabled" && pending.items.length)) return unverified();

  const groups: GoalGroup[] = [];
  for (const group of goals.groups) {
    if (!record(group) || !id(group.goal_id) || typeof group.category !== "string"
        || !count(group.evidence_count) || group.requires_owner_review !== true
        || !Array.isArray(group.proposal_ids) || group.proposal_ids.length !== group.evidence_count
        || !group.proposal_ids.every(id)) return unverified();
    const categoryLabel = Object.hasOwn(CATEGORY, group.category) ? CATEGORY[group.category] : "Diğer inceleme bulguları";
    groups.push({ goal_id: group.goal_id, categoryLabel, evidence_count: group.evidence_count,
      proposal_ids: group.proposal_ids });
  }
  const drafts: ReviewDraft[] = [];
  for (const draft of pending.items) {
    if (!record(draft) || typeof draft.draft_id !== "string" || !/^[a-f0-9]{64}$/.test(draft.draft_id)
        || typeof draft.tool_name !== "string" || draft.tool_name.length < 1 || draft.tool_name.length > 120) return unverified();
    const [evidence] = quarantineEvidence([draft]).drafts;
    if (!evidence) return unverified();
    if (drafts.length < 20) drafts.push({ draft_id: draft.draft_id, tool_name: draft.tool_name,
      source_sha256: evidence.source_sha256, test_count: evidence.proposed_test_count,
      status: "awaiting_local_owner_review", approval_granted: false, independent_attestation: false, tool_registered: false });
  }
  return { kind: "ready", modeLabel: disabled ? "Devre dışı" : "Salt okunur öneriler",
    proposalCount: Number(goals.proposal_count ?? 0), groups, drafts };
}

/** The two read-only views are published together, never as mismatched evidence. */
export async function fetchEvolutionSnapshot(signal: AbortSignal, request: typeof fetch = fetch): Promise<ReviewSnapshot> {
  const options = { method: "GET", headers: { Accept: "application/json" }, cache: "no-store", signal } as const;
  try {
    const [goals, pending] = await Promise.all([
      request("/api/evolution/goals", options),
      request("/api/evolution/drafts", options),
    ]);
    if (!goals.ok || !pending.ok) return { kind: "unavailable", message: REVIEW_UNAVAILABLE };
    return readEvolutionSnapshot(await goals.json(), await pending.json());
  } catch {
    return { kind: "unavailable", message: REVIEW_UNAVAILABLE };
  }
}
