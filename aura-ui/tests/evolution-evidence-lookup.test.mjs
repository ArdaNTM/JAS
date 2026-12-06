import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fetchEvolutionSnapshot } from "../src/components/evolutionReviewSnapshot.ts";
import { lookupEvolutionEvidence } from "../src/components/evolutionEvidenceIdentity.ts";

const id = "a".repeat(24);
const sha = "b".repeat(64);
const draftId = n => n.toString(16).padStart(64, "0");
async function read(calls = []) {
  return fetchEvolutionSnapshot(new AbortController().signal, async (path, request) => {
    calls.push([path, request.method]);
    if (path.endsWith("goals")) return Response.json({ authorization_granted: false, mode: "read_only_proposals",
      proposal_count: 1, groups: [{ goal_id: id, category: "maintenance", evidence_count: 1,
        proposal_ids: [id], requires_owner_review: true }] });
    return Response.json({ approval_granted: false, execution_performed: false, mode: "quarantined_owner_review",
      items: Array.from({ length: 22 }, (_, i) => ({ draft_id: draftId(i), source_sha256: sha,
        tool_name: "<örnek>", test_count: 7, approval_granted: false, independent_attestation: false,
        tool_registered: false, status: "awaiting_local_owner_review" })) });
  });
}

test("actual paired reads support exact typed identity within their visible slice only", async () => {
  const calls = [];
  const view = await read(calls);
  assert.equal(view.kind, "ready");
  assert.equal(lookupEvolutionEvidence(view, "goal", id).kind, "goal");
  const proposal = lookupEvolutionEvidence(view, "proposal", id.toUpperCase());
  assert.equal(proposal.kind, "proposal");
  assert.equal(proposal.group.categoryLabel, "Bakım");
  for (const [kind, value] of [["draft", "aaaa"], ["source", sha.slice(0, -1)], ["proposal", id + "\u200b"]]) {
    assert.equal(lookupEvolutionEvidence(view, kind, value).kind, "invalid");
  }
  assert.equal(lookupEvolutionEvidence(view, "source", draftId(0)).kind, "not-visible");
  assert.equal(lookupEvolutionEvidence(view, "draft", sha).kind, "not-visible");
  assert.equal(lookupEvolutionEvidence(view, "draft", draftId(21)).kind, "not-visible");
  assert.equal(lookupEvolutionEvidence(view, "draft", draftId(1)).drafts.length, 1);
  assert.equal(lookupEvolutionEvidence(view, "source", sha).drafts.length, 20);
  assert.deepEqual(calls, [["/api/evolution/goals", "GET"], ["/api/evolution/drafts", "GET"]]);
});

test("production Turkish lookup makes scope and unsigned evidence explicit, escapes names", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Lookup, EvolutionEvidenceResult } = await server.ssrLoadModule("/src/components/EvolutionEvidenceLookup.tsx");
    const view = await read();
    const initial = renderToStaticMarkup(createElement(Lookup, { view }));
    assert.match(initial, /Güncel incelemede tam kimlikle bul/);
    assert.match(initial, /disabled="">Güncel kaydı göster/);
    assert.doesNotMatch(initial, new RegExp(sha));
    const show = match => renderToStaticMarkup(createElement(EvolutionEvidenceResult, { match }));
    const found = show(lookupEvolutionEvidence(view, "draft", draftId(6)));
    assert.match(found, /&lt;örnek&gt;/);
    assert.match(found, /Bağımsız doğrulama yok/);
    assert.match(show(lookupEvolutionEvidence(view, "draft", draftId(21))), /güncel görünümde yok/);
    const code = readFileSync(new URL("../src/components/EvolutionEvidenceLookup.tsx", import.meta.url), "utf8");
    assert.match(code, /result\?\.view === view/);
    assert.doesNotMatch(code, /\bfetch\(|localStorage|sessionStorage/);
  } finally { await server.close(); }
});
