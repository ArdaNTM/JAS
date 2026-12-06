import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fetchEvolutionSnapshot } from "../src/components/evolutionReviewSnapshot.ts";
import { compareEvolutionReviews } from "../src/components/evolutionReviewDelta.ts";

const go = n => n.toString(16).padStart(24, "0");
const draft = n => ({
  draft_id: n.toString(16).padStart(64, "0"), source_sha256: "f".repeat(64), tool_name: "örnek",
  test_count: 7, approval_granted: false, independent_attestation: false, tool_registered: false,
  status: "awaiting_local_owner_review",
});
const group = (id, category, ids) => ({
  goal_id: go(id), category, evidence_count: ids.length, proposal_ids: ids.map(go), requires_owner_review: true,
});
const initial = {
  groups: [group(50, "maintenance", [1, 2]), group(51, "runtime_reliability", [4])],
  drafts: [draft(1), draft(2), draft(4)],
};
const later = {
  groups: [group(50, "maintenance", [1, 3]), group(52, "source_correctness", [4])],
  drafts: [{ ...draft(4), test_count: 8 }, draft(3), draft(1)],
};

async function load(view, calls = [], options = {}) {
  const snapshot = await fetchEvolutionSnapshot(new AbortController().signal, async (path, request) => {
    calls.push([path, request.method]);
    return path.endsWith("goals") ? Response.json({
      authorization_granted: false, mode: options.disabled ? "disabled" : "read_only_proposals",
      proposal_count: view.groups.reduce((n, g) => n + g.evidence_count, 0), groups: view.groups,
    }) : Response.json({
      approval_granted: options.approved ?? false, execution_performed: false,
      mode: options.disabled ? "disabled" : "quarantined_owner_review", items: view.drafts,
    });
  });
  return snapshot;
}

test("two actual paired fetches identify moved proposals and updated drafts without requesting any extra resource", async () => {
  const calls = [];
  const before = await load(initial, calls);
  const after = await load(later, calls);
  assert.equal(before.kind, "ready");
  assert.equal(after.kind, "ready");
  const delta = compareEvolutionReviews(before, after);
  assert.deepEqual(delta.proposals, { added: [go(3)], removed: [go(2)], changed: [go(4)] });
  assert.deepEqual(delta.drafts, { added: [draft(3).draft_id], removed: [draft(2).draft_id], changed: [draft(4).draft_id] });
  assert.equal(delta.modeChanged, false);
  assert.deepEqual(calls, [
    ["/api/evolution/goals", "GET"], ["/api/evolution/drafts", "GET"],
    ["/api/evolution/goals", "GET"], ["/api/evolution/drafts", "GET"],
  ]);
  assert.equal(before.drafts[2].test_count, 7);
});

test("reordering, unchanged hidden draft data and disabled mode have distinct interpretations", async () => {
  const before = await load({ ...initial, drafts: Array.from({ length: 22 }, (_, i) => draft(i + 1)) });
  const after = await load({ groups: initial.groups.toReversed(),
    drafts: [...before.drafts.toReversed(), { ...draft(21), test_count: 30 }, draft(22)] });
  assert.equal(before.drafts.length, 20);
  assert.deepEqual(compareEvolutionReviews(before, after).drafts, { added: [], removed: [], changed: [] });
  assert.deepEqual(compareEvolutionReviews(before, after).proposals, { added: [], removed: [], changed: [] });
  const disabled = await load({ groups: [], drafts: [] }, [], { disabled: true });
  assert.equal(compareEvolutionReviews(before, disabled).modeChanged, true);
  assert.equal(compareEvolutionReviews(before, disabled).latestMode, "Devre dışı");
  assert.equal((await load(later, [], { approved: true })).kind, "unverified");
});

test("real Turkish comparison markup keeps stale/invalid refreshes from displaying identities", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel } = await server.ssrLoadModule("/src/components/EvolutionReviewComparison.tsx");
    const baseline = await load(initial);
    const current = await load(later);
    const show = (baseline, current) => renderToStaticMarkup(createElement(Panel, { baseline, current, onPin() {}, onClear() {} }));
    assert.match(show(null, baseline), /Bu incelemeyi karşılaştırma için tut/);
    assert.match(show(baseline, baseline), /Farkları görmek için incelemeyi yenile/);
    assert.match(show(baseline, null), /farklar gösterilmiyor/);
    assert.doesNotMatch(show(baseline, null), new RegExp(go(2)));
    const markup = show(baseline, current);
    assert.match(markup, /Görünen karantina taslakları/);
    assert.match(markup, /en fazla 20 karantina taslağı/);
    assert.match(markup, /silindiğini veya onaylandığını göstermez/);
    assert.match(markup, /Bilgisi değişen: 1/);
    assert.match(markup, /Önerilen test sayısı: 7 → 8/);
    assert.match(markup, new RegExp(go(4)));
    assert.doesNotMatch(markup, /https?:|request|storage/i);
  } finally { await server.close(); }

  const production = readFileSync(new URL("../src/components/EvolutionReviewPanel.tsx", import.meta.url), "utf8");
  assert.match(production, /<EvolutionReviewComparison baseline=\{comparisonBaseline\} current=\{tree\}/);
  assert.match(production, /result\.message === REVIEW_ACCESS\) setComparisonBaseline\(null\)/);
  assert.match(production, /reviewRequest\.current\?\.abort\(\); setSnapshot\(null\); setComparisonBaseline\(null\)/);
});
