import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as contour from "../src/spatial/localContourPlate.ts";
import * as project from "../src/spatial/localContourProject.ts";
import * as revisions from "../src/spatial/localContourRevision.ts";

const source = readFileSync(new URL("../src/components/LocalContourPlate.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function fixture() {
  let slot = 0, visible = true, blocked = false;
  const values = [], effects = [];
  let active = [];
  const jsx = (type, props) => ({ type, props });
  const hooks = {
    useContext: () => visible,
    useState(initial) { const i = slot++; if (!(i in values)) values[i] = initial; return [values[i], next => { values[i] = next; }]; },
    useRef(initial) { const i = slot++; return values[i] ??= { current: initial }; },
    useLayoutEffect(callback, deps) {
      const i = slot++, prior = effects[i];
      if (!prior || deps.some((item, index) => !Object.is(item, prior.deps[index]))) {
        active.push(() => { prior?.cleanup?.(); effects[i] = { deps, cleanup: callback() }; });
      }
    },
  };
  const entry = {};
  const deps = {
    react: hooks, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: Symbol("Fragment") },
    "../spatial/localContourPlate": contour, "../spatial/localContourRevision": revisions,
    "../spatial/localContourProject": project,
    "../spatial/contourSpeechReview": {}, "../spatial/contourVertexCommand": {},
    "./drawerImageVisibility": {}, "./ContourSpeechReview": {},
  };
  new Function("require", "exports", outputText)(name => { assert.ok(Object.hasOwn(deps, name), name); return deps[name]; }, entry);
  const render = () => {
    slot = 0; active = [];
    const tree = entry.default({ blocked });
    const commit = active; active = []; commit.forEach(effect => effect());
    return tree;
  };
  function* walk(node) {
    if (Array.isArray(node)) { for (const child of node) yield* walk(child); return; }
    if (!node?.props) return;
    yield node;
    yield* walk(node.props.children);
  }
  const get = predicate => [...walk(render())].find(({ props, type }) => predicate(props, type));
  return {
    button: text => get((p, t) => t === "button" && p.children === text)?.props.onClick,
    input: type => get((p, t) => t === "input" && p.type === type)?.props,
    alert: () => get(p => p.role === "alert")?.props.children,
    textarea: () => get((p, t) => t === "textarea").props,
    plate: () => {
      const section = get(p => p["aria-label"] === "İncelenen plaka");
      return section ? [...walk(section)].find(p => p.props.plate)?.props.plate : null;
    },
    scope: (shown, busy = false) => { visible = shown; blocked = busy; render(); },
  };
}

const file = object => new File([JSON.stringify(object)], "rozet.json");
const valid = JSON.parse(project.encodeContourProject(contour.reviewContourPlate("0; 0\n45; 0\n0; 24", "6").plate));
const apply = "Mevcut taslağı bu dosyayla değiştir";
const settle = () => new Promise(resolve => setImmediate(resolve));

export async function checkContourProjectGuard() {
  const panel = fixture();
  const select = chosen => panel.input("file").onChange({ currentTarget: { files: [chosen], value: "seçildi" } });
  panel.button("İçe çentikli örneği doldur")();
  panel.button("Konturu önizle")();
  const original = panel.plate();
  assert.ok(original);
  select(file(valid));
  await settle();
  const stale = panel.button(apply);
  assert.equal(typeof stale, "function");
  assert.equal(panel.plate(), original);
  // Both markers are inert data; no real path, program, network or device is used.
  select(file({ ...valid, sourcePath: "yerel-örnek", code: "yalnızca-örnek-veri" }));
  stale(); // Previously bound confirmation callback must not bypass the newer selection.
  await settle();
  assert.equal(panel.plate(), original);
  assert.match(panel.alert(), /geometri dışında alanlar.*Mevcut taslak değişmedi/u);
  assert.equal(panel.button(apply), undefined);

  select(file(valid));
  await settle();
  const whileVisible = panel.button(apply);
  panel.scope(false);
  assert.equal(panel.input("file").disabled, true);
  whileVisible();
  panel.scope(true);
  assert.equal(panel.plate(), original);
  assert.equal(panel.button(apply), undefined);

  select(file(valid));
  await settle();
  const fresh = panel.button(apply);
  assert.equal(panel.plate(), original);
  fresh();
  const applied = panel.plate();
  assert.notEqual(applied, original);
  assert.deepEqual(applied.points, valid.points);
  assert.equal(applied.thickness, 600);
  fresh();
  assert.equal(panel.plate(), applied);
  return { rejectedNonGeometry: true, keptExistingProject: true, staleApplyRejected: true,
    hiddenApplyRejected: true, explicitApplyRequired: true, appliedVertices: applied.points.length, thicknessMm: 6 };
}
