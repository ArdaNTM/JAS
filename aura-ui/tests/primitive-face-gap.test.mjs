import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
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
  let s, r, visible = true;
  const jsx = (type, props) => ({ type, props });
  const noop = () => null;
  new Function("require", "module", "exports", outputText)(id => {
    const deps = {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      react: {
        useContext: () => visible, useEffect: noop, useLayoutEffect: noop,
        useState(initial) { const i = s++; if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
          return [state[i], value => { state[i] = typeof value === "function" ? value(state[i]) : value; }]; },
        useRef(initial) { const i = r++; if (!(i in refs)) refs[i] = { current: initial }; return refs[i]; },
      },
      "./PrimitiveInteractiveView": { default: noop },
      "./PrimitivePairInspection": { default: noop },
      "./drawerImageVisibility": { DrawerImageVisibility: {} },
      "../spatial/localPrimitivePlan": plan, "../spatial/primitiveVoicePlan": {},
      "../spatial/primitiveViewportPick": viewport, "../spatial/primitivePlanProject": {},
    };
    assert.ok(id in deps, id);
    return deps[id];
  }, mod, mod.exports);
  return (props, open = true) => { s = r = 0; visible = open; return mod.exports.default(props); };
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
  button(render(), "Yüzey aralığını önizle").props.onClick();
  assert.equal(writes, 0);
  assert.match(content(render()), /Parça 1 sabit kalır/);
  assert.match(content(render()), /boşluk: 0 mm/);
  assert.equal(button(render(true), "Yüzey aralığını uygula").props.disabled, true);
  assert.equal(button(render(false, false), "Yüzey aralığını uygula").props.disabled, true);
  button(render(), "Yüzey aralığını uygula").props.onClick();
  assert.equal(writes, 1);
  assert.deepEqual(current.current[1].center, [15, 3, -1]);
  assert.equal(button(render(), "Yüzey aralığını uygula"), null);
  button(render(), "Son uygulamayı geri al").props.onClick();
  assert.deepEqual(current.current[1].center, [32, 3, -1]);
});
