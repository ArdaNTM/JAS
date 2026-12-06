import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { fetchEvolutionSnapshot } from "../src/components/evolutionReviewSnapshot.ts";
import { compareVisibleDraft } from "../src/components/compareEvolutionDraftEvidence.ts";

const id = n => n.toString(16).padStart(64, "0");
const sha = "f".repeat(64);
const latestSha = "a".repeat(64);
const draft = (n, source_sha256 = sha, test_count = 1) => ({
  draft_id: id(n), source_sha256, tool_name: "<örnek>", test_count,
  approval_granted: false, independent_attestation: false, tool_registered: false, status: "awaiting_local_owner_review",
});
const accepted = (calls, ...items) => fetchEvolutionSnapshot(new AbortController().signal, async (path, req) => {
  calls.push([path, req.method]);
  if (path.endsWith("goals")) return Response.json({
    authorization_granted: false, mode: "read_only_proposals", proposal_count: 0, groups: [],
  });
  return Response.json({ approval_granted: false, execution_performed: false, mode: "quarantined_owner_review", items });
});

test("exact identity comparison follows accepted read-only responses, never searches by same source hash", async () => {
  const calls = [];
  const before = await accepted(calls, draft(1), draft(2), draft(3));
  const after = await accepted(calls, draft(1, latestSha, 2), draft(3), draft(4),
    ...Array.from({ length: 17 }, (_, i) => draft(100 + i)), draft(2));
  assert.equal(after.drafts.length, 20);
  assert.equal(compareVisibleDraft(before, after, id(1).toUpperCase()).kind, "changed");
  assert.equal(compareVisibleDraft(before, after, id(2)).kind, "earlier-only");
  assert.equal(compareVisibleDraft(before, after, id(3)).kind, "unchanged");
  assert.equal(compareVisibleDraft(before, after, id(4)).kind, "current-only");
  assert.equal(compareVisibleDraft(before, after, sha).kind, "none");
  assert.equal(compareVisibleDraft(before, after, id(1).slice(1)).kind, "invalid");
  assert.deepEqual(calls, Array.from({ length: 2 }, () => [["/api/evolution/goals", "GET"], ["/api/evolution/drafts", "GET"]]).flat());
});

test("actual Turkish comparison renders only when a distinct pair is accepted, without treating test proposals as test runs", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Comparison } = await server.ssrLoadModule("/src/components/EvolutionReviewComparison.tsx");
    const { EvolutionDraftComparisonResult: Result } = await server.ssrLoadModule("/src/components/EvolutionDraftComparison.tsx");
    const before = await accepted([], draft(1));
    const after = await accepted([], draft(1, latestSha, 2));
    const render = current => renderToStaticMarkup(createElement(Comparison, { baseline: before, current }));
    for (const current of [before, null]) assert.doesNotMatch(render(current), /Tek karantina taslağını/);
    const markup = render(after);
    assert.match(markup, /Tek karantina taslağını iki incelemede karşılaştır/);
    assert.match(markup, /disabled="">İki görünümde karşılaştır/);
    assert.doesNotMatch(markup, new RegExp(latestSha));
    const rendered = renderToStaticMarkup(createElement(Result, { result: compareVisibleDraft(before, after, id(1)) }));
    assert.match(rendered, /İlk incelemede/);
    assert.match(rendered, /Güncel incelemede/);
    assert.match(rendered, /Görünen taslak bilgileri değişti/);
    assert.match(rendered, new RegExp(sha + ".*" + latestSha));
    assert.match(rendered, /&lt;örnek&gt;/);
    assert.match(rendered, /testlerin çalıştırıldığını göstermez/);
  } finally { await server.close(); }
});
