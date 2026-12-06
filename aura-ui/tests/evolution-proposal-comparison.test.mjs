import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { fetchEvolutionSnapshot } from "../src/components/evolutionReviewSnapshot.ts";
import { compareVisibleProposal } from "../src/components/compareEvolutionProposalEvidence.ts";

const a = "a".repeat(24), b = "b".repeat(24), c = "c".repeat(24), d = "d".repeat(24), fresh = "e".repeat(24);
const first = "1".repeat(24), second = "2".repeat(24), third = "3".repeat(24);
const goal = (goal_id, category, ...proposal_ids) => ({
  goal_id, category, proposal_ids, evidence_count: proposal_ids.length, requires_owner_review: true,
});
const accepted = (calls, ...groups) => fetchEvolutionSnapshot(new AbortController().signal, async (path, req) => {
  calls.push([path, req.method]);
  if (path.endsWith("goals")) return Response.json({
    authorization_granted: false, mode: "read_only_proposals",
    proposal_count: groups.reduce((sum, group) => sum + group.evidence_count, 0), groups,
  });
  return Response.json({ approval_granted: false, execution_performed: false, mode: "quarantined_owner_review", items: [] });
});

test("actual read-only snapshot parser plus proposal comparison distinguish a new owning goal, coverage change and absence", async () => {
  const calls = [];
  const before = await accepted(calls,
    goal(first, "maintenance", a, b), goal(second, "source_correctness", c), goal(third, "runtime_reliability", d));
  const after = await accepted(calls,
    goal(first, "maintenance", b), goal(second, "source_correctness", c), goal(third, "runtime_reliability", a, fresh));
  assert.equal(before.kind, "ready");
  assert.equal(after.kind, "ready");
  assert.deepEqual(compareVisibleProposal(before, after, a.toUpperCase()), {
    kind: "moved", earlier: { goalId: first, categoryLabel: "Bakım", visibleCount: 2 },
    current: { goalId: third, categoryLabel: "Çalışma güvenilirliği", visibleCount: 2 },
  });
  assert.equal(compareVisibleProposal(before, after, b).kind, "scope-changed");
  assert.equal(compareVisibleProposal(before, after, c).kind, "unchanged");
  assert.equal(compareVisibleProposal(before, after, d).kind, "earlier-only");
  assert.equal(compareVisibleProposal(before, after, fresh).kind, "current-only");
  assert.equal(compareVisibleProposal(before, after, first).kind, "none");
  assert.equal(compareVisibleProposal(before, after, "a".repeat(64)).kind, "invalid");
  assert.equal(compareVisibleProposal(before, after, a.slice(0, -1)).kind, "invalid");
  assert.deepEqual(calls, Array.from({ length: 2 }, () => [["/api/evolution/goals", "GET"], ["/api/evolution/drafts", "GET"]]).flat());
});

test("real Turkish proposal panel requires a distinct accepted pair and renders only explicitly selected details", async () => {
  const [{ createElement }, { renderToStaticMarkup }, { createServer }] = await Promise.all([
    import("react"), import("react-dom/server"), import("vite"),
  ]);
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Comparison } = await server.ssrLoadModule("/src/components/EvolutionReviewComparison.tsx");
    const { EvolutionProposalComparisonResult: Result } =
      await server.ssrLoadModule("/src/components/EvolutionProposalComparison.tsx");
    const before = await accepted([], goal(first, "maintenance", a));
    const after = await accepted([], goal(second, "<unknown technical>", a, b));
    const render = current => renderToStaticMarkup(createElement(Comparison, { baseline: before, current }));
    for (const current of [before, null]) assert.doesNotMatch(render(current), /Tek önerinin hedefini/);
    const panel = render(after);
    assert.match(panel, /disabled="">Önerinin hedefini karşılaştır/);
    assert.doesNotMatch(panel, /Öneri karşılaştırma sonucu/);
    const result = renderToStaticMarkup(createElement(Result, { result: compareVisibleProposal(before, after, a) }));
    assert.match(result, /Öneri farklı bir hedef altında görünüyor/);
    assert.match(result, /Bakım.*Diğer inceleme bulguları/);
    assert.match(result, /başarı durumunu, silindiğini veya onaylandığını göstermez/);
    assert.doesNotMatch(result, /unknown technical/);
  } finally { await server.close(); }
});
