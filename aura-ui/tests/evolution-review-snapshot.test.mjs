import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { evolutionReviewSnapshot } from "../src/components/evolutionReviewSnapshot.ts";
import { quarantineEvidence } from "../src/components/quarantineEvidence.ts";

const group = { goal_id: "1".repeat(24), category: "maintenance", evidence_count: 1,
  proposal_ids: ["2".repeat(24)], requires_owner_review: true };
const goals = { mode: "read_only_proposals", authorization_granted: false, tree_sha256: "3".repeat(64),
  proposal_count: 1, groups: [group] };
const draft = { draft_id: "4".repeat(24), source_sha256: "5".repeat(64), tool_name: "test_araci",
  test_count: 3, status: "awaiting_local_owner_review",
  independent_attestation: false, approval_granted: false, tool_registered: false };
const review = { mode: "quarantined_owner_review", approval_granted: false, execution_performed: false,
  items: [draft] };
const disabledGoals = { mode: "disabled", authorization_granted: false, groups: [] };
const disabledReview = { mode: "disabled", approval_granted: false, execution_performed: false, items: [] };

test("requires consistent explicit no-authority metadata and Turkish projection", () => {
  const snapshot = evolutionReviewSnapshot(goals, { ...review, items: [{ ...draft, secret: "not-for-view" }] });
  assert.equal(snapshot.tree.groups[0].category, "Bakım");
  assert.deepEqual(snapshot.drafts, [draft]);
  assert.equal(evolutionReviewSnapshot(disabledGoals, disabledReview).draftsDisabled, true);
  for (const bad of [{ ...goals, authorization_granted: undefined }, { ...goals, groups: [group, group] },
    { ...goals, proposal_count: 0 }, { ...goals, groups: [{ ...group, requires_owner_review: false }] }]) {
    assert.throws(() => evolutionReviewSnapshot(bad, review), /doğrulanamadı/);
  }
  for (const bad of [{ ...review, execution_performed: true }, { ...review, mode: "disabled" },
    { ...review, items: [draft, draft] }, { ...review, items: [{ ...draft, tool_name: "foo.bar" }] }, ...["approval_granted", "tool_registered", "independent_attestation"]
      .map(flag => ({ ...review, items: [{ ...draft, [flag]: undefined }] }))]) {
    assert.throws(() => evolutionReviewSnapshot(goals, bad), /doğrulanamadı/);
  }
});

const source = readFileSync(new URL("../src/components/EvolutionReviewPanel.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX,
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const flush = () => new Promise(resolve => setImmediate(resolve));

function mountPanel() {
  let index = 0, committed = false;
  const values = [], requests = [], downloads = [], cleanups = [], effects = [];
  const react = {
    useCallback(fn) { return fn; },
    useEffect(fn) { if (!committed) effects.push(fn); },
    useRef(initial) { return values[index++] ??= { current: initial }; },
    useState(initial) {
      const current = index++;
      if (!(current in values)) values[current] = initial;
      return [values[current], value => { values[current] = value; }];
    },
  };
  const makeNode = (type, props) => ({ type, props });
  const api = {
    async getDiscoveryProposals() { return { items: [], proposal_count: 0 }; },
    async getVerifiedEvolutionPackages() { return { activation_performed: false, items: [] }; },
    async getContinuousEvolutionStatus() { return null; },
  };
  const require = path => ({
    react, "react/jsx-runtime": { jsx: makeNode, jsxs: makeNode }, "../api/client": api,
    "./evolutionReviewSnapshot": { evolutionReviewSnapshot }, "./quarantineEvidence": { quarantineEvidence },
  }[path] ?? { default: () => null });
  const fetch = (path, options) => new Promise(resolve => requests.push({ path, options, send: (value, ok = true) =>
    resolve({ ok, json: async () => value }) }));
  const window = { setInterval() { return 1; }, clearInterval() {}, setTimeout(fn) { fn(); } };
  const document = { body: { appendChild() {} }, createElement() {
    return { click() { downloads.push({ type: "click", name: this.download }); }, remove() {} };
  } };
  const URL = { createObjectURL(blob) { downloads.push({ type: "data", blob }); return "blob:local"; },
    revokeObjectURL() {} };
  const exports = {};
  new Function("require", "exports", "fetch", "window", "document", "URL", outputText)(
    require, exports, fetch, window, document, URL,
  );
  function render() {
    index = 0;
    const element = exports.default();
    if (!committed) {
      committed = true;
      for (const effect of effects) cleanups.push(effect());
    }
    return element;
  }
  const flatten = node => Array.isArray(node) ? node.flatMap(flatten)
    : node != null && typeof node === "object" ? [node, ...flatten(node.props?.children)] : [node];
  const snapshot = () => flatten(render());
  const button = regex => snapshot().find(x => x?.type === "button" &&
    regex.test(flatten(x.props.children).filter(value => typeof value === "string").join(" ")))?.props;
  return { requests, downloads, button, text: () => snapshot().filter(x => typeof x === "string").join(" "),
    dispose: () => cleanups.forEach(fn => fn?.()) };
}

test("actual panel commits both reads together and never downloads a retired or invalid review", async () => {
  const ui = mountPanel();
  const open = () => ui.button(/HEDEFLERİ VE HAFIZAYI/).onClick();
  const close = () => ui.button(/İNCELEMEYİ KAPAT/).onClick();
  const download = () => ui.button(/İnceleme özetini yerel indir/);
  try {
    open();
    assert.deepEqual(ui.requests.map(r => [r.path, r.options.method, r.options.cache]),
      [["/api/evolution/goals", "GET", "no-store"], ["/api/evolution/drafts", "GET", "no-store"]]);
    ui.requests[0].send(goals);
    await flush();
    assert.doesNotMatch(ui.text(), /Bakım|test_araci/);
    assert.equal(download(), undefined);
    close();
    assert.ok(ui.requests.slice(0, 2).every(r => r.options.signal.aborted));

    open();
    ui.requests[2].send(goals);
    ui.requests[3].send(review);
    await flush();
    assert.match(ui.text(), /Bakım/);
    assert.match(ui.text(), /test_araci/);
    assert.match(ui.text(), /yerel sahip incelemesi bekleniyor/);
    const stale = download();
    assert.equal(stale.disabled, false);
    stale.onClick();
    assert.deepEqual(JSON.parse(await ui.downloads[0].blob.text()).drafts,
      [{ source_sha256: draft.source_sha256, proposed_test_count: 3 }]);
    assert.equal(ui.downloads[1].name, "aura-karantina-kaniti.json");
    ui.requests[1].send({ ...review, approval_granted: true });
    await flush();
    assert.match(ui.text(), /test_araci/, "obsolete failure cannot evict current rows");

    close();
    stale.onClick();
    assert.equal(ui.downloads.length, 2);
    open();
    ui.requests[4].send(goals);
    ui.requests[5].send({ ...review, items: [{ ...draft, tool_registered: true }] });
    await flush();
    assert.match(ui.text(), /doğrulanamadı/);
    assert.doesNotMatch(ui.text(), /Bakım|test_araci/);
    assert.equal(download(), undefined);
    stale.onClick();
    assert.equal(ui.downloads.length, 2);

    close();
    open();
    ui.requests[6].send(goals);
    ui.requests[7].send({}, false);
    await flush();
    assert.match(ui.text(), /alınamadı/);
    assert.doesNotMatch(ui.text(), /Bakım|test_araci/);
    assert.equal(download(), undefined);

    close();
    open();
    ui.requests[8].send(disabledGoals);
    ui.requests[9].send(disabledReview);
    await flush();
    assert.match(ui.text(), /Hedef ve karantina incelemesi devre dışı/);
    assert.equal(download(), undefined);

    close();
    open();
    ui.dispose();
    assert.ok(ui.requests.slice(-2).every(r => r.options.signal.aborted));
    ui.requests[10].send(goals);
    ui.requests[11].send(review);
    await flush();
    assert.equal(download(), undefined);
  } finally { ui.dispose(); }
});
