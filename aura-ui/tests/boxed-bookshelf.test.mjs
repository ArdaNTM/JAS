import test from "node:test";
import assert from "node:assert/strict";
import { applyShelfRemoval, makeBoxedBookshelf, previewShelfRemoval, startBoxedBookshelf } from "../src/spatial/boxedBookshelf.ts";
import { stepGeometryRevision } from "../src/spatial/geometryRevisionHistory.ts";

test("selected shelf review does not change assembly and cannot apply to a different revision or frame", () => {
  const base = startBoxedBookshelf();
  const proposed = previewShelfRemoval(base, "orta-raf");
  assert.equal(base.current.length, 6);
  assert.equal(proposed.without.length, 5);
  assert.equal(previewShelfRemoval(base, "sol-yan"), null);
  const other = applyShelfRemoval(base, previewShelfRemoval(base, "alt-raf"));
  assert.strictEqual(applyShelfRemoval(other, proposed), other);
  const changed = applyShelfRemoval(base, proposed);
  assert.equal(previewShelfRemoval(changed, "orta-raf"), null);
  assert.equal(makeBoxedBookshelf(changed.current).children[4].userData.bookshelfPartId, "ust-raf");
  const undone = stepGeometryRevision(changed, "undo");
  assert.strictEqual(undone.current[4], base.current[4]);
  assert.strictEqual(applyShelfRemoval(undone, proposed), undone);
  assert.strictEqual(stepGeometryRevision(undone, "redo").current, changed.current);
});

test("production panel and selective shelf illustration use Turkish and preserve the remaining labels", async () => {
  const { createServer } = await import("vite");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: "custom" });
  try {
    const { default: Panel, BoxedShelfFront } = await server.ssrLoadModule("/src/components/LocalBoxedBookshelf.tsx");
    const html = renderToStaticMarkup(createElement(Panel));
    for (const label of ["Kutulu kitap rafı parçalarını düzenle", "Orta raf", "Çıkarmayı önizle", "Raf çıkarmayı geri al", "Aynı görünüşte iki yüzeyi karşılaştır"]) {
      assert.ok(html.includes(label));
    }
    const parts = previewShelfRemoval(startBoxedBookshelf(), "orta-raf").without;
    const reduced = renderToStaticMarkup(createElement(BoxedShelfFront, { parts, selected: "" }));
    assert.equal(reduced.match(/<rect /g).length, 5);
    const comparison = renderToStaticMarkup(createElement(BoxedShelfFront, { parts, selected: "", surface: "grain", label: "Dokulu raf" }));
    const pattern = comparison.match(/<pattern id="([^"]+)"/)[1];
    assert.match(comparison, /aria-label="Dokulu raf"/);
    assert.ok(comparison.includes("url(#" + pattern + ")"));
    assert.deepEqual([...comparison.matchAll(/<g><rect (.*?)fill=/g)].map(m => m[1]), [...reduced.matchAll(/<g><rect (.*?)fill=/g)].map(m => m[1]));
    assert.ok(renderToStaticMarkup(createElement(Panel, { blocked: true })).includes("<fieldset disabled"));
  } finally { await server.close(); }
});

test("GLB retains only bounded authored shelf IDs at their actual assembly level", async () => {
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { exportCreativeGlb } = await import("../src/components/creativeGlb.ts");
  const previous = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then(value => { this.result = value; this.onloadend(); });
    }
  };
  try {
    const source = makeBoxedBookshelf(startBoxedBookshelf().current);
    source.children[0].userData.untrustedText = "drop";
    source.children[1].userData.bookshelfPartId = "orta-raf";
    const { scene } = await new GLTFLoader().parseAsync(await exportCreativeGlb(source), "");
    assert.equal(scene.getObjectByName("Sol_yanlık").userData.bookshelfPartId, "sol-yan");
    assert.equal(scene.getObjectByName("Sol_yanlık").userData.untrustedText, undefined);
    assert.equal(scene.getObjectByName("Sağ_yanlık").userData.bookshelfPartId, undefined);
  } finally { globalThis.FileReader = previous; }
});

test("same assembly retains geometry, UVs and placement when bounded local grain is embedded as GLB", async () => {
  const { checkBookshelfSurfacePair, shelfWithoutMiddle } = await import("../benchmarks/bookshelf-surface-evidence.mjs");
  const complete = await checkBookshelfSurfacePair();
  const reduced = await checkBookshelfSurfacePair(shelfWithoutMiddle());
  assert.equal(complete.count, 6);
  assert.equal(reduced.count, 5);
  assert.deepEqual(reduced.ids, complete.ids.filter(id => id !== "orta-raf"));
});

test("visible production comparison requires a deliberate export; hidden or closed work cannot download", async () => {
  const { readFileSync } = await import("node:fs");
  const { default: ts } = await import("typescript");
  const shelf = await import("../src/spatial/boxedBookshelf.ts");
  const history = await import("../src/spatial/geometryRevisionHistory.ts");
  const src = readFileSync(new URL("../src/components/LocalBoxedBookshelf.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(src, { compilerOptions: {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } });
  let visible = true, cursor, changed, layout, cleanup, key;
  const slots = [], downloads = [], exports = [];
  const react = {
    useContext: () => visible,
    useId: () => "shelf-pattern",
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === "function" ? initial() : initial;
      return [slots[i], value => { if (!Object.is(slots[i], value)) { slots[i] = value; changed = true; } }];
    },
    useLayoutEffect(effect, deps) {
      const current = String(deps);
      if (current !== key) layout = () => { cleanup?.(); cleanup = effect(); key = current; };
    },
  };
  const jsx = (type, props) => ({ type, props });
  const deps = { react, "react/jsx-runtime": { jsx, jsxs: jsx }, "./drawerImageVisibility": {},
    "../spatial/boxedBookshelf": shelf, "../spatial/geometryRevisionHistory": history, "./creativeGlb": {
      GLB_MEDIA_TYPE: "model/gltf-binary", exportCreativeGlb: scene => new Promise(resolve => {
        exports.push({ textured: Boolean(scene.children[0].material.map), finish: () => resolve(new ArrayBuffer(24)) });
      }),
    },
  };
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(path => { assert.ok(deps[path], path); return deps[path]; }, mod, mod.exports);
  function render(next = visible) {
    visible = next;
    let node, spins = 0;
    do {
      assert.ok(spins++ < 10);
      cursor = 0; changed = false; layout = undefined;
      node = mod.exports.default({});
      node.props.ref.current ??= { open: true, isConnected: true };
      layout?.();
    } while (changed);
    return node;
  }
  const all = (n, check) => Array.isArray(n) ? n.flatMap(c => all(c, check))
    : n?.props ? [...(check(n) ? [n] : []), ...all(n.props.children, check)] : [];
  const toggle = node => all(node, n => n.type === "input" && n.props.type === "checkbox")[0].props.onChange;
  const output = node => all(node, n => n.type === "button" && n.props.children === "İncelenen montajı GLB olarak indir")[0].props.onClick;
  const motions = () => new Promise(resolve => setImmediate(resolve));
  const oldDoc = globalThis.document, oldWindow = globalThis.window;
  globalThis.document = { createElement: () => ({ click() { downloads.push(this.download); } }) };
  globalThis.window = { setTimeout(call) { call(); } };
  try {
    toggle(render())({ currentTarget: { checked: true } });
    const comparison = render();
    const [flat, grain] = all(comparison, n => n.type === mod.exports.BoxedShelfFront).slice(-2);
    assert.strictEqual(flat.props.parts, grain.props.parts);
    assert.deepEqual([flat.props.surface, grain.props.surface], [undefined, "grain"]);
    assert.equal(exports.length, 0);
    all(comparison, n => n.type === "select").at(-1).props.onChange({ currentTarget: { value: "grain" } });
    const click = output(render());
    click(); click(); await motions();
    assert.deepEqual(exports.map(x => x.textured), [true]);
    render(false);
    exports[0].finish(); await motions();
    assert.deepEqual(downloads, []);
    const returned = render(true);
    assert.equal(all(returned, n => n.type === "select").length, 1);
    output(returned)(); await motions();
    assert.equal(exports[1].textured, false);
    exports[1].finish(); await motions();
    assert.deepEqual(downloads, ["aura-kutulu-kitap-rafi.glb"]);
  } finally {
    cleanup?.();
    if (oldDoc === undefined) delete globalThis.document; else globalThis.document = oldDoc;
    if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
  }
});
