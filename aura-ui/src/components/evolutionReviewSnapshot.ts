import { quarantineEvidence } from "./quarantineEvidence.ts";

const CATEGORY: Readonly<Record<string, string>> = Object.freeze({
  source_correctness: "Kaynak kodu doğruluğu",
  runtime_reliability: "Çalışma güvenilirliği",
  maintenance: "Bakım",
  capability_review: "Yetenek incelemesi",
});
export const REVIEW_UNAVAILABLE = "Gelişim incelemesi şu anda alınamadı.";
export const REVIEW_TIMEOUT = "Gelişim incelemesi zamanında yanıt vermedi.";
export const REVIEW_ACCESS = "Gelişim incelemesini okumak için yetkili bir yerel oturum gerekiyor.";
const REVIEW_DEADLINE_MS = 5_000;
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
  const goalIds = new Set<string>();
  const categories = new Set<string>();
  const proposalIds = new Set<string>();
  for (const group of goals.groups) {
    if (!record(group) || !id(group.goal_id) || typeof group.category !== "string"
        || !count(group.evidence_count) || group.requires_owner_review !== true
        || !Array.isArray(group.proposal_ids) || group.proposal_ids.length !== group.evidence_count
        || group.evidence_count === 0 || !group.proposal_ids.every(id)
        || goalIds.has(group.goal_id) || categories.has(group.category)) return unverified();
    goalIds.add(group.goal_id);
    categories.add(group.category);
    for (const proposalId of group.proposal_ids) {
      if (proposalIds.has(proposalId) || proposalIds.size >= 100) return unverified();
      proposalIds.add(proposalId);
    }
    const categoryLabel = Object.hasOwn(CATEGORY, group.category) ? CATEGORY[group.category] : "Diğer inceleme bulguları";
    groups.push({ goal_id: group.goal_id, categoryLabel, evidence_count: group.evidence_count,
      proposal_ids: group.proposal_ids });
  }
  if (proposalIds.size !== (goals.proposal_count ?? 0)) return unverified();
  const drafts: ReviewDraft[] = [];
  const draftIds = new Set<string>();
  for (const draft of pending.items) {
    if (!record(draft) || typeof draft.draft_id !== "string" || !/^[a-f0-9]{64}$/.test(draft.draft_id)
        || typeof draft.tool_name !== "string" || draft.tool_name.length < 1 || draft.tool_name.length > 120 || draftIds.has(draft.draft_id)) return unverified();
    draftIds.add(draft.draft_id);
    const [evidence] = quarantineEvidence([draft]).drafts;
    if (!evidence) return unverified();
    if (drafts.length < 20) drafts.push({ draft_id: draft.draft_id, tool_name: draft.tool_name,
      source_sha256: evidence.source_sha256, test_count: evidence.proposed_test_count,
      status: "awaiting_local_owner_review", approval_granted: false, independent_attestation: false, tool_registered: false });
  }
  return { kind: "ready", modeLabel: disabled ? "Devre dışı" : "Salt okunur öneriler",
    proposalCount: Number(goals.proposal_count ?? 0), groups, drafts };
}

/** No partial read is published, nor may a late response outlive this review. */
export async function fetchEvolutionSnapshot(
  signal: AbortSignal,
  request: typeof fetch = fetch,
  deadlineMs = REVIEW_DEADLINE_MS,
): Promise<ReviewSnapshot> {
  const failed = (message: string): ReviewSnapshot => ({ kind: "unavailable", message });
  if (signal.aborted) return failed(REVIEW_UNAVAILABLE);
  const local = new AbortController();
  const options = { method: "GET", headers: { Accept: "application/json" }, cache: "no-store", signal: local.signal } as const;
  let finish: (result: ReviewSnapshot) => void = () => {};
  const abandoned = new Promise<ReviewSnapshot>(resolve => { finish = resolve; });
  const stop = (message: string) => {
    finish(failed(message));
    local.abort();
  };
  const cancel = () => stop(REVIEW_UNAVAILABLE);
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => stop(REVIEW_TIMEOUT), deadlineMs);
  async function load(): Promise<ReviewSnapshot> {
    async function read(path: string): Promise<unknown> {
      const response = await request(path, options);
      if (response.status === 401 || response.status === 403) throw REVIEW_ACCESS;
      if (!response.ok) throw REVIEW_UNAVAILABLE;
      return response.json();
    }
    try {
      const [goals, pending] = await Promise.all([
        read("/api/evolution/goals"), read("/api/evolution/drafts"),
      ]);
      if (local.signal.aborted) return failed(REVIEW_UNAVAILABLE);
      return readEvolutionSnapshot(goals, pending);
    } catch (error) {
      return failed(error === REVIEW_ACCESS ? REVIEW_ACCESS : REVIEW_UNAVAILABLE);
    }
  }
  try {
    return await Promise.race([abandoned, load()]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    local.abort();
  }
}
