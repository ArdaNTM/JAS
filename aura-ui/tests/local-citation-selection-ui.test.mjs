import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as jsxRuntime from "react/jsx-runtime";
import * as comparison from "../src/documents/localDocumentComparison.ts";
import * as textPreview from "../src/documents/localTextPreview.ts";
import * as ranking from "../src/documents/localRankedRetrieval.ts";
import * as report from "../src/documents/localCitationReport.ts";
import { makeExtractedSource } from "../src/documents/localCollectionSource.ts";

test("actual local document controls require exact selected rows, clear excerpt consent and reject stale save", async () => {
  const values = [], exports = [], urls = [];
  let i = 0;
  const react = {
    useState(initial) {
      const index = i++;
      if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial;
      return [values[index], value => { values[index] = typeof value === "function" ? value(values[index]) : value; }];
    },
    useRef(current) {
      const index = i++;
      return values[index] ??= { current };
    },
    useEffect() {},
    useMemo(fn) { return fn(); },
  };
  const fixture = [
    makeExtractedSource(1, "aynı.pdf", [{ text: "Berlin seçilmemiş", citation: "Sayfa 4" }, { text: "Berlin alınan", citation: "Sayfa 8" }]),
    makeExtractedSource(2, "aynı.pdf", [{ text: "Berlin başka dosya", citation: "Sayfa 8" }]),
  ];
  const modules = {
    react, "react/jsx-runtime": jsxRuntime,
    "../documents/localDocumentComparison": comparison,
    "../documents/localTextPreview": textPreview,
    "../documents/localCitationReport": report,
    "../documents/localRankedRetrieval": ranking,
    "../documents/readLocalDocument": {
      readLocalDocumentBatch: async () => ({ sources: fixture, added: 2, skipped: [] }),
    },
  };
  const target = new URL("../src/components/LocalDocumentPreview.tsx", import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(target, "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const result = {};
  new Function("require", "exports", outputText)(name => modules[name] ?? { default: () => null }, result);
  const render = () => { i = 0; return result.default(); };
  const find = (tree, fn) => Array.isArray(tree) ? tree.flatMap(item => find(item, fn))
    : tree?.props ? [...(fn(tree) ? [tree] : []), ...find(tree.props.children, fn)] : [];
  const first = (tree, fn) => find(tree, fn)[0];
  const text = node => Array.isArray(node) ? node.map(text).join("") : node?.props ? text(node.props.children)
    : typeof node === "string" || typeof node === "number" ? String(node) : "";
  const event = currentTarget => ({ currentTarget });
  const button = (tree, label) => first(tree, node => node.type === "button" && text(node) === label);
  const query = tree => first(tree, node => node.type === "input" && node.props.type === "search");
  const save = tree => button(tree, "Seçilen kaynakları JSON olarak indir");
  const label = (tree, value) => first(tree, node => node.type === "label" && text(node).includes(value));
  const check = (tree, value) => first(label(tree, value), node => node.type === "input");
  const old = Object.getOwnPropertyDescriptors(globalThis);
  const objectUrl = URL.createObjectURL, revoke = URL.revokeObjectURL;
  try {
    Object.defineProperty(globalThis, "window", { value: { setTimeout: fn => fn() }, configurable: true });
    Object.defineProperty(globalThis, "document", { value: { createElement: () => ({ click() { exports.push(this.download); } }) }, configurable: true });
    URL.createObjectURL = blob => { urls.push(blob); return "blob:test"; };
    URL.revokeObjectURL = () => {};
    first(render(), node => node.type === "input" && node.props.multiple).props.onChange(event({
      files: [new File(["x"], "ilk.txt"), new File(["y"], "ikinci.txt")], value: "seçili",
    }));
    const add = first(render(), node => node.type === "button" && text(node).includes("belgeleri yerel aramaya ekle"));
    add.props.onClick();
    await Promise.resolve();
    await Promise.resolve();
    query(render()).props.onChange(event({ value: "Berlin" }));
    const initial = render();
    assert.equal(save(initial).props.disabled, true);
    save(initial).props.onClick();
    assert.deepEqual(exports, []);
    check(initial, "Kaynak #1, Sayfa 8").props.onChange(event({ checked: true }));
    const one = render();
    assert.equal(save(one).props.disabled, false);
    check(one, "Seçilen metin alıntılarını").props.onChange(event({ checked: true }));
    check(render(), "Kaynak #2, Sayfa 8").props.onChange(event({ checked: true }));
    const two = render();
    assert.equal(check(two, "Seçilen metin alıntılarını").props.checked, false);
    save(two).props.onClick();
    const exported = JSON.parse(await urls[0].text());
    assert.deepEqual(exported.results, [
      { sourceId: 1, name: "aynı.pdf", citation: "Sayfa 8" },
      { sourceId: 2, name: "aynı.pdf", citation: "Sayfa 8" },
    ]);
    query(two).props.onChange(event({ value: "Berlin başka" }));
    save(two).props.onClick(); // Handler from previous render; not allowed even before reconciliation.
    assert.equal(exports.length, 1);
    query(render()).props.onChange(event({ value: "Berlin" }));
    assert.equal(save(render()).props.disabled, true);
    button(render(), "İlk 20 görünen konumu seç").props.onClick();
    assert.equal(exports.length, 1, "bulk selection itself never saves");
    const bulk = render();
    assert.equal(check(bulk, "Seçilen metin alıntılarını").props.checked, false);
    save(bulk).props.onClick();
    assert.equal(JSON.parse(await urls[1].text()).results.length, 3);
  } finally {
    URL.createObjectURL = objectUrl;
    URL.revokeObjectURL = revoke;
    for (const key of ["window", "document"]) {
      if (old[key]) Object.defineProperty(globalThis, key, old[key]);
      else delete globalThis[key];
    }
  }
});
