import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as voice from "../src/spatial/primitiveVoicePlan.ts";
import * as plan from "../src/spatial/localPrimitivePlan.ts";
import * as viewport from "../src/spatial/primitiveViewportPick.ts";

const source = [
  "Mavi kutu 20 × 12 × 14 mm; merkez 0 × 0 × 0 mm",
  "Sarı kutu 10 × 12 × 10 mm; merkez 32 × 3 × -1 mm",
  "Yeşil silindir 10 × 10 mm; merkez 0 × 28 × 0 mm",
].join("\n");
function history(brief = source) {
  const empty = plan.emptyPlanHistory();
  const review = plan.reviewPrimitivePlan(empty, brief);
  assert.ok(review);
  return plan.applyPrimitivePlan(empty, review);
}

test("single-axis face spacing handles exact zero or decimal gap and rejects invalid geometry", () => {
  const base = history();
  const review = (from, gap, axis = "X", side = "positive", ref = "parca-1") =>
    plan.reviewPrimitiveFaceGap(from, "parca-2", ref, axis, side, gap);
  const a = review(base, "2,35");
  assert.equal(a.kind, "ready");
  assert.deepEqual(a.plan.next[1].center, [17.35, 3, -1]);
  assert.strictEqual(a.plan.next[0], base.current[0]);
  assert.strictEqual(a.plan.next[2], base.current[2]);
  assert.deepEqual(base.current[1].center, [32, 3, -1]);
  const after = plan.applyPrimitivePlan(base, a.plan);
  assert.equal(review(after, "2,35").kind, "no-change");
  assert.equal(review(after, "0", "X", "negative").newMm, -15);
  assert.equal(review(base, "0", "Y").kind, "not-facing");
  assert.equal(review(base, "0", "Z").kind, "not-facing");
  assert.equal(review(base, "0", "X", "positive", "parca-2").kind, "selection");
  assert.equal(review(base, "0", "X", "positive", "parca-3").kind, "selection");
  assert.equal(review(base, "0", "x").kind, "selection");
  assert.equal(review(base, "0", "X", "other").kind, "selection");
  assert.equal(review(base, "50,01").kind, "gap");
  assert.equal(review(base, "-0,01").kind, "gap");
  assert.equal(review(base, "0,001").kind, "gap");
  assert.equal(review(history(source.replace("10 × 12 × 10", "10,01 × 12 × 10")), "0").kind, "precision");
  assert.equal(review(history(source.replace("merkez 0 × 0 × 0", "merkez 248 × 0 × 0")), "0").kind, "bounds");
  assert.equal(review(history(source.replace("merkez 0 × 28 × 0", "merkez 17,35 × 3 × -1")), "2,35").kind, "overlap");
  assert.strictEqual(plan.undoPrimitivePlan(after).current, base.current);
  const undo = plan.undoPrimitivePlan(after);
  assert.strictEqual(plan.applyPrimitivePlan(undo, a.plan), undo);
});

function productionPanel() {
  const src = readFileSync(new URL("../src/components/LocalPrimitivePlan.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const state = [], refs = [], mod = { exports: {} };
  let s, r, effects = [], visible = true;
  const jsx = (type, props) => ({ type, props });
  const noop = () => null;
  new Function("require", "module", "exports", outputText)(id => {
    const deps = {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      react: {
        useContext: () => visible, useEffect: fn => effects.push(fn), useLayoutEffect: fn => effects.push(fn),
        useState(initial) { const i = s++; if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
          return [state[i], value => { state[i] = typeof value === "function" ? value(state[i]) : value; }]; },
        useRef(initial) { const i = r++; if (!(i in refs)) refs[i] = { current: initial }; return refs[i]; },
      },
      "./PrimitiveInteractiveView": { default: noop },
      "./PrimitivePairInspection": { default: noop },
      "./drawerImageVisibility": { DrawerImageVisibility: {} },
      "../spatial/localPrimitivePlan": plan, "../spatial/primitiveVoicePlan": voice,
      "../spatial/primitiveViewportPick": viewport, "../spatial/primitivePlanProject": {},
    };
    assert.ok(id in deps, id);
    return deps[id];
  }, mod, mod.exports);
  return (props, open = true) => {
    s = r = 0; effects = []; visible = open;
    const value = mod.exports.default(props);
    effects.forEach(run => run());
    return value;
  };
}
const content = node => Array.isArray(node) ? node.map(content).join("") :
  node?.props ? content(node.props.children) : (typeof node === "string" || typeof node === "number") ? String(node) : "";
function find(node, predicate) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = find(child, predicate);
      if (match) return match;
    }
  } else if (node?.props) {
    if (predicate(node)) return node;
    return find(node.props.children, predicate);
  }
  return null;
}
const button = (tree, title) => find(tree, node => node.type === "button" && content(node) === title);
const change = { currentTarget: { value: "" } };

test("production Turkish controls stage only a selected pair and commit once within the revision", () => {
  let current = history();
  let writes = 0;
  const panel = productionPanel();
  const render = (blocked = false, open = true) => panel({
    appliedHistory: current, blocked, onHistoryChange(next) { writes++; current = next; },
  }, open);
  const select = label => find(find(render(), node => node.type === "label" && content(node).startsWith(label)),
    node => node.type === "select");
  assert.equal(button(render(), "Yüzey aralığını önizle"), null);
  change.currentTarget.value = "parca-2"; select("Düzenlenecek parça").props.onChange(change);
  assert.equal(button(render(), "Yüzey aralığını önizle").props.disabled, true);
  assert.doesNotMatch(content(select("Sabit kalacak referans kutusu")), /silindir|Parça 2/);
  change.currentTarget.value = "parca-1"; select("Sabit kalacak referans kutusu").props.onChange(change);
  assert.ok(button(render(), "Yüzey aralığını önizle").props.disabled);
  change.currentTarget.value = "X"; select("Boşluğun ölçüleceği eksen").props.onChange(change);
  change.currentTarget.value = "positive"; select("Seçili kutunun referansa göre yönü").props.onChange(change);
  button(render(), "Yüzey aralığını önizle").props.onClick();
  assert.equal(writes, 0);
  assert.match(content(render()), /Parça 1 sabit kalır/);
  assert.match(content(render()), /boşluk: 0 mm/);
  const stale = button(render(), "Yüzey aralığını uygula").props.onClick;
  assert.equal(button(render(true), "Yüzey aralığını uygula").props.disabled, true);
  assert.equal(button(render(false, false), "Yüzey aralığını uygula"), null);
  stale(); assert.equal(writes, 0);
  change.currentTarget.value = "parca-1"; select("Sabit kalacak referans kutusu").props.onChange(change);
  change.currentTarget.value = "X"; select("Boşluğun ölçüleceği eksen").props.onChange(change);
  change.currentTarget.value = "positive"; select("Seçili kutunun referansa göre yönü").props.onChange(change);
  button(render(), "Yüzey aralığını önizle").props.onClick();
  button(render(), "Yüzey aralığını uygula").props.onClick();
  assert.equal(writes, 1);
  assert.deepEqual(current.current[1].center, [15, 3, -1]);
  assert.equal(button(render(), "Yüzey aralığını uygula"), null);
  button(render(), "Son uygulamayı geri al").props.onClick();
  assert.deepEqual(current.current[1].center, [32, 3, -1]);
});

test("spoken and written Turkish face-gap accepts only a bounded distance with no hidden target", () => {
  const cmd = voice.parsePrimitiveFaceGapText;
  assert.equal(cmd("AURA, seçili kutunun aralığını iki buçuk milimetre yap."), "2,5");
  assert.equal(cmd("Seçili kutunun yüzey boşluğunu 2,50 mm ayarla"), "2,50");
  assert.equal(cmd("Seçili kutunun aralığını sıfır milimetre yap"), "0");
  assert.equal(cmd("Seçili kutunun aralığını elli mm yap"), "50");
  for (const bad of [
    "Seçili kutunun aralığını 50,1 mm yap",
    "Seçili kutunun aralığını eksi iki milimetre yap",
    "Seçili kutunun aralığını iki cm yap",
    "Seçili kutunun aralığını iki milimetre yap ve uygula",
    "İkinci kutunun aralığını iki milimetre yap",
    "Seçili kutunun aralığını iki milimetre yap.\nDosya aç.",
  ]) assert.equal(cmd(bad), null, bad);
});

test("reviewed speech stages text only in the active primitive panel; explicit reference, axis, direction and apply follow", () => {
  let current = history(), commits = 0, used = 0;
  let incoming = { base: current, text: "Seçili kutunun aralığını iki buçuk milimetre yap." };
  const panel = productionPanel();
  const render = (open = true) => panel({ appliedHistory: current, faceGapText: incoming,
    onFaceGapTextUsed(value) { assert.equal(value, incoming); incoming = null; used++; },
    onHistoryChange(next) { current = next; commits++; },
  }, open);
  const control = (label, type) => find(find(render(), node => node.type === "label" && content(node).startsWith(label)),
    node => node.type === type);
  const changeTo = (label, value, type = "select") => control(label, type).props.onChange({ currentTarget: { value } });
  assert.doesNotMatch(content(render(false)), /Önizleme için iki kutuyu/);
  assert.equal(used, 0);
  render(); assert.equal(used, 1);
  assert.match(content(render()), /Önizleme için iki kutuyu/);
  assert.equal(button(render(), "Yüzey aralığını uygula"), null);
  changeTo("Düzenlenecek parça", "parca-2");
  changeTo("Sabit kalacak referans kutusu", "parca-1");
  changeTo("Boşluğun ölçüleceği eksen", "X");
  assert.ok(button(render(), "Yüzey aralığını önizle").props.disabled);
  changeTo("Seçili kutunun referansa göre yönü", "positive");
  button(render(), "Yüzey aralığını önizle").props.onClick();
  assert.match(content(render()), /boşluk: 2,5 mm/);
  assert.equal(commits, 0);
  changeTo("Türkçe yüzey aralığı komutu", "Seçili kutunun aralığını 2,50 mm yap", "input");
  button(render(), "Yüzey aralığını önizle").props.onClick();
  assert.match(content(render()), /boşluk: 2,5 mm/);
  assert.equal(commits, 0);
  const apply = button(render(), "Yüzey aralığını uygula").props.onClick;
  apply(); apply();
  assert.equal(commits, 1);
  assert.deepEqual(current.current[1].center, [17.5, 3, -1]);

  incoming = { base: history(), text: "Seçili kutunun aralığını üç milimetre yap" };
  render(); assert.equal(used, 2);
  assert.match(content(render()), /artık bu kompozisyona ait değil/);
  assert.equal(button(render(), "Yüzey aralığını uygula"), null);
  assert.equal(commits, 1);
});

test("actual speech review offers only an explicit 3B text handoff for a current two-box scene", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false }, appType: "custom", esbuild: { jsx: "automatic" } });
  try {
    const { default: Review } = await vite.ssrLoadModule("/src/components/VoiceTranscriptReview.tsx");
    const noDispatch = () => assert.fail("Rendering must not send a command");
    const render = (text, primitiveRevisionBase, blocked = false) => renderToStaticMarkup(createElement(Review, {
      pending: { text, source: "microphone" }, primitiveRevisionBase, blocked, chatDraft: "", taskDraft: "",
      onChat: noDispatch, onTask: noDispatch, onDiscard: noDispatch, onShortcut: noDispatch,
      onFaceGapText: noDispatch,
    }));
    const command = "Seçili kutunun aralığını iki buçuk milimetre yap.";
    const handoff = />Yüzey aralığı metnini 3B düzenleyiciye al</;
    assert.match(render(command, history()), handoff);
    assert.doesNotMatch(render(command, null), handoff);
    assert.match(render(command, null), /en az iki kutu içeren/);
    assert.match(render(command, history(), true), /disabled="">Yüzey aralığı metnini/);
    assert.doesNotMatch(render("Rafın genişliğini 40 mm yap.", history()), handoff);
  } finally { await vite.close(); }
});

test("the actual Turkish panel hands the just-applied gap face to separate resize review", () => {
  const base = history();
  let current = base, writes = 0;
  const panel = productionPanel();
  const render = (open = true) => panel({
    appliedHistory: current, onHistoryChange(next) { writes++; current = next; },
  }, open);
  const control = (label, type) => find(find(render(), node => node.type === "label" && content(node).startsWith(label)),
    node => node.type === type);
  const set = (label, type, value) => control(label, type).props.onChange({ currentTarget: { value } });
  const click = title => button(render(), title).props.onClick();
  set("Düzenlenecek parça", "select", "parca-2");
  set("Sabit kalacak referans kutusu", "select", "parca-1");
  set("Boşluğun ölçüleceği eksen", "select", "X");
  set("Seçili kutunun referansa göre yönü", "select", "positive");
  set("Türkçe yüzey aralığı komutu", "input", "Seçili kutunun aralığını iki virgül otuz beş milimetre yap");
  click("Yüzey aralığını önizle");
  const oldGapApply = button(render(), "Yüzey aralığını uygula").props.onClick;
  oldGapApply();
  const handoff = button(render(), "Aralığa bakan yüzü seç").props.onClick;
  handoff(); handoff(); oldGapApply();
  assert.equal(writes, 1);
  assert.equal(control("Boyutlandırma ekseni", "select").props.value, "X");
  assert.equal(control("Sabit tutulacak yüz", "select").props.value, "min");
  assert.equal(control("Yeni uzunluk", "input").props.value, "");
  set("Yeni uzunluk", "input", "16");
  click("Sabit yüzle boyutlandırmayı önizle");
  assert.match(content(render()), /Sabit yüz: X 12,35 mm/);
  const resizeApply = button(render(), "Boyutlandırmayı uygula").props.onClick;
  oldGapApply(); resizeApply(); resizeApply();
  assert.equal(writes, 2);
  assert.deepEqual(current.current[1].dimensions, [16, 12, 10]);
  assert.equal(current.current[1].center[0], 20.35);
  click("Son uygulamayı geri al");
  assert.equal(current.current[1].center[0], 17.35);
  click("Son uygulamayı geri al");
  assert.strictEqual(current.current, base.current);
  render(); handoff(); resizeApply();
  assert.equal(writes, 4);
  assert.equal(button(render(), "Aralığa bakan yüzü seç"), null);
});
