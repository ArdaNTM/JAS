import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as plan from "../src/spatial/stackedShelfPlan.ts";
import * as history from "../src/spatial/geometryRevisionHistory.ts";

test("bounded Turkish shelf compiler requires each width, handles exact cm and never assumes missing widths", () => {
  const cue = plan.STACKED_SHELF_SAMPLE;
  assert.equal(plan.parseStackedShelfBrief(cue.replace("30, 45", "30")).kind, "count");
  assert.equal(plan.parseStackedShelfBrief(cue.replace("30", "151")).kind, "bounds");
  assert.equal(plan.parseStackedShelfBrief(cue.replace("30", "30,11")).kind, "bounds");
  assert.equal(plan.parseStackedShelfBrief(cue + " Sonra gönder.").kind, "syntax");
  const parsed = plan.parseStackedShelfBrief(cue.replace("30,", "30,5,"));
  assert.equal(parsed.kind, "ready");
  assert.deepEqual(parsed.draft.levels.map(part => part.width), [305, 450, 600]);
  assert.equal(plan.parseStackedShelfBrief("İki katlı duvar rafı oluştur; 300 ve 450 mm genişlikleri ayrı adlandır.").kind, "ready");
});

function mount() {
  const src = readFileSync(new URL("../src/components/LocalStackedShelf.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  const state = [], refs = [], mod = { exports: {} };
  let s, r, visible;
  const jsx = (type, props) => typeof type === "function" ? type(props) : ({ type, props });
  new Function("require", "module", "exports", outputText)(id => ({
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useContext: () => visible, useLayoutEffect(fn) { fn(); },
      useRef(initial) { const i = r++; if (!(i in refs)) refs[i] = { current: initial }; return refs[i]; },
      useState(initial) { const i = s++; if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
        return [state[i], value => { state[i] = typeof value === "function" ? value(state[i]) : value; }]; },
    },
    "./drawerImageVisibility": { DrawerImageVisibility: {} },
    "../spatial/stackedShelfPlan": plan, "../spatial/geometryRevisionHistory": history,
  }[id]), mod, mod.exports);
  return (open = true) => {
    s = r = 0; visible = open;
    const rendered = mod.exports.default({});
    if (!refs[0].current) refs[0].current = { open: true, isConnected: true };
    return rendered;
  };
}

function find(node, predicate) {
  if (Array.isArray(node)) {
    for (const child of node) { const match = find(child, predicate); if (match) return match; }
  } else if (node?.props) {
    if (predicate(node)) return node;
    return find(node.props.children, predicate);
  }
  return null;
}
const button = (tree, title) => find(tree, node => node.type === "button" && node.props.children === title);

test("actual lazy Studio panel reviews before applying and invalidates stale operations on edit or close", () => {
  const studio = readFileSync(new URL("../src/components/LocalImageStudio.tsx", import.meta.url), "utf8");
  assert.match(studio, /<LocalStackedShelf blocked=\{plan.blocked\} \/>/);
  const render = mount();
  const click = title => button(render(), title).props.onClick();
  const input = value => find(render(), node => node.type === "input").props.onChange({ currentTarget: { value } });
  const section = name => find(render(), node => node.props["aria-label"] === name);
  input(plan.STACKED_SHELF_SAMPLE.replace("30, 45", "30"));
  click("Raf taslağını önizle");
  assert.equal(section("Uygulanmamış raf taslağı"), null);
  click("Örnek komutu doldur");
  click("Raf taslağını önizle");
  assert.ok(section("Uygulanmamış raf taslağı"));
  assert.equal(section("Uygulanan raf taslağı"), null);
  const stale = button(render(), "Raf taslağını uygula").props.onClick;
  input(plan.STACKED_SHELF_SAMPLE.replace("45", "47"));
  stale();
  assert.equal(section("Uygulanan raf taslağı"), null);
  click("Raf taslağını önizle");
  const hidden = button(render(), "Raf taslağını uygula").props.onClick;
  render(false); hidden();
  assert.equal(section("Uygulanan raf taslağı"), null);
  click("Örnek komutu doldur");
  click("Raf taslağını önizle");
  const applied = button(render(), "Raf taslağını uygula").props.onClick;
  applied(); applied();
  assert.ok(section("Uygulanan raf taslağı"));
  input(plan.STACKED_SHELF_SAMPLE.replace("45", "47"));
  click("Raf taslağını önizle"); click("Raf taslağını uygula");
  click("Raf değişikliğini geri al");
  const rect = find(section("Uygulanan raf taslağı"), node => node.type === "rect" && node.props.width === 450);
  assert.ok(rect);
});
