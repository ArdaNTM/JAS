import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as plan from "../src/spatial/localPrimitivePlan.ts";
import * as viewport from "../src/spatial/primitiveViewportPick.ts";

const text = [
  "Mavi kutu 20,01 × 12 × 18 mm; merkez 10 × 0 × 0 mm",
  "Sarı kutu 12 × 10 × 14 mm; merkez 40 × 0 × 0 mm",
  "Yeşil silindir 12 × 10 mm; merkez 0 × 20 × 0 mm",
].join("\n");
const make = (brief = text) => {
  const empty = plan.emptyPlanHistory();
  const review = plan.reviewPrimitivePlan(empty, brief);
  assert.ok(review);
  return plan.applyPrimitivePlan(empty, review);
};

test("a chosen box face retains its exact half-step position without rounding, overlap or stale apply", () => {
  const initial = make();
  const review = (axis, side, length, part = "parca-1", base = initial) =>
    plan.reviewPrimitiveAnchoredResize(base, part, axis, side, length);
  const x = review("X", "min", "30,51");
  assert.equal(x.kind, "ready");
  assert.deepEqual([x.fixedMm, x.oldMovingMm, x.newMovingMm], [-.005, 20.005, 30.505]);
  assert.deepEqual(x.plan.next[0].center, [15.25, 0, 0]);
  assert.deepEqual(x.plan.next[0].dimensions, [30.51, 12, 18]);
  assert.strictEqual(x.plan.next[1], initial.current[1]);
  assert.strictEqual(x.plan.next[2], initial.current[2]);
  assert.equal(review("X", "max", "26,01").fixedMm, 20.005);
  assert.deepEqual(review("Y", "max", "20").plan.next[0].center, [10, -4, 0]);
  assert.deepEqual(review("Z", "min", "20").plan.next[0].center, [10, 0, 1]);
  assert.equal(review("X", "min", "30,5").kind, "precision");
  assert.equal(review("X", "min", "40,51").kind, "overlap");
  assert.equal(review("X", "min", "1,99").kind, "length");
  assert.equal(review("X", "", "2").kind, "selection");
  assert.equal(review("X", "min", "20", "parca-3").kind, "selection");
  assert.equal(review("X", "min", "20,01").kind, "unchanged");
  assert.equal(review("X", "min", "30,51", "parca-1", make(text.replace("10 × 0 × 0 mm", "249 × 0 × 0 mm"))).kind, "bounds");
  const after = plan.applyPrimitivePlan(initial, x.plan);
  const restored = plan.undoPrimitivePlan(after);
  assert.strictEqual(restored.current, initial.current);
  assert.strictEqual(plan.applyPrimitivePlan(restored, x.plan), restored);
});

function productionPanel() {
  const source = readFileSync(new URL("../src/components/LocalPrimitivePlan.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const state = [], refs = [], mod = { exports: {} };
  let s, r, visible;
  const jsx = (type, props) => ({ type, props });
  const noop = () => null;
  new Function("require", "module", "exports", outputText)(id => {
    const deps = {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      react: {
        useContext: () => visible, useEffect: noop, useLayoutEffect(effect) { effect(); },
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

test("production Turkish UI requires an explicit face and current visible proposal, then applies once and undoes", () => {
  let current = make(), writes = 0;
  const panel = productionPanel();
  const render = (blocked = false, open = true) => panel({
    appliedHistory: current, blocked, onHistoryChange(next) { writes++; current = next; },
  }, open);
  const set = (label, type, value) => find(find(render(), node => node.type === "label" && content(node).startsWith(label)),
    node => node.type === type).props.onChange({ currentTarget: { value } });
  const preview = "Sabit yüzle boyutlandırmayı önizle", apply = "Boyutlandırmayı uygula";
  assert.equal(button(render(), preview), null);
  set("Düzenlenecek parça", "select", "parca-3");
  assert.equal(button(render(), preview), null);
  set("Düzenlenecek parça", "select", "parca-1");
  assert.equal(button(render(), preview).props.disabled, true);
  set("Boyutlandırma ekseni", "select", "X");
  set("Sabit tutulacak yüz", "select", "min");
  set("Yeni uzunluk", "input", "30,51");
  button(render(), preview).props.onClick();
  const stale = button(render(), apply).props.onClick;
  assert.match(content(render()), /Sabit yüz: X -0,005 mm/);
  assert.equal(writes, 0);
  set("Yeni uzunluk", "input", "32,51");
  assert.equal(button(render(), apply), null);
  stale();
  assert.equal(writes, 0);
  button(render(), preview).props.onClick();
  assert.ok(button(render(), apply));
  const pending = button(render(), apply).props.onClick;
  render(false, false);
  pending();
  assert.equal(writes, 0);
  set("Boyutlandırma ekseni", "select", "X");
  set("Sabit tutulacak yüz", "select", "min");
  set("Yeni uzunluk", "input", "30,51");
  button(render(), preview).props.onClick();
  const confirm = button(render(), apply).props.onClick;
  confirm(); confirm();
  assert.equal(writes, 1);
  assert.equal(current.current[0].dimensions[0], 30.51);
  button(render(), "Son uygulamayı geri al").props.onClick();
  assert.equal(current.current[0].dimensions[0], 20.01);
});
