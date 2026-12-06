import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { fetchEvolutionSnapshot, readEvolutionSnapshot, REVIEW_UNAVAILABLE, REVIEW_UNVERIFIED, REVIEW_ACCESS, REVIEW_TIMEOUT, REVIEW_BODY_LIMIT, REVIEW_BODY_TOO_LARGE, REVIEW_BODY_INVALID } from "../src/components/evolutionReviewSnapshot.ts";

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
    [goals, { ...pending, items: [row, { ...row, draft_id: "3".repeat(64), tool_registered: true }] }],
    [goals, { ...pending, items: [row, { ...row, draft_id: "3".repeat(64), independent_attestation: true }] }],
    [goals, { ...pending, items: [row, row] }],
    [{ ...goals, proposal_count: 2 }, pending],
    [{ ...goals, proposal_count: 2, groups: [...goals.groups, { ...goals.groups[0], goal_id: "c".repeat(24), category: "maintenance" }] }, pending],
    [{ ...goals, mode: "disabled", proposal_count: 1, groups: [] }, pending],
    [{ ...goals, groups: [{ ...goals.groups[0], requires_owner_review: false }] }, pending],
  ]) assert.deepEqual(readEvolutionSnapshot(tree, drafts), { kind: "unverified", message: REVIEW_UNVERIFIED });
});

test("existing read-only endpoints share abort signal and never show upstream failures", async () => {
  const signal = new AbortController().signal;
  const calls = [];
  const signals = [];
  const fetcher = async (path, options) => {
    calls.push(path);
    signals.push(options.signal);
    assert.equal(options.signal.aborted, false);
    assert.deepEqual({ ...options, signal: undefined },
      { method: "GET", headers: { Accept: "application/json" }, cache: "no-store", credentials: "same-origin", redirect: "error", signal: undefined });
    return Response.json(path.endsWith("goals") ? goals : pending);
  };
  assert.equal((await fetchEvolutionSnapshot(signal, fetcher)).kind, "ready");
  assert.deepEqual(calls, ["/api/evolution/goals", "/api/evolution/drafts"]);
  assert.equal(signals[0], signals[1]);
  assert.equal(signals[0].aborted, true);
  assert.equal(signal.aborted, false);
  const bad = await fetchEvolutionSnapshot(signal, async path => {
    if (path.endsWith("drafts")) throw new Error("UNEXPECTED INTERNAL PATH");
    return Response.json(goals);
  });
  assert.deepEqual(bad, { kind: "unavailable", message: REVIEW_UNAVAILABLE });
});

test("a hung JSON body times out the pair and does not publish late evidence", async () => {
  const parent = new AbortController();
  const used = [];
  let canceled = false;
  const hung = new Response(new ReadableStream({ cancel() { canceled = true; } }),
    { headers: { "content-type": "application/json" } });
  const result = await fetchEvolutionSnapshot(parent.signal, async (path, options) => {
    used.push(options.signal);
    return path.endsWith("drafts") ? hung : Response.json(goals);
  }, 10);
  assert.deepEqual(result, { kind: "unavailable", message: REVIEW_TIMEOUT });
  assert.equal(used.length, 2);
  assert.ok(used.every(signal => signal.aborted));
  assert.equal(canceled, true);
  assert.equal((await fetchEvolutionSnapshot(parent.signal, async path =>
    Response.json(path.endsWith("drafts") ? pending : goals))).kind, "ready");
});

test("authorization failures, parent cancellation and a fresh retry stay separate", async () => {
  const denied = await fetchEvolutionSnapshot(new AbortController().signal, async path =>
    path.endsWith("drafts") ? new Response("private internal details", { status: 403 }) : Response.json(goals));
  assert.deepEqual(denied, { kind: "unavailable", message: REVIEW_ACCESS });
  const parent = new AbortController();
  const seen = [];
  const promise = fetchEvolutionSnapshot(parent.signal, async (_path, options) => {
    seen.push(options.signal);
    return new Promise(() => {});
  });
  parent.abort();
  assert.deepEqual(await promise, { kind: "unavailable", message: REVIEW_UNAVAILABLE });
  assert.equal(seen.length, 2);
  assert.ok(seen.every(signal => signal.aborted));
  await fetchEvolutionSnapshot(parent.signal, async () => assert.fail("already cancelled"));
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
    assert.match(html, /DURUM DOĞRULANMADI/);
    assert.match(html, /Gelişim durumu kontrol ediliyor/);
    assert.doesNotMatch(html, /GELİŞTİRME · KAPALI|aria-pressed=/);
    assert.doesNotMatch(html, /PRIMAL ANCHOR|TRUSTED OWNER REVIEW|localhost:8766|href=/);
  } finally { await server.close(); }
});

test("oversized chunked or declared review bodies are canceled without retaining their sibling", async () => {
  for (const useDeclaredLength of [true, false]) {
    let chunks = 0, canceled = false;
    const size = REVIEW_BODY_LIMIT / 4;
    const headers = { "content-type": "application/json" };
    if (useDeclaredLength) headers["content-length"] = String(REVIEW_BODY_LIMIT + 1);
    const large = new Response(new ReadableStream({
      pull(controller) { chunks++; controller.enqueue(new Uint8Array(size)); },
      cancel() { canceled = true; },
    }), { headers });
    const result = await fetchEvolutionSnapshot(new AbortController().signal, async path =>
      path.endsWith("drafts") ? large : Response.json(goals));
    assert.deepEqual(result, { kind: "unavailable", message: REVIEW_BODY_TOO_LARGE });
    assert.equal(canceled, true);
    assert.ok(chunks <= (useDeclaredLength ? 1 : 6));
  }
});

test("non-JSON, malformed UTF-8/JSON and redirected review responses fail closed", async () => {
  const redirected = Response.json(pending);
  Object.defineProperty(redirected, "redirected", { value: true });
  for (const bad of [redirected, new Response("<html>login</html>"),
    new Response(new Uint8Array([0xe2, 0x28, 0xa1]), { headers: { "content-type": "application/json" } }),
    new Response('{"items":', { headers: { "content-type": "application/json" } })]) {
    const result = await fetchEvolutionSnapshot(new AbortController().signal, async (path, options) => {
      assert.equal(options.redirect, "error");
      return path.endsWith("drafts") ? bad : Response.json(goals);
    });
    assert.deepEqual(result, { kind: "unavailable", message: REVIEW_BODY_INVALID });
  }
});

test("a UTF-8 split in a real streamed JSON response preserves Turkish and does not change actions", async () => {
  const text = JSON.stringify({ ...pending, items: [{ ...row, tool_name: "Türkçe araç" }] });
  const bytes = new TextEncoder().encode(text);
  let split = bytes.findIndex(byte => byte === 0xc3) + 1;
  const streamed = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice(0, split)); controller.enqueue(bytes.slice(split)); controller.close();
    },
  }), { headers: { "content-type": "application/json; charset=utf-8" } });
  const snapshot = await fetchEvolutionSnapshot(new AbortController().signal, async path =>
    path.endsWith("drafts") ? streamed : Response.json(goals));
  assert.equal(snapshot.kind, "ready");
  assert.equal(snapshot.drafts[0].tool_name, "Türkçe araç");
  assert.equal(snapshot.drafts[0].approval_granted, false);
  assert.equal(snapshot.drafts[0].tool_registered, false);
});
