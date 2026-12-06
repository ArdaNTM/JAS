import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { changeLamp, parseLampDesign } from "../src/components/lampDesign.ts";
import { applyLampProject, readLampProject, serializeLampProject } from "../src/components/lampProject.ts";
import { makeCreativeScene } from "../src/components/creativeScenes.ts";
import { exportCreativeGlb } from "../src/components/creativeGlb.ts";

const command = (history, text) => changeLamp(history, parseLampDesign(text));
const baseline = () => command(null, "Bir beyaz masa lambası tasarla");
const blob = value => new Blob([typeof value === "string" ? value : JSON.stringify(value)]);

test("explicit apply uses the exact local revision and round-trips typed lamp GLB; undo restores the previous lamp", async () => {
  const local = baseline();
  const edited = command(command(command(null, "Bir kırmızı masa lambası tasarla"),
    "Gövde çubuğunun uzunluğunu 1,40 model birimi yap"), "Lambanın parçalarını ayır");
  const encoded = serializeLampProject(edited.current);
  assert.deepEqual(Object.keys(JSON.parse(encoded)), ["format", "version", "design"]);
  const review = await readLampProject(blob(encoded));
  assert.equal(review.kind, "ready");
  assert.equal(local.current.color, "beyaz");
  assert.deepEqual(local.past, []);
  const stale = command(local, "Mavi yap");
  assert.equal(applyLampProject(stale, local, review.design), stale);
  const next = applyLampProject(local, local, review.design);
  assert.deepEqual(next.current, edited.current);
  assert.equal(next.past.length, 1);
  assert.equal(applyLampProject(next, next, review.design), next);
  assert.deepEqual(applyLampProject(null, null, review.design).past, []);
  const undo = command(next, "Geri al");
  assert.equal(undo.current, local.current);
  assert.equal(command(undo, "Yinele").current, next.current);

  const prior = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsArrayBuffer(value) { void value.arrayBuffer().then(result => { this.result = result; this.onloadend?.(); }); }
  };
  try {
    const loader = new GLTFLoader();
    async function read(history) {
      const file = await exportCreativeGlb(makeCreativeScene("lamp-v1", "farklı başlık", undefined, undefined,
        { modelId: "lamp-v1", design: history.current }));
      const { scene } = await loader.parseAsync(file, "");
      scene.updateMatrixWorld(true);
      const body = scene.getObjectByName("Gövde");
      const shaft = body.children.find(mesh => mesh.userData?.lampElementId === "lamba-govde-cubuk");
      return [body.position.x, new Box3().setFromObject(shaft, true).getSize(new Vector3()).y];
    }
    const [separation, length] = await read(next);
    const [restoredPosition, restoredLength] = await read(undo);
    assert.ok(Math.abs(separation - .72) < 1e-6);
    assert.ok(Math.abs(length - 1.4) < 1e-6);
    assert.equal(restoredPosition, 0);
    assert.ok(Math.abs(restoredLength - 1.24) < 1e-6);
  } finally { if (prior === undefined) delete globalThis.FileReader; else globalThis.FileReader = prior; }
});

test("rejects foreign formats, history, extra keys, invalid dimensions, corrupted bytes and oversized files", async () => {
  const valid = JSON.parse(serializeLampProject(baseline().current));
  for (const project of [
    { ...valid, format: "aura.toy-robot" }, { ...valid, version: 2 }, { ...valid, history: [] },
    { ...valid, design: { ...valid.design, bodyLength: 900 } },
    { ...valid, design: { ...valid.design, scale: 75.5 } },
    { ...valid, design: { ...valid.design, arrangement: "önizleme" } },
    { ...valid, design: { ...valid.design, shadeWidth: 0 } },
    { ...valid, design: { ...valid.design, color: "constructor" } },
    { ...valid, design: { ...valid.design, extra: "data" } },
  ]) assert.equal((await readLampProject(blob(project))).kind, "invalid");
  assert.equal((await readLampProject(new Blob([Uint8Array.of(0xff)]))).kind, "invalid");
  assert.equal((await readLampProject({ size: 2, arrayBuffer: async () => new ArrayBuffer(4) })).kind, "invalid");
  assert.equal((await readLampProject({ size: 1025, arrayBuffer: () => assert.fail("must not read") })).kind, "size");
  assert.equal((await readLampProject({ size: 1, arrayBuffer: async () => { throw Error("local read failed"); } })).kind, "read-error");
});

test("production local panel starts without apply, does not offer a save without a lamp, and App binds only the explicit callback", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    appType: "custom", server: { middlewareMode: true, ws: false }, esbuild: { jsx: "automatic" } });
  try {
    const { default: Panel } = await vite.ssrLoadModule("/src/components/LocalLampProject.tsx");
    const render = (history, busy) => renderToStaticMarkup(createElement(Panel, { history, busy, onApply: () => assert.fail("render cannot apply") }));
    const empty = render(null, false);
    assert.match(empty, /Yerel lamba taslağı dosyasını seç/);
    assert.match(empty, /sunucuya gönderilmez/);
    assert.doesNotMatch(empty, /Lamba taslağını indir|Bu lamba taslağını uygula/);
    assert.match(render(baseline(), true), /disabled="">Lamba taslağını indir/);
  } finally { await vite.close(); }
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /applyLampProject\(current, expected, design\)/);
  assert.match(app, /busy=\{blocked\} onApply=\{openLampProject\}/);
});

test("production file input only previews; close, busy and a changed revision invalidate pending work", async () => {
  const codec = await import("../src/components/lampProject.ts");
  const lampDesign = await import("../src/components/lampDesign.ts");
  const ts = (await import("typescript")).default;
  const source = readFileSync(new URL("../src/components/LocalLampProject.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source.replace("import.meta.env.SSR", "false"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
  let hooks = [], i = 0, after = [], applied = [];
  const effect = (setup, deps) => {
    const index = i++;
    const old = hooks[index];
    if (!old || deps.some((v, j) => v !== old.deps[j])) after.push(() => {
      old?.cleanup();
      hooks[index] = { deps, cleanup: setup() };
    });
  };
  const react = {
    useRef(value) { const j = i++; return hooks[j] ??= { current: value }; },
    useState(value) { const j = i++; if (!(j in hooks)) hooks[j] = value; return [hooks[j], v => { hooks[j] = v; }]; },
    useEffect: effect, useLayoutEffect: effect,
  };
  const jsx = (type, props) => ({ type, props });
  const deps = { react, "react/jsx-runtime": { jsx, jsxs: jsx }, "./lampProject": codec, "./lampDesign": lampDesign };
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(name => deps[name], module, module.exports);
  let current = baseline(), busy = false;
  const onApply = (design, expected) => applied.push([design, expected]);
  const render = () => {
    i = 0; after = [];
    const output = module.exports.default({ history: current, busy, onApply });
    after.forEach(fn => fn());
    return output;
  };
  const find = (node, predicate) => {
    if (!node || typeof node !== "object") return undefined;
    if (predicate(node)) return node;
    for (const child of [node.props?.children].flat(Infinity)) {
      const match = find(child, predicate); if (match) return match;
    }
  };
  const choose = (tree, file) => find(tree, node => node.type === "input").props.onChange({ currentTarget: { files: [file], value: "private-name" } });
  const apply = tree => find(tree, node => node.type === "button" && node.props.children === "Bu lamba taslağını uygula");
  const settle = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
  const file = blob(serializeLampProject(command(current, "Kırmızı yap").current));

  choose(render(), file);
  await settle();
  const offer = apply(render());
  assert.ok(offer);
  assert.deepEqual(applied, []);
  choose(render(), file);
  offer.props.onClick();
  await settle();
  assert.deepEqual(applied, []);
  const replaced = apply(render());
  current = command(current, "Mavi yap");
  assert.equal(apply(render()), undefined);
  replaced.props.onClick();
  assert.deepEqual(applied, []);
  let finish;
  choose(render(), { size: file.size, arrayBuffer: () => new Promise(resolve => { finish = resolve; }) });
  render().props.onToggle({ currentTarget: { open: false } });
  finish(await file.arrayBuffer()); await settle();
  assert.equal(apply(render()), undefined);

  choose(render(), file); await settle();
  const prior = apply(render());
  busy = true;
  render();
  prior.props.onClick();
  assert.deepEqual(applied, []);
  busy = false;
  choose(render(), file); await settle();
  apply(render()).props.onClick();
  assert.deepEqual(applied, [[command(current, "Kırmızı yap").current, current]]);
});
