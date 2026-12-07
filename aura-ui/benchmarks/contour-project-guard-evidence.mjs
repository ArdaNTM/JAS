import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { exportCreativeGlb, GLB_MEDIA_TYPE } from "../src/components/creativeGlb.ts";
import * as contour from "../src/spatial/localContourPlate.ts";
import * as project from "../src/spatial/localContourProject.ts";
import * as revisions from "../src/spatial/localContourRevision.ts";

const source = readFileSync(new URL("../src/components/LocalContourPlate.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function fixture(encode = exportCreativeGlb) {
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
  const entry = {}, downloads = [], blobUrls = new Map();
  let nextUrl = 0;
  const objectUrl = {
    createObjectURL(blob) { const url = "blob:sentetik-" + ++nextUrl; blobUrls.set(url, blob); return url; },
    revokeObjectURL(url) { blobUrls.delete(url); },
  };
  const doc = { createElement(name) {
    assert.equal(name, "a");
    return { click() { downloads.push({ name: this.download, blob: blobUrls.get(this.href) }); } };
  } };
  const win = { setTimeout(callback) { callback(); } };
  const deps = {
    react: hooks, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: Symbol("Fragment") },
    "../spatial/localContourPlate": contour, "../spatial/localContourRevision": revisions,
    "../spatial/localContourProject": project,
    "../spatial/contourSpeechReview": {}, "../spatial/contourVertexCommand": {},
    "./drawerImageVisibility": {}, "./ContourSpeechReview": {},
    "./creativeGlb": { exportCreativeGlb: encode, GLB_MEDIA_TYPE },
  };
  new Function("require", "exports", "URL", "document", "window", outputText)(
    name => { assert.ok(Object.hasOwn(deps, name), name); return deps[name]; }, entry, objectUrl, doc, win);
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
    downloads,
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

const exportLabel = "Plaka kopyasını GLB olarak indir";
const projectLabel = "Düzenlenebilir kontur projesini indir";
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

export async function checkContourRetiredExport({ whileOriginalPending, beforeNewDownload } = {}) {
  const started = deferred(), release = deferred(), firstReturned = deferred(), currentSaved = deferred();
  let calls = 0;
  const panel = fixture(async mesh => {
    const ordinal = ++calls;
    const bytes = await exportCreativeGlb(mesh);
    if (ordinal === 1) {
      started.resolve();
      await release.promise;
      firstReturned.resolve();
    } else currentSaved.resolve();
    return bytes;
  });
  const oldReader = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) { void blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
  };
  try {
    panel.button("İçe çentikli örneği doldur")();
    panel.button("Konturu önizle")();
    const oldShape = panel.plate();
    const saveOriginal = panel.button(exportLabel), saveOldProject = panel.button(projectLabel);
    saveOriginal();
    saveOriginal();
    await Promise.race([started.promise, settle().then(() => assert.equal(calls, 1))]);
    await started.promise;
    await whileOriginalPending?.();
    assert.equal(panel.plate(), oldShape);
    assert.equal(panel.downloads.length, 0);
    panel.scope(false);
    saveOldProject();
    assert.equal(panel.downloads.length, 0);
    panel.scope(true);
    assert.equal(panel.plate(), oldShape);
    panel.input("file").onChange({ currentTarget: { files: [file(valid)], value: "seçildi" } });
    await settle();
    panel.button(apply)();
    const currentShape = panel.plate();
    assert.deepEqual(currentShape.points, valid.points);
    await beforeNewDownload?.();
    assert.equal(panel.plate(), currentShape);
    saveOldProject();
    saveOriginal();
    assert.equal(panel.downloads.length, 0);
    panel.button(exportLabel)();
    await currentSaved.promise;
    await settle();
    release.resolve();
    await firstReturned.promise;
    await settle();
    assert.equal(panel.downloads.length, 1);
    assert.equal(calls, 2);
    assert.equal(panel.alert(), undefined);
    const [{ name, blob }] = panel.downloads;
    assert.equal(name, "aura-dekoratif-plaka.glb");
    assert.equal(blob.type, GLB_MEDIA_TYPE);
    const { scene } = await new GLTFLoader().parseAsync(await blob.arrayBuffer(), "");
    const bounds = new Box3().setFromObject(scene, true).getSize(new Vector3()).toArray();
    const millimeters = bounds.map(value => Math.round(value * 1e5) / 100);
    assert.deepEqual(millimeters, [45, 24, 6]);
    assert.ok(scene.getObjectByName("Yerel_dekoratif_plaka")?.isMesh);
    return { staleDownloadRejected: true, savedCopies: panel.downloads.length, reopenedGlbMm: millimeters };
  } finally {
    release.resolve();
    if (oldReader === undefined) delete globalThis.FileReader; else globalThis.FileReader = oldReader;
  }
}
