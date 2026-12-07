import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as hull from "../src/spatial/orthographicSilhouette.ts";
import * as mesh from "../src/spatial/silhouetteVolumeMesh.ts";
import * as glb from "../src/components/creativeGlb.ts";
import { decodeSilhouetteFixture, silhouetteFixturePng, silhouetteFixtureSet } from "../benchmarks/silhouette-png-fixture.mjs";

const signal = () => new AbortController().signal;
const reader = (image, active = signal()) => hull.readSilhouettePng(image, active, decodeSilhouetteFixture, bitmap => bitmap.rgba);

test("only bounded binary transparent local PNGs are read and inconsistent silhouettes fail closed", async () => {
  const sources = {};
  for (const [view, file] of Object.entries(silhouetteFixtureSet())) {
    const result = await reader(file); assert.equal(result.kind, "ready"); sources[view] = result.mask;
  }
  assert.equal((await reader(silhouetteFixturePng(25, 4, x => x === 1))).kind, "invalid");
  assert.equal((await reader(silhouetteFixturePng(3, 3, x => x === 1, 128))).kind, "invalid");
  assert.equal((await reader(silhouetteFixturePng(3, 3, () => true))).kind, "invalid");
  assert.equal((await reader(silhouetteFixturePng(3, 3, () => false))).kind, "invalid");
  const stopped = new AbortController(); stopped.abort();
  assert.equal((await reader(silhouetteFixtureSet().front, stopped.signal)).kind, "cancelled");
  assert.equal((await reader({ size: 65537, arrayBuffer() { assert.fail("boyut sınırı"); } })).kind, "invalid");
  assert.equal(hull.parseSilhouetteScale("2,5"), 2.5);
  for (const raw of ["", "0,09", "50,01", "1e1", "5 mm", "-5"]) assert.equal(hull.parseSilhouetteScale(raw), null);
  const mismatch = await reader(silhouetteFixturePng(3, 5, x => x === 1));
  assert.equal(hull.reconstructSilhouettes({ ...sources, side: mismatch.mask }, 2.5).kind, "grid");
  const invalid = await reader(silhouetteFixturePng(4, 5, (z, y) => y === 0 && z === 3));
  assert.equal(hull.reconstructSilhouettes({ ...sources, side: invalid.mask }, 2.5).kind, "inconsistent");
});

function mountStudio() {
  const raw = readFileSync(new URL("../src/components/LocalSilhouetteVolume.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(raw, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  const slots = [];
  let i = 0;
  let cleanup;
  const react = {
    useRef(initial) { const n = i++; return slots[n] ??= { current: initial }; },
    useState(initial) { const n = i++; if (!(n in slots)) slots[n] = initial; return [slots[n], next => {
      slots[n] = typeof next === "function" ? next(slots[n]) : next;
    }]; },
    useEffect(effect) { if (!cleanup) cleanup = effect(); },
  };
  const jsx = (type, props) => ({ type, props });
  const deps = { react, "react/jsx-runtime": { jsx, jsxs: jsx }, "../spatial/orthographicSilhouette": hull,
    "../spatial/silhouetteVolumeMesh": mesh, "./creativeGlb": glb };
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(path => { assert.ok(deps[path], path); return deps[path]; }, mod, mod.exports);
  return { render() { i = 0; const result = mod.exports.default(); result.props.ref.current ??= { open: true }; return result; }, dispose() { cleanup(); } };
}

function nodes(tree, pred) {
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, pred));
  if (!tree?.props) return [];
  return [...(pred(tree) ? [tree] : []), ...nodes(tree.props.children, pred)];
}
const text = tree => Array.isArray(tree) ? tree.map(text).join("") : tree?.props ? text(tree.props.children)
  : (typeof tree === "string" || typeof tree === "number") ? String(tree) : "";
const flush = () => new Promise(resolve => setImmediate(resolve));

test("production Studio accepts three local masks, requires review, edits a real download and fences closed work", async () => {
  const old = Object.fromEntries(["document", "window", "createImageBitmap", "FileReader"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis,key)]));
  const captures = [];
  let selectedBitmap;
  const timed = [];
  const fake = {
    document: { createElement(tag) {
      if (tag === "a") return { click() { captures.push({ url: this.href, name: this.download }); } };
      assert.equal(tag, "canvas");
      return { getContext() { return {
        drawImage(image) { selectedBitmap = image; },
        getImageData() { return { data: selectedBitmap.rgba }; },
      }; } };
    } },
    window: { setTimeout(handler) { timed.push(handler); } },
    createImageBitmap: decodeSilhouetteFixture,
    FileReader: class { async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend?.(); } },
  };
  for (const [key,value] of Object.entries(fake)) Object.defineProperty(globalThis, key, { value, configurable:true, writable:true });
  const m = mountStudio();
  const select = view => nodes(m.render(), n => n.type === "input" && n.props.type === "file")[view];
  const click = label => nodes(m.render(), n => n.type === "button" && text(n) === label)[0]?.props.onClick();
  const controls = label => nodes(m.render(), n => n.type === "button" && text(n) === label);
  const waitUntil = async when => { for (let i=0; i<150 && !when(); i++) await flush(); assert.ok(when()); };
  try {
    assert.equal(controls("Düzenlenen hacmi GLB olarak indir").length, 0);
    const files = Object.values(silhouetteFixtureSet());
    files.forEach((file,i) => select(i).props.onChange({ currentTarget: { files:[file], value: "seçili" } }));
    await waitUntil(() => text(m.render()).match(/piksel yüklendi/g)?.length === 3);
    const scale = nodes(m.render(), n => n.type === "input" && n.props.inputMode === "decimal")[0];
    const agree = nodes(m.render(), n => n.type === "input" && n.props.type === "checkbox")[0];
    scale.props.onChange({ currentTarget: { value: "2,5" } });
    agree.props.onChange({ currentTarget: { checked:true } });
    click("Yaklaşık hacmi önizle");
    assert.match(text(m.render()), /12 dolu hücre/);
    assert.match(text(m.render()), /iç boşluklar kesin değildir/);
    assert.equal(controls("Düzenlenen hacmi GLB olarak indir").length, 0);
    click("Hacmi düzenlemeye aç");
    nodes(m.render(), n => n.type === "input" && n.props.type === "range")[1].props.onChange({ currentTarget:{ value:"2" } });
    click("Üst katman kesimini uygula");
    assert.match(text(m.render()), /Hacimde 8 dolu hücre/);
    await click("Düzenlenen hacmi GLB olarak indir");
    await waitUntil(() => captures.length === 1);
    assert.equal(captures.length, 1);
    const download = captures[0];
    assert.match(download.name, /\.glb$/);
    const { scene } = await new GLTFLoader().parseAsync(await (await fetch(download.url)).arrayBuffer(), "");
    assert.deepEqual(new Box3().setFromObject(scene).getSize(new Vector3()).toArray().map(n => Math.round(n * 1e4) / 10),
      [10,5,7.5]);
    const stale = controls("Düzenlenen hacmi GLB olarak indir")[0].props.onClick;
    let finish;
    const delayed = new Promise(resolve => { finish = resolve; });
    select(0).props.onChange({ currentTarget: { files:[{ size:files[0].size, arrayBuffer: () => delayed }] } });
    m.render().props.ref.current.open = false;
    m.render().props.onToggle({ currentTarget: { open:false } });
    finish(await files[0].arrayBuffer()); await flush(); await stale();
    assert.equal(captures.length, 1);
    assert.doesNotMatch(text(m.render()), /piksel yüklendi/);
  } finally {
    m.dispose();
    timed.forEach(cancel => cancel());
    for (const [key,value] of Object.entries(old)) {
      if (value) Object.defineProperty(globalThis,key,value); else delete globalThis[key];
    }
  }
});
