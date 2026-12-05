import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { fetchEvolutionSnapshot, readEvolutionSnapshot, REVIEW_UNAVAILABLE, REVIEW_UNVERIFIED } from "../src/components/evolutionReviewSnapshot.ts";

const goals = {
  mode: "read_only_proposals", authorization_granted: false, proposal_count: 1,
  groups: [{ goal_id: "a".repeat(24), category: "runtime_reliability", evidence_count: 1,
    proposal_ids: ["b".repeat(24)], requires_owner_review: true }],
};
const row = { draft_id: "1".repeat(64), source_sha256: "2".repeat(64), test_count: 3, tool_name: "tool_name",
  status: "awaiting_local_owner_review", independent_attestation: false, tool_registered: false, approval_granted: false };
const pending = { mode: "quarantined_owner_review", items: [row], approval_granted: false, execution_performed: false };

test("expected Core shapes yield Turkish states, bounded metadata and no authorization", () => {
  const view = readEvolutionSnapshot(goals, { ...pending, items: [{ ...row, source_code: "not retained" }] });
  assert.equal(view.kind, "ready");
  assert.equal(view.modeLabel, "Salt okunur öneriler");
  assert.equal(view.groups[0].categoryLabel, "Çalışma güvenilirliği");
  assert.deepEqual(view.drafts, [row]);
  assert.equal(readEvolutionSnapshot({ mode: "disabled", authorization_granted: false, groups: [] },
    { ...pending, mode: "disabled", items: [] }).modeLabel, "Devre dışı");
  const unknown = readEvolutionSnapshot({ ...goals, groups: [{ ...goals.groups[0], category: "unexpected" }] }, pending);
  assert.equal(unknown.groups[0].categoryLabel, "Diğer inceleme bulguları");
});

test("incomplete or contradictory authorization never retains a partial verified view", () => {
  for (const [tree, drafts] of [
    [{ ...goals, authorization_granted: 0 }, pending],
    [{ ...goals, mode: "untrusted_internal_mode" }, pending],
    [goals, { ...pending, approval_granted: true }],
    [goals, { ...pending, execution_performed: undefined }],
    [goals, { ...pending, items: [row, { ...row, tool_registered: true }] }],
    [goals, { ...pending, items: [row, { ...row, independent_attestation: true }] }],
    [{ ...goals, groups: [{ ...goals.groups[0], requires_owner_review: false }] }, pending],
  ]) assert.deepEqual(readEvolutionSnapshot(tree, drafts), { kind: "unverified", message: REVIEW_UNVERIFIED });
});

test("existing read-only endpoints share abort signal and never show upstream failures", async () => {
  const signal = new AbortController().signal;
  const calls = [];
  const fetcher = async (path, options) => {
    calls.push(path);
    assert.deepEqual(options, { method: "GET", headers: { Accept: "application/json" }, cache: "no-store", signal });
    return new Response(JSON.stringify(path.endsWith("goals") ? goals : pending), { status: 200 });
  };
  assert.equal((await fetchEvolutionSnapshot(signal, fetcher)).kind, "ready");
  assert.deepEqual(calls, ["/api/evolution/goals", "/api/evolution/drafts"]);
  const bad = await fetchEvolutionSnapshot(signal, async path => {
    if (path.endsWith("drafts")) throw new Error("UNEXPECTED INTERNAL PATH");
    return new Response(JSON.stringify(goals), { status: 200 });
  });
  assert.deepEqual(bad, { kind: "unavailable", message: REVIEW_UNAVAILABLE });
});

test("real evolution HUD starts with read-only Turkish instructions and no approval controls", async () => {
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" },
  });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/EvolutionReviewPanel.tsx");
    const html = renderToStaticMarkup(React.createElement(Panel));
    assert.match(html, /AURA GELİŞİM İNCELEMESİ/);
    assert.match(html, /Sahip onayı ve imzalama ayrı yetkilerdir/);
    assert.match(html, /aria-expanded="false"/);
    assert.doesNotMatch(html, /PRIMAL ANCHOR|TRUSTED OWNER REVIEW|localhost:8766|href=/);
  } finally { await server.close(); }
});
